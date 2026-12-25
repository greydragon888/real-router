import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loggerPluginFactory } from "@real-router/logger-plugin";

import type { Plugin, Route, Router } from "@real-router/core";
import type { LoggerPluginConfig, LogLevel } from "@real-router/logger-plugin";

/**
 * An end is measured and timed only when it is the end of the transition whose
 * start the plugin heard. Core also announces ends no start came before —
 * `replace()`'s revalidation, `navigateToNotFound()` — and a plugin registered
 * on a running router has missed a start. Such an end is one console line, and
 * the line of a revalidation names it (#3194).
 *
 * An interval is measured between its own two marks. The page shares the names
 * of the marks, so another router can take a name and the application can clear
 * it.
 *
 * A plugin registered earlier can end a transition in one of its own hooks, and
 * the logger hears that hook after the end.
 */

const HOME: Route = { name: "home", path: "/" };
const USERS: Route = { name: "users", path: "/users" };

const TIMED = { usePerformanceMarks: true } as const;

const noop = (): void => {};

/** A guard's answer that never comes. */
const hold = (): Promise<boolean> => new Promise(noop);

/**
 * Every console line, mark and measure, in call order, timings normalised to
 * `(T)`. User Timing calls go through, so a measure without its start throws as
 * it does for a consumer.
 */
function captureOutput(): string[] {
  const output: string[] = [];

  for (const channel of [
    "group",
    "groupEnd",
    "log",
    "warn",
    "error",
  ] as const) {
    vi.spyOn(console, channel).mockImplementation((line?: unknown) => {
      output.push(
        `${channel} ${String(line)}`.replace(
          / \(\d+(\.\d+)?(ms|μs)\)$/,
          " (T)",
        ),
      );
    });
  }

  const mark = performance.mark.bind(performance);
  const measure = performance.measure.bind(performance);

  vi.spyOn(performance, "mark").mockImplementation((name, options) => {
    output.push(`mark ${name}`);

    return mark(name, options);
  });
  vi.spyOn(performance, "measure").mockImplementation((name, start, end) => {
    output.push(`measure ${name}`);

    return measure(name, start, end);
  });

  return output;
}

function makeRouter(): Router {
  return createRouter([HOME, USERS], {
    defaultRoute: "home",
    logger: { level: "none" },
  });
}

/** A started router that carries the plugin, on "users"; `output` is empty. */
async function onUsers(
  config: Partial<LoggerPluginConfig> = TIMED,
): Promise<{ router: Router; output: string[] }> {
  const output = captureOutput();
  const router = makeRouter();

  router.usePlugin(loggerPluginFactory(config));
  await router.start("/users");
  output.length = 0;

  return { router, output };
}

/** What a navigation from `from` to `to` prints and marks before its end. */
const opening = (from: string, to: string): string[] => [
  "group Router transition",
  `mark router:transition-start:${from}→${to}`,
  `log [logger-plugin] Transition: ${from} → ${to}`,
  `mark router:leave-approved:${from}→${to}`,
  "log [logger-plugin] Leave approved",
];

/** What a navigation from `from` to `to` prints and marks, whole. */
const transition = (from: string, to: string): string[] => [
  ...opening(from, to),
  `mark router:transition-end:${from}→${to}`,
  `measure router:transition:${from}→${to}`,
  "log [logger-plugin] Transition success (T)",
  "groupEnd undefined",
];

/** [what the new table does to the active route, the table, where it lands] */
const TABLES: readonly (readonly [string, () => Route[], string])[] = [
  ["keeps it", () => [HOME, USERS], "users"],
  [
    "gives its URL to another route",
    () => [HOME, { name: "people", path: "/users" }],
    "people",
  ],
  [
    "gives its URL to a route whose guard refuses",
    () => [
      HOME,
      { name: "people", path: "/users", canActivate: () => () => false },
    ],
    UNKNOWN_ROUTE,
  ],
  ["drops it", () => [HOME], UNKNOWN_ROUTE],
];

/** [level, whether it logs transitions] */
const LEVELS: readonly (readonly [LogLevel, boolean])[] = [
  ["all", true],
  ["transitions", true],
  ["errors", false],
  ["none", false],
];

/**
 * [the hook of an application plugin that replaces the table, that plugin, what
 * ends the navigation users → home, what the logger writes at that end]
 */
