import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loggerPluginFactory } from "@real-router/logger-plugin";

import type { LoggerPluginConfig } from "@real-router/logger-plugin";
import type { Mock } from "vitest";

/**
 * With `usePerformanceMarks`, a transition marks its start, its leave approval
 * and its end under its route names, measures start to end, and clears its own
 * entries. Without the option, or where the User Timing API lacks `mark`,
 * `measure` or `getEntriesByName`, the plugin calls none of it.
 */

function makeRouter(config?: Partial<LoggerPluginConfig>) {
  const router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "users", path: "/users" },
    ],
    { defaultRoute: "home" },
  );

  router.usePlugin(loggerPluginFactory(config));

  return router;
}

/** Every console line, as `method: first argument`; groups are silenced. */
function captureConsole(): string[] {
  const lines: string[] = [];

  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((line: unknown) => {
      lines.push(`${method}: ${String(line)}`);
    });
  }

  vi.spyOn(console, "group").mockImplementation(() => undefined);
  vi.spyOn(console, "groupEnd").mockImplementation(() => undefined);

  return lines;
}

const USER_TIMING = [
  "mark",
  "measure",
  "getEntriesByName",
  "clearMarks",
  "clearMeasures",
] as const;

/** A stand-in for `performance` with every function of `USER_TIMING` but one. */
const without = (absent: (typeof USER_TIMING)[number]) => () => {
  const fns = Object.fromEntries(
    USER_TIMING.filter((name) => name !== absent).map((name) => [
      name,
      vi.fn(),
    ]),
  );

  return { api: fns, fns: Object.values(fns) };
};

/** [label, a stand-in for `performance` and the functions it carries] */
const PARTIAL_APIS: readonly (readonly [
  string,
  () => { api: object | undefined; fns: Mock[] },
])[] = [
  ["no performance", () => ({ api: undefined, fns: [] })],
  ["a performance without mark", without("mark")],
  ["a performance without measure", without("measure")],
  ["a performance without getEntriesByName", without("getEntriesByName")],
];

/** [label, config, the warning's prefix] */
const CONTEXTS: readonly (readonly [
  string,
  Partial<LoggerPluginConfig>,
  string,
])[] = [
  ["the default context", {}, "[logger-plugin]"],
  ["a custom context", { context: "app" }, "[app]"],
];

describe("logger-plugin User Timing marks", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    performance.clearMarks();
    performance.clearMeasures();
  });

  it("a transition marks start, leave approval and end under its route names, and measures start to end", async () => {
    const mark = vi.spyOn(performance, "mark");
    const measure = vi.spyOn(performance, "measure");

    captureConsole();
    const router = makeRouter({ usePerformanceMarks: true });

    await router.start("/");
    await router.navigate("users");

    expect(mark.mock.calls.map(([name]) => name)).toStrictEqual([
      "router:start",
      "router:transition-start:(none)→home",
      "router:leave-approved:(none)→home",
      "router:transition-end:(none)→home",
      "router:transition-start:home→users",
      "router:leave-approved:home→users",
      "router:transition-end:home→users",
    ]);
    expect(measure.mock.calls).toStrictEqual([
      [
        "router:transition:(none)→home",
        "router:transition-start:(none)→home",
        "router:transition-end:(none)→home",
      ],
      [
        "router:transition:home→users",
        "router:transition-start:home→users",
        "router:transition-end:home→users",
      ],
    ]);

    router.stop();
  });

  it("without usePerformanceMarks the plugin calls no User Timing function", async () => {
    const spies = USER_TIMING.map((name) => vi.spyOn(performance, name));

    captureConsole();
    const router = makeRouter();

    await router.start("/");
    await router.navigate("users");
    router.stop();

    expect(spies.flatMap((spy) => spy.mock.calls)).toStrictEqual([]);
  });

  it.each(CONTEXTS)(
    "a measure that throws is warned once under %s, and its marks are still cleared",
    async (_label, config, prefix) => {
      const failure = new Error("no such mark");
      const measure = vi
        .spyOn(performance, "measure")
        .mockImplementationOnce(() => {
          throw failure;
        });
      const warn: unknown[][] = [];

      captureConsole();
      vi.mocked(console.warn).mockImplementation((...args: unknown[]) => {
        warn.push(args);
      });
      const router = makeRouter({ ...config, usePerformanceMarks: true });

      await router.start("/");
      await router.navigate("users");

      expect(warn).toStrictEqual([
        [
          `${prefix} Failed to create performance measure: router:transition:(none)→home`,
          failure,
        ],
      ]);
      expect(
        performance
          .getEntriesByType("mark")
          .map((entry) => entry.name)
          .filter((name) => name.includes("(none)→home")),
      ).toStrictEqual([]);
      // The next transition measures as usual.
      expect(measure).toHaveBeenCalledTimes(2);

      router.stop();
    },
  );

  it.each(PARTIAL_APIS)(
    "with %s the plugin logs as usual and calls none of it",
    async (_label, build) => {
      const { api, fns } = build();

      vi.stubGlobal("performance", api);
      const lines = captureConsole();
      const router = makeRouter({
        usePerformanceMarks: true,
        showTiming: false,
      });

      await router.start("/");
      await router.navigate("users");
      router.stop();

      // A User Timing call that threw would show as core's listener error.
      expect(lines).toStrictEqual([
        "log: [logger-plugin] Router started",
        "log: [logger-plugin] Transition: (none) → home",
        "log: [logger-plugin] Leave approved",
        "log: [logger-plugin] Transition success",
        "log: [logger-plugin] Transition: home → users",
        "log: [logger-plugin] Leave approved",
        "log: [logger-plugin] Transition success",
        "log: [logger-plugin] Router stopped",
      ]);
      expect(fns.flatMap((fn) => fn.mock.calls)).toStrictEqual([]);
    },
  );

  it("CONTROL: the tables hold their rows", () => {
    expect(PARTIAL_APIS).toHaveLength(4);
    expect(CONTEXTS).toHaveLength(2);
    expect(USER_TIMING).toHaveLength(5);
  });
});
