import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { errorCodes } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";

import { captureUnhandledRejections, createTestRouter } from "../../helpers";

import type { Router } from "@real-router/core";

/**
 * #721 fire-and-forget safety, POSITIVE half: navigation methods called without
 * `await` must internally suppress EXPECTED rejections (a suppressed RouterError
 * code) so no process-level `unhandledRejection` leaks
 * and no spurious "Unexpected navigation error" is logged for them. (A genuinely
 * unexpected navigate rejection — e.g. a subscribeLeave listener that throws —
 * is NOT suppressed and DOES log, under the bare "router" channel; start
 * failures log under "router.start", #931.)
 *
 * Suppression lives in `NavigationNamespace` (Step 0 of the two-pipelines RFC),
 * not in the facade: the layer that CREATES a promise is the only one that can
 * tell a fresh rejection from one of its own pre-suppressed singletons. The
 * former `lastSyncResolved`/`lastSyncRejected` side channel is gone — a
 * synchronously-settled navigation now says so by RETURNING a `State`, and the
 * pre-suppressed ones are recognised by IDENTITY (`PRE_SUPPRESSED`).
 *
 * ⚠ The behavioural tests below cannot pin the identity check: dropping it only
 * makes the router attach a redundant `.catch()`, which is invisible to every
 * assertion here (verified by mutation — the whole suite stays green). That
 * property is pinned by COUNTING instead, in the last test of this block.
 */
let router: Router;

