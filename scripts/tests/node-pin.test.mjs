// node-pin.test.mjs — CI runs the Node that `.nvmrc` pins, to the patch.
//
// Run:  node --test scripts/tests/node-pin.test.mjs
//
// `.nvmrc` names one release, `MAJOR.MINOR.PATCH`. Every `actions/setup-node`
// step, of a workflow or of a composite action, reads it through
// `node-version-file` and names no `node-version` of its own, so a job runs
// that release whichever one its runner image caches. `.nvmrc` is a global
// input of turbo, and no task leaves it out: the commit that moves it runs
// every task again rather than replay results recorded on another Node.
//
// The node pin guard of `.husky/pre-commit` warns when the Node making a
// commit is not the pin. Its block is cut out of the hook by its markers and
// run here as the hook runs it, under `sh` after `set -e`, against a `node`
// that evaluates the hook's own expression with the version a case gives it.
//
// IMPLEMENTATION_NOTES "CI runs the Node that `.nvmrc` pins, to the patch"
// records why the pin is exact.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, matchesGlob } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { readClosedYaml } from "../closed-yaml.mjs";
import { readWorkflows } from "../runner-labels.mjs";

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

/** A pin: one release, without a `v`, a range or an alias, and at most a final newline. */
const PIN = /^\d+\.\d+\.\d+\n?$/;

/**
 * The version files a `setup-node` step may read: the pin, and the copy of
 * `master`'s pin that sonar-trusted checks out into `.trusted/`.
 */
const PIN_FILES = new Set([".nvmrc", ".trusted/.nvmrc"]);

/**
 * The `actions/setup-node` steps of `files` (path → YAML text): a workflow's
 * under `jobs.<id>.steps`, a composite action's under `runs.steps`.
 *
 * @param {Record<string, string>} files
 * @returns {{ file: string, job: string, inputs: Record<string, unknown> }[]}
 */
function setupNodeSteps(files) {
  const found = [];
  for (const [file, text] of Object.entries(files)) {
    const doc = readClosedYaml(text).toJS() ?? {};
    const lists = Array.isArray(doc.runs?.steps)
      ? [["runs", doc.runs.steps]]
      : Object.entries(doc.jobs ?? {}).map(([id, job]) => [
          id,
          job?.steps ?? [],
        ]);
    for (const [job, steps] of lists) {
      for (const step of steps) {
        if (String(step?.uses ?? "").startsWith("actions/setup-node@")) {
          found.push({ file, job, inputs: step.with ?? {} });
        }
      }
    }
  }
  return found;
}

/**
 * One line per step that names a Node of its own or reads a file other than
 * the pin.
 *
 * @param {ReturnType<typeof setupNodeSteps>} steps
 * @returns {string[]}
 */
function findings(steps) {
  const out = [];
  for (const { file, job, inputs } of steps) {
    if ("node-version" in inputs) {
      out.push(
        `${file} (${job}): node-version ${inputs["node-version"]} overrides the pin`,
      );
    }
    if (!PIN_FILES.has(inputs["node-version-file"])) {
      out.push(
        `${file} (${job}): reads ${inputs["node-version-file"] ?? "no version file"}, not the pin`,
      );
    }
  }
  return out;
}

/**
 * The tasks of a `turbo.json` whose inputs leave `.nvmrc` out by a negation.
 *
 * @param {{ tasks?: Record<string, { inputs?: string[] }> }} turbo
 * @returns {string[]}
 */
function tasksWithoutPin(turbo) {
  return Object.entries(turbo.tasks ?? {})
    .filter(([, task]) =>
      (task.inputs ?? []).some(
        (glob) =>
          glob.startsWith("!") &&
          matchesGlob(
            ".nvmrc",
            glob.replace(/^!/, "").replace("$TURBO_ROOT$/", ""),
          ),
      ),
    )
    .map(([name]) => name);
}

const WORKFLOWS = Object.fromEntries(
  Object.entries(readWorkflows(join(ROOT, ".github", "workflows"))).map(
    ([name, text]) => [`.github/workflows/${name}`, text],
  ),
);

