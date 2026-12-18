// check-shell.test.mjs — `lint:shell` reads each home of the shell code git
// tracks outside a workflow's `run:`: the shell files, by name and by `#!`;
// the steps of the composite actions, through actionlint; and the
// package.json scripts, in the shell of their workspace.
//
// The tools are the real ones: shellcheck and actionlint are `aqua:`
// devDependencies of the root, and this file puts its `node_modules/.bin` first
// on PATH, as `scripts/verify.mjs` does for a check. A fixture repository
// plants a defect in each home, beside files of each kind the check must not
// read.

import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after } from "node:test";
import assert from "node:assert/strict";

import { withoutGitEnv } from "../git-env.mjs";
import {
  checkFiles,
  checkShell,
  compositeSteps,
  isShellFile,
  packageScripts,
  shebangDialect,
  shellFiles,
} from "../check-shell.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(ROOT, "scripts", "check-shell.mjs");

process.env.PATH = [join(ROOT, "node_modules", ".bin"), process.env.PATH].join(
  delimiter,
);

const scratch = mkdtempSync(join(tmpdir(), "check-shell-test-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

const GIT_ENV = withoutGitEnv(process.env);
const git = (cwd, ...args) =>
  execFileSync("git", args, { cwd, env: GIT_ENV, encoding: "utf8" });

let fixtures = 0;
/**
 * A repository of its own: `files` written and added to the index, `links`
 * made symlinks and added too, and `gone` added and then deleted from the
 * tree.
 */
function repo(files, links = {}, gone = []) {
  const dir = join(scratch, `repo-${fixtures++}`);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  for (const [path, target] of Object.entries(links)) {
    symlinkSync(target, join(dir, path));
  }
  git(dir, "init", "-q");
  git(dir, "add", "-A");
  for (const path of gone) rmSync(join(dir, path));
  return dir;
}

const run = (args, env = process.env) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env });

/** A finding as `<where> SC<code>`, the part a cell compares. */
const code = ({ where, what }) => `${where} ${/SC\d+/.exec(what)?.[0]}`;

// ── Selection ────────────────────────────────────────────────────────────────

test("a #! line names its dialect directly or through env", () => {
  for (const [line, dialect] of [
    ["#!/bin/sh", "sh"],
    ["#!/bin/bash", "bash"],
    ["#! /bin/bash", "bash"],
    ["#!/bin/dash", "dash"],
    ["#!/bin/ksh", "ksh"],
    ["#!/usr/bin/env bash", "bash"],
    ["#!/usr/bin/env -S bash -e", "bash"],
    ["#!/usr/bin/env sh", "sh"],
  ]) {
    assert.equal(shebangDialect(line), dialect, line);
  }
  for (const line of [
    "#!/usr/bin/env node",
    "#!/usr/bin/env zsh",
    "#!/usr/bin/env",
    "#!/bin/bash5",
    "# shellcheck shell=bash",
    "",
    "echo #!/bin/sh",
  ]) {
    assert.equal(shebangDialect(line), undefined, line);
  }
});

test("a file is shell by a .sh or .bash name, or by its #!", () => {
  assert.equal(isShellFile("a.sh", ""), true);
  assert.equal(isShellFile("dir/a.bash", ""), true);
  assert.equal(isShellFile(".husky/pre-push", "#!/bin/sh"), true);
  assert.equal(isShellFile("tool.mjs", "#!/bin/bash"), true);
  assert.equal(isShellFile("tool.mjs", "#!/usr/bin/env node"), false);
  assert.equal(isShellFile("notes.sh.md", ""), false);
  assert.equal(isShellFile("a.shx", ""), false);
});

