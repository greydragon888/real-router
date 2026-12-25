import { describe, expect, it, vi } from "vitest";

import {
  createRouter,
  errorCodes,
  events,
  UNKNOWN_ROUTE,
} from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";

import type {
  NavigationOptions,
  Route,
  Router,
  RouterError,
  State,
} from "@real-router/core";

/**
 * `replace()` called from inside a `TRANSITION_SUCCESS` dispatch — a plugin's
 * `onTransitionSuccess`, a `TRANSITION_SUCCESS` listener, a `router.subscribe`
 * listener — commits its revalidation there, and every listener of the event
 * hears the committed state once the dispatch it was called from returns, before
 * `navigate()` settles (#3192). A listener of that deferred announcement may
 * call `replace()` again, and its announcement is deferred in turn. A commit equal
 * by value to the announcement before it is not announced, so a listener that
 * applies the same table again stops.
 */

const START: Route[] = [
  { name: "a", path: "/a" },
  { name: "b", path: "/b" },
];

/** `b`'s path handed to a route that admits it. */
const TO_Z: Route[] = [
  { name: "a", path: "/a" },
  { name: "z", path: "/b" },
];

/** `b` kept, with a default param its path does not print. */
const KEPT_X: Route[] = [
  { name: "a", path: "/a" },
  { name: "b", path: "/b", defaultParams: { x: "1" } },
];

interface Asked {
  count: number;
}

interface Arm {
  /** The batch, its refusing guard counting into `asked`. */
  readonly batch: (asked: Asked) => Route[];
  /** The route the revalidation lands on — the row's control. */
  readonly lands: string;
  /** How many times the new owner's guard is asked — the row's control. */
  readonly asked: number;
}

const ARMS: Record<string, Arm> = {
  "the active route removed": {
    batch: () => [{ name: "a", path: "/a" }],
    lands: UNKNOWN_ROUTE,
    asked: 0,
  },
  "its path handed to a route that admits it": {
    batch: () => TO_Z,
    lands: "z",
    asked: 0,
  },
  "its path handed to a route that refuses it": {
    batch: (asked) => [
      { name: "a", path: "/a" },
      {
        name: "z",
        path: "/b",
        canActivate: () => () => {
          asked.count += 1;

          return false;
        },
      },
    ],
    lands: UNKNOWN_ROUTE,
    asked: 1,
  },
  "the route kept, its params changed": {
    batch: () => KEPT_X,
    lands: "b",
    asked: 0,
  },
};

type Install = (router: Router, act: () => void) => void;

const CALLERS: Record<string, Install> = {
  "a plugin's onTransitionSuccess": (router, act) => {
    router.usePlugin(() => ({
      onTransitionSuccess: (toState) => {
        if (toState.name === "b") {
          act();
        }
      },
    }));
  },
  "a TRANSITION_SUCCESS listener": (router, act) => {
    getPluginApi(router).addEventListener(
      events.TRANSITION_SUCCESS,
      (toState) => {
        if (toState.name === "b") {
          act();
        }
      },
    );
  },
  "a router.subscribe listener": (router, act) => {
    router.subscribe(({ route }) => {
      if (route.name === "b") {
        act();
      }
    });
  },
};

const CELLS = Object.keys(ARMS).flatMap((arm) =>
  Object.keys(CALLERS).map((caller) => [arm, caller] as const),
);

/**
 * Both sides of the bound on deferred announcements: 100 are made, and a 101st
 * commit is dropped and reported.
 */
const BOUND = [
  { commits: 100, reported: false },
  { commits: 101, reported: true },
];

/**
 * Two modules each replace() the tree once on the same announcement: the second
 * commit is compared with the one the first made, not with the state being
 * announced. `heard` is the params of every announcement, in order.
 */
const TWO_MODULES = [
  {
    second: "the first one's table",
    tables: [KEPT_X, KEPT_X],
    heard: ["{}", '{"x":"1"}'],
  },
  {
    second: "the table from before the first one's",
    tables: [KEPT_X, START],
    heard: ["{}", '{"x":"1"}', "{}"],
  },
];

interface Heard {
  readonly hook: State[];
  readonly listener: State[];
  readonly subscriber: State[];
}

