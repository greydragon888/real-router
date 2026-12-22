// sonar-producer.test.mjs — every pull request gets one verdict under the
// required `SonarCloud` context, from one producer, and it is the right one.
//
// Run:  node --test scripts/tests/sonar-producer.test.mjs
//       (run by `scripts/scripts-tests.mjs`, in Repo Lints and in pre-push)
//
// Two workflows post the context: the `sonar` job of `ci.yml` for a pull
// request from this repository, and `sonar-trusted.yml` for a fork's, whose run
// gets no secrets. Both post, and the ruleset reads whichever came last;
// neither posts, and the pull request waits for good. A wrong verdict is as
// silent: a green status with no analysis behind it merges.
//
// So the jobs run here as written. A pull request is a set of results of the
// jobs of `ci.yml`; `verdicts` evaluates each producer's `if:`, runs its steps
// under bash with `gh` replaced by a stub that records what is posted, and
// gives an action the outcome the case names. The expression reader is closed:
// a form or a name it does not know throws. A step that prepares the scan is
// not run (`SCAN_PREPARATION`); `sonar-trusted-boundary.test.mjs` holds those
// of the fork path.
//
// ⚠ GitHub's side is a model: the implicit `success()` of an `if:`, the status
// functions, the empty string for an output nobody wrote.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { readClosedYaml } from "../closed-yaml.mjs";

const WORKFLOWS = join(
  dirname(dirname(dirname(fileURLToPath(import.meta.url)))),
  ".github",
  "workflows",
);
const load = (name) =>
  readClosedYaml(readFileSync(join(WORKFLOWS, name), "utf8")).toJS();

const CI = load("ci.yml");
const TRUSTED = load("sonar-trusted.yml");

/** The context the ruleset requires. */
const CONTEXT = "SonarCloud";

const REPOSITORY = "greydragon888/real-router";
const HEAD = "0123456789abcdef0123456789abcdef01234567";

/** The steps that prepare the scan: no verdict comes from them, so they are not run. */
const SCAN_PREPARATION = new Set([
  "Clear the trusted checkout path",
  "Install trusted scanner config over the PR's",
  "Get version from core package",
  "Compute Sonar scope",
  "Refuse scanner arguments the PR could have shaped",
]);

/** The keys a step that runs here may carry: any other changes how it runs. */
const STEP_KEYS = new Set(["name", "id", "if", "env", "run"]);

const scratch = mkdtempSync(join(tmpdir(), "sonar-producer-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

// --------------------------------------------------------------------------
// GitHub's expressions, as far as these jobs use them.
// --------------------------------------------------------------------------

const TOKEN =
  /\s*('(?:[^']|'')*'|[A-Za-z_][\w.-]*(?:\(\))?|==|!=|&&|\|\||[!()])/y;

/** The value at a dotted path; a name the context does not hold throws. */
function lookup(path, context) {
  let value = context;
  for (const key of path.split(".")) {
    assert.ok(
      value !== null && typeof value === "object" && Object.hasOwn(value, key),
      `the harness does not know ${path}`,
    );
    value = value[key];
  }
  assert.equal(typeof value, "string", `${path} is not a string`);
  return value;
}

/** The value of one expression, by GitHub's precedence: `!`, `==`, `&&`, `||`. */
function evaluate(expression, { context, status }) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  for (const text = expression.trimEnd(); TOKEN.lastIndex < text.length;) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(text);
    assert.ok(match, `the harness does not read: ${text.slice(at)}`);
    tokens.push(match[1]);
  }

  const take = (token) => tokens[0] === token && tokens.shift() !== undefined;
  const primary = () => {
    if (take("!")) return !primary();
    if (take("(")) {
      const value = or();
      assert.ok(take(")"), `an unclosed ( in ${expression}`);
      return value;
    }
    const token = tokens.shift();
    if (token?.startsWith("'")) return token.slice(1, -1).replaceAll("''", "'");
    if (token?.endsWith("()")) {
      const name = token.slice(0, -2);
      assert.ok(Object.hasOwn(status, name), `the harness has no ${token}`);
      return status[name];
    }
    assert.match(token ?? "", /^\w/, `no operand in ${expression}`);
    return lookup(token, context);
  };
  const equality = () => {
    const left = primary();
    const operator = ["==", "!="].find((token) => take(token));
    if (operator === undefined) return left;
    const right = primary();
    assert.ok(
      typeof left === "string" && typeof right === "string",
      `strings alone are compared: ${expression}`,
    );
    const same = left.toLowerCase() === right.toLowerCase();
    return operator === "==" ? same : !same;
  };
  const and = () => {
    let value = equality();
    while (take("&&")) {
      const right = equality();
      value = value && right;
    }
    return value;
  };
  const or = () => {
    let value = and();
    while (take("||")) {
      const right = and();
      value = value || right;
    }
    return value;
  };

  const value = or();
  assert.deepEqual(tokens, [], `left unread in ${expression}`);
  return value;
}