const ENDS: readonly (readonly [
  string,
  (replace: () => void) => Plugin,
  (router: Router) => Promise<unknown>,
  string[],
])[] = [
  [
    "onTransitionError",
    (replace) => ({ onTransitionError: replace }),
    (router) => {
      getLifecycleApi(router).addActivateGuard("home", () => () => false);

      return router.navigate("home");
    },
    [
      "mark router:transition-error:users→home",
      "measure router:transition-failed:users→home",
      "error [logger-plugin] Transition error: CANNOT_ACTIVATE (T)",
      "groupEnd undefined",
    ],
  ],
  [
    "onTransitionCancel",
    (replace) => ({ onTransitionCancel: replace }),
    (router) => {
      const controller = new AbortController();

      getLifecycleApi(router).addActivateGuard("home", () => () => hold());

      const navigation = router.navigate(
        "home",
        {},
        {},
        { signal: controller.signal },
      );

      controller.abort();

      return navigation;
    },
    [
      "mark router:transition-cancel:users→home",
      "measure router:transition-cancelled:users→home",
      "warn [logger-plugin] Transition cancelled (T)",
      "groupEnd undefined",
    ],
  ],
];

/** [the interval, the mark it starts at, the mark it ends at, its measure] */
const INTERVALS: readonly (readonly [string, string, string, string])[] = [
  ["the lifetime", "router:start", "router:stop", "router:lifetime"],
  [
    "the transition",
    "router:transition-start:users→home",
    "router:transition-end:users→home",
    "router:transition:users→home",
  ],
];

const WINDOWS = ["canDeactivate", "canActivate"] as const;

/** Holds a navigation home → users in `window`; `settle` answers its guard. */
async function heldNavigation(window: (typeof WINDOWS)[number]): Promise<{
  router: Router;
  navigation: Promise<unknown>;
  settle: (allowed: boolean) => void;
}> {
  const router = makeRouter();
  let settle!: (allowed: boolean) => void;
  const guard = () => () =>
    new Promise<boolean>((resolve) => {
      settle = resolve;
    });
  const lifecycle = getLifecycleApi(router);

  if (window === "canDeactivate") {
    lifecycle.addDeactivateGuard("home", guard);
  } else {
    lifecycle.addActivateGuard("users", guard);
  }

  await router.start("/");

  const navigation = router.navigate("users").catch(noop);

  await Promise.resolve();

  return {
    router,
    navigation,
    settle: (allowed) => {
      settle(allowed);
    },
  };
}

/** A router with the plugin whose guard holds users → home; `finish` lets it by. */
async function heldWithPlugin(): Promise<{
  router: Router;
  finish: () => Promise<unknown>;
}> {
  const router = makeRouter();
  let settle!: (allowed: boolean) => void;

  router.usePlugin(loggerPluginFactory(TIMED));
  await router.start("/users");
  getLifecycleApi(router).addActivateGuard(
    "home",
    () => () =>
      new Promise<boolean>((resolve) => {
        settle = resolve;
      }),
  );

  const navigation = router.navigate("home");

  return {
    router,
    finish: () => {
      settle(true);

      return navigation;
    },
  };
}

/**
 * A router on "users" with a plugin registered before the logger that aborts
 * the navigation of `navigateHome` in `hook`.
 */
async function abortedIn(
  hook: "onTransitionStart" | "onTransitionLeaveApprove",
): Promise<{
  router: Router;
  output: string[];
  /** Leaves its own output alone in `output`. */
  navigateHome: () => Promise<void>;
}> {
  const output = captureOutput();
  const router = makeRouter();
  let controller: AbortController | undefined;

  router.usePlugin(() => ({
    [hook]: () => {
      controller?.abort();
    },
  }));
  router.usePlugin(loggerPluginFactory(TIMED));
  await router.start("/users");

  return {
    router,
    output,
    navigateHome: async () => {
      controller = new AbortController();
      output.length = 0;
      await router
        .navigate("home", {}, {}, { signal: controller.signal })
        .catch(noop);
      controller = undefined;
    },
  };
}

/** The names of the entries the User Timing buffer holds. */
const buffered = (): string[] =>
  performance.getEntries().map(({ name }) => name);

/** The entries `method` made under `name`, in call order. */
const entries = (method: "mark" | "measure", name: string) =>
  vi
    .mocked(performance[method])
    .mock.results.map(({ value }) => value as PerformanceEntry)
    .filter((entry) => entry.name === name);

