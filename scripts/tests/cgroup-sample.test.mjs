// cgroup-sample.test.mjs — what the memory sampler of the benchmark jobs calls
// a suspect measurement, and what it prints for one that is not.
//
// Run:  node --test scripts/tests/cgroup-sample.test.mjs
//
// Why: a warning that every second healthy run carries is a warning nobody
// reads. `report` runs here on written snapshots, as the workflow step does.
// `capture` reads /proc and /sys, which macOS does not have, so its cell runs
// the script's text with those two roots moved into a fixture.
//
// Stdlib node:test/node:assert only — `scripts/scripts-tests.mjs`,
// which pre-push and Repo Lints run, picks this file up from `scripts/tests/`.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const SCRIPT = join(repoRoot, "scripts", "cgroup-sample.sh");

const dir = mkdtempSync(join(tmpdir(), "cgroup-sample-"));
after(() => rmSync(dir, { recursive: true, force: true }));

/** Counters of a runner that has been up for days, so no delta is a total. */
const START = {
  captured_at: 1_798_000_000,
  high: 0,
  max: 2208,
  oom: 0,
  oom_kill: 0,
  some: 46_703_116,
  full: 35_029_321,
  workingset_refault_anon: 52_141,
  workingset_refault_file: 1_291_131,
  pgscan_kswapd: 3_466_804,
  pgscan_direct: 806_947,
};

const events = (c) =>
  `low 0\nhigh ${c.high}\nmax ${c.max}\noom ${c.oom}\noom_kill ${c.oom_kill}\noom_group_kill 0\n`;
const pressure = (c) =>
  ["some", "full"]
    .map((k) => `${k} avg10=0.00 avg60=0.00 avg300=0.00 total=${c[k]}\n`)
    .join("");
const stat = (c) =>
  [
    "anon 39735296",
    "file 631926784",
    `workingset_refault_anon ${c.workingset_refault_anon}`,
    `workingset_refault_file ${c.workingset_refault_file}`,
    "pgscan 4285655",
    `pgscan_kswapd ${c.pgscan_kswapd}`,
    `pgscan_direct ${c.pgscan_direct}`,
    "",
  ].join("\n");
const snapshot = (c) =>
  `# cgroup /fixture\ncaptured_at ${c.captured_at}\n${events(c)}${pressure(c)}${stat(c)}`;

let cell = 0;

/**
 * Runs `report` over two snapshots `seconds` apart.
 *
 * @param {Partial<typeof START>} deltas what the step added to each counter
 * @param {{ seconds?: number, edit?: (after: string) => string }} [options]
 */
function report(deltas, { seconds = 586, edit = (text) => text } = {}) {
  const at = join(dir, `report-${cell++}`);
  mkdirSync(at);
  const end = { ...START, captured_at: START.captured_at + seconds };
  for (const [name, delta] of Object.entries(deltas)) end[name] += delta;
  writeFileSync(join(at, "before"), snapshot(START));
  writeFileSync(join(at, "after"), edit(snapshot(end)));
  writeFileSync(join(at, "summary"), "");
  const run = spawnSync(
    "bash",
    [SCRIPT, "report", join(at, "before"), join(at, "after"), "adapters"],
    {
      encoding: "utf8",
      env: { ...process.env, GITHUB_STEP_SUMMARY: join(at, "summary") },
    },
  );
  return { ...run, summary: readFileSync(join(at, "summary"), "utf8") };
}

test("a stall of 0.04 % of the step is no reason to doubt the measurement", () => {
  const { status, stdout, summary } = report({ some: 300_000, full: 241_704 });
  assert.equal(status, 0);
  assert.doesNotMatch(stdout, /::warning/);
  assert.doesNotMatch(summary, /suspect|ceiling|⚠/);
  assert.match(summary, /0\.04 % of the step/);
});

test("the log carries the counters of a run without a warning", () => {
  const { stdout } = report({
    full: 241_704,
    pgscan_direct: 11,
    pgscan_kswapd: 22,
    workingset_refault_file: 33,
    workingset_refault_anon: 44,
  });
  assert.match(
    stdout,
    /^cgroup sampler: adapters: .*max \+0, .*full \+241704 us of 586 s \(0\.04 %\), pgscan direct \+11 kswapd \+22, workingset_refault file \+33 anon \+44$/m,
  );
});

