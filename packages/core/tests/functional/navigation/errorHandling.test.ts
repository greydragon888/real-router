import { describe, it, expect, vi } from "vitest";

import {
  createRouter,
  errorCodes,
  events,
  RouterError,
} from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";

import { carries } from "../../helpers";
import { settle } from "../../helpers/thenables";

import type { GuardFn, Router } from "@real-router/core";

/**
 * Transition error-handling (`transition/errorHandling.ts`: failNavigation /
 * asFailure / handleGuardError / routeTransitionError) exercised through the
 * PUBLIC pipeline — `navigate()` with throwing guards. This proves the helpers
 * are actually WIRED into the pipeline (a direct unit call cannot), and every
 * branch is observable:
 *   - the caller's rejection is what the guard threw — an `Error` as it is, any
 *     other value as the `cause` of one — and the router's own `RouterError`
 *     where the router decided;
 *   - an `onTransitionError` plugin observes how `routeTransitionError` routes
 *     the outcome (a cancellation leaves through `CANCEL`, never reaching it; a
 *     genuine error is reported once, `completeTransition`'s own not-found too),
 *     and receives the object the caller does.
 */

const ROUTES = [
  { name: "home", path: "/" },
  { name: "page", path: "/page" },
];

function routerWithActivateGuard(guard: GuardFn): Router {
  const router = createRouter(ROUTES, { defaultRoute: "home" });

  getLifecycleApi(router).addActivateGuard("page", () => guard);

  return router;
}

/** Navigate to `page` and return the rejected error (or undefined if resolved). */
async function navigateError(router: Router): Promise<unknown> {
  await router.start("/");

  return router.navigate("page").then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("routeTransitionError — what reaches onTransitionError (via a plugin)", () => {
  it("reports what a guard throws exactly once, as the object the caller gets", async () => {
    const onTransitionError = vi.fn();
    const boom = new Error("boom");
    const router = routerWithActivateGuard(() => {
      throw boom;
    });

    router.usePlugin(() => ({ onTransitionError }));

    await expect(navigateError(router)).resolves.toBe(boom);

    expect(onTransitionError).toHaveBeenCalledTimes(1);

    const [toState, fromState, error] = onTransitionError.mock.calls[0];

    expect(toState.name).toBe("page");
    expect(fromState.name).toBe("home");
    expect(error).toBe(boom);
  });

  it("reports the router's own refusal (CANNOT_ACTIVATE) exactly once, as the object the caller gets", async () => {
    const onTransitionError = vi.fn();
    const router = routerWithActivateGuard(() => false);

    router.usePlugin(() => ({ onTransitionError }));

    const error = await navigateError(router);

    expect(error).toBeInstanceOf(RouterError);
    expect(error).toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
      segment: "page",
    });
    expect(onTransitionError).toHaveBeenCalledTimes(1);
    expect(onTransitionError.mock.calls[0][2]).toBe(error);
  });

  it("a guard's AbortError on its live navigation is a failure — reported once", async () => {
    const onTransitionError = vi.fn();
    const aborted = new DOMException("aborted", "AbortError");
    const router = routerWithActivateGuard(() => {
      throw aborted;
    });

    router.usePlugin(() => ({ onTransitionError }));

    await expect(navigateError(router)).resolves.toBe(aborted);

    expect(onTransitionError).toHaveBeenCalledTimes(1);
    expect(onTransitionError.mock.calls[0][2]).toBe(aborted);
  });

  it("reports ROUTE_NOT_FOUND once when a route vanishes mid-transition", async () => {
    // The target route is removed while an async activation guard is pending.
    // completeTransition then sees `!hasRoute` and throws ROUTE_NOT_FOUND on a
    // navigation the machine still carries, and the exit sends its one FAIL.
    const onTransitionError = vi.fn();
    const router = createRouter(ROUTES, { defaultRoute: "home" });

    router.usePlugin(() => ({ onTransitionError }));

    let enterGuard!: () => void;
    const entered = new Promise<void>((resolve) => {
      enterGuard = resolve;
    });
    let releaseGuard!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGuard = resolve;
    });

    getLifecycleApi(router).addActivateGuard("page", () => async () => {
      enterGuard();
      await gate;

      return true;
    });

    await router.start("/");

    const pending = router.navigate("page").then(
      () => undefined,
      (error: unknown) => error as RouterError,
    );

    await entered; // guard is now suspended
    getRoutesApi(router).remove("page"); // target route disappears
    releaseGuard();

    const error = await pending;

    expect(error?.code).toBe(errorCodes.ROUTE_NOT_FOUND);
    expect(onTransitionError).toHaveBeenCalledTimes(1);
    expect(onTransitionError.mock.calls[0][2]).toBe(error);
  });
});

