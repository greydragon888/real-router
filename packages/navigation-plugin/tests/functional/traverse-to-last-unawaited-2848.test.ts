import { createRouter, RouterError } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import {
  describeValue,
  handedPromiseCells,
  leftBehind,
  linesLogger,
} from "../../../core/tests/helpers/handedPromiseCells";
import { MockNavigation } from "../helpers/mockNavigation";
import { createMockNavigationBrowser, noop } from "../helpers/testUtils";

import type {
  PolicyEnv,
  PolicyOutcome,
} from "../../../core/tests/helpers/handedPromiseCells";
import type { Route, Router } from "@real-router/core";
import type { NavigationBrowser } from "@real-router/navigation-plugin";

/**
 * An application drops the promise `router.traverseToLast()` hands it — a
 * "← Back to the list" button calls it without `await` — and the promise keeps
 * the policy of class D′ (#2848, #3195), driven through core's harness
 * `handedPromiseCells`:
 *
 * - the navigation's own outcome leaves what `router.navigate()` leaves for it:
 *   nothing for an expected refusal or cancel, core's one line for an
 *   unexpected error, and no unhandled rejection for either;
 * - a refusal raised before the navigation starts is logged once, by the
 *   router's logger, unless the caller handles it before yielding —
 *   `start()`'s policy — and is not unhandled;
 * - an awaiting caller still gets the rejection, and no refusal is thrown
 *   synchronously.
 */

const NET_LINE = "error [navigation-plugin] Unexpected traverseToLast error";
const NAVIGATION_LINE = "error [router] Unexpected navigation error";