test("the tree's selection holds an extensionless hook and the stamp, not a node script", () => {
  const files = git(ROOT, "ls-files", "-z").split("\0").filter(Boolean);
  const shell = shellFiles(ROOT, files);

  for (const file of [
    ".husky/pre-push",
    ".github/actions/setup/stamp.sh",
    "cross-router-bench/bench-cross-router.sh",
  ]) {
    assert.ok(shell.includes(file), file);
  }
  assert.ok(!shell.includes("scripts/verify.mjs"));
  assert.ok(!shell.includes("scripts/check-shell.mjs"));

  // The setup action's steps, by the name of one whose run: spans lines.
  assert.ok(
    compositeSteps(ROOT, files).some(
      (step) =>
        step.file === ".github/actions/setup/action.yml" &&
        step.name === "Locate the pnpm store",
    ),
  );
  // Each workspace of the tree runs its scripts in bash.
  const scripts = packageScripts(ROOT, files);
  for (const workspace of ["", "examples/", "cross-router-bench/"]) {
    const mine = scripts.filter(
      (s) =>
        s.file === `${workspace}package.json` ||
        (workspace !== "" && s.file.startsWith(workspace)),
    );
    assert.ok(mine.length > 0, workspace);
    assert.deepEqual([...new Set(mine.map((s) => s.dialect))], ["bash"]);
  }
});

// ── A defect in each home ────────────────────────────────────────────────────

const ACTION = `name: fixture
description: fixture
inputs:
  x:
    description: x
runs:
  using: composite
  steps:
    - a step that is no mapping
    - uses: actions/checkout@v4
    - name: Expression
      shell: bash
      run: |
        echo "\${{ inputs.x }}"
        echo $HOME
        run: placed
    - name: PowerShell
      shell: pwsh
      run: local q = 1
    - name: Planted
      shell: bash
      run: |
        local p=1
        echo "$p"
`;

const PLANTED = {
  // Read with --norc: a .shellcheckrc of the tree keeps no finding away.
  ".shellcheckrc": "disable=SC2168,SC3043,SC3010\n",
  "bad.sh": '#!/bin/bash\nlocal x=1\necho "$x"\n',
  "gone.sh": "#!/bin/bash\nlocal g=1\n",
  "gone/package.json": JSON.stringify({ scripts: { g: "local g=1" } }),
  ".github/actions/gone/action.yml":
    "name: gone\ndescription: gone\nruns:\n  using: composite\n  steps:\n    - shell: bash\n      run: local g=1\n",
  "hooks/pre-x": '#!/bin/sh\nlocal y=1\necho "$y"\n',
  "ok.sh": "#!/bin/bash\necho ok\n",
  "tool.mjs": "#!/usr/bin/env node\nlocal z=1\n",
  // A file it sources is followed, though it is no shell file of its own.
  "lib/main.sh":
    '#!/bin/bash\n# shellcheck source=parts.env\n. "$(dirname "$0")/parts.env"\necho "$lib_value"\n',
  "lib/parts.env": "export lib_value=1\n",
  ".github/actions/fixture/action.yaml": ACTION,
  // Not composite: GitHub runs no step of it.
  ".github/actions/node/action.yml":
    "name: node\ndescription: node\nruns:\n  using: node24\n  main: index.js\n  steps:\n    - shell: bash\n      run: local n=1\n",
  "pnpm-workspace.yaml": "scriptShell: /bin/bash\n",
  "package.json": JSON.stringify({
    name: "fixture",
    private: true,
    scripts: {
      bad: 'local s=1; echo "$s"',
      ok: "echo ok",
      bashism: '[[ -n "$HOME" ]] && echo yes',
      npm: 'echo "$npm_package_name"',
    },
  }),
  "nested/package.json": JSON.stringify({
    scripts: { bashism: '[[ -n "$HOME" ]] && echo yes' },
  }),
  "sub/pnpm-workspace.yaml": "packages: []\n",
  "sub/package.json": JSON.stringify({
    scripts: { bashism: '[[ -n "$HOME" ]] && echo yes' },
  }),
};

/** Tracked by the index of PLANTED's repository, and gone from its tree. */
const GONE = [
  "gone.sh",
  "gone/package.json",
  ".github/actions/gone/action.yml",
];