/** Each composite action's metadata file, by path; GitHub reads either name. */
const ACTIONS = Object.fromEntries(
  readdirSync(join(ROOT, ".github", "actions"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) =>
      ["action.yml", "action.yaml"].map(
        (name) => `.github/actions/${entry.name}/${name}`,
      ),
    )
    .filter((file) => existsSync(join(ROOT, file)))
    .map((file) => [file, readFileSync(join(ROOT, file), "utf8")]),
);

const STEPS = setupNodeSteps({ ...WORKFLOWS, ...ACTIONS });
const NVMRC = readFileSync(join(ROOT, ".nvmrc"), "utf8");
const TURBO = JSON.parse(readFileSync(join(ROOT, "turbo.json"), "utf8"));
const HOOK = readFileSync(join(ROOT, ".husky", "pre-commit"), "utf8");

/** The hook's text from the guard's opening marker to its closing one. */
function guardBlock() {
  const open = HOOK.indexOf("# >>> node pin guard");
  const close = HOOK.indexOf("# <<< node pin guard");
  if (open === -1 || close < open) {
    throw new Error("no node pin guard block in .husky/pre-commit");
  }
  return HOOK.slice(open, close);
}

const fixtures = [];

after(() => {
  for (const dir of fixtures) rmSync(dir, { recursive: true, force: true });
});

/** What the stand-in `node` runs: the hook's `-p` expression, in a context whose `process.versions.node` is the case's. */
const EVALUATE =
  'console.log(require("node:vm").runInNewContext(process.argv[1], { process: { versions: { node: process.env.PIN_TEST_NODE } } }))';

/**
 * The guard, run as the hook runs it, in a directory whose `.nvmrc` holds
 * `pin` (none when it is undefined), with a `node` first on PATH that reports
 * `version`. The stand-in takes `-p` and its expression alone.
 *
 * @param {string | undefined} pin
 * @param {string} version
 */
function guard(pin, version) {
  const dir = mkdtempSync(join(tmpdir(), "node-pin-"));
  fixtures.push(dir);
  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(
    join(bin, "node"),
    `#!/bin/sh\n[ "$1" = "-p" ] && [ "$#" -eq 2 ] || exit 64\nexec '${process.execPath}' -e '${EVALUATE}' "$2"\n`,
  );
  chmodSync(join(bin, "node"), 0o755);
  if (pin !== undefined) writeFileSync(join(dir, ".nvmrc"), pin);
  const script = join(dir, "guard.sh");
  writeFileSync(script, `set -e\n${guardBlock()}\necho "guard: done"\n`);
  return spawnSync("sh", [script], {
    cwd: dir,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      PIN_TEST_NODE: version,
    },
    encoding: "utf8",
  });
}

test(".nvmrc pins one release", () => {
  assert.match(NVMRC, PIN, `.nvmrc holds ${JSON.stringify(NVMRC)}`);
});

test("control: the pin's form refuses a major, a range, a prefix and a fourth part", () => {
  for (const text of ["26.15.0", "26.15.0\n"]) assert.match(text, PIN);
  for (const text of [
    "26",
    "26\n",
    "26.15",
    "v26.15.0",
    "26.15.0.1",
    "26.15.",
    "lts/*",
    "26.15.0\n\n",
  ]) {
    assert.doesNotMatch(text, PIN, JSON.stringify(text));
  }
});

test("every setup-node step reads the pin and names no Node of its own", () => {
  assert.deepEqual(findings(STEPS), []);
});

test("control: the scan reads a composite action's steps and a workflow's", () => {
  const files = new Set(STEPS.map((step) => step.file));
  for (const file of [
    ".github/actions/setup/action.yml",
    ".github/workflows/sonar-trusted.yml",
  ]) {
    assert.ok(files.has(file), `${file} not among ${[...files].join(", ")}`);
  }
});

const workflow = (step) =>
  `name: x\non: push\njobs:\n  j:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v7\n${step}`;
const composite = (step) =>
  `name: x\ndescription: x\nruns:\n  using: composite\n  steps:\n${step}`;
const step = (uses, inputs, indent) =>
  [
    `- uses: ${uses}`,
    ...(inputs.length > 0
      ? ["  with:", ...inputs.map((input) => `    ${input}`)]
      : []),
  ]
    .map((line) => `${indent}${line}`)
    .join("\n") + "\n";
