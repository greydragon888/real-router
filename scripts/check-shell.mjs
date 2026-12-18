#!/usr/bin/env node
// check-shell.mjs — shellcheck over the shell code that `lint:workflows` does
// not read.
//
//   node scripts/check-shell.mjs [--root <dir>]
//
// actionlint reads the `run:` of a workflow. This reads the rest, each home
// found among the files git tracks, so a new one needs no list:
//
//   - a shell file: a `.sh` or `.bash` name, or a first line `#!` that names
//     sh, bash, dash or ksh, directly or through `env`;
//   - the `run:` of each step of a composite action (`action.yml` or
//     `action.yaml` whose `runs.using` is `composite`). Each step becomes the
//     step of a workflow that actionlint checks, so it is read as a workflow's
//     `run:` is, and only actionlint's shellcheck findings count: its other
//     rules judge a workflow's contexts, which an action does not have;
//   - the scripts of each `package.json`, in the shell that `scriptShell` of
//     the nearest `pnpm-workspace.yaml` names (`sh` when none names one).
//
// Findings of `warning` and above count, the level `lint:workflows` reads. A
// user's `.shellcheckrc` and SHELLCHECK_OPTS do not reach the verdict. Exit 0
// with no finding, 1 with any, 2 when the tree cannot be read, 127 when
// shellcheck or actionlint is not on PATH.

import { spawnSync } from "node:child_process";
import {
  closeSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";

import { isMap, LineCounter, parse, parseDocument, stringify } from "yaml";

import { withoutGitEnv } from "./git-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The dialects shellcheck reads. */
const DIALECTS = new Set(["sh", "bash", "dash", "ksh"]);

const SEVERITY = "--severity=warning";

/** The environment of a child: the caller's SHELLCHECK_OPTS does not reach it. */
const childEnv = (shellcheckOpts = "") => ({
  ...process.env,
  SHELLCHECK_OPTS: shellcheckOpts,
});

export class ToolMissing extends Error {}

/**
 * The dialect a `#!` line names, directly or through `env`, or undefined.
 *
 * @param {string} line
 */
export function shebangDialect(line) {
  const match = /^#!\s*(\S+)(.*)$/.exec(line);
  if (!match) return undefined;
  let name = posix.basename(match[1]);
  if (name === "env") {
    const word = match[2]
      .trim()
      .split(/\s+/)
      .find((arg) => arg !== "" && !arg.startsWith("-"));
    name = word === undefined ? "" : posix.basename(word);
  }
  return DIALECTS.has(name) ? name : undefined;
}

/**
 * Whether a file is shell code: by its name, or by the `#!` of its first line.
 *
 * @param {string} path
 * @param {string} firstLine
 */
export function isShellFile(path, firstLine) {
  return /\.(?:sh|bash)$/.test(path) || shebangDialect(firstLine) !== undefined;
}

/**
 * The files git tracks under `root`. A hook's GIT_DIR or GIT_INDEX_FILE would
 * aim the call at another repository, so they are taken off.
 *
 * @param {string} root
 */
function tracked(root) {
  const run = spawnSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
    env: withoutGitEnv(process.env),
    maxBuffer: 1 << 26,
  });
  if (run.status !== 0) {
    throw new Error(`git ls-files in ${root}: ${run.stderr.trim()}`);
  }
  return run.stdout.split("\0").filter(Boolean);
}

/** Whether `file` is a regular file: not a link, a directory or gone from the tree. */
function isRegular(file) {
  try {
    return lstatSync(file).isFile();
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

/** @param {string} file a regular file */
function firstLine(file) {
  const fd = openSync(file, "r");
  try {
    const buffer = Buffer.alloc(256);
    const read = readSync(fd, buffer, 0, buffer.length, 0);
    return buffer.toString("utf8", 0, read).split("\n", 1)[0];
  } finally {
    closeSync(fd);
  }
}

/**
 * The shell files among `files`, as `root` holds them.
 *
 * @param {string} root
 * @param {string[]} files
 */
export function shellFiles(root, files) {
  return files.filter((file) => {
    const path = join(root, file);
    return isRegular(path) && isShellFile(file, firstLine(path));
  });
}

/** Runs a tool, or throws ToolMissing when it is not on PATH. */
function runTool(command, args, options) {
  const run = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 1 << 26,
    ...options,
  });
  if (run.error?.code === "ENOENT") {
    throw new ToolMissing(`${command} is not on PATH`);
  }
  if (run.error) throw run.error;
  return run;
}

