#!/usr/bin/env node
// probe.mjs — the measuring harness of `/audit-stress`.
//
//   node .claude/prompts/heap-probe/probe.mjs measure <package> [--runs N] [--out DIR]
//   node .claude/prompts/heap-probe/probe.mjs mutate <package> <battery.json> [--healthy DIR/summary.json] [--timeout S] [--config FILE] [--out DIR]
//
// Both run the package's whole stress suite, as `pnpm test:stress` runs it,
// with `setup.ts` loaded through a wrapper config it writes into the package
// directory for the run and removes after it. `measure` runs the suite N times
// and prints the guards outside the rule and the census of tests; `mutate`
// applies each mutant of the battery to `src`, runs the suite, restores the
// files, checks them against git, and ends with a control run. A battery is a
// JSON array of `{ "label", "file", "find", "replace" }`, or of
// `{ "label", "edits": [{ "file", "find", "replace" }, …] }` for a mutant that
// changes more than one place; `file` is relative to the repository root, each
// `find` occurs exactly once in its file, and the edits apply in order.
// `mutate --config FILE` runs that config of the
// package instead of the stress config — its functional or property tier, or
// the tier of another package that tests the mutated code — with coverage off.
// A mutant can hold one test for the config's testTimeout, and the default
// --timeout leaves room for it. A run killed at --timeout prints HUNG with the
// count of tests that had already run out their testTimeout: the tests of one
// file run one after another, so a mutant that stalls several of them
// outlasts the budget without hanging, and none means a hang. A run that
// vitest fails on unhandled errors prints their count and the tests they came
// after. `mutate` ends with the tests no mutant failed — a test the battery
// never moved is one to read; the stress config prints their names, every
// config writes them to DIR/never-failed.txt.
// The full tables land in DIR (default: a new directory under the OS temp dir).
import { spawn, spawnSync } from "node:child_process";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../..");
const WRAPPER = "vitest.config.heap-probe.mts";
const STRESS = "vitest.config.stress.mts";
const KB = 1024;
const FLOOR = 256 * KB;
const cleanups = [];
let active;

function undoAll() {
  if (active) {
    try {
      process.kill(-active, "SIGKILL");
    } catch {}
  }
  for (const undo of cleanups.splice(0).reverse()) undo();
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    undoAll();
    process.exit(130);
  });
}

function fail(message) {
  undoAll();
  console.error(`probe: ${message}`);
  process.exit(2);
}

function option(args, name, fallback) {
  const at = args.indexOf(name);
  return at === -1 ? fallback : args.splice(at, 2)[1];
}

const size = (bytes) =>
  Math.abs(bytes) >= 1024 * KB
    ? `${(bytes / 1024 / KB).toFixed(2)} MB`
    : `${Math.round(bytes / KB)} KB`;
const unhandledNote = (run) =>
  run.unhandled ? `, unhandled ${run.unhandled}` : "";
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const testName = (r) =>
  [...r.ancestorTitles.filter(Boolean), r.title].join(" > ");