const interpolate = (text, scope) =>
  String(text).replaceAll(/\$\{\{([\s\S]*?)\}\}/g, (_, expression) =>
    String(evaluate(expression, scope)),
  );

/** Whether a job or a step runs: without a status function, only after success. */
function runs(condition, scope) {
  if (condition === undefined) return scope.status.success;
  const text = String(condition).trim();
  const wrapped = /^\$\{\{([\s\S]*)\}\}$/.exec(text);
  const expression = wrapped ? wrapped[1] : text;
  const value = Boolean(evaluate(expression, scope));
  return /\b(?:always|success|failure|cancelled)\(\)/.test(expression)
    ? value
    : scope.status.success && value;
}

/** The status functions over the results so far. */
const statusOf = (results) => ({
  always: true,
  cancelled: results.includes("cancelled"),
  failure: results.includes("failure"),
  success: !results.some((result) => result !== "success"),
});

// --------------------------------------------------------------------------
// A job, run.
// --------------------------------------------------------------------------

const BIN = join(scratch, "bin");
mkdirSync(BIN);
writeFileSync(
  join(BIN, "gh"),
  `#!/bin/sh
[ -n "$GH_TOKEN" ] && [ "$1" = api ] || exit 1
case "$2" in
  repos/${REPOSITORY}/statuses/*)
    [ "$MAY_POST" = 1 ] || exit 1
    printf '%s\\n' "$@" --- >>"$POSTED" ;;
  repos/${REPOSITORY}/actions/runs/1/artifacts)
    [ "$ARTIFACTS" != outage ] || exit 1
    printf '%s' "$ARTIFACTS" ;;
  *) exit 1 ;;
esac
`,
);
chmodSync(join(BIN, "gh"), 0o755);

const PATH = [BIN, process.env.PATH].join(delimiter);
let directories = 0;

/** The posts a run recorded, in order: the commit, and each field by name. */
const readPosts = (file) =>
  readFileSync(file, "utf8")
    .split("---\n")
    .filter(Boolean)
    .map((post) => {
      const [, address, ...fields] = post.trimEnd().split("\n");
      return {
        sha: address.split("/").at(-1),
        ...Object.fromEntries(
          fields
            .filter((field) => field !== "-f")
            .map((field) => field.split(/=(.*)/s).slice(0, 2)),
        ),
      };
    });

/**
 * Runs one job as GitHub would, and gives its result, outputs and posts.
 *
 * @param {object} workflow
 * @param {string} id
 * @param {{ github: object, needs: Record<string, object>, fate: Record<string, string>, artifacts: string[], outage: boolean }} world
 *   `fate` names the steps that end otherwise than in success, and how; under
 *   `outage` the API lists no artifacts and fails
 */
