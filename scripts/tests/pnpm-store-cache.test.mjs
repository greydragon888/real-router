// pnpm-store-cache.test.mjs — every pnpm install of CI restores the store
// through the setup action, and no partial install saves one.
//
// Run:  node --test scripts/tests/pnpm-store-cache.test.mjs
//
// The setup action restores the pnpm store by the hash of the lockfile, and by
// its prefix when no entry holds that hash, so a lockfile change starts from
// the latest store and fetches only what is new: the `aqua:` tools among the
// rest. Each of these loses that without failing a run, and is refused here:
//   - an `actions/setup-node` step with `cache`: setup-node keys its entries in
//     a form of its own, which no run of the setup action writes;
//   - a job that runs `pnpm install` or `pnpm dedupe` without the setup action
//     before it: its store starts empty;
//   - a call of the setup action that installs part of the workspace, or
//     nothing, with the default `store-cache: save`: the store saved under the
//     lockfile's key would lack what the other jobs restore it for.
//
// Stdlib node:test/node:assert only — `scripts/scripts-tests.mjs` picks this
// file up from `scripts/tests/`.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { readClosedYaml } from "../closed-yaml.mjs";
import { readWorkflows } from "../runner-labels.mjs";

const repoRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

/** How a workflow names the setup action. */
const SETUP = "./.github/actions/setup";

/** The workflows and composite actions of `.github/`, path → YAML text. */
function sources(root = repoRoot) {
  const files = {};
  const workflows = readWorkflows(join(root, ".github", "workflows"));
  for (const [name, text] of Object.entries(workflows)) {
    files[`.github/workflows/${name}`] = text;
  }
  const actions = join(root, ".github", "actions");
  for (const dir of readdirSync(actions)) {
    const file = join(actions, dir, "action.yml");
    if (existsSync(file)) {
      files[`.github/actions/${dir}/action.yml`] = readFileSync(file, "utf8");
    }
  }
  return files;
}

/**
 * A `run:` block's lines as the shell reads their commands: a quoted string
 * emptied, then a comment cut. A commit message or an `echo` that names
 * `pnpm install` names no command.
 */
const commands = (run) =>
  String(run ?? "")
    .split("\n")
    .map((line) =>
      line.replace(/"[^"]*"|'[^']*'/g, '""').replace(/(?:^|\s)#.*$/, ""),
    );

/**
 * A pnpm command that fills the store, pnpm's own options and their values
 * before it: `install`, `i`, `add`, `update`, `up`, `dedupe`, `fetch`. An
 * argument of another command (`pnpm exec playwright install`) is none.
 */
const INSTALLS =
  /pnpm(?:\s+-[^\s;&|]*(?:\s+[^\s;&|-][^\s;&|]*)?)*?\s+(?:install|i|add|update|up|dedupe|fetch)(?![\w-])/;

/**
 * An `install-args` flag that installs part of the workspace, by its prefix:
 * `--filter` takes `--filter-prod` too, `--prod` takes `--production`.
 */
const PARTIAL = /--filter|-F|--prod|-P|--dev|-D|--no-optional/;

/**
 * What breaks the three rules above, one line per finding. An action is read
 * for the first rule alone: the setup action installs, and it is the cache.
 *
 * @param {Record<string, string>} files path → YAML text
 * @returns {string[]}
 */
function findings(files) {
  const found = [];
  for (const [path, text] of Object.entries(files)) {
    const doc = readClosedYaml(text).toJS();
    const jobs = doc.runs
      ? { "(action)": doc.runs.steps ?? [] }
      : Object.fromEntries(
          Object.entries(doc.jobs ?? {}).map(([id, job]) => [id, job.steps ?? []]),
        );
    for (const [job, steps] of Object.entries(jobs)) {
      let setup = false;
      for (const step of steps) {
        const uses = String(step?.uses ?? "");
        if (uses.startsWith("actions/setup-node@") && "cache" in (step.with ?? {})) {
          found.push(`${path} ${job}: actions/setup-node keeps a cache of its own`);
        }
        if (doc.runs) continue;
        if (uses === SETUP) {
          setup = true;
          const inputs = step.with ?? {};
          const partial =
            PARTIAL.test(String(inputs["install-args"] ?? "")) ||
            String(inputs.install ?? "true") === "false";
          if (partial && String(inputs["store-cache"] ?? "save") === "save") {
            found.push(`${path} ${job}: a partial install saves the store`);
          }
        }
        if (!setup && commands(step.run).some((line) => INSTALLS.test(line))) {
          found.push(`${path} ${job}: pnpm installs without the setup action before it`);
        }
      }
    }
  }
  return found;
}

/** A workflow of one job with `steps` (YAML, indented under `steps:`). */
const workflow = (steps) =>
  `on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n${steps}`;

const STEP_SETUP = `      - uses: ${SETUP}\n`;
const STEP_INSTALL = "      - run: pnpm install --frozen-lockfile\n";