function runSuite(pkg, outDir, tag, timeoutMs) {
  const jsonl = join(outDir, `${tag}.jsonl`);
  const report = join(outDir, `${tag}.report.json`);
  for (const file of [jsonl, report]) rmSync(file, { force: true });
  const log = createWriteStream(join(outDir, `${tag}.log`));
  const started = performance.now();
  const child = spawn(
    join(ROOT, "node_modules/.bin/vitest"),
    [
      "run",
      "--config",
      WRAPPER,
      "--reporter=default",
      "--reporter=json",
      `--outputFile.json=${report}`,
    ],
    {
      cwd: pkg,
      detached: true,
      env: { ...process.env, HEAP_PROBE_OUT: jsonl, NO_COLOR: "1" },
    },
  );
  active = child.pid;
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.pipe(log);
    stream.on("data", (chunk) => {
      output += chunk;
    });
  }
  let hung = false;
  const timer = setTimeout(() => {
    hung = true;
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {}
  }, timeoutMs);
  return new Promise((done) => {
    child.on("close", (rc) => {
      clearTimeout(timer);
      active = undefined;
      const records = existsSync(jsonl)
        ? readFileSync(jsonl, "utf8")
            .split("\n")
            .filter(Boolean)
            .map((line) => JSON.parse(line))
        : [];
      const results = existsSync(report)
        ? JSON.parse(readFileSync(report, "utf8")).testResults.flatMap(
            (f) => f.assertionResults,
          )
        : [];
      done({
        tag,
        rc,
        hung,
        wall: (performance.now() - started) / 1000,
        guards: records.filter((r) => r.kind === "guard" && r.file),
        tests: records.filter((r) => r.kind === "test"),
        failed: results.filter((r) => r.status === "failed").map(testName),
        names: results.map(testName),
        total: results.length,
        unhandled: Number(
          /Vitest caught (\d+) unhandled error/.exec(output)?.[1] ?? 0,
        ),
        unhandledAfter: [
          ...new Set(
            [
              ...output.matchAll(
                /The last test to run before this error was "([^"]+)"/g,
              ),
            ].map((match) => match[1]),
          ),
        ],
      });
    });
  });
}

async function withWrapper(pkg, config, body) {
  const wrapper = join(pkg, WRAPPER);
  writeFileSync(
    wrapper,
    `import { mergeConfig } from "vitest/config";\n\nimport base from "./${config}";\n\nexport default mergeConfig(base, {\n  test: {\n    coverage: { enabled: false },\n    setupFiles: [${JSON.stringify(join(HERE, "setup.ts"))}],\n  },\n});\n`,
  );
  const remove = () => rmSync(wrapper, { force: true });
  cleanups.push(remove);
  try {
    return await body();
  } finally {
    remove();
    cleanups.splice(cleanups.indexOf(remove), 1);
  }
}

/** Per guard (file:line): the largest value each run received, and its limits. */
function guardTable(runs) {
  const census = new Map(
    runs.flatMap((run) => run.tests.map((t) => [t.test, t])),
  );
  const table = new Map();
  for (const run of runs) {
    const largest = new Map();
    for (const g of run.guards) {
      const key = `${g.file}:${g.line}`;
      if (!largest.has(key) || g.received > largest.get(key).received)
        largest.set(key, g);
    }
    for (const [key, g] of largest) {
      const row = table.get(key) ?? {
        key,
        test: g.test,
        matcher: g.matcher,
        values: [],
        limits: [],
        fromHeap: false,
      };
      row.values.push(g.received);
      row.limits.push(g.expected);
      row.fromHeap ||= g.fromHeap === true;
      table.set(key, row);
    }
  }
  for (const row of table.values()) {
    const t = census.get(row.test) ?? {};
    row.median = median(row.values);
    row.max = Math.max(...row.values);
    row.limit = Math.min(...row.limits);
    // A heap check is a value read from the heap (setup.ts: `fromHeap`); a
    // time or a count in a test that reads the heap is not one. A test that
    // reads the clock is not a timing check: React's scheduler reads
    // performance.now in every render. An integer against an integer limit is
    // a count.
    row.kind =
      t.heap && row.fromHeap && row.limit >= 16 * KB
        ? "heap"
        : t.heap &&
            row.fromHeap &&
            row.limit < 1000 &&
            !Number.isInteger(row.max)
          ? "heap-MB"
          : row.values.every(Number.isInteger) &&
              row.limits.every(Number.isInteger)
            ? "count"
            : t.clock
              ? "clock"
              : "other";
    row.flags = [];
    if (row.kind === "heap" && row.limit < Math.max(3 * row.max, FLOOR)) {
      row.flags.push(
        `limit/max ${(row.limit / row.max).toFixed(2)}x: below max(3x, 256 KB), or a baseline + budget form`,
      );
    }
    if (row.kind === "heap-MB" && row.limit < Math.max(3 * row.max, 0.25))
      row.flags.push("below max(3x, 0.25)");
    if (row.kind === "heap" && row.max - row.median > 10 * KB)
      row.flags.push("spread > 10 KB: run 20");
    if (row.kind === "clock" && row.limit < 100 * Math.max(row.max, 1e-9))
      row.flags.push("clock test, limit/max < 100x: a time or a count");
    if (Math.max(...row.limits) - row.limit > 0.01 * Math.abs(row.limit))
      row.flags.push("limit varies: read the code");
  }
  return [...table.values()].sort(
    (a, b) => b.flags.length - a.flags.length || a.key.localeCompare(b.key),
  );
}

