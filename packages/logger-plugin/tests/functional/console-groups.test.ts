import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { loggerPluginFactory } from "@real-router/logger-plugin";

import type { LogLevel } from "@real-router/logger-plugin";

/**
 * The plugin wraps each transition it logs in one console group and closes it
 * at the transition's end. Whether it groups at all is decided once, when the
 * plugin is built, from the console it finds there.
 */

const CONSOLE_METHODS = ["log", "warn", "error", "group", "groupEnd"] as const;

type GroupMethod = "group" | "groupEnd";

/**
 * Every call to the console, in order, as `method` or `method: first argument`.
 * `missing` names a group method to take off the console for this test.
 */
function captureConsole(missing?: GroupMethod): string[] {
  const calls: string[] = [];

  for (const method of CONSOLE_METHODS.filter((name) => name !== missing)) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      calls.push(args.length > 0 ? `${method}: ${String(args[0])}` : method);
    });
  }

  if (missing !== undefined) {
    // ⚠ Shadowed, not deleted: `Console.prototype` carries the method too, so a
    // deleted own property leaves `console[missing]` a function.
    const own = Object.getOwnPropertyDescriptor(console, missing);

    Object.defineProperty(console, missing, {
      value: undefined,
      configurable: true,
      writable: true,
    });
    onTestFinished(() => {
      Reflect.deleteProperty(console, missing);

      if (own !== undefined) {
        Object.defineProperty(console, missing, own);
      }
    });
  }

  return calls;
}

/** Start, one navigation, a refused navigation, stop. */
async function drive(level: LogLevel = "all"): Promise<void> {
  const router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "users", path: "/users" },
    ],
    { defaultRoute: "home" },
  );

  router.usePlugin(loggerPluginFactory({ level, showTiming: false }));
  await router.start("/");
  await router.navigate("users");

  await expect(router.navigate("nowhere")).rejects.toMatchObject({
    code: "ROUTE_NOT_FOUND",
  });

  router.stop();
}

/** What `drive()` prints at level "all", groups left out. */
const LINES = [
  "log: [logger-plugin] Router started",
  "log: [logger-plugin] Transition: (none) → home",
  "log: [logger-plugin] Leave approved",
  "log: [logger-plugin] Transition success",
  "log: [logger-plugin] Transition: home → users",
  "log: [logger-plugin] Leave approved",
  "log: [logger-plugin] Transition success",
  "error: [logger-plugin] Transition error: ROUTE_NOT_FOUND",
  "log: [logger-plugin] Router stopped",
];

const GROUP = "group: Router transition";

const LEVELS_WITHOUT_TRANSITIONS: readonly LogLevel[] = ["errors", "none"];

const MISSING: readonly GroupMethod[] = ["group", "groupEnd"];

describe("logger-plugin console groups", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("each logged transition opens one group that its end closes, and nothing else closes one", async () => {
    const calls = captureConsole();

    await drive();

    expect(calls).toStrictEqual([
      LINES[0],
      GROUP,
      ...LINES.slice(1, 4),
      "groupEnd",
      GROUP,
      ...LINES.slice(4, 7),
      "groupEnd",
      ...LINES.slice(7),
    ]);
  });

  it.each(LEVELS_WITHOUT_TRANSITIONS)(
    "level %s logs no transition, so it opens no group and closes none",
    async (level) => {
      const calls = captureConsole();

      await drive(level);

      expect(calls.filter((call) => call.startsWith("group"))).toStrictEqual(
        [],
      );
    },
  );

  it.each(MISSING)(
    "without console.%s the plugin prints the same lines and calls no group method",
    async (missing) => {
      const calls = captureConsole(missing);

      await drive();

      // A group method the plugin called anyway would show here, and one that
      // threw would show as core's listener error on console.error.
      expect(calls).toStrictEqual(LINES);
    },
  );

  it("CONTROL: the tables hold their rows", () => {
    expect(LEVELS_WITHOUT_TRANSITIONS).toHaveLength(2);
    expect(MISSING).toHaveLength(2);
  });
});
