// Probe for `/audit-stress`: `probe.mjs` loads it into a package's stress suite
// through a temporary wrapper config, and the suite's own files stay as they
// are. Appends JSON lines to $HEAP_PROBE_OUT:
//   {kind: "guard"} — each numeric toBeLessThan / toBeLessThanOrEqual: what was
//     received and expected, the stress file and line that asserted it, the test,
//     and whether the received value is read from the heap (`fromHeap`): one of
//     the test's heapUsed readings or the difference of two, in bytes, KiB, MiB
//     or MB;
//   {kind: "test"} — after each test: whether it read the heap
//     (process.memoryUsage), read the real clock (performance.now / Date.now
//     outside fake timers), drove fake timers, how many assertions it made,
//     how many numeric guards it recorded, and how long it ran on the real
//     clock, its hooks included (`ms`) — a test that ran out its testTimeout
//     shows there even when the run is killed before Vitest reports it.
// It reads Vitest internals (chai assertions, expect.getState); `probe.mjs`
// refuses a run whose heap tests recorded no guard, which is how a change in
// them shows.
import { appendFileSync } from "node:fs";

import { afterEach, beforeEach, chai, expect, vi } from "vitest";

const out = process.env.HEAP_PROBE_OUT;

interface Marks {
  heap: boolean;
  clock: boolean;
  fake: boolean;
}

const marks = new Map<string, Marks>();
const guards = new Map<string, number>();
const readings = new Map<string, number[]>();
const current = (): string | undefined => expect.getState().currentTestName;

function mark(key: keyof Marks): void {
  const test = current();

  if (test === undefined) {
    return;
  }

  const entry = marks.get(test) ?? { heap: false, clock: false, fake: false };

  entry[key] = true;
  marks.set(test, entry);
}

function write(record: Record<string, unknown>): void {
  if (out) {
    appendFileSync(out, `${JSON.stringify(record)}\n`);
  }
}

const memoryUsage = process.memoryUsage;

process.memoryUsage = Object.assign(
  function probedMemoryUsage() {
    mark("heap");

    const usage = memoryUsage.call(process);
    const test = current();

    if (test !== undefined) {
      readings.set(test, [...(readings.get(test) ?? []), usage.heapUsed]);
    }

    return usage;
  },
  { rss: memoryUsage.rss },
) as typeof process.memoryUsage;

const SCALES = [1, 1024, 1024 * 1024, 1e6];

// A time or a count asserted in a test that reads the heap is not a heap
// check: only a value computed from the readings is.
function fromHeap(test: string, value: number): boolean {
  const taken = readings.get(test) ?? [];
  const bytes = [
    ...taken,
    ...taken.flatMap((a, i) =>
      taken.filter((_, j) => j !== i).map((b) => a - b),
    ),
  ];

  return bytes.some((candidate) =>
    SCALES.some(
      (scale) =>
        Math.abs(candidate / scale - value) <=
        1e-9 * Math.max(1, Math.abs(value)),
    ),
  );
}

const performanceNow = performance.now.bind(performance);
const dateNow = Date.now;

performance.now = () => {
  if (!vi.isFakeTimers()) {
    mark("clock");
  }

  return performanceNow();
};
Date.now = () => {
  if (!vi.isFakeTimers()) {
    mark("clock");
  }

  return dateNow();
};

// A fake-timer test drives its timers from its own body, where the test name
// is known; `useFakeTimers` itself often runs in a hook.
for (const name of [
  "useFakeTimers",
  "advanceTimersByTime",
  "advanceTimersByTimeAsync",
  "advanceTimersToNextTimer",
  "runAllTimers",
  "runAllTimersAsync",
  "runOnlyPendingTimers",
  "runOnlyPendingTimersAsync",
] as const) {
  const original = vi[name] as (...args: unknown[]) => unknown;

  (vi as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
    mark("fake");

    return original.apply(vi, args);
  };
}

for (const matcher of ["toBeLessThan", "toBeLessThanOrEqual"]) {
  chai.util.overwriteMethod(
    chai.Assertion.prototype,
    matcher,
    (_super: (...args: unknown[]) => unknown) =>
      function probedMatcher(
        this: { _obj: unknown },
        expected: unknown,
        ...rest: unknown[]
      ) {
        const received = this._obj;

        if (typeof received === "number" && typeof expected === "number") {
          const test = current() ?? "?";
          const frame =
            (new Error("probe").stack ?? "")
              .split("\n")
              .find((line) => /\.stress\.tsx?:\d+/.test(line)) ?? "";
          const at = /(tests\/[^:()\s]+\.stress\.tsx?):(\d+)/.exec(frame);

          guards.set(test, (guards.get(test) ?? 0) + 1);
          write({
            kind: "guard",
            file: at?.[1],
            line: at ? Number(at[2]) : undefined,
            test,
            received,
            expected,
            matcher,
            fromHeap: fromHeap(test, received),
          });
        }

        return _super.call(this, expected, ...rest);
      },
  );
}

// Timed with `performanceNow`, the bound original: fake timers replace
// `performance.now` while they run.
let startedAt = 0;

beforeEach(() => {
  startedAt = performanceNow();
});

afterEach(() => {
  const test = current() ?? "?";

  write({
    kind: "test",
    test,
    assertions: expect.getState().assertionCalls,
    guards: guards.get(test) ?? 0,
    ms: Math.round(performanceNow() - startedAt),
    ...(marks.get(test) ?? { heap: false, clock: false, fake: false }),
  });
});