function runJob(workflow, id, { github, needs, fate, artifacts, outage }) {
  const job = workflow.jobs[id];
  const cwd = join(scratch, String(directories++));
  const posted = join(cwd, "posted");
  mkdirSync(cwd);
  writeFileSync(posted, "");

  const steps = Object.fromEntries(
    job.steps
      .filter((step) => step.id !== undefined)
      .map((step) => {
        const read = JSON.stringify(job).matchAll(
          new RegExp(`steps\\.${step.id}\\.outputs\\.(\\w+)`, "g"),
        );
        return [
          step.id,
          {
            outcome: "",
            outputs: Object.fromEntries(
              [...read].map(([, name]) => [name, ""]),
            ),
          },
        ];
      }),
  );
  const outcomes = [];
  const scope = () => ({
    context: {
      github,
      needs,
      steps,
      job: { status: outcomes.find((o) => o !== "success") ?? "success" },
      secrets: { GITHUB_TOKEN: "token", SONAR_TOKEN: "token" },
    },
    status: statusOf(outcomes),
  });

  const before = {
    context: { github, needs },
    status: statusOf(Object.values(needs).map(({ result }) => result)),
  };
  if (!runs(job.if, before)) {
    return { result: "skipped", outputs: {}, posts: [] };
  }

  /** What the step ends in; a script is run, an action is given its fate. */
  const execute = (step) => {
    if (Object.hasOwn(fate, step.name)) return fate[step.name];
    if (step.uses?.startsWith("actions/download-artifact@")) {
      const { name } = step.with;
      if (name === undefined) return "success";
      if (!artifacts.includes(name)) return "failure";
      assert.equal(name, "pr-meta", "an artifact the harness does not hold");
      mkdirSync(join(cwd, step.with.path));
      writeFileSync(join(cwd, step.with.path, "pr-number.txt"), "42\n");
      writeFileSync(join(cwd, step.with.path, "head-sha.txt"), `${HEAD}\n`);
      return "success";
    }
    if (step.uses !== undefined || SCAN_PREPARATION.has(step.name)) {
      return "success";
    }

    for (const key of Object.keys(step)) {
      assert.ok(STEP_KEYS.has(key), `${step.name}: a key not read, ${key}`);
    }
    const script = join(cwd, "step.sh");
    const output = join(cwd, "output");
    writeFileSync(script, interpolate(step.run, scope()));
    writeFileSync(output, "");
    const env = Object.entries({ ...workflow.env, ...job.env, ...step.env })
      .filter(([name]) => !name.startsWith("TURBO_"))
      .map(([name, value]) => [name, interpolate(value, scope())]);
    // The runner's shell for a `run:` without `shell:`.
    const { status } = spawnSync("bash", ["-e", script], {
      cwd,
      env: {
        PATH,
        GITHUB_OUTPUT: output,
        GITHUB_REPOSITORY: REPOSITORY,
        GITHUB_SERVER_URL: "https://github.com",
        GITHUB_RUN_ID: "1",
        MAY_POST: job.permissions?.statuses === "write" ? "1" : "",
        POSTED: posted,
        ARTIFACTS: outage ? "outage" : `${artifacts.join("\n")}\n`,
        ...Object.fromEntries(env),
      },
      stdio: "ignore",
    });
    if (step.id !== undefined) {
      for (const line of readFileSync(output, "utf8").split("\n")) {
        const [name, value] = line.split(/=(.*)/s);
        if (name !== "") steps[step.id].outputs[name] = value;
      }
    }
    return status === 0 ? "success" : "failure";
  };

  for (const step of job.steps) {
    const outcome = runs(step.if, scope()) ? execute(step) : "skipped";
    if (step.id !== undefined) steps[step.id].outcome = outcome;
    if (outcome !== "skipped") outcomes.push(outcome);
  }

  return {
    result: outcomes.find((o) => o !== "success") ?? "success",
    outputs: Object.fromEntries(
      Object.entries(job.outputs ?? {}).map(([name, value]) => [
        name,
        interpolate(value, scope()),
      ]),
    ),
    posts: readPosts(posted),
  };
}

// --------------------------------------------------------------------------
// A pull request, and the verdicts it gets.
// --------------------------------------------------------------------------

/**
 * `needs` for a job: what it lists, each with its result and the outputs its
 * workflow declares. An output the case does not name is empty, as GitHub
 * publishes one nobody wrote.
 */
const needsOf = (workflow, id, results, outputs) =>
  Object.fromEntries(
    [workflow.jobs[id].needs ?? []].flat().map((job) => [
      job,
      {
        result: results[job] ?? "skipped",
        outputs: Object.fromEntries(
          Object.keys(workflow.jobs[job].outputs ?? {}).map((name) => [
            name,
            outputs[job]?.[name] ?? "",
          ]),
        ),
      },
    ]),
  );