test("a defect is found in each home, and only there", () => {
  const dir = repo(PLANTED, { "link.sh": "bad.sh" }, GONE);
  const { counts, findings } = checkShell(dir);

  assert.deepEqual(counts, { files: 4, steps: 3, scripts: 6 });
  assert.deepEqual(findings.map(code).toSorted(), [
    // The `run:` of "Planted": line 22 of the action.
    ".github/actions/fixture/action.yaml:22 SC2168",
    "bad.sh:2:1 SC2168",
    // Read as sh, by its #!: `local` is not POSIX.
    "hooks/pre-x:2:1 SC3043",
    "package.json SC2168",
    "sub/package.json SC3010",
  ]);
  assert.match(
    findings.find((f) => f.where.startsWith(".github/")).what,
    /^"Planted": shellcheck reported issue in this script: SC2168:error:1:1:/,
  );
  assert.match(
    findings.find((f) => f.where === "sub/package.json").what,
    /^"scripts\.bashism": SC3010/,
  );
});

test("a package.json outside every workspace runs its scripts in sh", () => {
  const dir = repo({
    "package.json": JSON.stringify({ scripts: { a: "echo a" } }),
  });
  const files = git(dir, "ls-files", "-z").split("\0").filter(Boolean);

  assert.deepEqual(
    packageScripts(dir, files).map((s) => s.dialect),
    ["sh"],
  );
});

test("a file shellcheck cannot read, or a step actionlint cannot parse, stops the check", () => {
  // shellcheck answers a file it cannot open with no comment and exit 2.
  assert.throws(
    () => checkFiles(repo({ "ok.sh": "echo ok\n" }), ["nope.sh"]),
    /shellcheck exited 2/,
  );
  const dir = repo({
    ".github/actions/odd/action.yml":
      "name: odd\ndescription: odd\nruns:\n  using: composite\n  steps:\n    - name: Odd\n      shell: {}\n      run: echo hi\n",
  });
  assert.throws(
    () => checkShell(dir),
    /the workflow made of \.github\/actions\/odd\/action\.yml "Odd" does not parse/,
  );
});

test("a scriptShell shellcheck cannot read stops the check", () => {
  const dir = repo({
    "pnpm-workspace.yaml": "scriptShell: zsh\n",
    "package.json": JSON.stringify({ scripts: { ok: "echo ok" } }),
  });

  assert.throws(
    () => checkShell(dir),
    /pnpm-workspace\.yaml: scriptShell zsh is no shell shellcheck reads/,
  );
});

// ── The command ──────────────────────────────────────────────────────────────

test("the command exits 1 on a finding and 0 on a clean tree, whatever SHELLCHECK_OPTS the caller has", () => {
  const dirty = run(["--root", repo(PLANTED, {}, GONE)], {
    ...process.env,
    SHELLCHECK_OPTS: "--exclude=SC2168,SC3043,SC3010",
  });
  assert.equal(dirty.status, 1, dirty.stderr);
  assert.match(
    dirty.stdout,
    /^shell: 4 files, 3 composite steps, 6 package\.json scripts — 5 findings$/m,
  );

  const clean = run([
    "--root",
    repo({
      "ok.sh": "#!/bin/bash\necho ok\n",
      ".github/actions/fixture/action.yaml": ACTION.replace("local p=1", "p=1"),
      "package.json": JSON.stringify({ scripts: { ok: "echo ok" } }),
    }),
  ]);
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  assert.match(clean.stdout, /— 0 findings$/m);
});

test("the command exits 127 without shellcheck on PATH, and 2 on a bad argument", () => {
  const bin = join(scratch, "git-only");
  mkdirSync(bin);
  const gitPath = execFileSync("sh", ["-c", "command -v git"], {
    encoding: "utf8",
  }).trim();
  symlinkSync(gitPath, join(bin, "git"));

  const missing = run(["--root", repo({ "ok.sh": "echo ok\n" })], {
    ...process.env,
    PATH: bin,
  });
  assert.equal(missing.status, 127, missing.stdout + missing.stderr);
  assert.match(missing.stderr, /shellcheck is not on PATH/);

  assert.equal(run(["--bogus"]).status, 2);
  assert.equal(run(["--help"]).status, 0);
});
