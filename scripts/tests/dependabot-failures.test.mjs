// dependabot-failures.test.mjs — `scripts/dependabot-failures.mjs` and the
// workflow that runs it, `dependabot-failures.yml`.
//
// Run:  node --test scripts/tests/dependabot-failures.test.mjs
//
// The log cells read lines copied from runs of "Dependabot Updates": the
// root's full runs 46351248145 (2026-11-30) and 47132808683 (2026-12-03),
// and the refresh of the examples' `real-router` group 49453322864
// (2026-12-15). Each job definition keeps the fields the reader reads, as the
// run wrote them. The repository cells hold the copies the script keeps: the
// npm entries of `.github/dependabot.yml`, the directories of the baseline, the
// cooldown of the root's entry, and the workflow's schedule against
// Dependabot's. The `aqua:` cells read package.json files of a repository of
// their own, and the releases of a stub of the API.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { readClosedYaml } from "../closed-yaml.mjs";
import { withoutGitEnv } from "../git-env.mjs";
import {
  aquaDependencies,
  assess,
  BASELINE,
  BATCH_WINDOW,
  COOLDOWN,
  DEPENDABOT_PATH,
  ENTRIES,
  JOB,
  keysOf,
  MAX_AGE,
  main,
  parseAqua,
  parseTitle,
  readEntry,
  readLog,
  readPins,
  render,
  repositoryOfRemote,
  UNNAMED,
} from "../dependabot-failures.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const DAY = 86_400_000;

/** A `Job definition` line, with the fields the reader reads. */
function definition({ command, directory, group = null }) {
  const source =
    command === "version"
      ? { provider: "github", repo: "o/r", directory }
      : { provider: "github", repo: "o/r", directories: [directory] };
  const job = {
    command,
    "dependency-group-to-refresh": group,
    "updating-a-pull-request": command !== "version",
    "security-updates-only": command === "security",
    source,
  };
  return `2026-12-03T14:58:41.9079362Z updater | 2026/12/03 14:58:41 INFO <job_1752542245> Job definition: ${JSON.stringify({ job })}`;
}

const PEER =
  '{message: "Missing or invalid configuration while installing peer dependencies."}';

const handled = (dependency) =>
  `2026-12-03T15:00:03.4005221Z updater | 2026/12/03 15:00:03 INFO <job_1752542245> Handled error whilst updating ${dependency}: dependency_file_not_resolvable ${PEER}`;

const encountered = (count) =>
  `2026-12-03T15:04:56.0068567Z Dependabot encountered '${String(count)}' error(s) during execution, please check the logs for more details.`;

const ROOT_2026_12_03 = [
  "@size-limit/preset-small-lib",
  "size-limit",
  "@vitest/coverage-v8",
  "@vitest/ui",
  "vitest",
  "@testing-library/jest-dom",
];

/** The root's full run of 2026-12-03, 47132808683. */
const LOG_47132808683 = [
  definition({ command: "version", directory: "/." }),
  "2026-12-03T14:58:46.7756057Z updater | 2026/12/03 14:58:46 INFO <job_1752542245> Starting grouped update job for greydragon888/real-router",
  "2026-12-03T14:58:46.7758542Z updater | 2026/12/03 14:58:46 INFO <job_1752542245> Detected existing pull request # for the dependency group 'eslint'.",
  "2026-12-03T14:58:46.7759726Z 2026/12/03 14:58:46 INFO <job_1752542245> Deferring creation of a new pull request. The existing pull request will update in a separate job.",
  ...ROOT_2026_12_03.map(handled),
  encountered(6),
].join("\n");

/** The root's full run of 2026-11-30, 46351248145: the run that lost solid-js. */
const LOG_46351248145 = [
  definition({ command: "version", directory: "/." }),
  ...[...ROOT_2026_12_03, "solid-js"].map(handled),
  encountered(7),
].join("\n");

/** The refresh of the `eslint` group that 47132808683 left to it, 47132815684. */
const LOG_47132815684 = [
  definition({ command: "recreate", directory: "/", group: "eslint" }),
  "2026-12-03T14:58:42.7786625Z updater | 2026/12/03 14:58:42 INFO <job_1752542300> Starting PR update job for greydragon888/real-router",
].join("\n");

/** The refresh of the examples' `real-router` group of 2026-12-15, 49453322864. */
const LOG_49453322864 = [
  definition({
    command: "recreate",
    directory: "/examples",
    group: "real-router",
  }),
  ...["angular", "preact", "react", "solid", "svelte", "vue"].map((name) =>
    handled(`@real-router/${name}`),
  ),
  encountered(6),
].join("\n");

const NOW = Date.parse("2026-12-03T16:00:00Z");

/** A completed run of "Dependabot Updates". */
function run(id, title, createdAt, conclusion = "success") {
  return {
    id,
    title,
    createdAt: Date.parse(createdAt),
    conclusion,
    url: `https://github.com/o/r/actions/runs/${String(id)}`,
  };
}

/** A `logOf` that answers from a table of logs by run id. */
const logsOf = (logs) => async (r) => {
  if (!(r.id in logs)) throw new Error(`no log for ${String(r.id)}`);
  return logs[r.id];
};

const ENTRY_ROOT = ENTRIES.find((e) => e.directory === "/");
const ENTRY_EXAMPLES = ENTRIES.find((e) => e.directory === "/examples");

/** A baseline that holds, by name, every failure a reading names. */
const baselineOf = (reading) => ({
  [reading.entry.directory]: reading.failures.map((f) => ({
    dependency: f.dependency,
    type: f.type,
    reason: "the first reading",
  })),
});

test("a title names the directory, and whether the run is a full one", () => {
  assert.deepEqual(parseTitle("npm_and_yarn in /. - Update #1752542245"), {
    directory: "/",
    full: true,
  });
  assert.deepEqual(
    parseTitle("npm_and_yarn in /examples - Update #1752542264"),
    { directory: "/examples", full: true },
  );
  assert.deepEqual(
    parseTitle(
      "npm_and_yarn in / for @stylistic/eslint-plugin, eslint-plugin-jsdoc - Update #1791246255",
    ),
    { directory: "/", full: false },
  );
  // GitHub cuts a long title short, and the suffix with it.
  assert.deepEqual(
    parseTitle(
      "npm_and_yarn in /examples for @stylistic/eslint-plugin, @types/node, @tes...",
    ),
    { directory: "/examples", full: false },
  );
  assert.equal(
    parseTitle("github_actions in /., /.github/actions/* - Update #1"),
    undefined,
  );
  assert.equal(
    parseTitle("npm_and_yarn in /. - Update #12 (rerun)"),
    undefined,
  );
  assert.equal(parseTitle("an npm_and_yarn in /. - Update #1"), undefined);
});