/** Names a `DOMException` carries: the one a cancelled `fetch` rejects with, and another. */
const DOM_NAMES = ["AbortError", "NotFoundError"] as const;

/** Errors of a guard's own. */
const OWN_ERRORS: readonly (readonly [label: string, thrown: Error])[] = [
  ["an Error", new Error("raw")],
  [
    "a RouterError",
    new RouterError(errorCodes.TRANSITION_ERR, {
      message: "boom",
      extra: "field",
    }),
  ],
];

describe("handleGuardError — a DOMException is a guard failure, whatever its name", () => {
  it("the table registers its cells", () => {
    expect(DOM_NAMES).toHaveLength(2);
  });

  it.each(DOM_NAMES)("the caller gets the %s the guard threw", async (name) => {
    const thrown = new DOMException("nope", name);

    await expect(
      navigateError(
        routerWithActivateGuard(() => {
          throw thrown;
        }),
      ),
    ).resolves.toBe(thrown);
  });
});

describe("handleGuardError — explicit RouterError(TRANSITION_CANCELLED) is preserved", () => {
  it("a guard that throws RouterError(TRANSITION_CANCELLED) keeps that code (not re-coded to CANNOT_ACTIVATE)", async () => {
    // A guard that throws RouterError(TRANSITION_CANCELLED) is explicitly
    // signalling a quiet cancel — the one spelling a guard has for it.
    // It must NOT be re-coded to CANNOT_ACTIVATE (#933), otherwise the quiet
    // cancel turns into a reported transition error.
    const onTransitionError = vi.fn();
    const cancel = new RouterError(errorCodes.TRANSITION_CANCELLED);
    const router = routerWithActivateGuard(() => {
      throw cancel;
    });

    router.usePlugin(() => ({ onTransitionError }));

    await expect(navigateError(router)).resolves.toBe(cancel);

    expect(cancel.code).toBe(errorCodes.TRANSITION_CANCELLED);
    expect(onTransitionError).not.toHaveBeenCalled();
  });
});

describe("handleGuardError — a guard's own error reaches the caller as thrown (#3088)", () => {
  it("the table registers its cells", () => {
    expect(OWN_ERRORS).toHaveLength(2);
  });

  it.each(OWN_ERRORS)("%s", async (_label, thrown) => {
    const before = {
      ...Object.getOwnPropertyDescriptors(thrown),
      message: thrown.message,
    };

    await expect(
      navigateError(
        routerWithActivateGuard(() => {
          throw thrown;
        }),
      ),
    ).resolves.toBe(thrown);

    // The guard may still own the instance, so nothing is written onto it.
    expect({
      ...Object.getOwnPropertyDescriptors(thrown),
      message: thrown.message,
    }).toStrictEqual(before);
  });
});

describe("a guard that fails and a guard that refuses arrive apart (#3088)", () => {
  class AuthError extends Error {
    override name = "AuthError";
  }

  const FAILURES: readonly (readonly [
    label: string,
    thrown: Error,
    raise: (thrown: Error) => Promise<boolean>,
  ])[] = [
    [
      "throws its AuthError",
      new AuthError("not signed in"),
      (thrown) => {
        throw thrown;
      },
    ],
    [
      "rejects with what fetch rejects with",
      new TypeError("Failed to fetch"),
      (thrown) => Promise.reject(thrown),
    ],
  ];

  /** Navigates to `page` past `guard`: what each party received, and the log. */
  async function navigatePast(
    guard: GuardFn,
    handled: boolean,
  ): Promise<{ caller: unknown; heard: unknown[]; lines: string[] }> {
    const heard: unknown[] = [];
    const lines: string[] = [];
    const router = createRouter(ROUTES, {
      defaultRoute: "home",
      logger: {
        level: "none",
        callbackIgnoresLevel: true,
        callback: (_level, context, message) => {
          lines.push(`[${context}] ${message}`);
        },
      },
    });

    getLifecycleApi(router).addActivateGuard("page", () => guard);
    router.usePlugin(() => ({
      onTransitionError: (_toState, _fromState, error) => {
        heard.push(error);
      },
    }));
    getPluginApi(router).addEventListener(
      events.TRANSITION_ERROR,
      (_toState, _fromState, error) => {
        heard.push(error);
      },
    );
    await router.start("/");

    const navigation = router.navigate("page");
    const caller = handled
      ? await navigation.catch((error: unknown) => error)
      : undefined;

    await settle();
    router.dispose();

    return { caller, heard, lines };
  }

  it("the table registers its cells", () => {
    expect(FAILURES).toHaveLength(2);
  });

  it.each(FAILURES)(
    "a guard that %s: the caller, the hook and the listener get that object, and the log one line",
    async (_label, thrown, raise) => {
      const { caller, heard, lines } = await navigatePast(
        () => raise(thrown),
        true,
      );

      expect(caller).toBe(thrown);
      expect(heard).toHaveLength(2);
      expect(heard.every((error) => error === thrown)).toBe(true);
      expect(lines).toStrictEqual(["[router] Unexpected navigation error"]);
    },
  );

  it.each(FAILURES)(
    "a guard that %s, in a navigation nobody handles: the same line, once",
    async (_label, thrown, raise) => {
      const { heard, lines } = await navigatePast(() => raise(thrown), false);

      expect(heard).toHaveLength(2);
      expect(lines).toStrictEqual(["[router] Unexpected navigation error"]);
    },
  );

  it("CONTROL — a guard that returns false: the router's refusal, and no line", async () => {
    const { caller, heard, lines } = await navigatePast(() => false, true);

    expect(caller).toMatchObject({ code: errorCodes.CANNOT_ACTIVATE });
    expect(heard).toHaveLength(2);
    expect(heard.every((error) => error === caller)).toBe(true);
    expect(lines).toStrictEqual([]);
  });
});