/** One observer per channel the event reaches. */
function observe(router: Router): Heard {
  const heard: Heard = { hook: [], listener: [], subscriber: [] };

  router.usePlugin(() => ({
    onTransitionSuccess: (toState) => {
      heard.hook.push(toState);
    },
  }));
  getPluginApi(router).addEventListener(
    events.TRANSITION_SUCCESS,
    (toState) => {
      heard.listener.push(toState);
    },
  );
  router.subscribe(({ route }) => {
    heard.subscriber.push(route);
  });

  return heard;
}

/** What a state names, without what the commit attached to it. */
const valueOf = ({ name, path, params, search }: State) => ({
  name,
  path,
  params,
  search,
});

const lastOf = (heard: Heard) => ({
  hook: heard.hook.at(-1),
  listener: heard.listener.at(-1),
  subscriber: heard.subscriber.at(-1),
});

describe("replace() inside a TRANSITION_SUCCESS dispatch (#3192)", () => {
  it("the tables hold every arm, every caller, both second tables and both sides of the bound", () => {
    expect(Object.keys(ARMS)).toHaveLength(4);
    expect(CELLS).toHaveLength(12);
    expect(TWO_MODULES).toHaveLength(2);
    expect(BOUND).toHaveLength(2);
  });

  it.each(CELLS)(
    "%s, called from %s: every listener ends on the committed state",
    async (armName, callerName) => {
      const arm = ARMS[armName];
      const asked: Asked = { count: 0 };
      const router = createRouter(START);

      await router.start("/a");

      const early = observe(router);
      // The caller also hears its own revalidation when that keeps the route,
      // so it replaces on its first call only.
      let replaced = 0;

      CALLERS[callerName](router, () => {
        if (replaced === 0) {
          getRoutesApi(router).replace(arm.batch(asked));
          replaced += 1;
        }
      });

      const late = observe(router);

      await router.navigate("b");

      const state = router.getState()!;

      expect({
        lands: state.name,
        asked: asked.count,
        replaced,
      }).toStrictEqual({
        lands: arm.lands,
        asked: arm.asked,
        replaced: 1,
      });
      // The arm's revalidation committed a state other than the outer one.
      expect(valueOf(state)).not.toStrictEqual(valueOf(early.subscriber[0]));
      expect({ early: lastOf(early), late: lastOf(late) }).toStrictEqual({
        early: { hook: state, listener: state, subscriber: state },
        late: { hook: state, listener: state, subscriber: state },
      });

      router.dispose();
    },
  );

  it("a listener hears the outer state first, then the revalidated one, with the revalidation's fromState and opts", async () => {
    const router = createRouter(START);

    await router.start("/a");

    const opts: NavigationOptions[] = [];
    const names: [string, string | undefined][] = [];

    getPluginApi(router).addEventListener(
      events.TRANSITION_SUCCESS,
      (toState, fromState, options) => {
        names.push([toState.name, fromState?.name]);
        opts.push(options);
      },
    );
    router.subscribe(({ route }) => {
      if (route.name === "b") {
        getRoutesApi(router).replace(TO_Z);
      }
    });

    await router.navigate("b");

    expect({ names, last: opts.at(-1) }).toStrictEqual({
      names: [
        ["b", "a"],
        ["z", "b"],
      ],
      last: { replace: true, revalidate: true },
    });

    router.dispose();
  });

  it("a replace() from a listener of navigateToNotFound()'s announcement is announced before the call returns", async () => {
    const router = createRouter(START);

    await router.start("/a");

    const heard: string[] = [];

    router.subscribe(({ route }) => {
      heard.push(route.name);

      if (route.name === UNKNOWN_ROUTE) {
        getRoutesApi(router).replace([
          ...START,
          { name: "nope", path: "/nope" },
        ]);
      }
    });

    router.navigateToNotFound("/nope");

    expect({ heard, state: router.getState()?.name }).toStrictEqual({
      heard: [UNKNOWN_ROUTE, "nope"],
      state: "nope",
    });

    router.dispose();
  });

  it("a replace() from a listener of a deferred announcement is deferred in turn", async () => {
    const router = createRouter(START);

    await router.start("/a");

    const heard: string[] = [];

    router.subscribe(({ route }) => {
      heard.push(route.name);
    });
    router.subscribe(({ route }) => {
      if (route.name === "b") {
        getRoutesApi(router).replace(TO_Z);
      } else if (route.name === "z") {
        getRoutesApi(router).replace([{ name: "a", path: "/a" }]);
      }
    });

    await router.navigate("b");

    expect({ heard, state: router.getState()?.name }).toStrictEqual({
      heard: ["b", "z", UNKNOWN_ROUTE],
      state: UNKNOWN_ROUTE,
    });

    router.dispose();
  });

  it("a listener of a deferred announcement may not navigate, and may mutate the route tree", async () => {
    const router = createRouter(START);

    await router.start("/a");

    const outcomes: Record<string, string> = {};
    const attempt = (door: string, call: () => void) => {
      try {
        call();
        outcomes[door] = "accepted";
      } catch (error) {
        outcomes[door] = (error as RouterError).code;
      }
    };

    router.subscribe(({ route }) => {
      if (route.name === "b") {
        getRoutesApi(router).replace(TO_Z);
      } else if (route.name === "z") {
        attempt("navigate", () => {
          router.navigate("a").catch(() => undefined);
        });
        attempt("add", () => {
          getRoutesApi(router).add({ name: "late", path: "/late" });
        });
      }
    });

    await router.navigate("b");

    expect(outcomes).toStrictEqual({
      navigate: errorCodes.REENTRANT_NAVIGATION,
      add: "accepted",
    });

    router.dispose();
  });

  it("a commit equal by value to the last deferred announcement is not announced again", async () => {
    const router = createRouter(START);

    await router.start("/a");

    const heard: [string, string | undefined][] = [];

    router.subscribe(({ route, previousRoute }) => {
      heard.push([route.name, previousRoute?.name]);
    });

    // Three modules apply their tables on the same navigation: the first hands
    // `/b` to `z`, the second and the third apply one table that removes `z`.
    const tables = [
      TO_Z,
      [{ name: "a", path: "/a" }],
      [{ name: "a", path: "/a" }],
    ];

    for (const table of tables) {
      router.subscribe(({ route }) => {
        if (route.name === "b") {
          getRoutesApi(router).replace(table);
        }
      });
    }

    await router.navigate("b");

    expect(heard).toStrictEqual([
      ["b", "a"],
      ["z", "b"],
      [UNKNOWN_ROUTE, "z"],
    ]);

    router.dispose();
  });

  it.each(TWO_MODULES)(
    "two modules replace() the tree on one announcement, the second applying $second: each commit is compared with the one before it",
    async ({ tables, heard: expected }) => {
      const router = createRouter(START);

      await router.start("/a");

      const heard: string[] = [];

      router.subscribe(({ route }) => {
        heard.push(JSON.stringify(route.params));
      });

      for (const table of tables) {
        let applied = false;

        router.subscribe(({ route }) => {
          if (!applied && route.name === "b") {
            applied = true;
            getRoutesApi(router).replace(table);
          }
        });
      }

      await router.navigate("b");

      expect({
        heard,
        state: JSON.stringify(router.getState()?.params),
      }).toStrictEqual({ heard: expected, state: expected.at(-1) });

      router.dispose();
    },
  );

  it("a commit that changes only the URL is announced", async () => {
    const router = createRouter([
      { name: "a", path: "/a" },
      { name: "b", path: "/b?q&r" },
    ]);

    await router.start("/a");

    const paths: string[] = [];
    let replaced = false;

    router.subscribe(({ route }) => {
      paths.push(route.path);
    });
    router.subscribe(() => {
      if (!replaced) {
        replaced = true;
        // The same query params, declared in another order.
        getRoutesApi(router).replace([
          { name: "a", path: "/a" },
          { name: "b", path: "/b?r&q" },
        ]);
      }
    });

    await router.navigate("b", {}, { q: "1", r: "2" });

    expect({ paths, state: router.getState()?.path }).toStrictEqual({
      paths: ["/b?q=1&r=2", "/b?r=2&q=1"],
      state: "/b?r=2&q=1",
    });

    router.dispose();
  });

  it.each(Object.keys(ARMS))(
    "%s, by a listener that applies the table on every announcement: it hears the revalidation and stops",
    async (armName) => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const arm = ARMS[armName];
      const router = createRouter(START);

      await router.start("/a");

      const heard: string[] = [];
      let calls = 0;

      router.subscribe(({ route }) => {
        heard.push(route.name);

        if (calls < 1000) {
          calls += 1;
          getRoutesApi(router).replace(arm.batch({ count: 0 }));
        }
      });

      await router.navigate("b");

      expect({ heard, calls, logged: errorSpy.mock.calls }).toStrictEqual({
        heard: ["b", arm.lands],
        calls: 2,
        logged: [],
      });

      errorSpy.mockRestore();
      router.dispose();
    },
  );

  it("nothing deferred is announced after a listener stops the router", async () => {
    const router = createRouter(START);

    await router.start("/a");

    const heard: string[] = [];

    router.subscribe(({ route }) => {
      heard.push(route.name);
    });
    router.subscribe(({ route }) => {
      if (route.name === "b") {
        getRoutesApi(router).replace(TO_Z);
        getRoutesApi(router).replace([{ name: "a", path: "/a" }]);
      } else if (route.name === "z") {
        router.stop();
      }
    });

    await router.navigate("b");

    expect({ heard, active: router.isActive() }).toStrictEqual({
      heard: ["b", "z"],
      active: false,
    });

    router.dispose();
  });

  it.each(BOUND)(
    "a listener that commits $commits times in one dispatch is reported: $reported, and the router keeps working",
    async ({ commits, reported }) => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const router = createRouter(START);

      await router.start("/a");

      const states: State[] = [];
      let calls = 0;

      // Hands `/b` to `z` on `b`, back to `b` on `z`: every commit differs from
      // the announcement before it.
      router.subscribe(({ route }) => {
        states.push(route);

        if (calls < commits) {
          calls += 1;
          getRoutesApi(router).replace(route.name === "b" ? TO_Z : START);
        }
      });

      await router.navigate("b");

      const settled = {
        heard: states.length,
        current: states.at(-1) === router.getState(),
        reported: errorSpy.mock.calls.some((call) =>
          String(call[0]).startsWith(
            "[router] TRANSITION_SUCCESS listeners keep committing",
          ),
        ),
      };

      await router.navigate("a");

      // Listeners hear the outer state and 100 deferred ones either way; past
      // the bound they stay on the state before the dropped commit.
      expect({
        ...settled,
        next: states.slice(settled.heard).map(({ name }) => name),
      }).toStrictEqual({
        heard: 101,
        current: !reported,
        reported,
        next: ["a"],
      });

      errorSpy.mockRestore();
      router.dispose();
    },
  );

  it("a throw out of a dispatch drops what was deferred, and the next navigation is announced", async () => {
    // The error sink itself throws — a console that fails a test on an error
    // does — so the listener's throw escapes the dispatch.
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation((line: unknown) => {
        if (String(line).startsWith("[router] Error in listener")) {
          throw new Error("console.error");
        }
      });
    const router = createRouter(START);

    await router.start("/a");

    const heard: string[] = [];

    router.subscribe(({ route }) => {
      heard.push(route.name);

      if (route.name === "b") {
        getRoutesApi(router).replace(TO_Z);
      }
    });
    router.subscribe(({ route }) => {
      if (route.name === "b") {
        throw new Error("listener");
      }
    });

    await router.navigate("b").catch(() => undefined);
    await router.navigate("a");

    expect({ heard, state: router.getState()?.name }).toStrictEqual({
      heard: ["b", "a"],
      state: "a",
    });

    errorSpy.mockRestore();
    router.dispose();
  });

  it("an announcement equal by value to the one being dispatched is not repeated, so the listener that caused it stops", async () => {
    const router = createRouter([
      { name: "a", path: "/a" },
      { name: "admin", path: "/admin" },
      { name: "logout", path: "/logout" },
    ]);

    await router.start("/a");

    const heard: string[] = [];
    let calls = 0;

    router.subscribe(({ route }) => {
      heard.push(route.name);

      // Calls replace() on every announcement of `logout`, and `logout` is in
      // the new table, so its revalidation commits a state equal to the one
      // being announced, which is not announced again.
      if (route.name === "logout" && calls < 10) {
        calls += 1;
        getRoutesApi(router).replace([
          { name: "a", path: "/a" },
          { name: "logout", path: "/logout" },
        ]);
      }
    });

    await router.navigate("logout");

    expect({
      calls,
      heard,
      admin: getRoutesApi(router).has("admin"),
    }).toStrictEqual({
      calls: 1,
      heard: ["logout"],
      admin: false,
    });

    router.dispose();
  });
});
