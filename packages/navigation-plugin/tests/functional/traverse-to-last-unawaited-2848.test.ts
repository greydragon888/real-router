import { createRouter, RouterError } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";
import { describe, expect, it, vi } from "vitest";

import { navigationPluginFactory } from "../../src";
import { MockNavigation } from "../helpers/mockNavigation";
import { createMockNavigationBrowser, noop } from "../helpers/testUtils";

import type { NavigationBrowser } from "../../src/types";
import type { Route, Router } from "@real-router/core";

/**
 * An application drops the promise `router.traverseToLast()` hands it — a
 * "← Back to the list" button calls it without `await` — and the promise keeps
 * core's policy for a navigation's promise (#2848, class D′ #3195):
 *
 * - the navigation's own outcome leaves behind what `router.navigate()` leaves
 *   for it: nothing for an expected refusal or cancel, core's one line for an
 *   unexpected error, and no unhandled rejection for either;
 * - a refusal raised before the navigation starts is logged once, by the
 *   router's logger, unless the caller handles it before yielding —
 *   `start()`'s policy — and is not unhandled;
 * - an awaiting caller still gets the rejection, and no refusal is thrown
 *   synchronously.
 */

const NET_LINE = "error [navigation-plugin] Unexpected traverseToLast error";

interface Env {
  readonly router: Router;
  readonly lines: string[];
}

/** A rejection or a logged detail, as a cell prints it. */
function describeValue(value: unknown): string {
  if (value instanceof RouterError) {
    return value.code;
  }

  return value instanceof Error
    ? `${value.name}: ${value.message}`
    : String(value);
}

interface Refuse {
  print: boolean;
  decode: boolean;
}

/**
 * The routes, with `users.view` refusing to decode its URL while
 * `refuse.decode` holds and to print its state while `refuse.print` holds.
 */
function createRoutes(refuse: Refuse): Route[] {
  return [
    {
      name: "users",
      path: "/users",
      children: [
        {
          name: "view",
          path: "/view/:id",
          decodeParams: (channels) => {
            if (refuse.decode) {
              throw new Error("decodeParams refused");
            }

            return channels;
          },
          encodeParams: (channels) => {
            if (refuse.print) {
              throw new Error("encodeParams refused");
            }

            return channels;
          },
        },
        { name: "list", path: "/list" },
      ],
    },
    { name: "home", path: "/home" },
    { name: "index", path: "/" },
  ];
}

function createEnv(
  options: {
    readonly mock?: MockNavigation;
    readonly refuse?: Refuse;
    readonly adapt?: (browser: NavigationBrowser) => NavigationBrowser;
  } = {},
): Env {
  const lines: string[] = [];
  const router = createRouter(
    createRoutes(options.refuse ?? { print: false, decode: false }),
    {
      logger: {
        level: "none",
        callbackIgnoresLevel: true,
        callback: (level, context, message, detail?: unknown) => {
          lines.push(
            detail === undefined
              ? `${level} [${context}] ${message}`
              : `${level} [${context}] ${message} — ${describeValue(detail)}`,
          );
        },
      },
    },
  );
  const browser = createMockNavigationBrowser(
    options.mock ?? new MockNavigation("http://localhost/"),
  );

  router.usePlugin(
    navigationPluginFactory(
      {},
      options.adapt ? options.adapt(browser) : browser,
    ),
  );

  return { router, lines };
}

/** The router shows `home`, and a `users.list` entry is behind it. */
async function onHome(env: Env = createEnv()): Promise<Env> {
  await env.router.start("/users/list");
  await env.router.navigate("home");
  env.lines.length = 0;

  return env;
}

/**
 * The router shows `home`, a `users.view` entry is behind it, and its route
 * refuses from then on.
 */
async function behindView(refusal: keyof Refuse): Promise<Env> {
  const refuse: Refuse = { print: false, decode: false };
  const env = createEnv({ refuse });

  await env.router.start("/users/view/1");
  await env.router.navigate("home");
  env.lines.length = 0;
  refuse[refusal] = true;

  return env;
}