describe("logger-plugin — an end without a start (#3194)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    performance.clearMarks();
    performance.clearMeasures();
  });

  describe("replace()'s revalidation", () => {
    it.each(TABLES)(
      "a table that %s: one line that names the revalidation, no mark and no measure",
      async (_label, table, landing) => {
        const { router, output } = await onUsers();

        getRoutesApi(router).replace(table());

        expect(router.getState()?.name).toBe(landing);
        expect(output).toStrictEqual([
          `log [logger-plugin] State revalidated: users → ${landing}`,
        ]);

        router.stop();
      },
    );

    it("made from a subscribe listener, it follows the output of the transition the listener heard", async () => {
      const { router, output } = await onUsers();
      const off = router.subscribe(() => {
        off();
        getRoutesApi(router).replace([USERS]);
      });

      await router.navigate("home");

      expect(output).toStrictEqual([
        ...transition("users", "home"),
        `log [logger-plugin] State revalidated: home → ${UNKNOWN_ROUTE}`,
      ]);

      router.stop();
    });

    it.each(ENDS)(
      "made from the %s of a plugin registered earlier, it leaves the transition to its own end",
      async (_hook, plugin, end, written) => {
        const output = captureOutput();
        const router = makeRouter();

        router.usePlugin(() =>
          plugin(() => {
            getRoutesApi(router).replace([HOME, USERS]);
          }),
        );
        router.usePlugin(loggerPluginFactory(TIMED));
        await router.start("/users");
        output.length = 0;

        await end(router).catch(noop);

        expect(output).toStrictEqual([
          ...opening("users", "home"),
          "log [logger-plugin] State revalidated: users → users",
          ...written,
        ]);

        router.stop();
      },
    );

    it("the line carries both states", async () => {
      const { router } = await onUsers({});
      const from = router.getState();

      vi.mocked(console.log).mockClear();
      getRoutesApi(router).replace([HOME]);

      expect(vi.mocked(console.log).mock.calls).toStrictEqual([
        [
          `[logger-plugin] State revalidated: users → ${UNKNOWN_ROUTE}`,
          { to: router.getState(), from },
        ],
      ]);

      router.stop();
    });

    it.each(LEVELS)(
      "at level %s the line is logged where transitions are: %s",
      async (level, logged) => {
        const { router, output } = await onUsers({ level });

        getRoutesApi(router).replace([HOME, USERS]);

        expect(output).toStrictEqual(
          logged
            ? ["log [logger-plugin] State revalidated: users → users"]
            : [],
        );

        router.stop();
      },
    );

    it("the next transition is logged and measured whole", async () => {
      const { router, output } = await onUsers();

      getRoutesApi(router).replace([HOME, USERS]);
      output.length = 0;
      await router.navigate("home");

      expect(output).toStrictEqual(transition("users", "home"));

      router.stop();
    });
  });

  describe("a not-found commit", () => {
    it.each<[door: string, open: (router: Router) => unknown]>([
      [
        "navigateToNotFound()",
        (router) => router.navigateToNotFound("/nowhere"),
      ],
      // What a URL plugin calls on a Back to an address no route matches.
      [
        "readPath().navigate()",
        (router) => getPluginApi(router).readPath("/nowhere").navigate(),
      ],
    ])(
      "%s is a success with no timing, no mark and no measure",
      async (_door, open) => {
        const { router, output } = await onUsers();

        await open(router);

        expect(output).toStrictEqual([
          "log [logger-plugin] Transition success",
        ]);

        router.stop();
      },
    );

    it("start() on a URL no route matches marks the router's start alone", async () => {
      const output = captureOutput();
      const router = makeRouter();

      router.usePlugin(loggerPluginFactory(TIMED));
      await router.start("/nowhere");

      expect(output).toStrictEqual([
        "mark router:start",
        "log [logger-plugin] Router started",
        "log [logger-plugin] Transition success",
      ]);

      router.stop();
    });

    it("over a navigation in flight, that navigation's cancel is measured and the commit is not", async () => {
      const { router, output } = await onUsers();

      getLifecycleApi(router).addActivateGuard("home", () => () => hold());

      const superseded = router.navigate("home").catch(noop);

      router.navigateToNotFound("/nowhere");
      await superseded;

      expect(output).toStrictEqual([
        ...opening("users", "home"),
        "mark router:transition-cancel:users→home",
        "measure router:transition-cancelled:users→home",
        "warn [logger-plugin] Transition cancelled (T)",
        "groupEnd undefined",
        "log [logger-plugin] Transition success",
      ]);

      router.stop();
    });
  });

  describe("a plugin registered on a running router", () => {
    describe.each(WINDOWS)("while %s holds a navigation", (window) => {
      const leave =
        window === "canDeactivate"
          ? ["log [logger-plugin] Leave approved"]
          : [];

      it("its success leaves no mark and no measure", async () => {
        const output = captureOutput();
        const { router, navigation, settle } = await heldNavigation(window);

        router.usePlugin(loggerPluginFactory(TIMED));
        settle(true);
        await navigation;

        expect(output).toStrictEqual([
          ...leave,
          "log [logger-plugin] Transition success",
        ]);

        router.stop();
      });

      it("its refusal leaves no mark and no measure", async () => {
        const output = captureOutput();
        const { router, navigation, settle } = await heldNavigation(window);

        router.usePlugin(loggerPluginFactory(TIMED));
        settle(false);
        await navigation;

        expect(output).toStrictEqual([
          `error [logger-plugin] Transition error: ${
            window === "canDeactivate" ? "CANNOT_DEACTIVATE" : "CANNOT_ACTIVATE"
          }`,
        ]);

        router.stop();
      });

      it("a stop() that cancels it leaves no mark and no measure", async () => {
        const output = captureOutput();
        const { router, navigation } = await heldNavigation(window);

        router.usePlugin(loggerPluginFactory(TIMED));
        router.stop();
        await navigation;

        expect(output).toStrictEqual([
          "warn [logger-plugin] Transition cancelled",
          "log [logger-plugin] Router stopped",
        ]);
      });
    });

    it("the lifetime is measured from the next start it hears", async () => {
      const output = captureOutput();
      const router = makeRouter();

      await router.start("/");
      router.usePlugin(loggerPluginFactory(TIMED));
      router.stop();

      expect(output).toStrictEqual(["log [logger-plugin] Router stopped"]);

      output.length = 0;
      await router.start("/");
      router.stop();

      expect(output).toStrictEqual([
        "mark router:start",
        "log [logger-plugin] Router started",
        ...transition("(none)", "home"),
        "mark router:stop",
        "measure router:lifetime",
        "log [logger-plugin] Router stopped",
      ]);
    });
  });

  describe("an interval owns its marks", () => {
    it.each(INTERVALS)(
      "%s of two routers that run at once is measured between its own",
      async (_label, startMark, endMark, measure) => {
        captureOutput();
        const one = await heldWithPlugin();
        const two = await heldWithPlugin();

        await one.finish();
        await two.finish();
        one.router.stop();
        two.router.stop();

        const starts = entries("mark", startMark);
        const ends = entries("mark", endMark);

        expect(starts).toHaveLength(2);
        expect(
          entries("measure", measure).map((entry) => [
            entry.startTime,
            entry.duration,
          ]),
        ).toStrictEqual(
          starts.map(({ startTime }, router) => [
            startTime,
            ends[router].startTime - startTime,
          ]),
        );
      },
    );

    it("a mark the application clears costs no measure", async () => {
      const output = captureOutput();
      const { router, finish } = await heldWithPlugin();

      output.length = 0;
      performance.clearMarks();
      await finish();
      router.stop();

      expect(output).toStrictEqual([
        "mark router:transition-end:users→home",
        "measure router:transition:users→home",
        "log [logger-plugin] Transition success (T)",
        "groupEnd undefined",
        "mark router:stop",
        "measure router:lifetime",
        "log [logger-plugin] Router stopped",
      ]);
    });

    it("where mark() returns nothing, it is measured by the names of its marks", async () => {
      const output = captureOutput();
      const mark = vi.mocked(performance.mark).getMockImplementation()!;

      vi.mocked(performance.mark).mockImplementation((name) => {
        mark(name);

        // As Firefox does before version 101.
        return undefined as unknown as PerformanceMark;
      });

      const router = makeRouter();

      router.usePlugin(loggerPluginFactory(TIMED));
      await router.start("/users");
      output.length = 0;
      await router.navigate("home");
      router.stop();

      expect(output).toStrictEqual([
        ...transition("users", "home"),
        "mark router:stop",
        "measure router:lifetime",
        "log [logger-plugin] Router stopped",
      ]);
    });

    it.each(ENDS)(
      "level none silences the console and no mark: a navigation ended by %s",
      async (_hook, _plugin, end, written) => {
        const { router, output } = await onUsers({ ...TIMED, level: "none" });

        await end(router).catch(noop);
        router.stop();

        expect(output).toStrictEqual([
          "mark router:transition-start:users→home",
          "mark router:leave-approved:users→home",
          ...written.slice(0, 2),
          "mark router:stop",
          "measure router:lifetime",
        ]);
      },
    );

    it("a transition and a lifetime that ended leave no entry", async () => {
      const { router } = await onUsers();

      await router.navigate("home");
      router.stop();

      expect(buffered()).toStrictEqual([]);
    });

    it("a plugin removed while a navigation runs takes its own marks with it", async () => {
      captureOutput();
      performance.mark("app");
      performance.measure("app", "app");

      const router = makeRouter();
      const remove = router.usePlugin(loggerPluginFactory(TIMED));

      await router.start("/users");
      getLifecycleApi(router).addActivateGuard("home", () => () => hold());
      router.navigate("home").catch(noop);
      await Promise.resolve();

      expect(buffered()).toStrictEqual([
        "app",
        "app",
        "router:start",
        "router:transition-start:users→home",
        "router:leave-approved:users→home",
      ]);

      remove();

      expect(buffered()).toStrictEqual(["app", "app"]);

      router.stop();
    });
  });

  describe("a plugin registered earlier ends a transition in its own hook", () => {
    const heardLate = [
      "group Router transition",
      "mark router:transition-start:users→home",
      "log [logger-plugin] Transition: users → home",
    ];

    it("a cancel heard before its start is one line, the second in a row too", async () => {
      const { router, output, navigateHome } =
        await abortedIn("onTransitionStart");

      await navigateHome();

      expect(output).toStrictEqual([
        "warn [logger-plugin] Transition cancelled",
        ...heardLate,
      ]);

      await navigateHome();

      expect(output).toStrictEqual([
        "warn [logger-plugin] Transition cancelled",
        "groupEnd undefined",
        ...heardLate,
      ]);

      router.stop();
    });

    it("a not-found commit after it is one line, and stop() closes the group left open", async () => {
      const { router, output, navigateHome } =
        await abortedIn("onTransitionStart");

      await navigateHome();
      output.length = 0;
      router.navigateToNotFound("/nowhere");

      expect(output).toStrictEqual(["log [logger-plugin] Transition success"]);

      output.length = 0;
      router.stop();

      expect(output).toStrictEqual([
        "groupEnd undefined",
        "mark router:stop",
        "measure router:lifetime",
        "log [logger-plugin] Router stopped",
      ]);
    });

    it("the next transition opens a group of its own, and no mark is left of the one before", async () => {
      const { router, output, navigateHome } =
        await abortedIn("onTransitionStart");

      await navigateHome();
      output.length = 0;
      await router.navigate("users", {}, {}, { reload: true });

      expect(output).toStrictEqual([
        "groupEnd undefined",
        ...transition("users", "users"),
      ]);
      expect(buffered()).toStrictEqual(["router:start"]);

      router.stop();
    });

    it("a leave approval heard after the cancel leaves no mark", async () => {
      const { router, output, navigateHome } = await abortedIn(
        "onTransitionLeaveApprove",
      );

      await navigateHome();

      expect(output).toStrictEqual([
        ...heardLate,
        "mark router:transition-cancel:users→home",
        "measure router:transition-cancelled:users→home",
        "warn [logger-plugin] Transition cancelled (T)",
        "groupEnd undefined",
        "log [logger-plugin] Leave approved",
      ]);

      router.stop();
    });

    it("a stop() heard before its start is not measured from a lifetime that has ended", async () => {
      const output = captureOutput();
      const router = makeRouter();
      let stops = false;

      router.usePlugin(() => ({
        onStart: () => {
          if (stops) {
            router.stop();
          }
        },
      }));
      router.usePlugin(loggerPluginFactory(TIMED));
      await router.start("/");
      router.stop();
      output.length = 0;
      stops = true;
      await router.start("/").catch(noop);

      expect(output).toStrictEqual([
        "log [logger-plugin] Router stopped",
        "mark router:start",
        "log [logger-plugin] Router started",
      ]);
    });
  });

  it("CONTROL: the tables hold their rows", () => {
    expect(TABLES).toHaveLength(4);
    expect(LEVELS).toHaveLength(4);
    expect(ENDS).toHaveLength(2);
    expect(INTERVALS).toHaveLength(2);
    expect(WINDOWS).toHaveLength(2);
  });
});
