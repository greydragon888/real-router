// verify-telemetry.test.mjs — what `scripts/verify.mjs` reports to the telemetry
// collector, and what the report costs the run that sends it.
//
// Run:  node --test scripts/tests/verify-telemetry.test.mjs
//       (in the tooling group)
//
// Each cell runs verify on a fixture registry against an OTLP receiver of its
// own on loopback. A hook's report is sent by a process that outlives verify, so
// a cell about a hook waits for the request, not for verify's exit.
//
// ⚠ The harness drops from the environment it inherits every variable verify's
// telemetry reads: a pre-push run and Repo Lints both set them, and a fixture
// would report to the real collector.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { cpus, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

import { cpuLabel } from "../verify-telemetry.mjs";

const repoRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const VERIFY = join(repoRoot, "scripts", "verify.mjs");
const TELEMETRY = join(repoRoot, "scripts", "verify-telemetry.mjs");
// A token can end in `=`, which also joins the pairs of a header list.
const TOKEN = "fixture-token==";

/** How long a cell waits for a report that takes a fraction of a second. */
const ARRIVAL_MS = 15_000;

const ENV = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) =>
      !/^(?:GIT|GITHUB|TURBO|TELEMETRY)_/.test(key) &&
      !["CLAUDECODE", "VERIFY_STAGE", "NODE_TEST_CONTEXT"].includes(key),
  ),
);

const scratch = mkdtempSync(join(tmpdir(), "verify-telemetry-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

let serial = 0;
const fresh = (name) => join(scratch, `${name}-${++serial}`);

/** A registry module holding `checks`; returns its path. */
function registry(checks) {
  const file = `${fresh("checks")}.mjs`;
  writeFileSync(file, `export const CHECKS = ${JSON.stringify(checks)};\n`);
  return file;
}

const check = (id, stages, code = 0, extra = {}) => ({
  id,
  run: [process.execPath, "-e", `process.exit(${code})`],
  stages,
  why: `fixture ${id}`,
  ...extra,
});

/**
 * Runs verify to its exit, in a process group of its own. It is killed, with no
 * exit code, after a minute.
 */
function verify(stage, checks, env, context = []) {
  return new Promise((done) => {
    const child = spawn(
      process.execPath,
      [VERIFY, "--stage", stage, "--registry", registry(checks), ...context],
      {
        cwd: scratch,
        env: { ...ENV, ...env },
        detached: true,
        timeout: 60_000,
      },
    );
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (out += chunk));
    child.on("close", (code) => done({ code, out, group: -child.pid }));
  });
}

/**
 * An OTLP receiver. `answer` gets each response; without it the request is
 * never answered.
 *
 * @param {import("node:test").TestContext} t
 * @param {(response: import("node:http").ServerResponse) => void} [answer]
 */
async function receiver(t, answer) {
  const requests = [];
  const waiting = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const got = { request, response, body, closed: false };
      response.on("close", () => (got.closed = true));
      requests.push(got);
      waiting.shift()?.(got);
      answer?.(response);
    });
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return {
    requests,
    endpoint: `http://127.0.0.1:${server.address().port}/v1/metrics`,
    /** The first request, once it has arrived; a failure if none does. */
    first: () =>
      requests[0] ??
      Promise.race([
        new Promise((arrived) => waiting.push(arrived)),
        sleep(ARRIVAL_MS, undefined, { ref: false }).then(() =>
          assert.fail(`no report within ${ARRIVAL_MS} ms`),
        ),
      ]),
  };
}

const ok = (response) => response.end("{}");

/** The environment of Repo Lints: the workflow's block and the setup's stamp. */
const ciEnv = (endpoint) => ({
  TURBO_EXPERIMENTAL_OTEL_ENDPOINT: endpoint,
  TURBO_EXPERIMENTAL_OTEL_HEADERS: `authorization=Bearer ${TOKEN}`,
  TURBO_EXPERIMENTAL_OTEL_RESOURCE:
    "service.name=turbo,service.namespace=real-router,ci.job=repo-lints,ci.actor=human,process.runtime.version=v0.0.0",
});