interface Left {
  readonly unhandled: readonly string[];
  readonly lines: readonly string[];
}

/**
 * Runs `act` and reports what is left 20 ms later: the rejections the platform
 * saw unhandled — vitest's listener is detached meanwhile, so one is a value
 * here rather than a failed run — and the lines the router's logger and the
 * console wrote. An outcome later than the window belongs to no cell: a row a
 * timer holds needs a longer one.
 */
async function leftBehind(
  env: Env,
  act: (router: Router) => void,
): Promise<Left> {
  const unhandled: string[] = [];
  const printed: string[] = [];
  const previous = process.listeners("unhandledRejection");
  const consoles = (["error", "warn"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      printed.push(
        `console.${method} ${args.map((arg) => describeValue(arg)).join(" ")}`,
      );
    }),
  );
  const onUnhandled = (reason: unknown): void => {
    unhandled.push(describeValue(reason));
  };

  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", onUnhandled);

  try {
    act(env.router);
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    process.off("unhandledRejection", onUnhandled);

    for (const listener of previous) {
      process.on("unhandledRejection", listener);
    }

    for (const spy of consoles) {
      spy.mockRestore();
    }
  }

  return { unhandled, lines: [...env.lines, ...printed] };
}

/**
 * What `call` throws synchronously, or `undefined`. A promise it returns is
 * dropped: the caller asks about the synchronous channel alone.
 */
function syncThrowOf(call: () => unknown): unknown {
  try {
    call();
  } catch (error: unknown) {
    return error;
  }

  return undefined;
}

/** A call the application drops: `traverseToLast`, or `navigate` as the control. */
type Call = (router: Router) => void;

const traverse: Call = (router) => {
  void router.traverseToLast("users.list");
};

const navigate: Call = (router) => {
  void router.navigate("users.list");
};

/**
 * A guard on `home` that holds every leave until `release()` answers the
 * latest one.
 */
function holdLeave(router: Router): { release: (answer: boolean) => void } {
  const held = { release: noop as (answer: boolean) => void };

  getLifecycleApi(router).addDeactivateGuard(
    "home",
    () => () =>
      new Promise<boolean>((resolve) => {
        held.release = resolve;
      }),
  );

  return held;
}

/** An outcome of the navigation the call starts, and how a cell reaches it. */
const OUTCOMES: readonly {
  readonly name: string;
  readonly env?: () => Promise<Env>;
  readonly drive: (router: Router, call: Call) => void;
  /** The lines the control leaves: none, unless the row names them. */
  readonly lines?: readonly unknown[];
}[] = [
  {
    name: "a canDeactivate guard refuses",
    drive: (router, call) => {
      getLifecycleApi(router).addDeactivateGuard("home", () => () => false);
      call(router);
    },
  },
  {
    name: "a canDeactivate guard refuses asynchronously",
    drive: (router, call) => {
      getLifecycleApi(router).addDeactivateGuard(
        "home",
        () => () => Promise.resolve(false),
      );
      call(router);
    },
  },
  {
    name: "a canDeactivate guard throws",
    drive: (router, call) => {
      getLifecycleApi(router).addDeactivateGuard("home", () => () => {
        throw new Error("guard failed");
      });
      call(router);
    },
  },
  {
    name: "a canActivate guard of the target refuses",
    drive: (router, call) => {
      getLifecycleApi(router).addActivateGuard("users.list", () => () => false);
      call(router);
    },
  },
  {
    name: "a newer navigation supersedes it while a guard holds it",
    drive: (router, call) => {
      const held = holdLeave(router);

      call(router);
      void router.navigate("users.view", { id: "1" });
      held.release(true);
    },
    lines: [
      expect.stringMatching(/^warn \[router\] Concurrent navigation detected/),
    ],
  },
  {
    name: "stop() cancels it while a guard holds it",
    drive: (router, call) => {
      holdLeave(router);
      call(router);
      router.stop();
    },
  },
  {
    name: "the router has not started",
    env: async () => {
      const mock = new MockNavigation("http://localhost/users/list");

      await mock.historyPushState("http://localhost/home").finished;

      return createEnv({ mock });
    },
    drive: (router, call) => {
      call(router);
    },
  },
  {
    name: "a leave listener rejects (an unexpected error)",
    drive: (router, call) => {
      router.subscribeLeave(() => Promise.reject(new Error("leave failed")));
      call(router);
    },
    lines: ["error [router] Unexpected navigation error — Error: leave failed"],
  },
];