const PASSED = {
  sharded: {
    results: {
      check: "success",
      "base-bundle": "success",
      "base-test": "success",
      "base-coverage": "success",
      "pipeline-sharded": "success",
    },
    outputs: {
      check: { should_run: "true", no_source: "false", mode: "sharded" },
    },
    artifacts: ["pr-meta", "coverage-reports-base", "dist-base"],
  },
  leaf: {
    results: { check: "success", "pipeline-leaf": "success" },
    outputs: {
      check: { should_run: "true", no_source: "false", mode: "leaf" },
      "pipeline-leaf": { built: "true" },
    },
    artifacts: ["pr-meta", "coverage-reports-leaf"],
  },
};

/** A pull request over a run of `ci.yml`, with the parts a case changes. */
const pullRequest = ({
  over = "sharded",
  fork = false,
  author = "someone",
  event = "pull_request",
  conclusion = "success",
  results = {},
  check = {},
  leaf = {},
  artifacts = PASSED[over].artifacts,
  fate = {},
  outage = false,
}) => ({
  headRepository: fork ? "someone/real-router" : REPOSITORY,
  author,
  event,
  conclusion,
  results: { ...PASSED[over].results, ...results },
  outputs: {
    check: { ...PASSED[over].outputs.check, ...check },
    "pipeline-leaf": { ...PASSED[over].outputs["pipeline-leaf"], ...leaf },
  },
  artifacts,
  fate,
  outage,
});

/**
 * What a pull request is told: each post, in order, under the workflow that
 * made it. `ci.yml` runs on it when its event is `pull_request`, and the
 * trusted workflow when that run completes.
 */
function verdicts(pr) {
  const github = {
    repository: REPOSITORY,
    server_url: "https://github.com",
    run_id: "1",
  };
  const posts = [];
  const { fate, artifacts, outage } = pr;

  if (pr.event === "pull_request") {
    const event = {
      pull_request: {
        user: { login: pr.author },
        head: { sha: HEAD, repo: { full_name: pr.headRepository } },
      },
    };
    const needs = needsOf(CI, "sonar", pr.results, pr.outputs);
    const world = {
      github: { ...github, event },
      needs,
      fate,
      artifacts,
      outage,
    };
    posts.push(
      ...runJob(CI, "sonar", world).posts.map((post) => ({
        from: "ci",
        ...post,
      })),
    );
  }

  const event = {
    repository: { default_branch: "master" },
    workflow_run: {
      id: "1",
      event: pr.event,
      conclusion: pr.conclusion,
      head_sha: HEAD,
      head_branch: "a-branch",
      head_repository: { full_name: pr.headRepository },
    },
  };
  const results = {};
  const outputs = {};
  for (const id of Object.keys(TRUSTED.jobs)) {
    const needs = needsOf(TRUSTED, id, results, outputs);
    const world = {
      github: { ...github, event },
      needs,
      fate,
      artifacts,
      outage,
    };
    const job = runJob(TRUSTED, id, world);
    results[id] = job.result;
    outputs[id] = job.outputs;
    posts.push(...job.posts.map((post) => ({ from: "trusted", ...post })));
  }

  return posts;
}

/** The verdict a pull request ends with, after what holds of any post of it. */
function verdict(pr) {
  const posts = verdicts(pr);

  for (const post of posts) {
    assert.equal(post.context, CONTEXT);
    assert.equal(post.sha, HEAD, "a status goes to the head commit");
    assert.equal(
      post.target_url,
      `https://github.com/${REPOSITORY}/actions/runs/1`,
    );
    // GitHub refuses a longer description, and the post with it.
    assert.ok(post.description.length <= 140, post.description);
  }
  assert.ok(
    new Set(posts.map(({ from }) => from)).size <= 1,
    `two producers: ${JSON.stringify(posts)}`,
  );
  const final = posts.filter(({ state }) => state !== "pending");
  assert.equal(final.length, 1, `verdicts posted: ${JSON.stringify(posts)}`);
  assert.equal(posts.at(-1), final[0], "`pending` is not the last word");

  const [{ from, state, description }] = final;
  return `${from}: ${state}: ${description}`;
}

