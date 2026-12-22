// toolchain-authority.test.mjs — a tool of `toolchain/` is loaded by nothing
// whose turbo task leaves it out of its hash.
//
// Run:  node --test scripts/tests/toolchain-authority.test.mjs
//
// turbo folds the root manifest's dependencies into the hash of every task and
// a member's into its own tasks alone. The tools of `toolchain/*` are declared
// there so that a bump of one re-runs what reads it: `toolchain-lint#versions`
// is a dependency of the lint tasks, and no package task depends on
// `toolchain-repo#versions`.
//
// ⚠ A misplaced tool fails nothing by itself. pnpm links every tool into the
// root `node_modules`, so a test that imports one runs, and a bump of it then
// replays that test's old verdict from the cache — in a hook, on a pull request
// and in Post-Merge Build, which read one cache. This file is what refuses it.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { withoutGitEnv } from "../git-env.mjs";
import { LINT_TASK_ROLES, LINT_TOOLCHAIN } from "../lint-tasks.mjs";
import { render, toolchains } from "../toolchain-hoist.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LINT = "toolchain/lint/package.json";
const REPO = "toolchain/repo/package.json";

const read = (file) => readFileSync(join(ROOT, file), "utf8");
const json = (file) => JSON.parse(read(file));

const TOOLS = toolchains(ROOT);
const LINT_TOOLS = Object.keys(TOOLS.get(LINT));
const REPO_TOOLS = Object.keys(TOOLS.get(REPO));
const TASKS = json("turbo.json").tasks;

/** Tracked files of the root workspace; the other two hold their own tools. */
const FILES = execFileSync("git", ["ls-files", "-z"], {
  cwd: ROOT,
  encoding: "utf8",
  env: withoutGitEnv(process.env),
  maxBuffer: 64 * 1024 * 1024,
})
  .split("\0")
  .filter(
    (file) =>
      file !== "" &&
      !/^(?:examples|cross-router-bench)\//.test(file) &&
      existsSync(join(ROOT, file)) &&
      lstatSync(join(ROOT, file)).isFile(),
  );

/** The binaries a tool puts into `node_modules/.bin`; an `aqua:` tool has one, its name. */
function binsOf(name) {
  const manifest = join(ROOT, "node_modules", name, "package.json");
  if (!existsSync(manifest)) return [name];
  const { bin = {} } = JSON.parse(readFileSync(manifest, "utf8"));
  return typeof bin === "string" ? [basename(name)] : Object.keys(bin);
}