describe("an unawaited traverseToLast() leaves behind what navigate() does (#2848)", () => {
  it.each(OUTCOMES)("$name", async ({ env = onHome, drive, lines = [] }) => {
    const control = await leftBehind(await env(), (router) => {
      drive(router, navigate);
    });
    const handed = await leftBehind(await env(), (router) => {
      drive(router, traverse);
    });

    expect(control).toStrictEqual({ unhandled: [], lines });
    expect(handed).toStrictEqual(control);
  });

  it("the window sees a rejection nobody handles and a console line written in it", async () => {
    const left = await leftBehind(await onHome(), () => {
      void Promise.reject(new Error("dropped"));
      console.error("a console line");
    });

    expect(left).toStrictEqual({
      unhandled: ["Error: dropped"],
      lines: ["console.error a console line"],
    });
  });
});

/** A refusal raised before the navigation starts. */
const REFUSALS: readonly {
  readonly name: string;
  readonly env?: () => Promise<Env>;
  readonly call: (router: Router) => Promise<unknown>;
  readonly rejection: string;
}[] = [
  {
    name: "no history entry for the route",
    call: (router) => router.traverseToLast("users.view"),
    rejection: 'Error: No history entry for route "users.view"',
  },
  {
    name: "a browser with no current entry",
    env: () =>
      onHome(
        createEnv({
          adapt: (browser) =>
            Object.defineProperty<NavigationBrowser>(
              { ...browser },
              "currentEntry",
              { get: () => null },
            ),
        }),
      ),
    call: (router) => router.traverseToLast("users.list"),
    rejection:
      'Error: [navigation-plugin] Cannot determine direction for traverseToLast("users.list"): browser.currentEntry is null. The plugin must be started before calling traverseToLast.',
  },
  {
    name: "a browser whose entries cannot be read",
    env: async () => {
      const broken = { on: false };
      const env = await onHome(
        createEnv({
          adapt: (browser) =>
            Object.defineProperty<NavigationBrowser>(
              {
                ...browser,
                entries: () => {
                  if (broken.on) {
                    throw new Error("entries refused");
                  }

                  return browser.entries();
                },
              },
              "currentEntry",
              { get: () => browser.currentEntry },
            ),
        }),
      );

      broken.on = true;

      return env;
    },
    call: (router) => router.traverseToLast("users.list"),
    rejection: "Error: entries refused",
  },
  {
    name: "a browser whose current entry cannot be read",
    env: async () => {
      const broken = { on: false };
      const env = await onHome(
        createEnv({
          adapt: (browser) =>
            Object.defineProperty<NavigationBrowser>(
              { ...browser },
              "currentEntry",
              {
                get: () => {
                  if (broken.on) {
                    throw new Error("currentEntry refused");
                  }

                  return browser.currentEntry;
                },
              },
            ),
        }),
      );

      broken.on = true;

      return env;
    },
    call: (router) => router.traverseToLast("users.list"),
    rejection: "Error: currentEntry refused",
  },
  {
    // `matchPath` keeps the source path when its rewrite throws, so the entry
    // is read, and the lookup's own print of its state is what throws.
    name: "a route that cannot print the state an entry decodes",
    env: () => behindView("print"),
    call: (router) => router.traverseToLast("users.view"),
    rejection: "Error: encodeParams refused",
  },
  {
    // `entryToState` lets a throw of `matchPath` through to the lookup:
    // making `matchPath` total on its input belongs to core (#3017).
    name: "a route codec refuses an entry the lookup reads",
    env: () => behindView("decode"),
    call: (router) => router.traverseToLast("users.view"),
    rejection: "Error: decodeParams refused",
  },
  {
    name: "a check at navigateToState:entry refuses",
    env: async () => {
      const env = await onHome();

      getPluginApi(env.router).addCheck("navigateToState:entry", () => {
        throw new Error("check refused");
      });

      return env;
    },
    call: (router) => router.traverseToLast("users.list"),
    rejection: "Error: check refused",
  },
  {
    name: "a check throws a value that is not an Error",
    env: async () => {
      const env = await onHome();

      getPluginApi(env.router).addCheck("navigateToState:entry", () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- the value a check throws reaches the caller as thrown
        throw "check refused, as a string";
      });

      return env;
    },
    call: (router) => router.traverseToLast("users.list"),
    rejection: "check refused, as a string",
  },
];