test("a log names its job, the groups it deferred, its failures and its count", () => {
  const full = readLog(LOG_47132808683);
  assert.equal(full.command, "version");
  assert.equal(full.directory, "/");
  assert.equal(full.group, null);
  assert.deepEqual(full.deferred, ["eslint"]);
  assert.deepEqual(
    full.failures.map((f) => [f.dependency, f.type]),
    ROOT_2026_12_03.map((d) => [d, "dependency_file_not_resolvable"]),
  );
  assert.equal(full.failures[0].detail, PEER);
  assert.equal(full.recorded, 6);
  assert.equal(full.named, 6);

  const refresh = readLog(LOG_47132815684);
  assert.deepEqual(
    [refresh.command, refresh.directory, refresh.group, refresh.deferred],
    ["recreate", "/", "eslint", []],
  );
  assert.deepEqual(refresh.failures, []);
  assert.equal(refresh.recorded, null);
  assert.equal(refresh.named, 0);

  const deferredTwice = readLog(
    [
      LOG_47132808683,
      "2026-12-03T14:58:46.7758542Z updater | 2026/12/03 14:58:46 INFO <job_1> Detected existing pull request # for the dependency group 'patches'.",
      "2026-12-03T14:58:46.7758542Z updater | 2026/12/03 14:58:46 INFO <job_1> Detected existing pull request # for the dependency group 'eslint'.",
    ].join("\n"),
  );
  assert.deepEqual(deferredTwice.deferred, ["eslint", "patches"]);

  const broken = readLog("2026-12-03T14:58:41Z INFO <job_1> Job definition: {");
  assert.equal(broken.command, undefined);
  assert.equal(readLog("").directory, undefined);
  assert.equal(readLog("").group, null);
});

test("each form of a failure names its subject and its type", () => {
  const line = (text) =>
    `2026-12-15T03:15:33.3866253Z updater | 2026/12/15 03:15:33 ${text}`;
  const log = readLog(
    [
      line(
        'INFO <job_9> Handled error whilst updating unknown dependency: dependency_file_not_found {message: "ERR_PNPM_PEER_DEP_ISSUES: unmet peer"}',
      ),
      line(
        'INFO <job_9> Handled error whilst processing job: git_dependencies_not_reachable {"dependency-urls": []}',
      ),
      line(
        "ERROR <job_9> Error processing @scope/name (Dependabot::SharedHelpers::HelperSubprocessFailed)",
      ),
      line("ERROR <job_9> Error processing job (NoMethodError)"),
      line(
        "WARN <job_9> pnpm trust downgrade detected during peer dependency check; version will be skipped",
      ),
      line(
        "INFO <job_9> pnpm trust downgrade detected for @octokit/endpoint@9.0.6, trying older versions",
      ),
      line(
        "INFO <job_9> pnpm trust downgrade also detected for @octokit/endpoint@9.0.5, skipping",
      ),
      line(
        "WARN <job_9> pnpm release-age block detected during peer dependency check; version will be skipped",
      ),
      line(
        "INFO <job_9> pnpm release-age block detected for vite@8.1.4, trying older versions",
      ),
      // Not a line of Dependabot's logger: no job tag.
      "Handled error whilst updating left-pad: dependency_file_not_resolvable",
      "Error processing right-pad (RuntimeError)",
      "Handled error whilst processing job: dependency_file_not_found",
    ].join("\n"),
  );
  assert.deepEqual(
    log.failures.map((f) => [f.dependency, f.type, f.detail]),
    [
      [
        "unknown dependency",
        "dependency_file_not_found",
        '{message: "ERR_PNPM_PEER_DEP_ISSUES: unmet peer"}',
      ],
      [JOB, "git_dependencies_not_reachable", '{"dependency-urls": []}'],
      [
        "@scope/name",
        "unknown_error",
        "Dependabot::SharedHelpers::HelperSubprocessFailed",
      ],
      ["job", "unknown_error", "NoMethodError"],
      ["@octokit/endpoint", "trust_downgrade", "9.0.6"],
    ],
  );
  // A trust downgrade is no error the summary counts.
  assert.equal(log.named, 4);

  const unnamed = readLog(
    line(
      "WARN <job_9> pnpm trust downgrade detected during peer dependency check; version will be skipped",
    ),
  );
  assert.deepEqual(
    unnamed.failures.map((f) => [f.dependency, f.type]),
    [[UNNAMED, "trust_downgrade"]],
  );
  assert.deepEqual(
    readLog(
      line(
        "WARN <job_9> pnpm trust downgrade detected in run_checker; version will be skipped",
      ),
    ).failures.map((f) => f.dependency),
    [UNNAMED],
  );
});

test("the acceptance: 46351248145 against the baseline of 2026-12-03 reports solid-js, and 47132808683 nothing", async () => {
  // The run and the refresh of the `eslint` group it left to a separate job.
  const known = await readEntry(
    ENTRY_ROOT,
    [
      run(
        47132808683,
        "npm_and_yarn in /. - Update #1752542245",
        "2026-12-03T14:57:54Z",
        "failure",
      ),
      run(
        47132815684,
        "npm_and_yarn in / for @eslint-react/eslint-plugin, eslint - Update #1752542300",
        "2026-12-03T14:57:56Z",
      ),
    ],
    logsOf({ 47132808683: LOG_47132808683, 47132815684: LOG_47132815684 }),
    NOW,
  );
  assert.deepEqual(
    known.read.map(({ run: r, job }) => [r.id, job]),
    [
      [47132808683, "full run"],
      [47132815684, "refresh of `eslint`"],
    ],
  );
  const baseline = baselineOf(known);

  const lost = await readEntry(
    ENTRY_ROOT,
    [
      run(
        46351248145,
        "npm_and_yarn in /. - Update #1738194522",
        "2026-11-30T04:07:36Z",
        "failure",
      ),
    ],
    logsOf({ 46351248145: LOG_46351248145 }),
    NOW,
  );
  const reported = assess([lost], baseline);
  assert.deepEqual(
    reported.findings.map((f) => [f.directory, f.dependency, f.type, f.run.id]),
    [["/", "solid-js", "dependency_file_not_resolvable", 46351248145]],
  );
  assert.deepEqual(reported.problems, []);
  assert.equal(reported.clean, false);

  const quiet = assess([known], baseline);
  assert.deepEqual(quiet.findings, []);
  assert.deepEqual(quiet.problems, []);
  assert.equal(quiet.clean, true);
});