/**
 * shellcheck's comments on `files`, which are relative to `cwd`.
 *
 * @param {string[]} args
 * @param {string[]} files
 * @param {string} cwd
 */
function shellcheck(args, files, cwd) {
  if (files.length === 0) return [];
  const run = runTool(
    "shellcheck",
    ["--norc", "-f", "json1", SEVERITY, ...args, ...files],
    { cwd, env: childEnv() },
  );
  if (run.status !== 0 && run.status !== 1) {
    throw new Error(`shellcheck exited ${run.status}: ${run.stderr.trim()}`);
  }
  return JSON.parse(run.stdout).comments;
}

/** @param {{ code: number, level: string, message: string }} c */
const describe = (c) => `SC${c.code} (${c.level}): ${c.message}`;

/**
 * Findings in the shell files, which are relative to `root`.
 *
 * @param {string} root
 * @param {string[]} files
 */
export function checkFiles(root, files) {
  return shellcheck(["-x", "--source-path=SCRIPTDIR"], files, root).map(
    (c) => ({ where: `${c.file}:${c.line}:${c.column}`, what: describe(c) }),
  );
}

/**
 * The steps that carry a `run:`, of each composite action among `files`.
 *
 * @param {string} root
 * @param {string[]} files
 */
export function compositeSteps(root, files) {
  const steps = [];
  for (const file of files) {
    if (!/(?:^|\/)action\.ya?ml$/.test(file)) continue;
    const path = join(root, file);
    if (!isRegular(path)) continue;
    const lineCounter = new LineCounter();
    const doc = parseDocument(readFileSync(path, "utf8"), { lineCounter });
    if (doc.getIn(["runs", "using"]) !== "composite") continue;
    const list = doc.getIn(["runs", "steps"], true);
    for (const [index, step] of (list?.items ?? []).entries()) {
      if (!isMap(step)) continue;
      const pair = step.items.find((item) => item.key?.value === "run");
      if (typeof pair?.value?.value !== "string") continue;
      steps.push({
        file,
        line: lineCounter.linePos(pair.key.range[0]).line,
        name: step.get("name") ?? `step ${index + 1}`,
        shell: step.get("shell"),
        run: pair.value.value,
      });
    }
  }
  return steps;
}

/**
 * Findings in the steps of the composite actions: each step becomes the one
 * step of a workflow, and actionlint checks the workflows.
 *
 * @param {ReturnType<typeof compositeSteps>} steps
 */