describe("a refusal raised before the navigation takes start()'s policy (#2848)", () => {
  it.each(REFUSALS)(
    "$name: dropped, it is logged once and is not unhandled",
    async ({ env = onHome, call, rejection }) => {
      const left = await leftBehind(await env(), (router) => {
        void call(router);
      });

      expect(left).toStrictEqual({
        unhandled: [],
        lines: [`${NET_LINE} — ${rejection}`],
      });
    },
  );

  it.each(REFUSALS)(
    "$name: handled, it is not logged, and the handler gets it",
    async ({ env = onHome, call, rejection }) => {
      const caught: string[] = [];
      const left = await leftBehind(await env(), (router) => {
        call(router).catch((error: unknown) => {
          caught.push(describeValue(error));
        });
      });

      expect(left).toStrictEqual({ unhandled: [], lines: [] });
      expect(caught).toStrictEqual([rejection]);
    },
  );

  it("a call from a router listener is refused through the same net, not thrown", async () => {
    const env = await onHome();
    const thrown: unknown[] = [];
    const left = await leftBehind(env, (router) => {
      const off = router.subscribe(() => {
        off();
        thrown.push(
          syncThrowOf(() => router.traverseToLast("users.list")) ?? "none",
        );
      });

      void router.navigate("users.view", { id: "1" });
    });

    expect(thrown).toStrictEqual(["none"]);
    expect(left).toStrictEqual({
      unhandled: [],
      lines: [`${NET_LINE} — REENTRANT_NAVIGATION`],
    });
  });

  it("an awaiting caller gets the plugin's refusal as a plain Error", async () => {
    const { router } = await onHome();
    const refusal: unknown = await router.traverseToLast("users.view").then(
      () => "fulfilled",
      (error: unknown) => error,
    );

    expect(refusal).toBeInstanceOf(Error);
    expect(refusal).not.toBeInstanceOf(RouterError);
    expect((refusal as Error).message).toBe(
      'No history entry for route "users.view"',
    );
  });
});

describe("a caller that holds the promise (#2848)", () => {
  it("an awaiting caller gets the navigation's refusal and its unexpected error", async () => {
    const refusing = await onHome();
    const failing = await onHome();

    getLifecycleApi(refusing.router).addDeactivateGuard(
      "home",
      () => () => false,
    );
    failing.router.subscribeLeave(() =>
      Promise.reject(new Error("leave failed")),
    );

    const outcomes = await Promise.all(
      [refusing, failing].map(({ router }) =>
        router.traverseToLast("users.list").then(
          () => "fulfilled",
          (error: unknown) => describeValue(error),
        ),
      ),
    );

    expect(outcomes).toStrictEqual([
      "CANNOT_DEACTIVATE",
      "Error: leave failed",
    ]);
  });
});