describe("#721 fire-and-forget — no unhandledRejection leaks", () => {
  beforeEach(async () => {
    router = createTestRouter();
    await router.start("/home");
  });

  afterEach(() => {
    if (router.isActive()) {
      router.stop();
    }
  });

  it("a cached sync rejection (route not found) does not leak", async () => {
    const leaked = await captureUnhandledRejections(() => {
      void router.navigate("does-not-exist");
    });

    expect(leaked).toStrictEqual([]);
  });

  it("a sync SAME_STATES rejection does not leak", async () => {
    const leaked = await captureUnhandledRejections(() => {
      void router.navigate("home");
    });

    expect(leaked).toStrictEqual([]);
  });

  it("an async guard block (CANNOT_ACTIVATE) does not leak", async () => {
    getLifecycleApi(router).addActivateGuard(
      "users",
      () => () => Promise.resolve(false),
    );

    const leaked = await captureUnhandledRejections(() => {
      void router.navigate("users");
    });

    expect(leaked).toStrictEqual([]);
  });

  it("a cached sync rejection followed by an async rejection does not leak", async () => {
    // The shape that broke under the retired flag: call 1 returned a cached
    // (pre-suppressed) rejection and call 2 an async one. With a flag, call 1
    // could leave it stale-true and call 2 would skip suppression and leak.
    // Under identity there is no state to go stale — call 2's promise is simply
    // not in `PRE_SUPPRESSED` — but the sequence stays pinned: it is the exact
    // ordering that regressed as #721.
    getLifecycleApi(router).addActivateGuard(
      "users",
      () => () => Promise.resolve(false),
    );

    const leaked = await captureUnhandledRejections(() => {
      void router.navigate("does-not-exist"); // cached sync reject
      void router.navigate("users"); // async reject (CANNOT_ACTIVATE)
    });

    expect(leaked).toStrictEqual([]);
  });

  it("a params bag whose getter throws does not leak, and is logged once as an unexpected error", async () => {
    const thrown = new Error("params getter threw");
    const params = {};

    Object.defineProperty(params, "id", {
      enumerable: true,
      get() {
        throw thrown;
      },
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const leaked = await captureUnhandledRejections(() => {
      void router.navigate("users.view", params);
    });

    expect(leaked).toStrictEqual([]);
    expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
      "[router] Unexpected navigation error",
      thrown,
    );

    errorSpy.mockRestore();
  });

  it("a caught rejection of that getter is logged once too, as a throwing search or opts getter is", async () => {
    const thrown = new Error("params getter threw");
    const params = {};

    Object.defineProperty(params, "id", {
      enumerable: true,
      get() {
        throw thrown;
      },
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await router.navigate("users.view", params).catch(() => undefined);

    expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
      "[router] Unexpected navigation error",
      thrown,
    );

    errorSpy.mockRestore();
  });

  it("CONTROL — the same navigate() still rejects with the getter's own error for a caller that awaits it", async () => {
    const thrown = new Error("params getter threw");
    const params = {};

    Object.defineProperty(params, "id", {
      enumerable: true,
      get() {
        throw thrown;
      },
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(router.navigate("users.view", params)).rejects.toBe(thrown);

    errorSpy.mockRestore();
  });

  it("attaches NO second .catch() to a pre-suppressed cached rejection", async () => {
    // The one property in this file that behaviour cannot express. The cached
    // singletons carry a `.catch()` from module load, so they can never raise an
    // `unhandledRejection` — re-suppressing them prevents nothing and only
    // allocates a derived promise (~40 ns, ~12.5% of a SAME_STATES navigate).
    // Dropping the identity check is therefore INVISIBLE to every other
    // assertion here; it is only observable by counting the `.catch()` calls.
    //
    // Counted through the public API, without reaching into core. The singleton
    // is stable across calls (pinned by the identity block below), so the first
    // navigate hands out the very object the second one will reuse, and the
    // receivers of `Promise.prototype.catch` during that second call are
    // recorded, as the next cell does. The singleton is frozen (#2837), so an
    // own `catch` cannot be installed on it instead.
    const cached = router.navigate("home"); // SAME_STATES → the cached singleton
    const original = Promise.prototype.catch;
    const receivers: unknown[] = [];
    let second: Promise<unknown>;

    try {
      Promise.prototype.catch = new Proxy(original, {
        apply(target, thisArg, args: Parameters<typeof original>) {
          receivers.push(thisArg);

          return Reflect.apply(target, thisArg, args);
        },
      });

      second = router.navigate("home");
    } finally {
      Promise.prototype.catch = original;
    }

    expect(second).toBe(cached); // same singleton back
    expect(receivers.filter((seen) => seen === cached)).toHaveLength(0);

    await expect(cached).rejects.toMatchObject({
      code: errorCodes.SAME_STATES,
    });
  });

  it("suppresses navigateToDefault's rejection ONCE, not once per layer", async () => {
    // `navigateToDefault` delegates to the namespace's PRIVATE navigate core.
    // Routing it through the public `navigate` instead would run the
    // fire-and-forget checkpoint twice — once inside, once in its own wrapper —
    // and attach a second, pointless `.catch()` to every default navigation.
    // Behaviour is identical either way (the extra suppression is a no-op), so
    // only counting sees it; measured, the wrong wiring gives 2.
    //
    // The promise is created INSIDE the call, so it cannot be captured first:
    // record every `.catch()` receiver during the call, then count the ones that
    // landed on the promise handed back. A Proxy keeps the receiver a parameter
    // rather than a bare `this`.
    // A local router: the shared one defaults to "home" and is already there,
    // which would answer with the cached SAME_STATES singleton (0 attachments)
    // and measure nothing. The default must be a route it can actually attempt.
    const local = createTestRouter({ defaultRoute: "users" });

    await local.start("/home");
    getLifecycleApi(local).addActivateGuard(
      "users",
      () => () => Promise.resolve(false),
    );

    const original = Promise.prototype.catch;
    const receivers: unknown[] = [];
    let returned: Promise<unknown>;

    try {
      Promise.prototype.catch = new Proxy(original, {
        apply(target, thisArg, args: Parameters<typeof original>) {
          receivers.push(thisArg);

          return Reflect.apply(target, thisArg, args);
        },
      });

      returned = local.navigateToDefault();
    } finally {
      Promise.prototype.catch = original;
    }

    expect(receivers.filter((seen) => seen === returned)).toHaveLength(1);

    await expect(returned).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    local.stop();
  });
});

/**
 * #1605 — `start()`'s own half of the same contract.
 *
 * The suppressor used to be attached at the BOTTOM of `start()`, below an early
 * `return Promise.reject(CACHED_ALREADY_STARTED_ERROR)`. So the one rejection
 * that leaves the method first was the one nothing covered: a second, unawaited
 * `start()` raised an `unhandledRejection`, which under Node 22+'s default
 * `--unhandled-rejections=throw` terminates the process — with a stack pointing
 * at the cached error's module constant, not at the caller.
 *
 * Fixed the way Step 0 fixed the navigate family: ONE checkpoint per public
 * method, so no return site can be missed. These tests pin both halves — that
 * nothing leaks, and that a caller's own no-op is not reported as a fault.
 */
describe("#1605 fire-and-forget — start()", () => {
  it("a second, unawaited start() does not leak an unhandledRejection", async () => {
    const router = createTestRouter();

    await router.start("/home");

    const leaked = await captureUnhandledRejections(() => {
      void router.start("/home");
    });

    router.stop();

    expect(leaked).toStrictEqual([]);
  });

  it("stays silent — ALREADY_STARTED is a caller-owned outcome, not a fault", async () => {
    const router = createTestRouter();

    await router.start("/home");

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    void router.start("/home");

    // One macrotask: the start settles, and core judges it unsubscribed,
    // before the timer fires.
    await new Promise((resolve) => setTimeout(resolve, 0));

    const messages = errorSpy.mock.calls.map((call) => String(call[0]));

    errorSpy.mockRestore();
    router.stop();

    expect(messages).toStrictEqual([]);
  });

  it("still rejects for an awaiting caller", async () => {
    const router = createTestRouter();

    await router.start("/home");

    await expect(router.start("/home")).rejects.toMatchObject({
      code: errorCodes.ROUTER_ALREADY_STARTED,
    });

    router.stop();
  });
});

// #1184: the zero-allocation cached-rejection fast path
// (CACHED_SAME_STATES_REJECTION / CACHED_NOT_STARTED_REJECTION,
// NavigationNamespace/constants.ts) returns a
// SHARED singleton promise + error per rejection class. Every other test compares
// by VALUE (.rejects.toMatchObject({ code })), so silently replacing a singleton
// with a per-call `Promise.reject(new RouterError(...))` — losing BOTH the
// optimization AND the #721 pre-suppression contract (the singleton is what
// `PRE_SUPPRESSED` recognises, so a per-call reject would silently start paying
// for a `.catch()` again) — passes the whole suite. Pin IDENTITY through the
// public API: two triggering navigations return the SAME promise + error ref.
// This also pins that the facade hands the singleton back UNWRAPPED: wrapping it
// in a fresh promise would break `toBe` here.
describe("cached-rejection identity (#1184 — zero-alloc fast path)", () => {
  it("SAME_STATES: two same-state navigations return the SAME promise + error instance", async () => {
    const router = createTestRouter();

    await router.start("/home");

    const r1 = router.navigate("home");
    const r2 = router.navigate("home");

    expect(r1).toBe(r2); // CACHED_SAME_STATES_REJECTION singleton

    const [error1, error2] = await Promise.all([
      r1.catch((error: unknown) => error),
      r2.catch((error: unknown) => error),
    ]);

    expect(error1).toBe(error2); // CACHED_SAME_STATES_ERROR singleton
    expect((error1 as { code?: string }).code).toBe(errorCodes.SAME_STATES);

    router.stop();
  });

  it("ROUTER_NOT_STARTED: two pre-start navigations return the SAME promise + error instance", async () => {
    const router = createTestRouter();

    const r1 = router.navigate("users");
    const r2 = router.navigate("users");

    expect(r1).toBe(r2); // CACHED_NOT_STARTED_REJECTION singleton

    const [error1, error2] = await Promise.all([
      r1.catch((error: unknown) => error),
      r2.catch((error: unknown) => error),
    ]);

    expect(error1).toBe(error2); // CACHED_NOT_STARTED_ERROR singleton
    expect((error1 as { code?: string }).code).toBe(
      errorCodes.ROUTER_NOT_STARTED,
    );

    router.dispose();
  });

  /**
   * ⚑ INVERTED, not deleted (#1785). This class LEFT the fast path, and the
   * assertion says so rather than going quiet: an error that names the route a
   * caller asked for cannot be a process-wide singleton, because the singleton
   * would have to carry every caller's name at once. The pin still exists for
   * the reason the block comment above gives — the change had to be deliberate,
   * and it now has to STAY deliberate in the other direction: re-sharing the
   * instance to win back the allocation reds this cell.
   *
   * ⚠ The two classes above keep the fast path and keep their cells. Neither has
   * a per-call name to carry, and `SAME_STATES` is the only one of the three on a
   * user-rate path — re-clicking the active link — while arriving HERE means the
   * application named a route it never registered.
   */
  it("ROUTE_NOT_FOUND: two unknown-route navigations each carry their OWN error", async () => {
    const router = createTestRouter({ allowNotFound: false });

    await router.start("/home");

    const r1 = router.navigate("nonexistent.route");
    const r2 = router.navigate("other.missing.route");

    expect(r1).not.toBe(r2);

    const [error1, error2] = await Promise.all([
      r1.catch((error: unknown) => error),
      r2.catch((error: unknown) => error),
    ]);

    expect(error1).not.toBe(error2);
    expect(error1).toMatchObject({
      code: errorCodes.ROUTE_NOT_FOUND,
      routeName: "nonexistent.route",
    });
    expect(error2).toMatchObject({
      code: errorCodes.ROUTE_NOT_FOUND,
      routeName: "other.missing.route",
    });

    // What the singleton bought and the allocation must not lose: the instance
    // is still frozen before it reaches a `.catch()` (#1960).
    expect(Object.isFrozen(error1)).toBe(true);

    router.stop();
  });

  // The cells above pin that ONE promise comes back; this one pins what that
  // costs a writer (#2837). Every router of the process returns the same
  // promise, so a property written onto one is read off every other — a `then`
  // installed there answers every later `.catch()`.
  it("the cached rejections are frozen, since every router returns the same one", async () => {
    const reach = async () => {
      const router = createTestRouter();
      const notStarted = router.navigate("users");
      let preBoot: Promise<unknown> | undefined;

      getPluginApi(router).addInterceptor("start", async (next, path) => {
        preBoot = router.navigate("users");

        return next(path);
      });
      await router.start("/home");

      const sameStates = router.navigate("home");

      router.stop();

      return { notStarted, preBoot, sameStates };
    };

    const first = await reach();
    const second = await reach();
    const promises = [first.notStarted, first.preBoot, first.sameStates];

    // CONTROL: three distinct singletons, each shared with the second router —
    // the pre-boot one by its own sentence, not the plain not-started one.
    expect(new Set(promises).size).toBe(3);
    expect([
      second.notStarted,
      second.preBoot,
      second.sameStates,
    ]).toStrictEqual(promises);
    await expect(first.preBoot).rejects.toThrow(
      "cannot commit before the start navigation",
    );

    expect(
      promises.filter((promise) => !Object.isFrozen(promise)),
    ).toHaveLength(0);
  });
});
