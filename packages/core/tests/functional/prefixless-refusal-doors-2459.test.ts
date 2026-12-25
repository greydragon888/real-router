import { describe, expect, it } from "vitest";

import {
  createRouter,
  errorCodes,
  events,
  RouterError,
} from "@real-router/core";
import {
  cloneRouter,
  getDependenciesApi,
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";

import { getInternals } from "../../src/internals";
import { labelOf } from "../helpers";
import { writeLikeTools } from "../helpers/toolWrites";

/**
 * Every refusal a caller can reach names something they can look up (#1845).
 *
 * `message-prefix-authority-1845` judges the SOURCE — it walks `throw new
 * X(<literal>)` in `src` and asks which prefix the literal opens with. This file
 * asks the other half, and it is the half #2459 turned on: drive the DOOR and
 * read what the caller actually sees. A message can be prefixed at one raiser
 * and reached through a second door that prefixes it differently, and the
 * source walk cannot see that.
 *
 * ⚑ Every row below was measured before it was written — each is a door that
 * PRINTS the message, not one inferred from the file the raiser lives in. Three
 * of them refuted a guess while the register was being adjudicated: `cloneRouter`
 * takes the bag as its SECOND POSITIONAL argument (a `{ dependencies }` wrapper
 * is silently installed as a key), `addEventListener` is on `PluginApi` rather
 * than the facade, and `subscribe` cannot reach `Duplicate listener` at all
 * because it wraps the caller's function in a fresh closure per call.
 * A fourth: the logger family's second door is `cloneRouter`'s THIRD argument,
 * not `RouterLogger.configure` — that method exists on the class and not on the
 * `RouterLogger` interface `getInternals` hands out, so a caller cannot type it.
 */

const ROUTES = [{ name: "home", path: "/" }];

/** The message a door printed, or `NO THROW` when it did not refuse. */
const refusalFrom = (door: () => unknown): string => {
  try {
    door();

    return "NO THROW";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

/** Whether a tool's writes into `error` throw, as `writeLikeTools` makes them. */
const closedToTools = (error: unknown): boolean => {
  try {
    writeLikeTools(error);

    return false;
  } catch {
    return true;
  }
};

/**
 * What a door's refusal says about a tool writing into it (#2775), as a fact
 * rather than a branch. `refused` is the control: a row that stops refusing
 * measures nothing, and would otherwise pass this cell for ever.
 */
const openFactOf = (
  door: () => unknown,
): { readonly refused: boolean; readonly closed: boolean } => {
  try {
    door();

    return { refused: false, closed: false };
  } catch (error) {
    return { refused: true, closed: closedToTools(error) };
  }
};

const getterBag = () => ({
  get a() {
    return 1;
  },
});

/** [door, the refusal it prints] */
const DOORS: readonly (readonly [string, () => unknown])[] = [
  // ── dependency bag: every door, one raiser ───────────────────────────────
  ["createRouter(deps)", () => createRouter(ROUTES, {}, 42 as never)],
  [
    "getDependenciesApi().setAll()",
    () => {
      getDependenciesApi(createRouter(ROUTES)).setAll(42 as never);
    },
  ],
  ["cloneRouter(deps)", () => cloneRouter(createRouter(ROUTES), 42 as never)],
  [
    "createRouter(deps with getter)",
    () => createRouter(ROUTES, {}, getterBag() as never),
  ],
  [
    "getDependenciesApi().setAll(getter)",
    () => {
      getDependenciesApi(createRouter(ROUTES)).setAll(getterBag());
    },
  ],
  [
    "cloneRouter(deps with getter)",
    () => cloneRouter(createRouter(ROUTES), getterBag() as never),
  ],
  [
    "cloneRouter(dependencyOverrides)",
    () =>
      cloneRouter(createRouter(ROUTES), undefined, {
        dependencyOverrides: 42 as never,
      }),
  ],
  [
    "cloneRouter(dependencyOverrides with getter)",
    () =>
      cloneRouter(createRouter(ROUTES), undefined, {
        dependencyOverrides: getterBag(),
      }),
  ],
  // ── logger config: the constructor and the handed-out logger ─────────────
  ["createRouter(logger)", () => createRouter(ROUTES, { logger: 42 } as never)],
  [
    "cloneRouter(logger override)",
    () =>
      cloneRouter(createRouter(ROUTES), undefined, {
        logger: { nope: 1 },
      } as never),
  ],
  [
    "createRouter(logger.level)",
    () => createRouter(ROUTES, { logger: { level: "nope" } } as never),
  ],
  [
    "createRouter(logger.callback)",
    () => createRouter(ROUTES, { logger: { callback: 42 } } as never),
  ],
  [
    "createRouter(logger.callbackIgnoresLevel)",
    () =>
      createRouter(ROUTES, {
        logger: { callbackIgnoresLevel: 42 },
      } as never),
  ],
  [
    "createRouter(logger unknown key)",
    () => createRouter(ROUTES, { logger: { nope: 1 } } as never),
  ],
  // ── route shape ─────────────────────────────────────────────────────────
  ["createRouter([42])", () => createRouter([42] as never)],
  [
    "getRoutesApi().add(42)",
    () => {
      getRoutesApi(createRouter(ROUTES)).add(42 as never);
    },
  ],
  // ── forwardTo ───────────────────────────────────────────────────────────
  [
    "createRouter(forwardTo: number)",
    () => createRouter([{ name: "a", path: "/a", forwardTo: 42 }] as never),
  ],
  [
    "getRoutesApi().add(forwardTo: number)",
    () => {
      getRoutesApi(createRouter(ROUTES)).add({
        name: "kid",
        path: "/kid",
        forwardTo: 42,
      } as never);
    },
  ],
  [
    "createRouter(forwardTo: async)",
    () =>
      createRouter([
        { name: "a", path: "/a", forwardTo: async () => "home" },
      ] as never),
  ],
  // ── event emitter ───────────────────────────────────────────────────────
  [
    "PluginApi.addEventListener (duplicate)",
    () => {
      const api = getPluginApi(createRouter(ROUTES));
      const listener = () => {};

      api.addEventListener("$$start", listener);
      api.addEventListener("$$start", listener);
    },
  ],
  [
    "PluginApi.addEventListener (limit)",
    () => {
      const api = getPluginApi(
        createRouter(ROUTES, { limits: { maxListeners: 1 } }),
      );

      api.addEventListener("$$start", () => {});
      api.addEventListener("$$start", () => {});
    },
  ],
  [
    "router.subscribe (limit)",
    () => {
      const router = createRouter(ROUTES, {
        limits: { maxListeners: 1 },
      });

      router.subscribe(() => {});
      router.subscribe(() => {});
    },
  ],
  // ── two doors whose message lives in a RouterError options bag, the shape
  //    the source walk reads since #2493 ─────────────────────────────────────
  [
    "getPluginApi().extendRouter (conflict)",
    () => {
      getPluginApi(createRouter(ROUTES)).extendRouter({
        navigate: () => {},
      });
    },
  ],
  [
    "getPluginApi().claimContextNamespace (twice)",
    () => {
      const api = getPluginApi(createRouter(ROUTES));

      api.claimContextNamespace("taken");
      api.claimContextNamespace("taken");
    },
  ],
];

describe("every refusal a caller can reach names a door (#2459)", () => {
  // The floor is what keeps a narrowed table from passing vacuously: drop a row
  // and the count moves, drop them all and this is the only assertion left.
  it("the table still drives every door the register named", () => {
    expect(DOORS).toHaveLength(24);
  });

  it.each(DOORS)(
    "%s hands back an error a tool can write into",
    (_door, open) => {
      expect(openFactOf(open)).toStrictEqual({ refused: true, closed: false });
    },
  );

  it("a helper-built refusal carrying a MESSAGE is open to a tool (the phase branch)", async () => {
    // Construction lives in a private helper, and the throw site marks what it
    // returns. Its channel is asynchronous — the refusal arrives inside
    // `start()` — so it cannot join the table above.
    //
    // ⚠ `#refuseSystemCommit` has TWO returns and this cell drives one. The
    // code-only branch is the cell below; naming the branch here is what keeps
    // the pair from reading as one guard over the whole helper (#2506).
    const router = createRouter(ROUTES);
    let caught: unknown = "NO THROW";

    getPluginApi(router).addInterceptor("start", async (next, path) => {
      try {
        router.navigateToNotFound("/zzz");
      } catch (error) {
        caught = error;
      }

      return next(path);
    });

    await router.start("/");

    expect(caught).toBeInstanceOf(RouterError);
    expect(closedToTools(caught)).toBe(false);
  });

  it("a $$error listener receives a refusal a tool can write into", async () => {
    // The other observation point (#2509). The cells above ask what the CALLER
    // catches, and listeners receive the refusal before the caller does, so
    // watching only the caller cannot say what a listener could do.
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "other", path: "/other" },
    ]);

    getLifecycleApi(router).addDeactivateGuard("home", () => () => false);

    let atListener: { closed: boolean; code: unknown } | undefined;

    getPluginApi(router).addEventListener(
      events.TRANSITION_ERROR,
      // ⚠ Positional, not a payload object: `emitTransitionError` sends
      // `(toState, fromState, error)`.
      (_to: unknown, _from: unknown, error: RouterError | Error) => {
        atListener = { closed: closedToTools(error), code: labelOf(error) };
      },
    );

    await router.start("/");

    let caught: unknown = "NO THROW";

    try {
      router.navigateToNotFound("/zzz");
    } catch (error) {
      caught = error;
    }

    // CONTROL: the listener has to have fired on THIS refusal, or the cell
    // measures nothing.
    expect(atListener?.code).toBe(errorCodes.CANNOT_DEACTIVATE);
    expect(atListener?.closed).toBe(false);
    expect(closedToTools(caught)).toBe(false);
  });

  it("a helper-built refusal carrying only a CODE is open to a tool (the disposed branch)", () => {
    // The same helper's other return: `new RouterError(errorCodes.ROUTER_DISPOSED)`
    // with no message, so its text IS the code (`super(message ?? code)`). A raiser
    // that owns MESSAGE construction never touches it, so the wrapper at the
    // throw is what marks it (#2506).
    //
    // Reached through the bag's `systemCommit`, which COPIES `toState` before
    // the FSM check (#1792), so a getter that disposes the router runs first
    // and the helper takes its `isDisposed()` branch.
    //
    // ⚠ #2387 dissolves the bag; once it lands this cell moves to whichever
    // function carries `systemCommit` then.
    const router = createRouter(ROUTES);
    const disposingState = {
      name: "home",
      path: "/",
      meta: undefined,
      get params(): Record<string, never> {
        router.dispose();

        return {};
      },
    };

    let caught: unknown = "NO THROW";

    try {
      getInternals(router).systemCommit(disposingState as never, undefined, {});
    } catch (error) {
      caught = error;
    }

    // CONTROL: only this branch carries ROUTER_DISPOSED here — anything else means
    // the probe landed on a different refusal, as two drafts of it did.
    expect((caught as RouterError).code).toBe(errorCodes.ROUTER_DISPOSED);
    expect(closedToTools(caught)).toBe(false);
  });

  it.each(DOORS)("%s refuses with a prefix", (_door, open) => {
    const message = refusalFrom(open);

    // CONTROL: a door that did not refuse measured nothing, and a row that
    // silently stops refusing would otherwise pass this file for ever.
    expect(message).not.toBe("NO THROW");
    expect(message).toMatch(/^\[router[\].]/u);
  });
});
