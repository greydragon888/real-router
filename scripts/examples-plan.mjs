#!/usr/bin/env node
// examples-plan.mjs — which examples a pull request builds, and which files of
// the examples no lint reads.
//
//   node scripts/examples-plan.mjs <base> <head> >> "$GITHUB_OUTPUT"
//   node scripts/examples-plan.mjs --missing-lint
//   node scripts/examples-plan.mjs --unlinted
//
// prints `examples_filter=--filter=<name> …` for the examples workspace, empty
// when none. A changed file under `examples/` reaches the packages whose
// directory holds it. When none of them builds — a file of the workspace
// itself, `examples/shared/`, a framework's `shared/`, a subgroup's README —
// it reaches every package under the closest directory above it that holds
// one that does. A change also reaches every file that names it by a relative
// path, or names a directory that holds it — an import, a `tsconfig.json`
// `include`, an `angular.json` style — and on through the files that name
// those; a deleted file reaches the files that still name it. The paths are
// read from the working tree, which is `<head>` in CI.
//
// `--missing-lint` names every package without a `lint:example` script and
// exits 1 when there is one: `pnpm -r run lint:example` skips such a package
// without a word, so the scheduled lint would pass it unread.
//
// `--unlinted` names every tracked file under `examples/` that the workspace's
// ESLint config lints and that no package's `lint:example` names, and exits 1
// when there is one. It loads ESLint from the examples workspace, which must be
// installed.
//
// ⚠ Dependents are not followed. Every example depends on core, so following
// them would build all of them on any library change — measured on PR #1642,
// 156 tasks and 5m23s on the gate's critical path for a core-only diff. A
// library change that breaks an example is the scheduled `examples.yml`'s to find,
// against this checkout's tarballs.