const FROM_HERE = {
  "every shard passed": [{}, "success: Quality gate passed"],
  "no shard beside the core layer": [
    { results: { "pipeline-sharded": "skipped" } },
    "success: Quality gate passed",
  ],
  "a leaf": [{ over: "leaf" }, "success: Quality gate passed"],
  "a red quality gate": [
    { fate: { "SonarCloud Scan": "failure" } },
    "failure: Quality gate failed or the scan could not run (failure)",
  ],
  "a checkout that died": [
    { fate: { Checkout: "failure" } },
    "failure: Quality gate failed or the scan could not run (skipped)",
  ],
  "a decision that died": [
    { fate: { "Decide whether there is anything to analyse": "failure" } },
    "failure: Could not decide whether to analyse",
  ],
  Dependabot: [
    { author: "dependabot[bot]" },
    "success: Not analysed: dependabot",
  ],
  "no source": [
    { check: { no_source: "true" } },
    "success: Not analysed: no source changed",
  ],
  "Markdown alone": [
    {
      results: PASSED.leaf.results,
      check: { should_run: "false", mode: "" },
      artifacts: ["pr-meta"],
    },
    "success: Not analysed: docs or CI only",
  ],
  "a leaf that built nothing": [
    { over: "leaf", leaf: { built: "false" }, artifacts: ["pr-meta"] },
    "success: Not analysed: no coverage produced",
  ],
  "a check job that failed, its outputs empty": [
    {
      conclusion: "failure",
      results: { ...skippedAll(), check: "failure" },
      check: { should_run: "", no_source: "", mode: "" },
      artifacts: [],
    },
    "success: Not analysed: CI failed",
  ],
  "a shard that failed": [
    { conclusion: "failure", results: { "pipeline-sharded": "failure" } },
    "success: Not analysed: CI failed",
  ],
  "a run a newer push replaced": [
    { conclusion: "cancelled", results: { "base-test": "cancelled" } },
    "success: Not analysed: CI cancelled",
  ],
};

function skippedAll() {
  return Object.fromEntries(
    Object.keys(PASSED.sharded.results).map((job) => [job, "skipped"]),
  );
}

test("a pull request from this repository gets one verdict, from ci.yml", () => {
  for (const [label, [pr, expected]] of Object.entries(FROM_HERE)) {
    assert.equal(verdict(pullRequest(pr)), `ci: ${expected}`, label);
  }
});

const FROM_A_FORK = {
  "every shard passed": [{}, "success: Quality gate: success"],
  // The fork gate reads artifacts alone: what `check` answered comes from a run
  // the fork controls.
  "no source": [
    { check: { no_source: "true" } },
    "success: Quality gate: success",
  ],
  "Markdown alone": [
    { check: { should_run: "false", mode: "" }, artifacts: ["pr-meta"] },
    "success: Not analysed: no coverage produced",
  ],
  "a name that only resembles a coverage artifact": [
    { artifacts: ["pr-meta", "old-coverage-reports-base", "coverage-blob-1"] },
    "success: Not analysed: no coverage produced",
  ],
  "a red quality gate": [
    { fate: { "SonarCloud Scan": "failure" } },
    "failure: Quality gate: failure",
  ],
  "a scanner argument that was refused": [
    {
      fate: { "Refuse scanner arguments the PR could have shaped": "failure" },
    },
    "failure: Quality gate: failure",
  ],
  "metadata that expired": [
    { artifacts: ["coverage-reports-base"] },
    "failure: Could not read which commit to analyse",
  ],
  "an outage of the artifact list": [
    { outage: true },
    "failure: Could not read which commit to analyse",
  ],
  // A run that failed early uploaded no artifact, `pr-meta` included.
  "a run that failed": [
    { conclusion: "failure", artifacts: [] },
    "success: Not analysed: CI failed",
  ],
  "a run that timed out": [
    { conclusion: "timed_out", artifacts: [] },
    "success: Not analysed: CI failed",
  ],
  "a run a newer push replaced": [
    { conclusion: "cancelled", artifacts: [] },
    "success: Not analysed: CI cancelled",
  ],
};