const FULL_ROOT = run(
  47132808683,
  "npm_and_yarn in /. - Update #1752542245",
  "2026-12-03T14:57:54Z",
  "failure",
);

test("the refresh jobs of the batch are read for the groups the full run deferred", async () => {
  const at = (offset) => new Date(FULL_ROOT.createdAt + offset).toISOString();
  const refresh = run(
    47132815684,
    "npm_and_yarn in / for eslint-plugin-jsdoc - Update #2",
    at(2_000),
  );
  const otherGroup = run(
    1,
    "npm_and_yarn in / for svelte - Update #3",
    at(3_000),
  );
  const security = run(
    2,
    "npm_and_yarn in /. for minimatch - Update #4",
    at(4_000),
  );
  const otherDirectory = run(
    3,
    "npm_and_yarn in /examples for vue - Update #5",
    at(1_000),
  );
  const late = run(
    4,
    "npm_and_yarn in / for prettier - Update #6",
    at(BATCH_WINDOW + 1),
  );
  const early = run(
    7,
    "npm_and_yarn in / for typescript - Update #8",
    at(-BATCH_WINDOW - 1),
  );
  const edge = run(
    8,
    "npm_and_yarn in / for eslint - Update #9",
    at(BATCH_WINDOW),
  );
  const unlogged = run(9, "npm_and_yarn in / for vite - Update #10", at(500));
  const otherFull = run(10, "npm_and_yarn in /. - Update #11", at(-1_000));
  const failing = [
    definition({ command: "recreate", directory: "/", group: "eslint" }),
    handled("eslint-plugin-jsdoc"),
    encountered(1),
  ].join("\n");

  const asked = [];
  const logs = logsOf({
    47132808683: LOG_47132808683,
    47132815684: failing,
    1: [
      definition({ command: "recreate", directory: "/", group: "patches" }),
      handled("svelte"),
      encountered(1),
    ].join("\n"),
    2: [
      definition({ command: "security", directory: "/." }),
      handled("minimatch"),
      encountered(1),
    ].join("\n"),
    3: [
      definition({
        command: "recreate",
        directory: "/examples",
        group: "eslint",
      }),
      handled("vue"),
      encountered(1),
    ].join("\n"),
    4: [
      definition({ command: "recreate", directory: "/", group: "eslint" }),
      handled("prettier"),
      encountered(1),
    ].join("\n"),
    7: [
      definition({ command: "recreate", directory: "/", group: "eslint" }),
      handled("typescript"),
      encountered(1),
    ].join("\n"),
    8: definition({ command: "recreate", directory: "/", group: "eslint" }),
    10: definition({ command: "version", directory: "/." }),
  });

  const reading = await readEntry(
    ENTRY_ROOT,
    [
      late,
      early,
      edge,
      unlogged,
      otherFull,
      otherDirectory,
      security,
      otherGroup,
      refresh,
      FULL_ROOT,
    ],
    (r) => {
      asked.push(r.id);
      return logs(r);
    },
    NOW,
  );
  assert.deepEqual(
    reading.read.map(({ run: r, job }) => [r.id, job]),
    [
      [47132808683, "full run"],
      [8, "refresh of `eslint`"],
      [47132815684, "refresh of `eslint`"],
    ],
  );
  assert.deepEqual(
    reading.failures.map((f) => [f.dependency, f.run.id]),
    [
      ...ROOT_2026_12_03.map((d) => [d, 47132808683]),
      ["eslint-plugin-jsdoc", 47132815684],
    ],
  );
  assert.deepEqual(reading.problems, []);
  // Another full run, the jobs outside the window and the other directory's
  // job are not fetched.
  assert.deepEqual(
    asked.toSorted((a, b) => a - b),
    [1, 2, 8, 9, 47132808683, 47132815684],
  );

  const unrefreshed = await readEntry(
    ENTRY_ROOT,
    [late, FULL_ROOT],
    logsOf({
      47132808683: LOG_47132808683,
      4: [
        definition({ command: "recreate", directory: "/", group: "eslint" }),
      ].join("\n"),
    }),
    NOW,
  );
  assert.deepEqual(
    unrefreshed.problems.map((p) => [p.key, p.run.id]),
    [["unread group eslint", 47132808683]],
  );
});

test("a refresh job's own unread log counts only once it is read as one", async () => {
  const at = new Date(FULL_ROOT.createdAt + 1_000).toISOString();
  const cancelledOther = run(
    5,
    "npm_and_yarn in / for svelte - Update #3",
    at,
    "cancelled",
  );
  const cancelledOurs = run(
    6,
    "npm_and_yarn in / for eslint - Update #7",
    at,
    "cancelled",
  );
  const reading = await readEntry(
    ENTRY_ROOT,
    [cancelledOther, cancelledOurs, FULL_ROOT],
    logsOf({
      47132808683: LOG_47132808683,
      5: definition({ command: "recreate", directory: "/", group: "patches" }),
      6: definition({ command: "recreate", directory: "/", group: "eslint" }),
    }),
    NOW,
  );
  assert.deepEqual(
    reading.problems.map((p) => [p.key, p.text]),
    [["unread 6", "the run ended `cancelled`"]],
  );
});