test("the workflows and actions of .github break none of the rules", () => {
  const files = sources();
  // Control: the reader sees the setup action and the workflows that call it.
  assert.ok(".github/actions/setup/action.yml" in files);
  assert.ok(".github/workflows/ci.yml" in files);

  assert.deepEqual(findings(files), []);
});

test("an install after the setup action, a partial one that only restores, and a comment pass", () => {
  for (const steps of [
    STEP_SETUP + STEP_INSTALL,
    `${STEP_SETUP}      - run: |\n          git fetch origin\n          pnpm --dir "$dir" dedupe --ignore-scripts\n`,
    `      - uses: ${SETUP}\n        with:\n          install-args: --frozen-lockfile --filter ".>vale"\n          store-cache: restore\n`,
    `      - uses: ${SETUP}\n        with:\n          install: "false"\n          store-cache: restore\n`,
    `      - uses: ${SETUP}\n        with:\n          install: "false"\n          store-cache: "off"\n`,
    "      - uses: actions/setup-node@v7\n        with:\n          node-version-file: .nvmrc\n",
    "      - run: |\n          # pnpm install would fetch the tools here\n          node scripts/build.mjs\n",
    '      - run: |\n          git commit -m "chore(deps): pnpm dedupe lockfile for #1"\n',
    "      - run: |\n          echo 'run pnpm install first'\n",
    "      - run: node scripts/build.mjs # pnpm install ran above\n",
    "      - run: pnpm turbo run bundle --filter=install-kit\n",
    "      - run: pnpm exec playwright install chromium\n",
    "      - run: pnpm --dir examples --filter app exec playwright install chromium\n",
    "      - run: pnpm --dir examples -r --no-bail run lint:example\n",
    "      - run: pnpm info vale version\n",
    "      - run: pnpm install-completion\n",
    "      - run: pnpm store prune\n",
    `      - uses: ${SETUP}\n        with:\n          install-args: --frozen-lockfile --ignore-scripts\n`,
  ]) {
    assert.deepEqual(findings({ "w.yml": workflow(steps) }), [], steps);
  }
});

test("a cache of setup-node's own, an install without the setup action, and a partial install that saves are refused", () => {
  for (const [steps, finding] of [
    [
      "      - uses: actions/setup-node@v7\n        with:\n          node-version-file: .nvmrc\n          cache: pnpm\n",
      "actions/setup-node keeps a cache of its own",
    ],
    [
      "      - uses: actions/setup-node@v7\n        with:\n          cache: \"\"\n",
      "actions/setup-node keeps a cache of its own",
    ],
    [
      "      - uses: actions/setup-node@0123456789abcdef0123456789abcdef01234567\n        with:\n          cache: pnpm\n",
      "actions/setup-node keeps a cache of its own",
    ],
    [
      `      - uses: actions/setup-node@v7\n${STEP_INSTALL}`,
      "pnpm installs without the setup action before it",
    ],
    [STEP_INSTALL + STEP_SETUP, "pnpm installs without the setup action before it"],
    ...[
      "pnpm install --frozen-lockfile",
      "pnpm i",
      "pnpm add vale",
      "pnpm update --no-save x",
      "pnpm up",
      "pnpm dedupe",
      "pnpm fetch",
      "cd examples && pnpm install",
      "pnpm -r install;",
      'pnpm --dir "$dir" dedupe --ignore-scripts',
      "pnpm --filter .>vale install",
      "if ! pnpm install; then exit 1; fi",
      "CI=true pnpm install",
      "echo build#1; pnpm install",
    ].map((line) => [
      `      - run: |\n          ${line}\n`,
      "pnpm installs without the setup action before it",
    ]),
    ...[
      "--frozen-lockfile --filter .>vale",
      "--filter=.>vale",
      "--filter-prod app",
      "-F .>vale",
      "--prod",
      "--production",
      "-P",
      "--dev",
      "-D",
      "--no-optional",
    ].map((args) => [
      `      - uses: ${SETUP}\n        with:\n          install-args: ${args}\n`,
      "a partial install saves the store",
    ]),
    [
      `      - uses: ${SETUP}\n        with:\n          install: "false"\n          store-cache: save\n`,
      "a partial install saves the store",
    ],
  ]) {
    assert.deepEqual(
      findings({ "w.yml": workflow(steps) }),
      [`w.yml build: ${finding}`],
      steps,
    );
  }
});

test("an action is read for setup-node's cache alone", () => {
  const action = (steps) => `name: a\nruns:\n  using: composite\n  steps:\n${steps}`;

  assert.deepEqual(
    findings({
      "a.yml": action("    - shell: bash\n      run: pnpm install $INSTALL_ARGS\n"),
    }),
    [],
  );
  assert.deepEqual(
    findings({
      "a.yml": action(
        "    - uses: actions/setup-node@v7\n      with:\n        cache: pnpm\n",
      ),
    }),
    ["a.yml (action): actions/setup-node keeps a cache of its own"],
  );
});