const job = (uses, ...inputs) => workflow(step(uses, inputs, "      "));
const judge = (files) => findings(setupNodeSteps(files));

test("control: the judge passes a step that reads the pin, or master's copy of it", () => {
  assert.deepEqual(
    judge({
      a: job("actions/setup-node@v7", "node-version-file: .nvmrc"),
      b: job("actions/setup-node@v7", "node-version-file: .trusted/.nvmrc"),
      c: composite(
        step("actions/setup-node@v7", ["node-version-file: .nvmrc"], "    "),
      ),
    }),
    [],
  );
});

test("control: the judge refuses a step that names a Node or reads another file", () => {
  const cases = [
    [job("actions/setup-node@v7", "node-version: 26"), 2],
    [
      job(
        "actions/setup-node@v7",
        "node-version-file: .nvmrc",
        'node-version: "26"',
      ),
      1,
    ],
    [job("actions/setup-node@v7", "node-version-file: package.json"), 1],
    [job("actions/setup-node@v7"), 1],
    [
      composite(
        step(
          "actions/setup-node@v7",
          ["node-version-file: package.json"],
          "    ",
        ),
      ),
      1,
    ],
    [
      job(
        "actions/setup-node@0123456789abcdef0123456789abcdef01234567",
        "node-version: 26.15.0",
      ),
      2,
    ],
  ];
  for (const [text, count] of cases) {
    assert.equal(judge({ case: text }).length, count, text);
  }
});

test("control: the judge reads setup-node alone, by its owner and name", () => {
  assert.deepEqual(
    setupNodeSteps({
      a: job("actions/setup-python@v6", "python-version: 3.14"),
      b: job("my-org/setup-node@v1", "node-version: 26"),
    }),
    [],
  );
});

test("every turbo task hashes .nvmrc", () => {
  const inputs = TURBO.global?.inputs ?? [];
  assert.ok(
    inputs.some((glob) => matchesGlob(".nvmrc", glob)),
    `global.inputs: ${JSON.stringify(inputs)}`,
  );
  assert.deepEqual(tasksWithoutPin(TURBO), []);
});

test("control: a task that negates .nvmrc is found, at the root or bare", () => {
  assert.deepEqual(
    tasksWithoutPin({
      tasks: {
        a: { inputs: ["src/**", "!$TURBO_ROOT$/.nvmrc"] },
        b: { inputs: ["!.nvmrc"] },
        c: { inputs: ["!$TURBO_ROOT$/eslint.config.*", "$TURBO_ROOT$/.nvmrc"] },
        d: {},
      },
    }),
    ["a", "b"],
  );
});

test("the guard is silent when the Node making the commit is the pin", () => {
  const run = guard("26.15.0\n", "26.15.0");
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, "guard: done\n");
});

test("the guard warns, and does not block, on another release of the pinned major", () => {
  const run = guard("26.15.0\n", "26.16.0");
  assert.equal(run.status, 0, run.stderr);
  assert.match(
    run.stdout,
    /Node 26\.16\.0 runs here, but \.nvmrc pins 26\.15\.0/,
  );
  assert.match(run.stdout, /in one commit/);
  assert.doesNotMatch(run.stdout, /Host globals/);
  assert.match(run.stdout, /guard: done\n$/);
});

test("the guard warns, and does not block, on another major, and names its globals", () => {
  const run = guard("26.15.0\n", "24.22.2");
  assert.equal(run.status, 0, run.stderr);
  assert.match(
    run.stdout,
    /Node 24\.22\.2 runs here, but \.nvmrc pins 26\.15\.0/,
  );
  assert.match(run.stdout, /Host globals differ between majors/);
  assert.doesNotMatch(run.stdout, /in one commit/);
  assert.match(run.stdout, /guard: done\n$/);
});

test("the guard is silent without a pin, and with an empty one", () => {
  for (const pin of [undefined, "", "\n"]) {
    const run = guard(pin, "26.15.0");
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, "guard: done\n", JSON.stringify(pin));
  }
});