function census(runs) {
  const tests = new Map(
    runs.flatMap((run) => run.tests.map((t) => [t.test, t])),
  );
  const all = [...tests.values()];
  if (all.length === 0) fail("no test records: setup.ts was not loaded");
  const heap = all.filter((t) => t.heap);
  if (heap.length > 0 && runs.every((run) => run.guards.length === 0)) {
    fail("heap tests recorded no guard: setup.ts no longer sees the matchers");
  }
  return {
    tests: all.length,
    heap: heap.length,
    heapWithoutGuard: heap.filter((t) => t.guards === 0).map((t) => t.test),
    oneAssertion: all
      .filter((t) => t.assertions <= 1 && t.guards === 0 && !t.heap)
      .map((t) => t.test),
    clock: all.filter((t) => t.clock).length,
    fakeTimers: all.filter((t) => t.fake).length,
  };
}

const show = (row, value) =>
  row.kind === "heap" ? size(value) : String(Number(value.toFixed(3)));

async function measure(pkg, args, outDir) {
  const count = Number(option(args, "--runs", "5"));
  const runs = [];
  await withWrapper(pkg, STRESS, async () => {
    for (let i = 0; i < count; i++)
      runs.push(await runSuite(pkg, outDir, `run-${i}`, 30 * 60_000));
  });
  const guards = guardTable(runs);
  const tally = census(runs);
  const red = runs.filter((run) => run.failed.length > 0 || run.rc !== 0);
  writeFileSync(
    join(outDir, "summary.json"),
    JSON.stringify(
      {
        runs: runs.map(({ tag, rc, wall, failed }) => ({
          tag,
          rc,
          wall,
          failed,
        })),
        guards,
        census: tally,
      },
      null,
      2,
    ),
  );
  const lines = [
    `measure ${relative(ROOT, pkg)}: ${runs.length} runs, ${tally.tests} tests, red runs ${red.length}, wall median ${median(runs.map((r) => r.wall)).toFixed(1)} s`,
    ...red.map(
      (run) =>
        `  ${run.tag}: rc=${run.rc} failed: ${run.failed.join(" | ") || "(no failed test: read the log)"}`,
    ),
    `guards ${guards.length} (${["heap", "heap-MB", "count", "clock", "other"].map((kind) => `${kind} ${guards.filter((g) => g.kind === kind).length}`).join(", ")}); flagged:`,
    ...guards
      .filter((g) => g.flags.length > 0)
      .map(
        (g) =>
          `  ${g.key}  ${g.kind}  median ${show(g, g.median)}  max ${show(g, g.max)}  limit ${show(g, g.limit)}  ${g.flags.join("; ")}`,
      ),
    `census: heap ${tally.heap} (without a guard ${tally.heapWithoutGuard.length}) · real clock ${tally.clock} · fake timers ${tally.fakeTimers} · one assertion, no numeric guard, no heap ${tally.oneAssertion.length}`,
    ...tally.heapWithoutGuard.map((t) => `  heap without a guard: ${t}`),
    ...tally.oneAssertion.map((t) => `  one assertion: ${t}`),
    `full table: ${join(outDir, "summary.json")}`,
  ];
  console.log(lines.join("\n"));
}