test("a reading names what it could not read", async () => {
  const read = (runs, logs, now = NOW, entry = ENTRY_ROOT) =>
    readEntry(entry, runs, logsOf(logs), now);
  const texts = (reading) => reading.problems.map((p) => p.text);

  assert.deepEqual(texts(await read([], {})), [
    "no full run in the last 40 days",
  ]);

  const stale = await read(
    [FULL_ROOT],
    { 47132808683: LOG_47132808683.replace("'eslint'", "'none'") },
    FULL_ROOT.createdAt + MAX_AGE.weekly + 1,
  );
  assert.deepEqual(
    stale.problems.map((p) => p.key),
    ["stale", "unread group none"],
  );
  assert.match(texts(stale)[0], /older than its weekly interval and a day/u);
  const onTime = await read(
    [FULL_ROOT],
    { 47132808683: LOG_47132808683.replace(/^.*Detected existing.*$/mu, "") },
    FULL_ROOT.createdAt + MAX_AGE.weekly,
  );
  assert.deepEqual(onTime.problems, []);
  // A Monday check that finds last Monday's run, this Monday's not yet done,
  // reads it as current; a week later it is stale. A month and a day for the
  // monthly entry.
  assert.equal(MAX_AGE.weekly, 8 * DAY);
  assert.equal(MAX_AGE.monthly, 32 * DAY);

  const noDeferral = LOG_47132808683.replace(/^.*Detected existing.*$/mu, "");
  const withLog = async (text, conclusion = "failure") =>
    texts(await read([{ ...FULL_ROOT, conclusion }], { 47132808683: text }));

  assert.deepEqual(await withLog(noDeferral), []);
  assert.deepEqual(await withLog(noDeferral.replace("'6'", "'16'")), [
    "its summary counts 16 error(s), and 6 line(s) name one",
  ]);
  assert.deepEqual(
    await withLog(noDeferral.replace(/^.*Dependabot encountered.*$/mu, "")),
    ["the run failed without a summary of its errors"],
  );
  assert.deepEqual(
    await withLog(
      noDeferral.replace(/^.*Dependabot encountered.*$/mu, ""),
      "success",
    ),
    [],
  );
  assert.deepEqual(await withLog(noDeferral, "timed_out"), [
    "the run ended `timed_out`",
  ]);
  assert.deepEqual(
    await withLog(noDeferral.replace(/^.*Job definition.*$/mu, "")),
    [
      "the log names no job definition",
      "its title names a full run of `/`, and its log a `undefined` job of `undefined`",
    ],
  );
  assert.deepEqual(
    await withLog(
      noDeferral.replace('"command":"version"', '"command":"recreate"'),
    ),
    ["its title names a full run of `/`, and its log a `recreate` job of `/`"],
  );
  assert.deepEqual(
    await withLog(
      noDeferral.replace('"directory":"/."', '"directory":"/examples"'),
    ),
    [
      "its title names a full run of `/`, and its log a `version` job of `/examples`",
    ],
  );

  const unreadable = await read([FULL_ROOT], {});
  assert.deepEqual(texts(unreadable), [
    "the log could not be read: no log for 47132808683",
  ]);
  assert.deepEqual(unreadable.read, []);
});

test("the newest full run of the entry is the one read", async () => {
  const older = run(
    46351248145,
    "npm_and_yarn in /. - Update #1",
    "2026-11-30T04:07:36Z",
    "failure",
  );
  const reading = await readEntry(
    ENTRY_ROOT,
    [
      older,
      FULL_ROOT,
      run(9, "npm_and_yarn in /examples - Update #2", "2026-12-03T15:30:00Z"),
    ],
    logsOf({
      46351248145: LOG_46351248145,
      47132808683: LOG_47132808683.replace(/^.*Detected existing.*$/mu, ""),
    }),
    NOW,
  );
  assert.deepEqual(
    reading.read.map(({ run: r }) => r.id),
    [47132808683],
  );
});

test("a baseline entry holds a failure by its directory, its type and a glob", async () => {
  const examples = await readEntry(
    ENTRY_EXAMPLES,
    [
      run(
        49453322457,
        "npm_and_yarn in /examples - Update #1",
        "2026-12-15T03:14:07Z",
      ),
      run(
        49453322864,
        "npm_and_yarn in /examples for @real-router/core - Update #2",
        "2026-12-15T03:14:07Z",
        "failure",
      ),
    ],
    logsOf({
      49453322457: [
        definition({ command: "version", directory: "/examples" }),
        "2026-12-15T03:14:54Z updater | INFO <job_1> Detected existing pull request # for the dependency group 'real-router'.",
      ].join("\n"),
      49453322864: LOG_49453322864,
    }),
    Date.parse("2026-12-17T08:53:00Z"),
  );
  const entry = (dependency, type = "dependency_file_not_resolvable") => ({
    dependency,
    type,
    reason: "r",
  });

  const held = assess([examples], { "/examples": [entry("@real-router/*")] });
  assert.deepEqual(held.findings, []);
  assert.deepEqual(held.gone, []);
  assert.equal(held.clean, true);

  const otherType = assess([examples], {
    "/examples": [entry("@real-router/*", "inconsistent_registry_response")],
  });
  assert.equal(otherType.findings.length, 6);

  const otherDirectory = assess([examples], { "/": [entry("@real-router/*")] });
  assert.equal(otherDirectory.findings.length, 6);
  assert.deepEqual(
    otherDirectory.gone.map((g) => [g.directory, g.dependency]),
    [],
  );

  const narrow = assess([examples], {
    "/examples": [
      entry("@real-router/react"),
      entry("solid-js"),
      entry("@solidjs/meta"),
    ],
  });
  assert.deepEqual(
    narrow.findings.map((f) => f.dependency),
    [
      "@real-router/angular",
      "@real-router/preact",
      "@real-router/solid",
      "@real-router/svelte",
      "@real-router/vue",
    ],
  );
  assert.deepEqual(
    narrow.gone.map((g) => [g.directory, g.dependency]),
    [
      ["/examples", "@solidjs/meta"],
      ["/examples", "solid-js"],
    ],
  );
});

test("a failure named twice is one finding, and keys name each finding and problem once", async () => {
  const twice = [
    LOG_47132808683.replace(/^.*Detected existing.*$/mu, ""),
    handled("solid-js"),
    handled("solid-js"),
  ].join("\n");
  const reading = await readEntry(
    ENTRY_ROOT,
    [{ ...FULL_ROOT, conclusion: "cancelled" }],
    logsOf({ 47132808683: twice.replace("'6'", "'9'") }),
    NOW,
  );
  const assessment = assess(
    [reading],
    baselineOf({ entry: ENTRY_ROOT, failures: reading.failures.slice(0, 6) }),
  );
  assert.deepEqual(
    assessment.findings.map((f) => f.dependency),
    ["solid-js"],
  );
  assert.deepEqual(keysOf(assessment), [
    "/ solid-js: dependency_file_not_resolvable",
    "/ unread 47132808683",
  ]);
  assert.equal(assessment.problems.length, 2);
});