const escape = (text) => text.replaceAll(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * The tools a module names as a specifier: an import, an export from, a
 * `require`, a `resolve`, a type import of a docblock.
 *
 * @param {string} text
 * @param {string[]} tools
 * @returns {string[]}
 */
export function loaded(text, tools) {
  return tools.filter((name) =>
    new RegExp(
      `(?:\\bfrom\\s*|\\bimport\\s*\\(?\\s*|\\brequire\\(\\s*|\\bresolve\\(\\s*)["']${escape(name)}["'/]`,
    ).test(text),
  );
}

/**
 * The tools a shell command runs: a word that is a binary of the tool, at the
 * start of a command or after a runner.
 *
 * @param {string} command
 * @param {string[]} tools
 * @returns {string[]}
 */
export function ran(command, tools) {
  const words = command.split(/&&|\|\||[;|]/).map((part) =>
    part
      .trim()
      .split(/\s+/)
      .find(
        (word) =>
          !/^[A-Z_][A-Z0-9_]*=/.test(word) &&
          !["pnpm", "npx", "exec"].includes(word),
      ),
  );
  return tools.filter((name) =>
    binsOf(name).some((bin) => words.includes(bin)),
  );
}

/** Modules a tool loads or a person runs, none of them read by a cached task. */
const CONFIG =
  /(?:^|\/)(?:eslint|prettier|vitest\.stryker|stryker)\.config\.\w+$/;

/** Code a package task reads: the members' own, and the root configs they extend. */
const TASK_CODE = FILES.filter(
  (file) =>
    /\.(?:[cm]?[jt]sx?|svelte|vue)$/.test(file) &&
    !CONFIG.test(file) &&
    (/^(?:packages|shared|benchmarks)\//.test(file) ||
      /^(?:vitest|tsdown)\.[^/]+$/.test(file)),
);

const CODE = new Map(TASK_CODE.map((file) => [file, read(file)]));

test("a specifier is found in each form a module names it", () => {
  const forms = [
    'import { ESLint } from "eslint";',
    'import "eslint";',
    'export * from "eslint";',
    'import js from "eslint/config";',
    'const x = await import("eslint");',
    "const x = require('eslint');",
    'createRequire(root).resolve("eslint");',
    '/** @type {import("eslint").Linter} */',
    'import {\n  ESLint,\n} from\n  "eslint";',
  ];
  for (const form of forms) {
    assert.deepEqual(loaded(form, ["eslint", "knip"]), ["eslint"], form);
  }
  for (const other of [
    'import x from "eslint-plugin-jsdoc";',
    "// eslint-disable-next-line",
    'const rule = "eslint";',
  ]) {
    assert.deepEqual(loaded(other, ["eslint"]), [], other);
  }
});

test("a binary is found where a script runs it, and its name as an argument is not", () => {
  assert.deepEqual(ran("eslint --cache .", ["eslint", "knip"]), ["eslint"]);
  assert.deepEqual(ran("tsc -b && eslint .", ["eslint"]), ["eslint"]);
  assert.deepEqual(ran("CI=1 pnpm exec eslint .", ["eslint"]), ["eslint"]);
  assert.deepEqual(ran("changeset version", ["@changesets/cli"]), [
    "@changesets/cli",
  ]);
  assert.deepEqual(ran("vitest run eslint", ["eslint"]), []);
});

test("no code a package task reads loads a tool of toolchain/", () => {
  // The control: the scan reads the packages' code and finds what it names.
  assert.ok(CODE.size > 1000, `${CODE.size} files read`);
  assert.ok([...CODE.values()].some((text) => loaded(text, ["vitest"]).length));

  const offenders = [...CODE].flatMap(([file, text]) =>
    loaded(text, [...LINT_TOOLS, ...REPO_TOOLS]).map(
      (name) => `${file}: ${name}`,
    ),
  );
  assert.deepEqual(
    offenders,
    [],
    "the task that reads this file does not have the tool in its hash: declare the tool in the root package.json",
  );
});

test("a cached task of a member runs a lint tool only when it depends on toolchain-lint#versions, and no tool of toolchain/repo", () => {
  const linting = new Set();
  const offenders = [];

  for (const file of FILES.filter((path) => /\/package\.json$/.test(path))) {
    for (const [script, command] of Object.entries(json(file).scripts ?? {})) {
      const task = TASKS[script];
      if (task === undefined || task.cache === false) continue;
      for (const name of ran(command, REPO_TOOLS)) {
        offenders.push(`${file} ${script}: ${name}`);
      }
      if (ran(command, LINT_TOOLS).length === 0) continue;
      linting.add(script);
      if (!task.dependsOn?.includes(`${LINT_TOOLCHAIN}#versions`)) {
        offenders.push(`${file} ${script}: no ${LINT_TOOLCHAIN}#versions`);
      }
    }
  }

  assert.deepEqual(offenders, []);
  assert.deepEqual([...linting].sort(), Object.keys(LINT_TASK_ROLES).sort());
});

test("the manifests are the members the tasks name", () => {
  assert.deepEqual([...TOOLS.keys()], [LINT, REPO]);
  assert.equal(json(LINT).name, LINT_TOOLCHAIN);
  for (const file of TOOLS.keys()) {
    const { name, scripts, dependencies } = json(file);
    assert.deepEqual(TASKS[`${name}#versions`], {
      inputs: ["package.json"],
      outputs: [],
    });
    assert.equal(scripts, undefined, `${file}: a script would be a task`);
    assert.equal(dependencies, undefined, `${file}: the tools are dev ones`);
  }
  // The tests of scripts/ that run or load a tool replay with this task.
  for (const member of [LINT, REPO]) {
    assert.ok(
      TASKS["//#test:tooling"].dependsOn.includes(
        `${json(member).name}#versions`,
      ),
    );
  }
});

test("a tool is declared once, and the root resolves the version it declares", () => {
  const { dependencies = {}, devDependencies } = json("package.json");
  const elsewhere = new Set([
    ...Object.keys(dependencies),
    ...Object.keys(devDependencies),
  ]);
  assert.deepEqual(
    [...LINT_TOOLS, ...REPO_TOOLS].filter((name) => elsewhere.has(name)),
    [],
    "declared in the root manifest too: every task's hash holds it",
  );
  assert.deepEqual(
    LINT_TOOLS.filter((name) => REPO_TOOLS.includes(name)),
    [],
  );
  assert.equal(render(ROOT).length, LINT_TOOLS.length + REPO_TOOLS.length);

  for (const tools of TOOLS.values()) {
    for (const [name, version] of Object.entries(tools)) {
      if (version.startsWith("aqua:")) continue;
      const linked = JSON.parse(
        readFileSync(join(ROOT, "node_modules", name, "package.json"), "utf8"),
      );
      assert.equal(linked.version, version, name);
    }
  }
});

test("size-limit and its plugin stay in the root manifest", () => {
  // size-limit loads the plugins the package.json of its directory declares.
  // With none it asks for a preset and measures nothing, and the Bundle Size
  // job, which ignores its exit code, reports no sizes.
  const { devDependencies } = json("package.json");
  assert.ok(devDependencies["size-limit"]);
  assert.ok(devDependencies["@size-limit/preset-small-lib"]);
});

test("each tool has a reader", () => {
  // knip answers this for the root manifest and cannot for a hoisted tool.
  // A reader names the tool, or runs one of its binaries.
  const text = FILES.filter(
    (file) =>
      !/^(?:toolchain|\.claude)\//.test(file) &&
      !/(?:\.md|(?:^|\/)pnpm-(?:lock|workspace)\.yaml|^knip\.json|\/toolchain-authority\.test\.mjs)$/.test(
        file,
      ) &&
      (/\.(?:[cm]?[jt]s|json|sh|ya?ml)$/.test(file) ||
        file.startsWith(".husky/")) &&
      !/^(?:packages|shared|benchmarks)\/.*\/(?:src|tests)\//.test(file),
  )
    .map(read)
    .join("\n");
  /** Loaded by another tool: named by no file of this repository. */
  const PEERS = new Map([
    ["eslint-config-prettier", "eslint-plugin-prettier"],
    ["@typescript-eslint/parser", "typescript-eslint"],
  ]);

  const idle = [...LINT_TOOLS, ...REPO_TOOLS].filter(
    (name) =>
      !(PEERS.has(name) && LINT_TOOLS.includes(PEERS.get(name))) &&
      ![name, ...binsOf(name)].some((word) =>
        new RegExp(`(?<![\\w@/.-])${escape(word)}(?![\\w.-])`).test(text),
      ),
  );
  assert.deepEqual(idle, []);
});