/** The environment of a machine that has the ingest token. */
const hookEnv = (endpoint) => ({
  TELEMETRY_OTLP_ENDPOINT: endpoint,
  TELEMETRY_OTLP_AUTH: TOKEN,
});

const attributesOf = (list) =>
  Object.fromEntries(list.map(({ key, value }) => [key, value.stringValue]));

/** The one resource of a request: its attributes, and its metrics by name. */
function read({ body }) {
  const { resourceMetrics } = JSON.parse(body);
  assert.equal(resourceMetrics.length, 1);
  assert.equal(resourceMetrics[0].scopeMetrics.length, 1);
  return {
    resource: attributesOf(resourceMetrics[0].resource.attributes),
    metrics: Object.fromEntries(
      resourceMetrics[0].scopeMetrics[0].metrics.map((m) => [m.name, m]),
    ),
  };
}

const pointsOf = (metric) =>
  metric.sum.dataPoints.map((point) => {
    const { check: id, result } = attributesOf(point.attributes);
    return [id, result];
  });

// The cells share nothing, and two of them wait out verify's deadline.
describe("verify's telemetry", { concurrency: 4 }, () => {
  // ── What is reported ─────────────────────────────────────────────────────────

  test("in CI a run reports each check that ran, failed or was skipped, under the job's own identity", async (t) => {
    const { endpoint, requests } = await receiver(t, ok);
    const before = Date.now();

    const run = await verify(
      "ci",
      [
        check("good", ["ci"]),
        check("left-out", ["ci"], 0, { ciSkip: ["no-source"] }),
        check("bad", ["ci"], 3),
        check("never-reached", ["ci"]),
      ],
      ciEnv(endpoint),
      ["--context", "no-source"],
    );

    assert.equal(run.code, 3, run.out);
    assert.doesNotMatch(run.out, /telemetry/);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].request.method, "POST");
    assert.equal(requests[0].request.headers.authorization, `Bearer ${TOKEN}`);
    assert.equal(
      requests[0].request.headers["content-type"],
      "application/json",
    );

    const { resource, metrics } = read(requests[0]);
    assert.deepEqual(resource, {
      "service.name": "verify",
      "service.namespace": "real-router",
      "ci.job": "repo-lints",
      "ci.actor": "human",
      "process.runtime.version": "v0.0.0",
    });
    assert.deepEqual(Object.keys(metrics), [
      "verify.check.runs",
      "verify.check.duration",
    ]);
    assert.deepEqual(pointsOf(metrics["verify.check.runs"]), [
      ["good", "passed"],
      ["left-out", "skipped"],
      ["bad", "failed"],
    ]);
    // A check that did not start took no time, so it adds no series for it.
    assert.deepEqual(pointsOf(metrics["verify.check.duration"]), [
      ["good", "passed"],
      ["bad", "failed"],
    ]);
    assert.equal(metrics["verify.check.duration"].unit, "ms");

    for (const { sum } of Object.values(metrics)) {
      assert.equal(sum.aggregationTemporality, 1, "delta");
      assert.equal(sum.isMonotonic, true);
      for (const point of sum.dataPoints) {
        // The accumulator drops a point that starts before its stream does.
        assert.equal(point.startTimeUnixNano, point.timeUnixNano);
        const at = Number(BigInt(point.timeUnixNano) / 1_000_000n);
        assert.ok(at >= before && at <= Date.now(), String(at));
        assert.match(point.asInt, /^\d+$/);
      }
    }
    for (const point of metrics["verify.check.runs"].sum.dataPoints) {
      assert.equal(point.asInt, "1");
    }
    for (const point of metrics["verify.check.duration"].sum.dataPoints) {
      assert.ok(Number(point.asInt) > 0, "a check that ran took time");
    }
  });

  test("a tool that is missing is a skip in a hook and a failure in CI", async (t) => {
    const tools = ["tool-2679-absent"];
    const [hook, ci] = await Promise.all([receiver(t, ok), receiver(t, ok)]);
    const checks = [check("needs-tool", ["pre-push", "ci"], 0, { tools })];

    await Promise.all([
      verify("pre-push", checks, hookEnv(hook.endpoint)),
      verify("ci", checks, ciEnv(ci.endpoint)),
    ]);

    for (const [at, result] of [
      [hook, "skipped"],
      [ci, "failed"],
    ]) {
      const { metrics } = read(await at.first());
      assert.deepEqual(pointsOf(metrics["verify.check.runs"]), [
        ["needs-tool", result],
      ]);
      assert.deepEqual(pointsOf(metrics["verify.check.duration"]), []);
    }
  });

  for (const [stage, actor, extra] of [
    ["pre-commit", "human", {}],
    ["pre-push", "agent", { CLAUDECODE: "1" }],
  ]) {
    test(`${stage} by ${actor} names its stage, the machine and who ran it`, async (t) => {
      const { endpoint, first } = await receiver(t, ok);

      const run = await verify(stage, [check("a", [stage])], {
        ...hookEnv(endpoint),
        ...extra,
      });

      assert.equal(run.code, 0, run.out);
      const got = await first();
      assert.equal(got.request.headers.authorization, `Bearer ${TOKEN}`);
      const { resource, metrics } = read(got);
      assert.deepEqual(resource, {
        "service.name": "verify",
        "service.namespace": "real-router",
        "ci.job": stage,
        "ci.event": "local",
        "ci.actor": actor,
        "ci.runner": "local",
        "ci.cpu": cpuLabel(cpus()[0]?.model),
        "process.runtime.version": process.version,
      });
      assert.deepEqual(pointsOf(metrics["verify.check.runs"]), [
        ["a", "passed"],
      ]);
    });
  }

  test("a CPU's model is written as the setup action's stamp writes it", () => {
    for (const [model, label] of [
      ["Apple M3 Pro", "Apple_M3_Pro"],
      [
        "Intel(R) Xeon(R) Platinum 8370C CPU @ 2.80GHz",
        "Intel_R_Xeon_R_Platinum_8370C_CPU_2.80GHz",
      ],
      ["(R) QEMU, a=b (R)", "R_QEMU_a_b_R"],
      ["", "unknown"],
      [undefined, "unknown"],
    ]) {
      assert.equal(cpuLabel(model), label);
    }
  });

  test("in CI a job without the setup's stamp still reports", async (t) => {
    const { endpoint, first } = await receiver(t, ok);

    const run = await verify("ci", [check("a", ["ci"])], {
      TURBO_EXPERIMENTAL_OTEL_ENDPOINT: endpoint,
    });

    assert.equal(run.code, 0, run.out);
    assert.deepEqual(read(await first()).resource, {
      "service.name": "verify",
    });
  });

  // ── What it costs ────────────────────────────────────────────────────────────

  test("a hook ends before its report is answered, and the report still goes through", async (t) => {
    const { endpoint, first } = await receiver(t);

    const run = await verify(
      "pre-commit",
      [check("a", ["pre-commit"], 5)],
      hookEnv(endpoint),
    );

    assert.equal(run.code, 5, run.out);
    const got = await first();
    // Verify is gone, and so is all of its process group, as when a terminal
    // closes; the request is still open.
    try {
      process.kill(run.group, "SIGKILL");
    } catch (error) {
      assert.equal(error.code, "ESRCH");
    }
    await sleep(300);
    assert.equal(got.closed, false);
    got.response.end("{}");
    await new Promise((closed) => got.response.on("close", closed));
    assert.equal(got.response.writableFinished, true);
  });

  test("a sender that does not start, or ends without reading, leaves a hook's exit code", () => {
    for (const sender of ["/nonexistent/node", "/usr/bin/true"]) {
      const run = spawnSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `import { report } from ${JSON.stringify(pathToFileURL(TELEMETRY).href)};
           process.execPath = ${JSON.stringify(sender)};
           const outcome = { id: "x".repeat(1000), result: "passed" };
           report("pre-push", { TURBO_EXPERIMENTAL_OTEL_RESOURCE: "" }, Array(2000).fill(outcome));`,
        ],
        { env: ENV, encoding: "utf8" },
      );
      assert.equal(run.status, 0, `${sender}: ${run.stderr}`);
    }
  });

  for (const code of [0, 3]) {
    test(`in CI a collector that never answers leaves exit code ${code}, and verify gives it up`, async (t) => {
      const { endpoint, requests } = await receiver(t);

      const run = await verify(
        "ci",
        [check("a", ["ci"], code)],
        ciEnv(endpoint),
      );

      // `null` would be the harness's kill after a minute.
      assert.equal(run.code, code, run.out);
      assert.match(run.out, /^telemetry not sent: no answer in 2000 ms$/m);
      assert.equal(requests.length, 1);
    });
  }

  test("in CI a refused connection and an error answer leave the exit code, and the line that names them holds no token", async (t) => {
    const refusing = await receiver(t, (response) => {
      response.statusCode = 401;
      response.end("no");
    });
    // A port that has just been free: nothing listens on it.
    const gone = createServer();
    await new Promise((ready) => gone.listen(0, "127.0.0.1", ready));
    const { port } = gone.address();
    await new Promise((closed) => gone.close(closed));

    for (const [endpoint, reason, token = TOKEN] of [
      [
        `http://127.0.0.1:${port}/v1/metrics`,
        /^telemetry not sent: ECONNREFUSED$/m,
      ],
      [refusing.endpoint, /^telemetry not sent: HTTP 401$/m],
      // fetch refuses the header, and its message quotes it.
      [refusing.endpoint, /^telemetry not sent: TypeError$/m, `${TOKEN}\n!`],
    ]) {
      const run = await verify("ci", [check("a", ["ci"])], {
        ...ciEnv(endpoint),
        TURBO_EXPERIMENTAL_OTEL_HEADERS: `authorization=Bearer ${token}`,
      });

      assert.equal(run.code, 0, run.out);
      assert.match(run.out, reason);
      assert.doesNotMatch(run.out, /fixture-token/);
    }
  });

  // ── Who reports nothing ──────────────────────────────────────────────────────

  test("a run without the variables reports nothing: a fork's CI, and a machine without the token", async (t) => {
    const { endpoint, requests, first } = await receiver(t, ok);
    const { TELEMETRY_OTLP_ENDPOINT, TELEMETRY_OTLP_AUTH } = hookEnv(endpoint);

    for (const [stage, env] of [
      // A fork's run gets no secrets: the endpoint is an empty string.
      ["ci", { ...ciEnv(""), ...hookEnv(endpoint) }],
      ["pre-push", { TELEMETRY_OTLP_ENDPOINT }],
      ["pre-push", { TELEMETRY_OTLP_AUTH }],
      // turbo's own settings, exported by hand, are not consent of this script.
      ["pre-push", ciEnv(endpoint)],
    ]) {
      const run = await verify(stage, [check("silent", [stage])], env);
      assert.equal(run.code, 0, run.out);
      assert.doesNotMatch(run.out, /telemetry/);
    }

    // The control starts last, so a report of the runs above would be here by
    // the time its own arrives.
    await verify(
      "pre-push",
      [check("control", ["pre-push"])],
      hookEnv(endpoint),
    );
    const { metrics } = read(await first());
    assert.deepEqual(pointsOf(metrics["verify.check.runs"]), [
      ["control", "passed"],
    ]);
    assert.equal(requests.length, 1);
  });

  test("run by hand without an endpoint or a request, it prints its usage", async (t) => {
    const { endpoint, requests } = await receiver(t, ok);

    for (const [input, env] of [
      ["", { TURBO_EXPERIMENTAL_OTEL_ENDPOINT: endpoint }],
      ["{}", {}],
    ]) {
      const run = spawnSync(process.execPath, [TELEMETRY], {
        input,
        env: { ...ENV, ...env },
        encoding: "utf8",
        // The receiver of this process cannot answer while it waits here.
        timeout: 10_000,
      });
      assert.equal(run.status, 1);
      assert.match(run.stderr, /^usage: verify-telemetry\.mjs/);
    }
    assert.equal(requests.length, 0);
  });

  // ── What turbo gets ──────────────────────────────────────────────────────────

  /** Runs two checks that write down the telemetry settings turbo would read. */
  async function turboSettings(stage, env) {
    const files = ["a:x", "b"].map((id) => [id, fresh("settings")]);
    const run = await verify(
      stage,
      files.map(([id, file]) => ({
        ...check(id, [stage]),
        run: [
          process.execPath,
          "-e",
          `require("fs").writeFileSync(${JSON.stringify(file)}, JSON.stringify(Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith("TURBO_")))))`,
        ],
      })),
      env,
    );
    assert.equal(run.code, 0, run.out);
    return files.map(([, file]) => {
      const settings = JSON.parse(readFileSync(file, "utf8"));
      const PREFIX = "TURBO_EXPERIMENTAL_OTEL_";
      assert.ok(Object.keys(settings).every((key) => key.startsWith(PREFIX)));
      return Object.fromEntries(
        Object.entries(settings).map(([key, value]) => [
          key.slice(PREFIX.length),
          value,
        ]),
      );
    });
  }

  test("in a hook turbo exports its run metrics alone, waits a bounded time, and names the check it runs for", async (t) => {
    const { endpoint } = await receiver(t, ok);

    const [first, second] = await turboSettings("pre-push", hookEnv(endpoint));

    const { RESOURCE, ...rest } = first;
    assert.deepEqual(rest, {
      ENABLED: "true",
      PROTOCOL: "http-protobuf",
      ENDPOINT: endpoint,
      HEADERS: `authorization=Bearer ${TOKEN}`,
      // turbo's default is 10 s, and it waits that long at the end of a run.
      TIMEOUT_MS: "2000",
      // Three series per task: with CI's they could pass the store's quota.
      METRICS_TASK_DETAILS: "false",
    });
    assert.match(
      RESOURCE,
      /^service\.name=turbo,service\.namespace=real-router,ci\.job=pre-push,ci\.event=local,ci\.actor=human,ci\.runner=local,ci\.cpu=[\w.-]+,process\.runtime\.version=v[\d.]+,ci\.check=a:x$/,
    );
    assert.equal(second.RESOURCE, RESOURCE.replace(/a:x$/, "b"));
  });

  test("in CI turbo keeps the workflow's settings, and names the check it runs for", async (t) => {
    const { endpoint } = await receiver(t, ok);
    const env = ciEnv(endpoint);

    const [first] = await turboSettings("ci", env);

    assert.deepEqual(first, {
      ENDPOINT: endpoint,
      HEADERS: env.TURBO_EXPERIMENTAL_OTEL_HEADERS,
      RESOURCE: `${env.TURBO_EXPERIMENTAL_OTEL_RESOURCE},ci.check=a:x`,
    });
  });

  test("a hook without the token or the endpoint gives turbo no telemetry settings", async () => {
    const { TELEMETRY_OTLP_ENDPOINT, TELEMETRY_OTLP_AUTH } = hookEnv("x");
    for (const env of [
      {},
      { TELEMETRY_OTLP_ENDPOINT },
      { TELEMETRY_OTLP_AUTH },
    ]) {
      assert.deepEqual(await turboSettings("pre-push", env), [{}, {}]);
    }
  });
});