test("the report names each finding, what went unread, what was read and what left", async () => {
  const lost = await readEntry(
    ENTRY_ROOT,
    [
      run(
        46351248145,
        "npm_and_yarn in /. - Update #1738194522",
        "2026-11-30T04:07:36Z",
        "failure",
      ),
    ],
    logsOf({ 46351248145: LOG_46351248145.replace("'7'", "'8'") }),
    NOW,
  );
  const assessment = assess([lost], {
    "/": [
      ...ROOT_2026_12_03.map((dependency) => ({
        dependency,
        type: "dependency_file_not_resolvable",
        reason: "r",
      })),
      {
        dependency: "@types/node",
        type: "dependency_file_not_resolvable",
        reason: "r",
      },
    ],
  });
  const text = render(assessment);
  assert.match(
    text,
    /^\*\*Dependabot handled a failure the baseline does not hold\.\*\*/u,
  );
  assert.ok(
    text.includes(
      '- `/` · `solid-js` — `dependency_file_not_resolvable` `{message: "Missing or invalid configuration while installing peer dependencies."}` · [run 46351248145](https://github.com/o/r/actions/runs/46351248145)',
    ),
  );
  assert.ok(text.includes("**Not read.**"));
  assert.ok(
    text.includes(
      "- `/`: its summary counts 8 error(s), and 7 line(s) name one · [run 46351248145]",
    ),
  );
  assert.ok(
    text.includes(
      "- `/`: full run [run 46351248145](https://github.com/o/r/actions/runs/46351248145) of 2026-11-30",
    ),
  );
  assert.ok(
    text.includes("- `/` · `@types/node` — `dependency_file_not_resolvable`"),
  );
  assert.ok(text.endsWith("\n"));

  const quiet = render(
    assess([{ entry: ENTRY_ROOT, read: [], failures: [], problems: [] }], {}),
  );
  assert.equal(
    quiet,
    "**No failure outside the baseline.**\n\n**Read:**\n\n- `/`: nothing\n- `aqua:` dependencies: none\n",
  );

  const ticked = render(
    assess(
      [
        {
          entry: ENTRY_ROOT,
          read: [],
          failures: [
            {
              dependency: "@scope/a`b",
              type: "unknown_error",
              detail: "x `y` @team",
              run: FULL_ROOT,
            },
            {
              dependency: UNNAMED,
              type: "trust_downgrade",
              detail: "",
              run: FULL_ROOT,
            },
          ],
          problems: [],
        },
      ],
      {},
    ),
  );
  assert.ok(ticked.includes("`@scope/a'b` — `unknown_error` `x 'y' @team`"));
  assert.ok(
    ticked.includes(
      "- `/` · `(unnamed)` — `trust_downgrade` · [run 47132808683]",
    ),
  );
});

/** A `fetch` that answers the API paths it is given, and records each call. */
function api(routes) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const { pathname, searchParams } = new URL(url);
    const key = pathname.endsWith("/actions/runs")
      ? `${pathname}?page=${searchParams.get("page")}`
      : pathname;
    if (!(key in routes)) return { ok: false, status: 404 };
    const answer = routes[key];
    return {
      ok: true,
      status: 200,
      json: async () => answer,
      text: async () => answer,
    };
  };
  return { calls, fetchImpl };
}

const apiRun = (id, title, createdAt, path = DEPENDABOT_PATH) => ({
  id,
  display_title: title,
  created_at: createdAt,
  conclusion: "failure",
  html_url: `https://github.com/o/r/actions/runs/${String(id)}`,
  path,
});

test("the program lists the runs page by page, reads their logs and writes the reading", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dependabot-failures-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const filler = Array.from({ length: 99 }, (_, i) =>
    apiRun(
      100 + i,
      `github_actions in /. - Update #${String(i)}`,
      "2026-12-02T00:00:00Z",
    ),
  );
  const { calls, fetchImpl } = api({
    "/repos/o/r/actions/runs?page=1": {
      workflow_runs: [
        apiRun(
          46351248145,
          "npm_and_yarn in /. - Update #1",
          "2026-12-15T03:14:07Z",
        ),
        ...filler,
      ],
    },
    "/repos/o/r/actions/runs?page=2": {
      workflow_runs: [
        apiRun(
          7,
          "npm_and_yarn in /cross-router-bench - Update #2",
          "2026-12-15T03:14:07Z",
          ".github/workflows/x.yml",
        ),
        apiRun(
          8,
          "npm_and_yarn in /examples - Update #3",
          "2026-12-15T03:14:07Z",
        ),
      ],
    },
    "/repos/o/r/actions/runs/46351248145/jobs": { jobs: [{ id: 11 }] },
    "/repos/o/r/actions/jobs/11/logs": LOG_46351248145,
    "/repos/o/r/actions/runs/8/jobs": { jobs: [{ id: 12 }] },
    "/repos/o/r/actions/jobs/12/logs": [
      definition({ command: "version", directory: "/examples" }),
      handled("@real-router/react"),
      handled("vite"),
      encountered(2),
    ].join("\n"),
    "/repos/p/tool/releases/latest": release("v1.1.0", "2026-12-01T00:00:00Z"),
    "/repos/p/same/releases/latest": release("v2.0.0", "2026-12-01T00:00:00Z"),
  });
  const json = join(dir, "reading.json");
  let printed = "";
  const code = await main(["--json", json, "--repo", "o/r"], {
    env: { GITHUB_TOKEN: "t" },
    fetchImpl,
    root: repository({
      "package.json": {
        devDependencies: {
          tool: "aqua:p/tool@1.0.0",
          same: "aqua:p/same@2.0.0",
        },
      },
    }),
    now: Date.parse("2026-12-17T08:53:00Z"),
    out: (text) => {
      printed += text;
    },
  });
  assert.equal(code, 0);

  const listed = calls.filter((c) => c.url.includes("/actions/runs?"));
  assert.equal(listed.length, 2);
  const query = new URL(listed[0].url).searchParams;
  assert.deepEqual(
    [
      query.get("event"),
      query.get("status"),
      query.get("created"),
      query.get("per_page"),
    ],
    ["dynamic", "completed", ">=2026-11-07", "100"],
  );
  assert.equal(listed[0].init.headers.authorization, "Bearer t");

  const reading = JSON.parse(readFileSync(json, "utf8"));
  assert.equal(reading.markdown, printed);
  assert.equal(reading.clean, false);
  // The baseline holds @real-router/react of the examples and nothing else
  // here; the bench's run is another workflow's, so the bench has no full run.
  assert.deepEqual(reading.keys, [
    "/ @size-limit/preset-small-lib: dependency_file_not_resolvable",
    "/ @testing-library/jest-dom: dependency_file_not_resolvable",
    "/ @vitest/coverage-v8: dependency_file_not_resolvable",
    "/ @vitest/ui: dependency_file_not_resolvable",
    "/ size-limit: dependency_file_not_resolvable",
    "/ solid-js: dependency_file_not_resolvable",
    "/ vitest: dependency_file_not_resolvable",
    "/examples vite: dependency_file_not_resolvable",
    "/ tool: aqua 1.0.0 behind 1.1.0",
    "/cross-router-bench no full run",
  ]);
  assert.equal(
    calls.find((c) => c.url.endsWith("/releases/latest")).init.headers
      .authorization,
    "Bearer t",
  );
});