interface Env extends PolicyEnv {
  readonly router: Router;
  /** The route the call traverses to. */
  readonly target: string;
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
    readonly target?: string;
  } = {},
): Env {
  const lines: string[] = [];
  const router = createRouter(
    createRoutes(options.refuse ?? { print: false, decode: false }),
    { logger: linesLogger(lines) },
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

  return { router, lines, target: options.target ?? "users.list" };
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
  const env = createEnv({ refuse, target: "users.view" });

  await env.router.start("/users/view/1");
  await env.router.navigate("home");
  env.lines.length = 0;
  refuse[refusal] = true;

  return env;
}

/** `onHome`, then `arrange` on its router. */
const homeThen =
  (arrange: (router: Router) => void) => async (): Promise<Env> => {
    const env = await onHome();

    arrange(env.router);

    return env;
  };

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

/** An outcome of the navigation the call starts. */
const NAVIGATION_OUTCOMES: readonly PolicyOutcome<Env>[] = [
  {
    name: "a canDeactivate guard refuses",
    arrange: homeThen((router) => {
      getLifecycleApi(router).addDeactivateGuard("home", () => () => false);
    }),
    rejection: "CANNOT_DEACTIVATE",
  },
  {
    name: "a canDeactivate guard refuses asynchronously",
    arrange: homeThen((router) => {
      getLifecycleApi(router).addDeactivateGuard(
        "home",
        () => () => Promise.resolve(false),
      );
    }),
    rejection: "CANNOT_DEACTIVATE",
  },
  {
    name: "a canDeactivate guard throws",
    arrange: homeThen((router) => {
      getLifecycleApi(router).addDeactivateGuard("home", () => () => {
        throw new Error("guard failed");
      });
    }),
    rejection: "Error: guard failed",
    line: `${NAVIGATION_LINE} — Error: guard failed`,
  },
  {
    name: "a canActivate guard of the target refuses",
    arrange: homeThen((router) => {
      getLifecycleApi(router).addActivateGuard("users.list", () => () => false);
    }),
    rejection: "CANNOT_ACTIVATE",
  },
  {
    name: "stop() cancels it while a guard holds it",
    arrange: homeThen((router) => {
      holdLeave(router);
    }),
    after: (env) => {
      env.router.stop();
    },
    rejection: "CANCELLED",
  },
  {
    name: "the router has not started",
    arrange: async () => {
      const mock = new MockNavigation("http://localhost/users/list");

      await mock.historyPushState("http://localhost/home").finished;

      return createEnv({ mock });
    },
    rejection: "NOT_STARTED",
  },
  {
    name: "a leave listener rejects (an unexpected error)",
    arrange: homeThen((router) => {
      router.subscribeLeave(() => Promise.reject(new Error("leave failed")));
    }),
    rejection: "Error: leave failed",
    line: `${NAVIGATION_LINE} — Error: leave failed`,
  },
];

/** A refusal raised before the navigation starts, which the plugin's net logs. */
const refusal = (
  name: string,
  arrange: () => Promise<Env>,
  rejection: string,
): PolicyOutcome<Env> => ({
  name,
  arrange,
  rejection,
  line: `${NET_LINE} — ${rejection}`,
});

/** The router shows `home`, under a browser `adapt` makes from the mock. */
const homeUnder = (
  adapt: (browser: NavigationBrowser) => NavigationBrowser,
): Promise<Env> => onHome(createEnv({ adapt }));

/** `homeUnder`, with `adapt` given a switch that the browser breaks on once the router shows `home`. */
async function brokenUnder(
  adapt: (
    browser: NavigationBrowser,
    broken: { readonly on: boolean },
  ) => NavigationBrowser,
): Promise<Env> {
  const broken = { on: false };
  const env = await homeUnder((browser) => adapt(browser, broken));

  broken.on = true;

  return env;
}

/** A check at `navigateToState:entry` that throws `thrown`. */
const checkThrowing = (thrown: unknown) =>
  homeThen((router) => {
    getPluginApi(router).addCheck("navigateToState:entry", () => {
      throw thrown;
    });
  });

const REFUSALS: readonly PolicyOutcome<Env>[] = [
  refusal(
    "no history entry for the route",
    () => onHome(createEnv({ target: "users.view" })),
    'Error: No history entry for route "users.view"',
  ),
  refusal(
    "a browser with no current entry",
    () =>
      homeUnder((browser) =>
        Object.defineProperty<NavigationBrowser>(
          { ...browser },
          "currentEntry",
          { get: () => null },
        ),
      ),
    'Error: [navigation-plugin] Cannot determine direction for traverseToLast("users.list"): browser.currentEntry is null. The plugin must be started before calling traverseToLast.',
  ),
  refusal(
    "a browser whose entries cannot be read",
    () =>
      brokenUnder((browser, broken) =>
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
      ),
    "Error: entries refused",
  ),
  refusal(
    "a browser whose current entry cannot be read",
    () =>
      brokenUnder((browser, broken) =>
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
      ),
    "Error: currentEntry refused",
  ),
  // `matchPath` keeps the source path when its rewrite throws, so the entry is
  // read, and the lookup's own print of its state is what throws.
  refusal(
    "a route that cannot print the state an entry decodes",
    () => behindView("print"),
    "Error: encodeParams refused",
  ),
  // `entryToState` lets a throw of `matchPath` through to the lookup: making
  // `matchPath` total on its input belongs to core (#3017).
  refusal(
    "a route codec refuses an entry the lookup reads",
    () => behindView("decode"),
    "Error: decodeParams refused",
  ),
  refusal(
    "a check at navigateToState:entry refuses",
    checkThrowing(new Error("check refused")),
    "Error: check refused",
  ),
  refusal(
    "a check throws a value that is not an Error",
    checkThrowing("check refused, as a string"),
    "check refused, as a string",
  ),
];

handedPromiseCells<Env>({
  place: "router.traverseToLast()",
  call: (env) => env.router.traverseToLast(env.target),
  outcomes: [...NAVIGATION_OUTCOMES, ...REFUSALS],
});

describe("a navigation that supersedes it leaves what it leaves for navigate() (#2848)", () => {
  // Core writes a line of its own for the scenario, which the harness's
  // dropped cell would read as the place's: the control is navigate()'s.
  it("a newer navigation supersedes it while a guard holds it", async () => {
    const supersede = async (
      call: (router: Router) => Promise<unknown>,
    ): Promise<unknown> => {
      const env = await onHome();
      const held = holdLeave(env.router);

      return leftBehind(env, () => {
        void call(env.router);
        void env.router.navigate("users.view", { id: "1" });
        held.release(true);
      });
    };

    const control = await supersede((router) => router.navigate("users.list"));
    const handed = await supersede((router) =>
      router.traverseToLast("users.list"),
    );

    expect(control).toStrictEqual({
      unhandled: [],
      lines: [
        expect.stringMatching(
          /^warn \[router\] Concurrent navigation detected/,
        ),
      ],
    });
    expect(handed).toStrictEqual(control);
  });
});

describe("a refusal raised before the navigation takes start()'s policy (#2848)", () => {
  it.each(REFUSALS)(
    "$name: handled, it is not logged, and the handler gets it",
    async ({ arrange, rejection }) => {
      const env = await arrange();
      const caught: string[] = [];
      const left = await leftBehind(env, () => {
        env.router.traverseToLast(env.target).catch((error: unknown) => {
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
    const left = await leftBehind(env, () => {
      const off = env.router.subscribe(() => {
        off();
        thrown.push(
          syncThrowOf(() => env.router.traverseToLast("users.list")) ?? "none",
        );
      });

      void env.router.navigate("users.view", { id: "1" });
    });

    expect(thrown).toStrictEqual(["none"]);
    expect(left).toStrictEqual({
      unhandled: [],
      lines: [`${NET_LINE} — REENTRANT_NAVIGATION`],
    });
  });

  it("an awaiting caller gets the plugin's refusal as a plain Error", async () => {
    const { router } = await onHome();
    const refused: unknown = await router.traverseToLast("users.view").then(
      () => "fulfilled",
      (error: unknown) => error,
    );

    expect(refused).toBeInstanceOf(Error);
    expect(refused).not.toBeInstanceOf(RouterError);
    expect((refused as Error).message).toBe(
      'No history entry for route "users.view"',
    );
  });
});