describe("handleGuardError — another navigation's end is re-coded on a copy (#1606)", () => {
  // The cached rejection errors (SAME_STATES / ROUTER_NOT_STARTED) are
  // module-level singletons shared by every router in the process. A guard that
  // merely awaits a navigation rejecting with one of them lets the rejection
  // propagate into handleGuardError, which must NOT rewrite the singleton's
  // code in place — that would poison every later consumer of the same error
  // class, across routers (SSR: across requests).

  it("a fresh SAME_STATES rejection keeps its code after a guard awaited one", async () => {
    const router = createRouter(ROUTES, { defaultRoute: "home" });

    getLifecycleApi(router).addActivateGuard("page", () => async () => {
      await router.navigate("home"); // same state → rejects with the cached SAME_STATES error

      return true;
    });

    await router.start("/");
    await router.navigate("page").catch(() => {});

    const fresh = await router.navigate("home").then(
      () => undefined,
      (error: unknown) => error as RouterError,
    );

    expect(fresh?.code).toBe(errorCodes.SAME_STATES);
    expect(fresh?.message).toBe(errorCodes.SAME_STATES);
  });

  it("a fresh ROUTE_NOT_FOUND rejection keeps its code after a guard awaited one", async () => {
    const router = createRouter(ROUTES, { defaultRoute: "home" });

    getLifecycleApi(router).addActivateGuard("page", () => async () => {
      await router.navigate("missing-route"); // → rejects with ROUTE_NOT_FOUND

      return true;
    });

    await router.start("/");
    await router.navigate("page").catch(() => {});

    const fresh = await router.navigate("missing-route").then(
      () => undefined,
      (error: unknown) => error as RouterError,
    );

    expect(fresh?.code).toBe(errorCodes.ROUTE_NOT_FOUND);
  });

  it("a guard on one router does not poison ROUTER_NOT_STARTED for ANOTHER router", async () => {
    // The blast radius is the process, not the router: the singleton lives at
    // module scope, so one router's guard corrupting it would rewrite the
    // error every OTHER router (e.g. an SSR per-request clone) rejects with.
    const cold = createRouter(ROUTES);
    const router = createRouter(ROUTES, { defaultRoute: "home" });

    getLifecycleApi(router).addActivateGuard("page", () => async () => {
      await cold.navigate("home"); // not started → rejects with the cached ROUTER_NOT_STARTED error

      return true;
    });

    await router.start("/");
    await router.navigate("page").catch(() => {});

    const fresh = await cold.navigate("home").then(
      () => undefined,
      (error: unknown) => error as RouterError,
    );

    expect(fresh?.code).toBe(errorCodes.ROUTER_NOT_STARTED);
  });

  it("the end of a navigation the guard awaited: the caller gets a copy carrying the phase's code", async () => {
    const router = createRouter(
      [...ROUTES, { name: "closed", path: "/closed" }],
      { defaultRoute: "home" },
    );
    const other = createRouter([
      { name: "home", path: "/" },
      { name: "closed", path: "/closed", canActivate: () => () => false },
    ]);
    let end: unknown;

    getLifecycleApi(router).addActivateGuard("page", () => async () => {
      try {
        await other.navigate("closed");
      } catch (error) {
        end = error;

        throw error;
      }

      return true;
    });

    await other.start("/");

    const error = await navigateError(router);

    expect(error).not.toBe(end);
    expect(error).toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
      message: errorCodes.CANNOT_ACTIVATE,
      // The refused segment is the OTHER navigation's: the copy keeps it.
      segment: "closed",
    });
    expect((error as Error).stack).toBe((end as Error).stack);

    router.dispose();
    other.dispose();
  });

  it("re-codes an end that carries no stack", async () => {
    // A stack is not guaranteed on an Error (e.g. Error.stackTraceLimit = 0
    // environments); the copy must not choke on its absence.
    const other = createRouter([
      { name: "home", path: "/" },
      { name: "closed", path: "/closed", canActivate: () => () => false },
    ]);

    await other.start("/");

    const error = await navigateError(
      routerWithActivateGuard(async () => {
        try {
          await other.navigate("closed");
        } catch (error_) {
          delete (error_ as { stack?: string }).stack;

          throw error_;
        }

        return true;
      }),
    );

    expect(error).toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
      stack: "",
    });

    other.dispose();
  });
});

