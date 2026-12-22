import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loggerPluginFactory } from "@real-router/logger-plugin";

/**
 * A transition's end line carries its duration: in μs below 0.1 ms, in ms from
 * 0.1 ms, " (?)" when the duration is negative or not finite, and nothing when
 * the plugin heard no start. The clock is `performance.now()` when the plugin
 * loads where one exists, and otherwise a `Date.now()` that never runs
 * backwards.
 */

/** What the plugin's clock reads now, and once the guard of the next navigation runs. */
const clock = { now: 0, end: 0 };

/** A router whose navigations to `users` and `admin` move the clock to its `end`. */
function routerWithClock(factory: typeof loggerPluginFactory) {
  const router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "users", path: "/users" },
      { name: "admin", path: "/admin" },
    ],
    { defaultRoute: "home" },
  );
  const lifecycle = getLifecycleApi(router);
  const moveClock = () => () => {
    clock.now = clock.end;

    return true;
  };

  lifecycle.addActivateGuard("users", moveClock);
  lifecycle.addActivateGuard("admin", moveClock);
  router.usePlugin(factory());

  return router;
}

/** The duration suffix of each "Transition success" line, in order. */
function captureDurations(): string[] {
  const durations: string[] = [];

  vi.spyOn(console, "log").mockImplementation((line: unknown) => {
    const match = /^\[logger-plugin\] Transition success(.*)$/.exec(
      String(line),
    );

    if (match) {
      durations.push(match[1]);
    }
  });

  return durations;
}

/** [label, clock at the start, clock at the end, the line's suffix] */
const DURATIONS: readonly (readonly [string, number, number, string])[] = [
  ["0.05 ms reads in μs", 100, 100.05, " (50.00μs)"],
  ["no time reads 0 μs", 100, 100, " (0.00μs)"],
  ["0.1 ms reads in ms", 0, 0.1, " (0.10ms)"],
  ["0.5 ms reads in ms", 100, 100.5, " (0.50ms)"],
  ["5.5 ms reads with two decimals", 100, 105.5, " (5.50ms)"],
  ["a second reads in ms", 100, 1100, " (1000.00ms)"],
  ["a clock that ran backwards reads (?)", 100, 50, " (?)"],
  ["a NaN end reads (?)", 100, Number.NaN, " (?)"],
  ["an infinite end reads (?)", 100, Infinity, " (?)"],
];

/** The two ways `performance.now()` can be missing when the plugin loads. */
const WITHOUT_PERFORMANCE_NOW: readonly (readonly [
  string,
  object | undefined,
])[] = [
  ["no performance", undefined],
  ["a performance without now", {}],
];

describe("logger-plugin transition timing", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(DURATIONS)("%s", async (_label, start, stop, suffix) => {
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    const durations = captureDurations();
    const router = routerWithClock(loggerPluginFactory);

    clock.now = 0;
    await router.start("/");
    clock.now = start;
    clock.end = stop;
    await router.navigate("users");
    router.stop();

    expect(durations).toStrictEqual([" (0.00μs)", suffix]);
  });

  it("an error the plugin heard no start for carries no duration", async () => {
    const errors: unknown[] = [];

    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation((line: unknown) => {
      errors.push(line);
    });
    const router = createRouter([{ name: "home", path: "/" }], {
      allowNotFound: false,
    });

    router.usePlugin(loggerPluginFactory());

    await expect(router.start("/nowhere")).rejects.toMatchObject({
      code: "ROUTE_NOT_FOUND",
    });
    expect(errors).toStrictEqual([
      "[logger-plugin] Transition error: ROUTE_NOT_FOUND",
    ]);
  });

  describe.each(WITHOUT_PERFORMANCE_NOW)(
    "loaded with %s",
    (_label, performanceStub) => {
      it("measures with a Date.now() that never runs backwards", async () => {
        vi.resetModules();
        vi.stubGlobal("performance", performanceStub);
        vi.spyOn(Date, "now").mockImplementation(() => clock.now);
        // A fresh copy of the package, loaded where `performance.now()` is
        // missing, as a consumer's bundle loads it there.
        const fresh = await import("@real-router/logger-plugin");
        const durations = captureDurations();
        const router = routerWithClock(fresh.loggerPluginFactory);
        // [route, clock at the start, clock at the end]
        const steps = [
          ["users", 1000, 1005],
          // backwards inside a transition: the end reads as its start
          ["admin", 1010, 900],
          // backwards again: the offset grows by the second step
          ["users", 950, 800],
          // forward after both: the duration is the clock's own
          ["admin", 2000, 2007],
        ] as const;

        clock.now = 500;
        await router.start("/");

        for (const [route, start, stop] of steps) {
          clock.now = start;
          clock.end = stop;
          await router.navigate(route);
        }

        router.stop();

        expect(durations).toStrictEqual([
          " (0.00μs)",
          " (5.00ms)",
          " (0.00μs)",
          " (0.00μs)",
          " (7.00ms)",
        ]);
      });
    },
  );

  it("CONTROL: the tables hold their rows", () => {
    expect(DURATIONS).toHaveLength(9);
    expect(WITHOUT_PERFORMANCE_NOW).toHaveLength(2);
  });
});
