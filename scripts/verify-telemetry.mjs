#!/usr/bin/env node
// verify-telemetry.mjs — what `scripts/verify.mjs` measures, sent to the
// collector turbo's metrics go to (`ops/telemetry/`).
//
//   node scripts/verify-telemetry.mjs < request.json   # sends one OTLP request
//
// verify reports each check it ran or skipped as a count and a duration, and
// gives the turbo runs of a hook the settings they export with. Both read one
// set of variables:
//
//   - in CI, the TURBO_EXPERIMENTAL_OTEL_* block of `ci.yml` and the identity
//     the setup action stamps. A fork's run gets an empty endpoint;
//   - in a hook, TELEMETRY_OTLP_ENDPOINT and TELEMETRY_OTLP_AUTH, the
//     collector's URL and its ingest token.
//
// Without them nothing is sent. Every identity value and every attribute is
// bounded: a run id or a branch would make each run write new series.
//
// ⚠ A report never fails a run and never holds a hook. The request goes from a
// process of its own, because a request given up inside verify would still hold
// it: Node waits for a name lookup in progress even in `process.exit()`. A hook
// leaves that process behind; CI, whose runner kills what a job leaves, waits
// `CI_WAIT_MS` and kills it.

import { spawn, spawnSync } from "node:child_process";
import { cpus } from "node:os";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";

/** How long CI waits for the report. */
const CI_WAIT_MS = 2000;

/**
 * How long turbo waits at the end of a run for a collector that does not
 * answer. Its default is 10 s.
 */
const TURBO_WAIT_MS = 2000;

/**
 * A CPU's model as `.github/actions/setup/stamp.sh` writes it: a comma or `=`
 * in it would split the list of `key=value` pairs that carries it.
 *
 * @param {string | undefined} model
 */
export const cpuLabel = (model) =>
  (model ?? "").replace(/[^A-Za-z0-9.-]+/g, "_").replace(/^_|_$/g, "") ||
  "unknown";

/**
 * turbo's telemetry settings for the checks of `stage`, or `undefined` when
 * this run reports nothing. A hook's turbo runs export their run metrics alone:
 * the task metrics are three series per task, and with CI's a busy day of
 * pushes could pass the store's quota.
 *
 * @param {string} stage
 * @param {NodeJS.ProcessEnv} env
 * @returns {Record<string, string | undefined> | undefined}
 */
export function telemetryEnv(stage, env) {
  if (stage === "ci") {
    const {
      TURBO_EXPERIMENTAL_OTEL_ENDPOINT,
      TURBO_EXPERIMENTAL_OTEL_HEADERS,
      TURBO_EXPERIMENTAL_OTEL_RESOURCE = "service.name=turbo",
    } = env;
    return TURBO_EXPERIMENTAL_OTEL_ENDPOINT
      ? {
          TURBO_EXPERIMENTAL_OTEL_ENDPOINT,
          TURBO_EXPERIMENTAL_OTEL_HEADERS,
          TURBO_EXPERIMENTAL_OTEL_RESOURCE,
        }
      : undefined;
  }

  const { TELEMETRY_OTLP_ENDPOINT, TELEMETRY_OTLP_AUTH } = env;
  if (!TELEMETRY_OTLP_ENDPOINT || !TELEMETRY_OTLP_AUTH) return undefined;
  return {
    TURBO_EXPERIMENTAL_OTEL_ENABLED: "true",
    TURBO_EXPERIMENTAL_OTEL_PROTOCOL: "http-protobuf",
    TURBO_EXPERIMENTAL_OTEL_ENDPOINT: TELEMETRY_OTLP_ENDPOINT,
    TURBO_EXPERIMENTAL_OTEL_HEADERS: `authorization=Bearer ${TELEMETRY_OTLP_AUTH}`,
    TURBO_EXPERIMENTAL_OTEL_TIMEOUT_MS: String(TURBO_WAIT_MS),
    TURBO_EXPERIMENTAL_OTEL_METRICS_TASK_DETAILS: "false",
    // The keys of `.github/actions/setup/stamp.sh`, for a developer's machine.
    TURBO_EXPERIMENTAL_OTEL_RESOURCE: [
      "service.name=turbo",
      "service.namespace=real-router",
      `ci.job=${stage}`,
      "ci.event=local",
      `ci.actor=${env.CLAUDECODE ? "agent" : "human"}`,
      "ci.runner=local",
      `ci.cpu=${cpuLabel(cpus()[0]?.model)}`,
      `process.runtime.version=${process.version}`,
    ].join(","),
  };
}

/**
 * `telemetry` for the turbo runs of one check: a stage runs turbo from several,
 * and one of them replays what another has just built.
 *
 * @param {Record<string, string | undefined> | undefined} telemetry
 * @param {string} id the check's id
 */