export function checkSteps(steps) {
  if (steps.length === 0) return [];
  const dir = mkdtempSync(join(tmpdir(), "check-shell-"));
  try {
    // actionlint prints a file's path relative to its working directory.
    const names = steps.map((step, index) => {
      const name = `${index}.yml`;
      const workflow = {
        on: "workflow_dispatch",
        permissions: {},
        jobs: {
          composite: {
            "runs-on": "ubuntu-latest",
            steps: [
              {
                name: step.name,
                ...(step.shell === undefined ? {} : { shell: step.shell }),
                run: step.run,
              },
            ],
          },
        },
      };
      writeFileSync(join(dir, name), stringify(workflow));
      return name;
    });
    const run = runTool(
      "actionlint",
      ["-format", "{{json .}}", "-no-color", ...names],
      { cwd: dir, env: childEnv(SEVERITY) },
    );
    if (run.status !== 0 && run.status !== 1) {
      throw new Error(`actionlint exited ${run.status}: ${run.stderr.trim()}`);
    }
    const findings = [];
    for (const error of JSON.parse(run.stdout)) {
      const step = steps[names.indexOf(error.filepath)];
      if (error.kind === "syntax-check") {
        throw new Error(
          `the workflow made of ${step.file} "${step.name}" does not parse: ${error.message}`,
        );
      }
      if (error.kind !== "shellcheck") continue;
      findings.push({
        where: `${step.file}:${step.line}`,
        what: `"${step.name}": ${error.message}`,
      });
    }
    return findings;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The dialect each pnpm workspace among `files` runs its scripts in, by the
 * workspace's directory: its `scriptShell`, or `sh`, pnpm's default.
 *
 * @param {string} root
 * @param {string[]} files
 */
function scriptShells(root, files) {
  /** @type {Map<string, string>} */
  const shells = new Map();
  for (const file of files) {
    if (posix.basename(file) !== "pnpm-workspace.yaml") continue;
    const value = parse(readFileSync(join(root, file), "utf8"))?.scriptShell;
    const dialect = value === undefined ? "sh" : posix.basename(String(value));
    if (!DIALECTS.has(dialect)) {
      throw new Error(
        `${file}: scriptShell ${value} is no shell shellcheck reads`,
      );
    }
    shells.set(posix.dirname(file), dialect);
  }
  return shells;
}

/**
 * The scripts of each package.json among `files`, with the dialect pnpm runs
 * them in: that of the nearest workspace, or `sh` outside every workspace.
 *
 * @param {string} root
 * @param {string[]} files
 */
export function packageScripts(root, files) {
  const shells = scriptShells(root, files);
  const scripts = [];
  for (const file of files) {
    if (posix.basename(file) !== "package.json") continue;
    const path = join(root, file);
    if (!isRegular(path)) continue;
    let dir = posix.dirname(file);
    while (!shells.has(dir) && dir !== ".") dir = posix.dirname(dir);
    const dialect = shells.get(dir) ?? "sh";
    const pkg = JSON.parse(readFileSync(path, "utf8"));
    for (const [name, body] of Object.entries(pkg.scripts ?? {})) {
      scripts.push({ file, name, dialect, body });
    }
  }
  return scripts;
}

/**
 * Findings in the package.json scripts. pnpm hands a script its `npm_*`
 * variables through the environment, so a variable read and never set is no
 * finding (SC2154).
 *
 * @param {ReturnType<typeof packageScripts>} scripts
 */
export function checkScripts(scripts) {
  if (scripts.length === 0) return [];
  const dir = mkdtempSync(join(tmpdir(), "check-shell-"));
  try {
    const findings = [];
    for (const dialect of DIALECTS) {
      const mine = scripts.filter((script) => script.dialect === dialect);
      const names = mine.map((script, index) => {
        const name = `${dialect}-${index}.sh`;
        writeFileSync(join(dir, name), `${script.body}\n`);
        return name;
      });
      for (const c of shellcheck(
        ["--shell", dialect, "-e", "SC2154"],
        names,
        dir,
      )) {
        const script = mine[names.indexOf(c.file)];
        findings.push({
          where: script.file,
          what: `"scripts.${script.name}": ${describe(c)}`,
        });
      }
    }
    return findings;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Every finding under `root`, and how much was read.
 *
 * @param {string} root
 */
export function checkShell(root) {
  const files = tracked(root);
  const shell = shellFiles(root, files);
  const steps = compositeSteps(root, files);
  const scripts = packageScripts(root, files);
  return {
    counts: {
      files: shell.length,
      steps: steps.length,
      scripts: scripts.length,
    },
    findings: [
      ...checkFiles(root, shell),
      ...checkSteps(steps),
      ...checkScripts(scripts),
    ],
  };
}

const USAGE = "usage: check-shell.mjs [--root <dir>]";

/** @param {string[]} argv */
function main(argv) {
  if (argv.length === 1 && argv[0] === "--help") {
    console.log(USAGE);
    return 0;
  }
  let root = ROOT;
  if (argv.length > 0) {
    if (argv.length !== 2 || argv[0] !== "--root") {
      console.error(USAGE);
      return 2;
    }
    root = argv[1];
  }

  let result;
  try {
    result = checkShell(root);
  } catch (error) {
    if (error instanceof ToolMissing) {
      console.error(`check-shell: ${error.message}`);
      return 127;
    }
    console.error(`check-shell: cannot read the tree — ${error.message}`);
    return 2;
  }

  for (const { where, what } of result.findings) {
    console.log(`${where}: ${what}`);
  }
  const { files, steps, scripts } = result.counts;
  console.log(
    `shell: ${files} files, ${steps} composite steps, ${scripts} package.json scripts — ${result.findings.length} findings`,
  );
  return result.findings.length > 0 ? 1 : 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