test("a fork's pull request gets one verdict, from sonar-trusted.yml", () => {
  for (const [label, [pr, expected]] of Object.entries(FROM_A_FORK)) {
    assert.equal(
      verdict(pullRequest({ ...pr, fork: true })),
      `trusted: ${expected}`,
      label,
    );
  }
});

test("a trusted scan a newer run replaced leaves the verdict to that run", () => {
  const posts = verdicts(
    pullRequest({ fork: true, fate: { "SonarCloud Scan": "cancelled" } }),
  );

  assert.deepEqual(
    posts.map(({ state }) => state),
    ["pending"],
  );
});

test("a run of ci.yml on another event gets no verdict", () => {
  for (const conclusion of ["success", "failure"]) {
    const pr = pullRequest({ fork: true, event: "push", conclusion });
    assert.deepEqual(verdicts(pr), [], conclusion);
  }
});

// --------------------------------------------------------------------------
// The decision of the job in ci.yml, over every value of each of its inputs.
// --------------------------------------------------------------------------

const PRODUCERS = CI.jobs.sonar.needs;
const RESULTS = ["success", "failure", "cancelled", "skipped"];

/** The reason not to analyse, or "" to analyse. */
function expectedReason({ author, results, check, built }) {
  const all = Object.values(results);
  const passed = (...jobs) => jobs.every((job) => results[job] === "success");

  if (author === "dependabot[bot]") return "Not analysed: dependabot";
  // From results, before any output of `check` is read: a job that did not
  // succeed publishes the empty string.
  if (all.includes("failure")) return "Not analysed: CI failed";
  if (all.includes("cancelled")) return "Not analysed: CI cancelled";
  if (check.no_source === "true") return "Not analysed: no source changed";
  if (check.should_run !== "true") return "Not analysed: docs or CI only";

  const covered = {
    leaf: () => passed("pipeline-leaf") && built === "true",
    sharded: () => passed("base-bundle", "base-test", "base-coverage"),
  }[check.mode];

  if (covered === undefined) return "Not analysed: no shard plan";
  return covered() ? "" : "Not analysed: no coverage produced";
}

function decisions() {
  const all = [];

  for (const mode of ["leaf", "sharded", "", "unknown"]) {
    const base = {
      ...Object.fromEntries(PRODUCERS.map((job) => [job, "skipped"])),
      ...PASSED[mode]?.results,
    };
    const one = PRODUCERS.flatMap((job) =>
      RESULTS.filter((result) => result !== base[job]).map((result) => ({
        ...base,
        [job]: result,
      })),
    );

    for (const should_run of ["true", "false", ""]) {
      for (const no_source of ["true", "false", ""]) {
        const check = { should_run, no_source, mode };
        for (const built of ["true", "false", ""]) {
          for (const results of [base, ...one]) {
            all.push({ author: "someone", results, check, built });
          }
        }
        for (const results of [base, ...one]) {
          all.push({ author: "dependabot[bot]", results, check, built: "" });
        }
      }
    }

    // A failure beside a cancellation, whichever job comes first.
    const check = { should_run: "true", no_source: "false", mode };
    for (const failed of PRODUCERS) {
      for (const job of PRODUCERS.filter((other) => other !== failed)) {
        const results = { ...base, [failed]: "failure", [job]: "cancelled" };
        all.push({ author: "someone", results, check, built: "true" });
      }
    }
  }

  return all;
}

const DECIDE = CI.jobs.sonar.steps.find((step) => step.id === "decide");