test("the repository comes from GITHUB_REPOSITORY, and a run without a job is unread", async () => {
  const { calls, fetchImpl } = api({
    "/repos/e/f/actions/runs?page=1": {
      workflow_runs: [
        apiRun(
          5,
          "npm_and_yarn in /examples - Update #1",
          "2026-12-15T03:14:07Z",
        ),
      ],
    },
    "/repos/e/f/actions/runs/5/jobs": { jobs: [] },
  });
  let printed = "";
  assert.equal(
    await main([], {
      env: { GITHUB_REPOSITORY: "e/f" },
      fetchImpl,
      root: repository({ "package.json": { devDependencies: { a: "1.0.0" } } }),
      now: Date.parse("2026-12-17T08:53:00Z"),
      out: (text) => {
        printed += text;
      },
    }),
    0,
  );
  assert.ok(
    calls.every((c) => c.url.startsWith("https://api.github.com/repos/e/f/")),
  );
  assert.equal(calls[0].init.headers.authorization, undefined);
  assert.ok(
    printed.includes(
      "- `/examples`: the log could not be read: the run has no job · [run 5]",
    ),
  );
});

// ── aqua: dependencies ───────────────────────────────────────────────────────

const scratch = mkdtempSync(join(tmpdir(), "dependabot-failures-aqua-"));
test.after(() => rmSync(scratch, { recursive: true, force: true }));
let repositories = 0;

/** A git repository of its own whose index holds `files`, each a manifest. */
function repository(files) {
  const dir = join(scratch, String(repositories++));
  for (const [path, manifest] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), JSON.stringify(manifest));
  }
  const git = (...args) =>
    execFileSync("git", args, { cwd: dir, env: withoutGitEnv(process.env) });
  git("init", "-q");
  git("add", "-A");
  return dir;
}

/** The answer of `releases/latest`. */
const release = (tag, published) => ({
  tag_name: tag,
  published_at: published,
  html_url: `https://github.com/p/x/releases/tag/${tag}`,
});

test("an aqua: specifier names a repository and a version, in one form", () => {
  assert.deepEqual(parseAqua("aqua:rhysd/actionlint@1.7.12"), {
    owner: "rhysd",
    repo: "actionlint",
    version: "1.7.12",
  });
  assert.deepEqual(parseAqua("aqua:vale-cli/vale@3.20.0-rc.1"), {
    owner: "vale-cli",
    repo: "vale",
    version: "3.20.0-rc.1",
  });
  for (const specifier of [
    "aqua:rhysd/actionlint",
    "aqua:rhysd/actionlint@",
    "aqua:actionlint@1.7.12",
    "aqua:a/b/c@1.0.0",
    "aqua:rhysd/actionlint@1.7.12 ",
    "npm:rhysd/actionlint@1.7.12",
    "x-aqua:rhysd/actionlint@1.7.12",
  ]) {
    assert.equal(parseAqua(specifier), undefined, specifier);
  }
});

test("the aqua: dependencies are read from every package.json git tracks", () => {
  const dir = repository({
    "package.json": {
      dependencies: { a: "aqua:o/a@1.0.0", plain: "1.0.0" },
      devDependencies: { b: "aqua:o/b@2.0.0" },
      peerDependencies: { c: "aqua:o/c@3.0.0" },
    },
    "packages/x/package.json": {
      optionalDependencies: { d: "aqua:o/d@4.0.0" },
    },
    "packages/x/not-package.json": { devDependencies: { e: "aqua:o/e@5" } },
  });
  writeFileSync(
    join(dir, "untracked.json"),
    JSON.stringify({ devDependencies: { f: "aqua:o/f@6.0.0" } }),
  );

  assert.deepEqual(aquaDependencies(dir), [
    { directory: "/", name: "a", specifier: "aqua:o/a@1.0.0" },
    { directory: "/", name: "b", specifier: "aqua:o/b@2.0.0" },
    { directory: "/packages/x", name: "d", specifier: "aqua:o/d@4.0.0" },
  ]);

  // The tree's own: the two tools `lint:shell` runs are among them.
  const names = aquaDependencies(ROOT).map(
    ({ directory, name }) => `${directory} ${name}`,
  );
  for (const name of [
    "/toolchain/repo shellcheck",
    "/toolchain/repo actionlint",
  ]) {
    assert.ok(names.includes(name), name);
  }
});