async function mutate(pkg, args, outDir, config) {
  const batteryFile = args.shift();
  if (!batteryFile || !existsSync(batteryFile))
    fail("mutate needs a battery file");
  const battery = JSON.parse(readFileSync(batteryFile, "utf8"));
  const healthyFile = option(args, "--healthy", undefined);
  const healthy = healthyFile
    ? JSON.parse(readFileSync(healthyFile, "utf8"))
    : undefined;
  const testTimeout = /testTimeout:\s*([\d_]+)/.exec(
    readFileSync(join(pkg, config), "utf8"),
  );
  const testTimeoutMs = testTimeout
    ? Number(testTimeout[1].replaceAll("_", ""))
    : 60_000;
  const timeoutMs =
    1000 *
    Number(
      option(
        args,
        "--timeout",
        (healthy
          ? Math.max(60, 3 * median(healthy.runs.map((r) => r.wall)))
          : 180) +
          testTimeoutMs / 1000,
      ),
    );
  // `ms` comes from setup.ts and includes the test's hooks, so a test that ran
  // out its testTimeout records at least that much.
  const hungNote = (run) => {
    const outOfTime = run.tests.filter((t) => t.ms >= testTimeoutMs).length;

    return outOfTime > 0
      ? `${outOfTime} test(s) had run out the ${testTimeoutMs / 1000} s testTimeout: timeouts in a queue, not a hang — rerun with a larger --timeout`
      : "no test had run out its testTimeout: a hang";
  };
  for (const m of battery) {
    m.edits ??= [{ file: m.file, find: m.find, replace: m.replace }];
    for (const edit of m.edits) {
      const file = resolve(ROOT, edit.file);
      if (!existsSync(file))
        fail(
          `"${m.label}": ${edit.file} not found — a battery path is relative to the repository root`,
        );
      const text = readFileSync(file, "utf8");
      if (text.split(edit.find).length !== 2)
        fail(`"${m.label}": find must occur exactly once in ${edit.file}`);
      if (
        spawnSync("git", ["-C", ROOT, "status", "--porcelain", "--", file], {
          encoding: "utf8",
        }).stdout.trim() !== ""
      ) {
        fail(
          `"${m.label}": ${edit.file} differs from HEAD; mutate a clean tree`,
        );
      }
    }
  }
  const results = [];
  let control;
  await withWrapper(pkg, config, async () => {
    for (const [i, m] of battery.entries()) {
      const originals = new Map(
        m.edits.map((edit) => {
          const file = resolve(ROOT, edit.file);

          return [file, readFileSync(file, "utf8")];
        }),
      );
      const restore = () => {
        for (const [file, original] of originals) writeFileSync(file, original);
      };
      cleanups.push(restore);
      try {
        for (const edit of m.edits) {
          const file = resolve(ROOT, edit.file);
          const text = readFileSync(file, "utf8");
          if (!text.includes(edit.find))
            fail(
              `"${m.label}": an earlier edit removed the find of a later one in ${edit.file}`,
            );
          writeFileSync(
            file,
            text.replace(edit.find, () => edit.replace),
          );
        }
        results.push({
          m,
          run: await runSuite(pkg, outDir, `mutant-${i}`, timeoutMs),
        });
      } finally {
        restore();
        cleanups.splice(cleanups.indexOf(restore), 1);
      }
      for (const [file, original] of originals) {
        const clean =
          readFileSync(file, "utf8") === original &&
          spawnSync("git", ["-C", ROOT, "diff", "--quiet", "--", file])
            .status === 0;
        if (!clean)
          fail(
            `${relative(ROOT, file)} was not restored: stop and restore it from git`,
          );
      }
    }
    control = await runSuite(pkg, outDir, "control", timeoutMs);
  });
  const base = new Map(guardTable([control]).map((g) => [g.key, g]));
  const healthyMax = new Map(
    (healthy?.guards ?? []).map((g) => [g.key, g.max]),
  );
  const lines = [
    `control: rc=${control.rc}, failed ${control.failed.length}/${control.total}${unhandledNote(control)}, wall ${control.wall.toFixed(1)} s; every mutated file restored and equal to HEAD`,
  ];
  if (control.unhandled)
    lines.push(
      `  unhandled errors after: ${control.unhandledAfter.join(" | ") || "no test named"}`,
    );
  for (const { m, run } of results) {
    lines.push(
      `mutant "${m.label}": ${run.hung ? `HUNG, killed after ${timeoutMs / 1000} s; ${hungNote(run)}` : `rc=${run.rc}, failed ${run.failed.length}/${run.total}${unhandledNote(run)}`}, wall ${run.wall.toFixed(1)} s`,
    );
    if (run.unhandled)
      lines.push(
        `  unhandled errors after: ${run.unhandledAfter.join(" | ") || "no test named"}`,
      );
    const seen = new Map(guardTable([run]).map((g) => [g.key, g]));
    for (const [key, c] of base) {
      const g = seen.get(key);
      const h = Math.max(c.max, healthyMax.get(key) ?? -Infinity);
      if (!g) {
        if (!run.hung)
          lines.push(`  ${key}  no record: the test stopped before its guard`);
        continue;
      }
      const catches =
        g.matcher === "toBeLessThanOrEqual"
          ? g.max > g.limit
          : g.max >= g.limit;
      const moved =
        Math.abs(g.max - c.max) > Math.max(64 * KB, 0.2 * Math.abs(c.max));
      if (!catches && !(c.kind === "heap" && moved)) continue;
      let interval = "";
      if (c.kind === "heap") {
        const lo = Math.max(3 * h, FLOOR);
        const hi = g.max / 3;
        interval =
          lo <= hi
            ? `  interval [${size(lo)}; ${size(hi)}], limit ${c.limit >= lo && c.limit <= hi ? "inside" : "outside"}`
            : `  interval empty: max(3x healthy, 256 KB) ${size(lo)} > mutant/3 ${size(hi)}`;
      }
      lines.push(
        `  ${key}  ${c.kind}  healthy ${show(c, h)}  mutant ${show(c, g.max)}  limit ${show(c, c.limit)}  ${catches ? `catches (${(g.max / g.limit).toFixed(1)}x limit)` : "moves, does not catch"}${interval}`,
      );
    }
    const guarded = new Set(run.guards.map((g) => g.test));
    const newlyFailed = run.failed.filter(
      (t) => !control.failed.includes(t) && !guarded.has(t),
    );
    for (const t of newlyFailed)
      lines.push(`  failed without a guard value: ${t}`);
  }
  // A hung run has no report, so which tests it failed is unknown.
  const counted = results.filter(({ run }) => !run.hung);
  const everFailed = new Set(counted.flatMap(({ run }) => run.failed));
  const neverFailed = control.names.filter(
    (t) => !everFailed.has(t) && !control.failed.includes(t),
  );
  const uncounted = results.length - counted.length;
  writeFileSync(
    join(outDir, "never-failed.txt"),
    neverFailed.map((t) => `${t}\n`).join(""),
  );
  lines.push(
    `never failed by a mutant: ${neverFailed.length} of ${control.total}${uncounted > 0 ? ` (${uncounted} hung mutant(s) not counted)` : ""}${config === STRESS ? "" : `, listed in ${join(outDir, "never-failed.txt")}`}`,
    ...(config === STRESS ? neverFailed.map((t) => `  ${t}`) : []),
  );
  writeFileSync(join(outDir, "mutate.txt"), `${lines.join("\n")}\n`);
  console.log(lines.join("\n"));
}

const [command, target, ...rest] = process.argv.slice(2);
if (!["measure", "mutate"].includes(command) || !target) {
  fail(
    "usage: probe.mjs measure <package> [--runs N] [--out DIR] | mutate <package> <battery.json> [--healthy summary.json] [--timeout S] [--config FILE] [--out DIR]",
  );
}
const pkg = resolve(ROOT, target);
const config = command === "mutate" ? option(rest, "--config", STRESS) : STRESS;
if (!existsSync(join(pkg, config))) fail(`${target} has no ${config}`);
const outDir =
  option(rest, "--out", undefined) ??
  mkdtempSync(join(tmpdir(), `heap-probe-${basename(pkg)}-`));
mkdirSync(outDir, { recursive: true });
await (command === "measure"
  ? measure(pkg, rest, outDir)
  : mutate(pkg, rest, outDir, config));