describe("failNavigation — a failure before the announce reaches its observers (#3088)", () => {
  /** A router on `home` whose forward callback raises `error()`, and what its observers hear. */
  async function forwarding(error: () => unknown): Promise<{
    router: Router;
    heard: unknown[][];
  }> {
    const router = createRouter([
      ...ROUTES,
      {
        name: "fwd",
        path: "/fwd",
        forwardTo: (): never => {
          throw error();
        },
      },
    ]);
    const heard: unknown[][] = [];

    await router.start("/");

    router.usePlugin(() => ({
      onTransitionStart: (toState) => {
        heard.push(["start", toState.name]);
      },
      onTransitionCancel: (toState) => {
        heard.push(["cancel", toState.name]);
      },
      onTransitionError: (toState, fromState, error_) => {
        heard.push(["error", toState?.name, fromState?.name, error_]);
      },
    }));

    return { router, heard };
  }

  it("what a forwardTo callback throws: once, as the object the caller gets", async () => {
    const notReady = new TypeError("the dependency is not ready");
    const { router, heard } = await forwarding(() => notReady);

    await expect(router.navigate("fwd")).rejects.toBe(notReady);

    expect(heard).toStrictEqual([["error", undefined, "home", notReady]]);
    expect(heard[0]?.[3]).toBe(notReady);

    router.dispose();
  });

  it("a quiet cancel raised before the announce reaches the caller, and no observer", async () => {
    const cancel = new RouterError(errorCodes.TRANSITION_CANCELLED);
    const { router, heard } = await forwarding(() => cancel);

    await expect(router.navigate("fwd")).rejects.toBe(cancel);

    expect(heard).toStrictEqual([]);

    router.dispose();
  });
});

describe("failNavigation — a refusal core raises before the announce, at every door (#3088)", () => {
  /** What core refuses with no start, and the code it refuses with. */
  const REFUSALS: readonly (readonly [
    label: string,
    code: string,
    defaultRoute: unknown,
    refused: (router: Router) => Promise<unknown>,
  ])[] = [
    [
      "navigate(), the state already current",
      errorCodes.SAME_STATES,
      undefined,
      (router) => router.navigate("home"),
    ],
    [
      "navigate(), a route the tree lacks",
      errorCodes.ROUTE_NOT_FOUND,
      undefined,
      (router) => router.navigate("gone"),
    ],
    [
      "navigateToDefault(), no defaultRoute",
      errorCodes.ROUTE_NOT_FOUND,
      undefined,
      (router) => router.navigateToDefault(),
    ],
    [
      "navigateToDefault(), a defaultRoute that resolves to an empty name",
      errorCodes.ROUTE_NOT_FOUND,
      () => "",
      (router) => router.navigateToDefault(),
    ],
    [
      "navigateToDefault(), a defaultRoute that resolves to no name",
      errorCodes.ROUTE_NOT_FOUND,
      () => 42,
      (router) => router.navigateToDefault(),
    ],
    [
      "navigateToState(), a route the tree lacks",
      errorCodes.ROUTE_NOT_FOUND,
      undefined,
      (router) =>
        getPluginApi(router).navigateToState({
          ...router.getState()!,
          name: "gone",
        }),
    ],
    [
      "navigateToState(), a query key in `params`",
      errorCodes.WRONG_CHANNEL,
      undefined,
      (router) =>
        getPluginApi(router).navigateToState({
          ...getPluginApi(router).makeState("list"),
          params: { page: "2" },
        }),
    ],
  ];

  it("the table registers its cells", () => {
    expect(REFUSALS).toHaveLength(7);
  });

  it.each(REFUSALS)(
    "%s: the observers get the caller's object, once",
    async (_label, code, defaultRoute, refused) => {
      const router = createRouter(
        [...ROUTES, { name: "list", path: "/list?page" }],
        {
          defaultRoute: defaultRoute as string,
          logger: { level: "none" },
        },
      );
      const heard: unknown[][] = [];

      await router.start("/");
      router.usePlugin(() => ({
        onTransitionError: (_toState, fromState, error) => {
          heard.push([fromState?.name, error]);
        },
      }));

      const failure: unknown = await refused(router).catch(
        (error: unknown) => error,
      );

      expect(failure).toMatchObject({ code });
      expect(heard).toHaveLength(1);
      expect(heard[0][0]).toBe("home");
      expect(heard[0][1]).toBe(failure);

      router.dispose();
    },
  );

  it("on a router that has not started, the observers hear no ROUTER_NOT_STARTED, and hear a refusal raised before it", async () => {
    const router = createRouter(ROUTES, { logger: { level: "none" } });
    const heard: unknown[] = [];

    router.usePlugin(() => ({
      onTransitionError: (_toState, _fromState, error) => {
        heard.push(error);
      },
    }));

    await expect(router.navigate("home")).rejects.toMatchObject({
      code: errorCodes.ROUTER_NOT_STARTED,
    });

    expect(heard).toStrictEqual([]);

    const failure: unknown = await router
      .navigateToDefault()
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: errorCodes.ROUTE_NOT_FOUND });
    expect(heard).toHaveLength(1);
    expect(heard[0]).toBe(failure);

    router.dispose();
  });
});