test("a pin is behind once its latest release differs and is older than the cooldown", async () => {
  const at = Date.parse("2026-12-21T08:53:00Z");
  const old = new Date(at - COOLDOWN).toISOString();
  const young = new Date(at - COOLDOWN + 60_000).toISOString();
  const answers = {
    "o/due": release("v1.1.0", old),
    "o/young": release("v1.1.0", young),
    "o/same": release("v1.0.0", old),
    "o/bare": release("1.1.0", old),
    "o/undated": { tag_name: "v1.1.0", html_url: "u" },
  };
  const latestOf = async (owner, repo) => {
    const answer = answers[`${owner}/${repo}`];
    if (answer === undefined) throw new Error("HTTP 404");
    return answer;
  };
  const pin = (name, specifier) => ({ directory: "/", name, specifier });
  const pins = await readPins(
    [
      pin("due", "aqua:o/due@1.0.0"),
      pin("young", "aqua:o/young@1.0.0"),
      pin("same", "aqua:o/same@1.0.0"),
      pin("bare", "aqua:o/bare@1.0.0"),
      pin("undated", "aqua:o/undated@1.0.0"),
      pin("gone", "aqua:o/gone@1.0.0"),
      pin("odd", "aqua:gone@1.0.0"),
    ],
    latestOf,
    at,
  );

  assert.deepEqual(
    pins.behind.map((p) => [p.name, p.version, p.latest]),
    [
      ["due", "1.0.0", "1.1.0"],
      ["bare", "1.0.0", "1.1.0"],
    ],
  );
  assert.equal(pins.behind[0].published, Date.parse(old));
  assert.deepEqual(
    pins.problems.map((p) => p.key),
    ["unread aqua undated", "unread aqua gone", "unread aqua odd"],
  );
  assert.match(pins.problems[0].text, /names no date/u);
  assert.match(pins.problems[1].text, /could not be read: HTTP 404/u);
  assert.match(
    pins.problems[2].text,
    /is not `aqua:<owner>\/<repo>@<version>`/u,
  );
  assert.equal(pins.read.length, 7);

  const assessment = assess(
    [{ entry: ENTRY_ROOT, read: [], failures: [], problems: [] }],
    {},
    pins,
  );
  assert.equal(assessment.clean, false);
  assert.deepEqual(keysOf(assessment), [
    "/ bare: aqua 1.0.0 behind 1.1.0",
    "/ due: aqua 1.0.0 behind 1.1.0",
    "/ unread aqua undated",
    "/ unread aqua gone",
    "/ unread aqua odd",
  ]);
  const text = render(assessment);
  assert.ok(text.includes("**Behind their latest release.**"));
  assert.ok(
    text.includes(
      `- \`/\` · \`due\` \`1.0.0\` — \`1.1.0\` of ${old.slice(0, 10)} · [release](https://github.com/p/x/releases/tag/v1.1.0)`,
    ),
  );
  assert.ok(text.includes("- `aqua:` dependencies: `due` `1.0.0`, "));

  // A pin behind its release alone keeps the reading open.
  assert.equal(
    assess(
      [{ entry: ENTRY_ROOT, read: [], failures: [], problems: [] }],
      {},
      { ...pins, problems: [] },
    ).clean,
    false,
  );

  // A pin at its latest release, or behind a young one, keeps the reading clean.
  const quiet = await readPins(
    [pin("same", "aqua:o/same@1.0.0"), pin("young", "aqua:o/young@1.0.0")],
    latestOf,
    at,
  );
  assert.equal(
    assess(
      [{ entry: ENTRY_ROOT, read: [], failures: [], problems: [] }],
      {},
      quiet,
    ).clean,
    true,
  );
});

test("COOLDOWN is the cooldown of the root's entry in dependabot.yml", () => {
  const config = readClosedYaml(
    readFileSync(join(ROOT, ".github", "dependabot.yml"), "utf8"),
  ).toJS();
  const root = config.updates.find(
    (update) =>
      update["package-ecosystem"] === "npm" && update.directory === "/",
  );
  assert.equal(COOLDOWN, root.cooldown["default-days"] * 86_400_000);
});

test("a GitHub remote names its repository, over SSH or HTTPS", () => {
  for (const url of [
    "git@github.com:owner/real-router.git\n",
    "https://github.com/owner/real-router.git",
    "https://github.com/owner/real-router",
    "ssh://git@github.com/owner/real-router.git",
  ]) {
    assert.equal(repositoryOfRemote(url), "owner/real-router", url);
  }
  assert.throws(
    () => repositoryOfRemote("https://gitlab.com/o/r.git"),
    /not a GitHub remote/u,
  );
  assert.throws(
    () => repositoryOfRemote("https://github.com/o"),
    /not a GitHub remote/u,
  );
});

test("the program refuses an unknown argument, and an API error stops it", async () => {
  const stderr = process.stderr.write;
  let usage = "";
  process.stderr.write = (text) => {
    usage += text;
    return true;
  };
  try {
    assert.equal(await main(["--yaml"], { out: () => {} }), 2);
    assert.equal(await main(["--json"], { out: () => {} }), 2);
  } finally {
    process.stderr.write = stderr;
  }
  assert.match(usage, /^usage: dependabot-failures\.mjs/u);

  const { fetchImpl } = api({});
  await assert.rejects(
    main(["--repo", "o/r"], { env: {}, fetchImpl, out: () => {} }),
    /actions\/runs\?.*: HTTP 404/u,
  );
});

test("ENTRIES are the npm entries of dependabot.yml, with their intervals", () => {
  const config = readClosedYaml(
    readFileSync(join(ROOT, ".github", "dependabot.yml"), "utf8"),
  ).toJS();
  const npm = config.updates
    .filter((update) => update["package-ecosystem"] === "npm")
    .map((update) => ({
      directory: update.directory,
      interval: update.schedule.interval,
    }));
  assert.deepEqual(
    npm,
    ENTRIES,
    "ENTRIES of scripts/dependabot-failures.mjs differ from the npm entries of .github/dependabot.yml; the baseline keeps a list for each directory",
  );
  for (const entry of ENTRIES)
    assert.ok(entry.interval in MAX_AGE, entry.interval);
});

test("the baseline names the directories of ENTRIES, and each entry has its reason", () => {
  const baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
  assert.deepEqual(
    Object.keys(baseline),
    ENTRIES.map((entry) => entry.directory),
  );
  for (const [directory, entries] of Object.entries(baseline)) {
    for (const entry of entries) {
      assert.deepEqual(
        Object.keys(entry),
        ["dependency", "type", "reason"],
        directory,
      );
      assert.match(entry.type, /^[a-z_]+$/u, directory);
      assert.ok(
        entry.dependency.length > 0 && entry.reason.length > 0,
        directory,
      );
    }
  }
});

const WORKFLOW = readClosedYaml(
  readFileSync(
    join(ROOT, ".github", "workflows", "dependabot-failures.yml"),
    "utf8",
  ),
).toJS();

