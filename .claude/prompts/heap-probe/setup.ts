// Probe for `/audit-stress`: `probe.mjs` loads it into a package's stress suite
// through a temporary wrapper config, and the suite's own files stay as they
// are. Appends JSON lines to $HEAP_PROBE_OUT:
//   {kind: "guard"} — each numeric toBeLessThan / toBeLessThanOrEqual: what was
//     received and expected, the stress file and line that asserted it, the test;
//   {kind: "test"} — after each test: whether it read the heap
//     (process.memoryUsage), read the real clock (performance.now / Date.now
//     outside fake timers), drove fake timers, how many assertions it made and
//     how many numeric guards it recorded.
// It reads Vitest internals (chai assertions, expect.getState); `probe.mjs`
// refuses a run whose heap tests recorded no guard, which is how a change in
// them shows.
import { appendFileSync } from "node:fs";

import { afterEach, chai, expect, vi } from "vitest";

const out = process.env.HEAP_PROBE_OUT;

interface Marks {
  heap: boolean;
  clock: boolean;
  fake: boolean;
}

const marks = new Map<string, Marks>();
const guards = new Map<string, number>();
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

    return memoryUsage.call(process);
  },
  { rss: memoryUsage.rss },
) as typeof process.memoryUsage;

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
          });
        }

        return _super.call(this, expected, ...rest);
      },
  );
}

afterEach(() => {
  const test = current() ?? "?";

  write({
    kind: "test",
    test,
    assertions: expect.getState().assertionCalls,
    guards: guards.get(test) ?? 0,
    ...(marks.get(test) ?? { heap: false, clock: false, fake: false }),
  });
});