test("the decision matches the table for every value of each input", () => {
  // The script once, as a function, and a subshell for each state: the states
  // differ in `env:` alone, which an expression inside the script would break.
  assert.doesNotMatch(DECIDE.run, /\$\{\{/);

  const states = decisions();
  const quote = (value) => `'${String(value).replaceAll("'", `'\\''`)}'`;
  const calls = states.map(({ author, results, check, built }) => {
    const needs = needsOf(CI, "sonar", results, {
      check,
      "pipeline-leaf": { built },
    });
    const github = { event: { pull_request: { user: { login: author } } } };
    const scope = { context: { github, needs }, status: {} };
    const env = Object.entries(DECIDE.env).map(
      ([name, value]) => `${name}=${quote(interpolate(value, scope))}`,
    );
    return `( export ${env.join(" ")}; decide )\necho "exit=$?" >>"$GITHUB_OUTPUT"`;
  });
  const script = join(scratch, "decide.sh");
  const output = join(scratch, "decided");
  writeFileSync(
    script,
    `decide() {\nset -e\n${DECIDE.run}\n}\n${calls.join("\n")}\n`,
  );
  writeFileSync(output, "");
  spawnSync("bash", [script], {
    env: { PATH: process.env.PATH, GITHUB_OUTPUT: output },
    stdio: "ignore",
  });

  const decided = readFileSync(output, "utf8").split(/^exit=/m);
  const wrong = states.flatMap((state, i) => {
    const code =
      i + 1 < decided.length ? Number.parseInt(decided[i + 1]) : "none";
    const got = `${decided[i].replace(/^\d+\n/, "")}exit=${code}`;
    const why = expectedReason(state);
    const want =
      why === "" ? "analyse=true\nexit=0" : `analyse=false\nwhy=${why}\nexit=0`;
    return got === want ? [] : [{ state, got, want }];
  });

  assert.equal(decided.length, states.length + 1, "a state for each exit");
  assert.ok(states.length > 1000, `only ${states.length} states`);
  assert.deepEqual(
    wrong.slice(0, 2),
    [],
    `${wrong.length} state(s) decided wrong`,
  );
});

// --------------------------------------------------------------------------
// The producers, and the harness.
// --------------------------------------------------------------------------

test("no other job posts a status, and none is named after the context", () => {
  // A job named `SonarCloud` puts its check run, a skipped one included, under
  // the context beside the status.
  const posting = [];
  for (const file of readdirSync(WORKFLOWS)) {
    for (const [id, job] of Object.entries(load(file).jobs)) {
      assert.notEqual(job.name ?? id, CONTEXT, `${file}#${id}`);
      if (/\/statuses\//.test(JSON.stringify(job.steps ?? []))) {
        posting.push(`${file}#${id}`);
      }
    }
  }

  assert.deepEqual(posting.toSorted(), [
    "ci.yml#sonar",
    "sonar-trusted.yml#ci-failed",
    "sonar-trusted.yml#gate",
    "sonar-trusted.yml#sonar",
  ]);
});

test("a step left out of the run posts nothing and is one of these jobs'", () => {
  const steps = [CI.jobs.sonar, ...Object.values(TRUSTED.jobs)].flatMap(
    (job) => job.steps,
  );

  for (const name of SCAN_PREPARATION) {
    const named = steps.filter((step) => step.name === name);
    assert.ok(named.length > 0, `no step named ${name}`);
    for (const { run } of named) assert.doesNotMatch(run, /\bgh\b/, name);
  }
});

test("the expression reader follows GitHub's precedence and refuses what it does not know", () => {
  const scope = {
    context: { a: { yes: "Yes", empty: "" } },
    status: { always: true, cancelled: false },
  };
  const value = (expression) => evaluate(expression, scope);

  assert.equal(value("a.yes == 'yes'"), true);
  assert.equal(value("a.empty == '' && a.yes != 'no'"), true);
  assert.equal(value("a.empty == 'x' && a.yes == 'x' || always()"), true);
  assert.equal(value("a.empty == 'x' && (a.yes == 'x' || always())"), false);
  assert.equal(value("!cancelled() && a.empty == 'x'"), false);
  assert.equal(value("a.empty != '' && 'one' || 'it''s two'"), "it's two");

  for (const [expression, refusal] of [
    ["a.no == 'x'", /does not know a\.no/],
    ["contains(a.yes, 'y')", /does not (?:read|know)/],
    ["a.yes == 1", /does not read/],
    ["always() == 'true'", /strings alone/],
    ["failure()", /has no failure\(\)/],
    ["(always()", /unclosed/],
    ["always() 'x'", /left unread/],
    ["a.yes ==", /no operand/],
  ]) {
    assert.throws(() => value(expression), refusal, expression);
  }
});