test("the workflow runs after Dependabot's weekly runs, on their weekday", () => {
  const config = readClosedYaml(
    readFileSync(join(ROOT, ".github", "dependabot.yml"), "utf8"),
  ).toJS();
  const weekly = config.updates.filter(
    (update) =>
      update["package-ecosystem"] === "npm" &&
      update.schedule.interval === "weekly",
  );
  const DAYS = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ];
  const [cron] = WORKFLOW.on.schedule.map((entry) => entry.cron);
  const [minute, hour, dom, month, dow] = cron.split(" ");
  assert.deepEqual([dom, month], ["*", "*"]);
  for (const update of weekly) {
    assert.equal(DAYS[Number(dow)], update.schedule.day);
    const [h, m] = update.schedule.time.split(":").map(Number);
    // Dependabot's runs of an entry take up to a quarter of an hour after its
    // time, and the refresh jobs as long again; two hours is the margin.
    assert.ok(Number(hour) * 60 + Number(minute) >= h * 60 + m + 120, cron);
  }
});

// A run from master keeps the issue, the schedule's or a manual one; a manual
// run from another branch, whose baseline can differ, does not. `&&` binds
// tighter than `||` in an expression, so the parentheses keep a cancelled run
// from master out.
test("only a run from master keeps the issue, and a cancelled one does not", () => {
  const steps = WORKFLOW.jobs.read.steps;
  const keeper = steps.find((step) =>
    String(step.uses).startsWith("actions/github-script@"),
  );
  assert.equal(
    keeper.if,
    "${{ !cancelled() && (github.event_name == 'schedule' || github.ref == 'refs/heads/master') }}",
  );
  assert.equal(WORKFLOW.jobs.read.permissions.actions, "read");
  // A manual run queues behind a scheduled one rather than cancel it.
  assert.equal(WORKFLOW.concurrency["cancel-in-progress"], false);
  assert.equal(WORKFLOW.jobs.read.permissions.issues, "write");
  assert.ok("workflow_dispatch" in WORKFLOW.on);
});

const AsyncFunction = (async () => {}).constructor;

/** Runs the issue step against a stub of the API; returns the writes it made. */
async function writesOf({ reading, issues = [] }) {
  const dir = mkdtempSync(join(tmpdir(), "dependabot-failures-script-"));
  try {
    if (reading !== undefined) {
      writeFileSync(join(dir, "reading.json"), JSON.stringify(reading));
    }
    const calls = [];
    const call = (name, data) => async (args) => {
      calls.push({ name, args });
      return { data };
    };
    const github = {
      rest: {
        issues: {
          listForRepo: call("listForRepo", issues),
          createComment: call("createComment"),
          create: call("create"),
          update: call("update"),
        },
      },
    };
    const context = {
      repo: { owner: "o", repo: "r" },
      serverUrl: "https://github.com",
      runId: 42,
    };
    const script = WORKFLOW.jobs.read.steps.find((step) =>
      String(step.uses).startsWith("actions/github-script@"),
    ).with.script;
    await new AsyncFunction("require", "github", "context", "process", script)(
      createRequire(import.meta.url),
      github,
      context,
      { env: { RUNNER_TEMP: dir } },
    );
    return calls;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const FINDING = {
  clean: false,
  markdown: "- `/` · `solid-js` — `dependency_file_not_resolvable`\n",
  keys: ["/ solid-js: dependency_file_not_resolvable"],
};

test("the tracker opens one issue, rewrites it, comments a new line, and closes it once clean", async () => {
  const quiet = await writesOf({
    reading: { clean: true, markdown: "", keys: [] },
  });
  assert.deepEqual(
    quiet.map((c) => c.name),
    ["listForRepo"],
  );
  assert.deepEqual(quiet[0].args, {
    owner: "o",
    repo: "r",
    state: "open",
    labels: "dependencies",
    per_page: 100,
  });

  const writes = async (input) =>
    (await writesOf(input)).filter((c) => c.name !== "listForRepo");
  const marker = "<!-- dependabot-failures-tracker -->";

  const [created] = await writes({
    reading: FINDING,
    issues: [
      { number: 3, body: `${marker}\nold`, pull_request: {} },
      { number: 4, body: "another tracker" },
    ],
  });
  assert.equal(created.name, "create");
  assert.deepEqual(created.args.labels, ["dependencies", "area: ci/cd"]);
  assert.ok(created.args.body.startsWith(`${marker}\n- \`/\` · \`solid-js\``));
  assert.ok(
    created.args.body.includes("https://github.com/o/r/actions/runs/42"),
  );
  assert.ok(
    created.args.body.endsWith(
      "<!-- keys\n/ solid-js: dependency_file_not_resolvable\n-->",
    ),
  );

  const ours = (keys) => ({
    number: 9,
    body: `${marker}\nold\n<!-- keys\n${keys.join("\n")}\n-->`,
  });
  const same = await writes({ reading: FINDING, issues: [ours(FINDING.keys)] });
  assert.deepEqual(
    same.map((c) => [c.name, c.args.issue_number, c.args.state]),
    [["update", 9, undefined]],
  );
  assert.ok(same[0].args.body.includes("solid-js"));

  const grown = await writes({
    reading: {
      ...FINDING,
      keys: [...FINDING.keys, "/examples unread group patches"],
    },
    issues: [
      {
        ...ours(FINDING.keys),
        body: ours(FINDING.keys).body.replaceAll("\n", "\r\n"),
      },
    ],
  });
  assert.deepEqual(
    grown.map((c) => c.name),
    ["update", "createComment"],
  );
  assert.equal(
    grown[1].args.body,
    "Not in the last reading:\n\n- `/examples unread group patches`\n\nhttps://github.com/o/r/actions/runs/42",
  );

  const closing = await writes({
    reading: { clean: true, markdown: "", keys: [] },
    issues: [ours(FINDING.keys)],
  });
  assert.deepEqual(
    closing.map((c) => [c.name, c.args.issue_number, c.args.state]),
    [
      ["createComment", 9, undefined],
      ["update", 9, "closed"],
    ],
  );
  assert.equal(closing[1].args.state_reason, "completed");
});

test("a reader that wrote no reading is a finding of the tracker", async () => {
  const calls = await writesOf({ reading: undefined });
  const [created] = calls.filter((c) => c.name !== "listForRepo");
  assert.equal(created.name, "create");
  assert.ok(
    created.args.body.includes("The reader failed before it wrote a reading"),
  );
  assert.ok(created.args.body.endsWith("<!-- keys\n(the reader failed)\n-->"));
});