test("a stall of more than 1 % of the step is suspect, of exactly 1 % is not", () => {
  const edge = 586 * 10_000;
  assert.doesNotMatch(report({ full: edge }).stdout, /::warning/);

  const over = report({ full: edge + 1 });
  assert.equal(over.status, 0);
  assert.match(over.stdout, /^::warning title=[^:]*adapters::.*suspect/m);
  assert.match(over.summary, /⚠/);
  assert.doesNotMatch(
    over.stdout + over.summary,
    /ceiling|hit its memory limit/,
    "the limit was not reached, so nothing may say that it was",
  );
});

test("the share is taken of the step, not of a fixed time", () => {
  const stall = { full: 5_000_000 };
  assert.match(report(stall, { seconds: 400 }).stdout, /::warning/);
  assert.doesNotMatch(report(stall, { seconds: 600 }).stdout, /::warning/);
});

test("one hit of the memory limit is suspect with no stall at all", () => {
  const { status, stdout, summary } = report({ max: 1 });
  assert.equal(status, 0);
  assert.match(stdout, /^::warning .*hit its memory limit.*suspect/m);
  assert.match(summary, /cgroup ceiling/);
});

test("a step shorter than a second still gets its verdict", () => {
  const { status, stdout } = report({ full: 10_001 }, { seconds: 0 });
  assert.equal(status, 0);
  assert.match(stdout, /of 1 s \(1\.00 %\)/);
  assert.match(stdout, /::warning/);
});

for (const name of Object.keys(START)) {
  test(`a snapshot without \`${name}\` fails the step`, () => {
    const { status, stderr } = report(
      {},
      { edit: (text) => text.replace(new RegExp(`^${name} .*\n`, "m"), "") },
    );
    assert.equal(status, 1);
    assert.match(stderr, new RegExp(`^::error .*'${name}'`, "m"));
  });
}

/** The script with /proc and /sys moved into a fixture that holds `files`. */
function captureIn(files) {
  const at = join(dir, `capture-${cell++}`);
  const unit = join(at, "sys", "runner.service");
  mkdirSync(unit, { recursive: true });
  writeFileSync(join(at, "cgroup"), "1:name=x:/other\n0::/runner.service\n");
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(unit, name), text);
  }
  const text = readFileSync(SCRIPT, "utf8");
  const moved = text
    .replaceAll("/proc/self/cgroup", join(at, "cgroup"))
    .replace('"/sys/fs/cgroup${', `"${join(at, "sys")}\${`);
  assert.ok(!moved.includes('"/sys/fs/cgroup'), "the cgroup root has moved");
  writeFileSync(join(at, "script.sh"), moved);
  return (out) =>
    spawnSync("bash", [join(at, "script.sh"), "capture", join(at, out)], {
      encoding: "utf8",
    });
}

test("`capture` writes every counter that `report` reads", () => {
  const capture = captureIn({
    "memory.events": events(START),
    "memory.pressure": pressure(START),
    "memory.stat": stat(START),
  });
  const run = capture("snapshot");
  assert.equal(run.status, 0, run.stderr);
  const file = /captured (\S+) from/.exec(run.stdout)?.[1];
  const report = spawnSync("bash", [SCRIPT, "report", file, file, "same"], {
    encoding: "utf8",
    env: { ...process.env, GITHUB_STEP_SUMMARY: join(dir, "same-summary") },
  });
  assert.equal(report.status, 0, report.stderr);
  const at = Number(/^captured_at (\d+)$/m.exec(readFileSync(file, "utf8"))[1]);
  assert.ok(Math.abs(at - Date.now() / 1000) < 60, `captured_at is ${at}`);
});

for (const missing of ["memory.events", "memory.pressure", "memory.stat"]) {
  test(`\`capture\` fails the step when ${missing} cannot be read`, () => {
    const files = {
      "memory.events": events(START),
      "memory.pressure": pressure(START),
      "memory.stat": stat(START),
    };
    delete files[missing];
    const { status, stderr } = captureIn(files)("snapshot");
    assert.equal(status, 1);
    assert.match(stderr, new RegExp(`^::error .*${missing}`, "m"));
  });
}