import { execFileSync } from "node:child_process";
import { existsSync, globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { lintTargets } from "./lint-reach.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The scripts `Examples (affected)` in `ci.yml` runs in a planned package. */
export const BUILD_SCRIPTS = ["build", "build:app"];

/** The files whose relative paths the plan follows: code, styles, markup, JSON. */
const NAMING = /\.(?:[cm]?[jt]sx?|vue|svelte|css|html|json)$/;

/** A quoted path that starts with `./` or `../`, or one unquoted in a CSS `url()`. */
const RELATIVE = /(["'`])(\.\.?\/[^"'`]+)\1|url\(\s*(\.\.?\/[^\s)]+)/g;

/** What an import may leave out: Vite's default `resolve.extensions`. */
const EXTENSIONS = [".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json"];

/**
 * The `packages:` globs of a pnpm-workspace.yaml — a plain list of quoted
 * strings, which is all this file holds under that key.
 *
 * @param {string} yaml
 * @returns {string[]}
 */
export function workspaceGlobs(yaml) {
  const block = /^packages:\n((?:[ \t]+-[^\n]*\n?)+)/m.exec(yaml);

  if (!block) throw new Error("examples-plan: no `packages:` list");

  return [...block[1].matchAll(/-\s*["']([^"']+)["']/g)].map((m) => m[1]);
}

/**
 * The workspace's packages, as `{ name, dir, scripts }` with `dir` relative to
 * the repository root.
 *
 * @param {string} examplesDir absolute path of `examples/`
 * @returns {{ name: string, dir: string, scripts: Record<string, string> }[]}
 */
export function examplePackages(examplesDir) {
  const globs = workspaceGlobs(
    readFileSync(path.join(examplesDir, "pnpm-workspace.yaml"), "utf8"),
  );
  const dirs = new Set(
    globs.flatMap((glob) =>
      globSync(`${glob}/package.json`, { cwd: examplesDir }).map((file) =>
        path.dirname(file),
      ),
    ),
  );

  return [...dirs].toSorted().map((dir) => {
    const { name, scripts = {} } = JSON.parse(
      readFileSync(path.join(examplesDir, dir, "package.json"), "utf8"),
    );

    return {
      name,
      dir: path.relative(ROOT, path.join(examplesDir, dir)),
      scripts,
    };
  });
}

/**
 * The directories that hold a path, innermost first, each ending in `/`.
 *
 * @param {string} file
 * @returns {string[]}
 */
function ancestors(file) {
  const dirs = [];

  for (
    let dir = path.posix.dirname(file);
    dir !== ".";
    dir = path.posix.dirname(dir)
  ) {
    dirs.push(`${dir}/`);
  }

  return dirs;
}

/**
 * The tracked file or directory a relative path names from `base`, or
 * `undefined`. A query (`?url`) or a hash goes; a glob or a template keeps the
 * directory before its first wildcard. A directory ends in `/`.
 *
 * @param {string} base the naming file's directory
 * @param {string} named
 * @param {Set<string>} tracked
 * @param {Set<string>} dirs every directory that holds a tracked file, with `/`
 * @returns {string | undefined}
 */
function resolveNamed(base, named, tracked, dirs) {
  const bare = named.replace(/[?#].*/, "");
  // A template's `${` is caught by its brace.
  const wild = bare.search(/[*{[]/);
  const kept = wild === -1 ? bare : bare.slice(0, bare.lastIndexOf("/", wild));
  const target = path.posix.join(base, kept).replace(/\/$/, "");

  if (!target.startsWith("examples/")) {
    return undefined;
  }

  for (const candidate of [
    target,
    ...EXTENSIONS.map((ext) => `${target}${ext}`),
    ...EXTENSIONS.map((ext) => `${target}/index${ext}`),
  ]) {
    if (tracked.has(candidate)) {
      return candidate;
    }
  }

  return dirs.has(`${target}/`) ? `${target}/` : undefined;
}

/**
 * The relative paths the tracked files under `examples/` name: each one that
 * resolves to a tracked file, or to a directory that holds one. A path in
 * `deleted` resolves as a tracked one does: the files that still name a
 * deleted module are the ones its deletion breaks.
 *
 * @param {string[]} files repository-relative tracked paths
 * @param {(file: string) => string} read
 * @param {string[]} [deleted] repository-relative paths the diff deletes
 * @returns {{ from: string, to: string }[]} `to` ends in `/` for a directory
 */
export function references(files, read, deleted = []) {
  const known = [...files, ...deleted];
  const tracked = new Set(known);
  const dirs = new Set(known.flatMap((file) => ancestors(file)));
  const found = [];

  for (const from of files.filter((file) => NAMING.test(file))) {
    for (const match of read(from).matchAll(RELATIVE)) {
      const to = resolveNamed(
        path.posix.dirname(from),
        match[2] ?? match[3],
        tracked,
        dirs,
      );

      if (to !== undefined) {
        found.push({ from, to });
      }
    }
  }

  return found;
}

/** @param {{ scripts: Record<string, string> }} pkg */
const builds = ({ scripts }) =>
  BUILD_SCRIPTS.some((script) => script in scripts);

/**
 * The packages a file reaches by where it sits: those whose directory holds
 * it, and when none of them builds, every package under the closest directory
 * above it that holds one that does.
 *
 * @template {{ dir: string, scripts: Record<string, string> }} P
 * @param {string} file
 * @param {P[]} packages
 * @returns {P[]}
 */
function packagesHolding(file, packages) {
  // The trailing slash keeps `web/react/combined` from claiming a file under
  // `web/react/combined-ssr`.
  const holders = packages.filter(({ dir }) => file.startsWith(`${dir}/`));

  if (holders.some(builds)) {
    return holders;
  }

  let dir = path.posix.dirname(file);

  while (
    dir.includes("/") &&
    !packages.some((pkg) => pkg.dir.startsWith(`${dir}/`) && builds(pkg))
  ) {
    dir = path.posix.dirname(dir);
  }

  return [
    ...holders,
    ...packages.filter((pkg) => pkg.dir.startsWith(`${dir}/`)),
  ];
}

/**
 * The examples a set of changed files reaches.
 *
 * @param {string[]} changed repository-relative paths, `git diff --name-only`
 * @param {{ name: string, dir: string, scripts: Record<string, string> }[]} packages
 * @param {{ from: string, to: string }[]} [named] what `references` returns
 * @returns {string[]} package names, sorted
 */
export function planExamples(changed, packages, named = []) {
  const namers = Map.groupBy(named, ({ to }) => to);
  // A file outside `examples/` reaches nothing: no package sits above it.
  const reached = new Set(changed);

  // A Set's iteration visits what the loop adds, so a file reached through a
  // file that names it reaches the files naming that one too.
  for (const file of reached) {
    for (const target of [file, ...ancestors(file)]) {
      for (const { from } of namers.get(target) ?? []) {
        reached.add(from);
      }
    }
  }

  const names = new Set();

  for (const file of reached) {
    for (const { name } of packagesHolding(file, packages)) {
      names.add(name);
    }
  }

  return [...names].toSorted();
}

/**
 * The packages that declare no `lint:example` script.
 *
 * @param {{ name: string, scripts: Record<string, string> }[]} packages
 * @returns {string[]}
 */
export function missingLintScript(packages) {
  return packages
    .filter(({ scripts }) => !("lint:example" in scripts))
    .map((pkg) => pkg.name);
}

/**
 * The repository paths the packages' `lint:example` commands name.
 *
 * @param {{ dir: string, scripts: Record<string, string> }[]} packages
 * @param {(target: string) => boolean} exists whether a repository path exists
 * @returns {string[]}
 */
export function lintedPaths(packages, exists) {
  return packages
    .filter(({ scripts }) => "lint:example" in scripts)
    .flatMap(({ dir, scripts }) =>
      lintTargets([scripts["lint:example"]], (target) =>
        exists(path.posix.join(dir, target)),
      ).map((target) => path.posix.join(dir, target)),
    );
}

/**
 * The files no lint reads: those the ESLint config lints, outside every path in
 * `linted`. Its `isPathIgnored` answers true for a file the config ignores and
 * for one no block of it lints, a stylesheet or a manifest among them.
 *
 * @param {string[]} files repository-relative paths
 * @param {string[]} linted what `lintedPaths` returns
 * @param {(file: string) => Promise<boolean>} isIgnored
 * @returns {Promise<string[]>}
 */
export async function unlintedFiles(files, linted, isIgnored) {
  const isRead = (file) =>
    linted.some((target) => file === target || file.startsWith(`${target}/`));
  const linting = [];

  for (const file of files) {
    if (!(await isIgnored(file))) {
      linting.push(file);
    }
  }

  // A config that ignores every file reports none, however many no lint reads.
  if (!linting.some(isRead)) {
    throw new Error(
      "examples-plan: the ESLint config ignores every file a lint:example names",
    );
  }

  return linting.filter((file) => !isRead(file));
}

/**
 * The paths `git diff` names between two commits, a renamed file by both
 * (`--no-renames`): the example a file leaves still counts as changed.
 *
 * @param {string} base
 * @param {string} head
 * @param {import("node:child_process").ExecFileSyncOptions} [options]
 * @returns {string[]}
 */
export function changedPaths(base, head, options = {}) {
  return execFileSync(
    "git",
    ["diff", "--name-only", "--no-renames", base, head],
    {
      cwd: ROOT,
      encoding: "utf8",
      ...options,
    },
  )
    .split("\n")
    .filter(Boolean);
}

/** The tracked files under `examples/` the working tree holds, repository-relative. */
function trackedExampleFiles() {
  return execFileSync("git", ["ls-files", "-z", "--", "examples"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 256 * 1024 ** 2,
  })
    .split("\0")
    .filter((file) => file !== "" && existsSync(path.join(ROOT, file)));
}

export async function main(argv) {
  const examplesDir = path.join(ROOT, "examples");

  if (argv[0] === "--missing-lint") {
    const missing = missingLintScript(examplePackages(examplesDir));

    if (missing.length > 0) {
      throw new Error(
        `examples-plan: no lint:example script in ${missing.join(", ")}`,
      );
    }
    process.stdout.write("every examples package declares lint:example\n");

    return;
  }

  if (argv[0] === "--unlinted") {
    const { ESLint } = createRequire(path.join(examplesDir, "package.json"))(
      "eslint",
    );
    const eslint = new ESLint({ cwd: examplesDir });
    const unlinted = await unlintedFiles(
      trackedExampleFiles(),
      lintedPaths(examplePackages(examplesDir), (target) =>
        existsSync(path.join(ROOT, target)),
      ),
      (file) => eslint.isPathIgnored(path.join(ROOT, file)),
    );

    if (unlinted.length > 0) {
      throw new Error(
        `examples-plan: no lint:example names ${unlinted.join(", ")}, and examples/eslint.config.mjs does not ignore it`,
      );
    }
    process.stdout.write(
      "every file the examples' ESLint config lints is named by a lint:example\n",
    );

    return;
  }

  const [base, head] = argv;

  if (!base || !head) {
    throw new Error("usage: examples-plan.mjs <base> <head>");
  }

  if (!existsSync(path.join(examplesDir, "pnpm-workspace.yaml"))) {
    throw new Error("examples-plan: examples/ is not a pnpm workspace");
  }

  const changed = changedPaths(base, head);
  const names = planExamples(
    changed,
    examplePackages(examplesDir),
    references(
      trackedExampleFiles(),
      (file) => readFileSync(path.join(ROOT, file), "utf8"),
      changed.filter((file) => !existsSync(path.join(ROOT, file))),
    ),
  );

  process.stdout.write(
    `examples_filter=${names.map((name) => `--filter=${name}`).join(" ")}\n`,
  );
}

if (import.meta.main) {
  await main(process.argv.slice(2));
}