export const checkEnv = (telemetry, id) =>
  telemetry && {
    ...telemetry,
    TURBO_EXPERIMENTAL_OTEL_RESOURCE: `${telemetry.TURBO_EXPERIMENTAL_OTEL_RESOURCE},ci.check=${id}`,
  };

/**
 * The pairs of a `key=value,key=value` list, as turbo reads its settings.
 *
 * @param {string} list
 * @returns {[string, string][]}
 */
const pairs = (list) =>
  list
    .split(",")
    .filter(Boolean)
    .map((pair) => {
      const at = pair.indexOf("=");
      return [pair.slice(0, at), pair.slice(at + 1)];
    });

/** @param {Iterable<[string, string]>} entries */
const attributes = (entries) =>
  Array.from(entries, ([key, value]) => ({
    key,
    value: { stringValue: value },
  }));

/**
 * The OTLP request that reports `outcomes`: a delta count of runs and a delta
 * sum of milliseconds per check and result, which the collector accumulates. A
 * check that did not start has a count and no duration.
 *
 * @param {string} identity the resource list
 * @param {import("./verify.mjs").Outcome[]} outcomes
 */
function requestOf(identity, outcomes) {
  // The accumulator drops a point that starts before its stream does, so a
  // point starts when it is taken, as turbo's do.
  const now = `${Date.now()}000000`;
  const point = ({ id, result }, value) => ({
    attributes: attributes([
      ["check", id],
      ["result", result],
    ]),
    startTimeUnixNano: now,
    timeUnixNano: now,
    asInt: String(value),
  });
  const sum = (dataPoints) => ({
    aggregationTemporality: 1, // delta
    isMonotonic: true,
    dataPoints,
  });
  const reported = outcomes.filter(({ result }) => result !== "not run");

  return {
    resourceMetrics: [
      {
        resource: {
          attributes: attributes(
            new Map([...pairs(identity), ["service.name", "verify"]]),
          ),
        },
        scopeMetrics: [
          {
            scope: { name: "verify" },
            metrics: [
              {
                name: "verify.check.runs",
                sum: sum(reported.map((outcome) => point(outcome, 1))),
              },
              {
                name: "verify.check.duration",
                unit: "ms",
                sum: sum(
                  reported
                    .filter(({ ms }) => ms !== undefined)
                    .map((outcome) => point(outcome, Math.ceil(outcome.ms))),
                ),
              },
            ],
          },
        ],
      },
    ],
  };
}

/**
 * Sends `outcomes` from a process of its own. In CI a report that did not go
 * through prints one line; a hook does not learn of it.
 *
 * @param {string} stage
 * @param {Record<string, string | undefined> | undefined} telemetry
 * @param {import("./verify.mjs").Outcome[]} outcomes
 */
export function report(stage, telemetry, outcomes) {
  if (!telemetry) return;
  const input = JSON.stringify(
    requestOf(telemetry.TURBO_EXPERIMENTAL_OTEL_RESOURCE, outcomes),
  );
  const sender = [fileURLToPath(import.meta.url)];
  const env = { ...process.env, ...telemetry };

  if (stage !== "ci") {
    const child = spawn(process.execPath, sender, {
      env,
      detached: true,
      stdio: ["pipe", "ignore", "ignore"],
    });
    // Unheard, either error would end verify with an exit code of its own.
    child.on("error", () => {});
    child.stdin.on("error", () => {});
    child.stdin.end(input);
    child.unref();
    return;
  }

  const run = spawnSync(process.execPath, sender, {
    env,
    input,
    encoding: "utf8",
    stdio: ["pipe", "ignore", "pipe"],
    timeout: CI_WAIT_MS,
  });
  if (run.status !== 0) {
    const reason = run.signal
      ? `no answer in ${CI_WAIT_MS} ms`
      : (run.error?.message ?? run.stderr.trim());
    console.log(`telemetry not sent: ${reason}`);
  }
}

/** Sends the OTLP request on stdin; returns why it did not go through. */
async function send() {
  const {
    TURBO_EXPERIMENTAL_OTEL_ENDPOINT: endpoint,
    TURBO_EXPERIMENTAL_OTEL_HEADERS: headers = "",
  } = process.env;
  const body = await text(process.stdin);
  if (!endpoint || !body) {
    return "usage: verify-telemetry.mjs < request.json, with TURBO_EXPERIMENTAL_OTEL_ENDPOINT set";
  }
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        ...Object.fromEntries(pairs(headers)),
        "content-type": "application/json",
      },
      body,
    });
    await response.text();
    return response.ok ? undefined : `HTTP ${response.status}`;
  } catch (error) {
    // ⚠ Not `error.message`: for a header it refuses, it quotes the token.
    return error.cause?.code ?? error.name;
  }
}

if (import.meta.main) {
  const failure = await send();
  if (failure !== undefined) {
    console.error(failure);
    process.exitCode = 1;
  }
}