describe("cached rejection errors lock their fields (#1606 backstop)", () => {
  it("an in-place write to a caught cached error throws instead of silently corrupting the process", async () => {
    const router = createRouter(ROUTES); // deliberately NOT started

    const caught = await router.navigate("home").then(
      () => undefined,
      (error: unknown) => error as RouterError,
    );

    expect(caught?.code).toBe(errorCodes.ROUTER_NOT_STARTED);

    // The instance is a process-wide singleton: a strict-mode write must throw
    // (sloppy-mode writes become silent no-ops) — either way the corruption
    // cannot reach the next consumer of the same error class.
    expect(() => {
      caught!.code = "X";
    }).toThrow(TypeError);
  });
});

describe("asFailure — what a guard throws reaches the caller as an Error (#3088)", () => {
  it("an Error keeps the cause it was thrown with", async () => {
    const thrown = new Error("x", { cause: "root-cause" });

    await expect(
      navigateError(
        routerWithActivateGuard(() => {
          throw thrown;
        }),
      ),
    ).resolves.toBe(thrown);

    expect(thrown.cause).toBe("root-cause");
  });

  it("an Error thrown without a cause is given none", async () => {
    const thrown = new Error("x");

    await navigateError(
      routerWithActivateGuard(() => {
        throw thrown;
      }),
    );

    expect("cause" in thrown).toBe(false);
  });

  it("an object that is not an Error is the cause of one, and none of its fields are copied", async () => {
    const thrown = {
      segment: "INJECTED",
      path: "/injected",
      code: "HACK",
      kept: "v",
    };
    const error = await navigateError(
      routerWithActivateGuard(() => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- a thrown non-Error is the subject
        throw thrown;
      }),
    );

    expect(error).toSatisfy(carries(thrown));

    for (const field of Object.keys(thrown)) {
      expect(error).not.toHaveProperty(field);
    }
  });

  it("a thrown thenable does not make the rejection thenable (#947)", async () => {
    // eslint-disable-next-line unicorn/no-thenable -- a thrown thenable is the subject
    const thrown = { then: () => {} };
    const router = routerWithActivateGuard(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- as above
      throw thrown;
    });

    await router.start("/");

    // Capture the rejection WITHOUT returning it from the handler: a thenable
    // returned into a resolving position is assimilated, and a no-op `then`
    // would hang the test.
    let caught: unknown;

    await router.navigate("page").then(
      () => undefined,
      (error: unknown) => {
        caught = error;
      },
    );

    expect(caught).toSatisfy(carries(thrown));
    expect(caught).not.toHaveProperty("then");
  });

  it("a primitive is the cause of an Error", async () => {
    const error = await navigateError(
      routerWithActivateGuard(() => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- a thrown primitive is the subject
        throw "just a string";
      }),
    );

    expect(error).toSatisfy(carries("just a string"));
  });
});
