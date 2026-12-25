import { describe, it, expect } from "vitest";

import {
  constants,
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

import { labelOf } from "../../../helpers";

import type { Router, State } from "@real-router/core";

/**
 * `start()` has two windows in which it is in flight and `isTransitioning()` is
 * `false`, so no route-CRUD gate fires (#1750):
 *
 * 1. **`STARTING`** — inside an async `start` interceptor, before `next(path)`.
 * 2. **`READY`, before the boot commit** — from a plugin's `onStart`.
 *
 * A destructive mutation lands in both. The owner's decision is **degrade, not
 * gate**: the mutation applies and the boot reports the consequence through the
 * channel the caller already handles — under `allowNotFound` that is the
 * router's own `UNKNOWN_ROUTE`, exactly as when a user opens a URL that matches
 * nothing, and exactly what `replace()` already does on a RUNNING router when it
 * drops the route the user is on (#950 / #1201).
 *
 * ⚑ The two windows disagreed, and only one of them was wrong. `matchPath` runs
 * BEFORE `completeStart()`, so a wipe in window 1 leaves no match and the
 * `allowNotFound` branch takes over — that arm has always degraded. Window 2
 * opens at `completeStart()`, i.e. AFTER the match, so `matchedState` survives
 * as a stale object and `navigateToState` fails on it with nothing to catch the
 * failure. `allowNotFound` never got a say.
 *
 * ⚠ These are written as a COMPARISON between the windows rather than as an
 * expected value. The comparison holds whatever the not-found state is named
 * and would have survived the other two variants of the fork; an equality
 * against `UNKNOWN_ROUTE` pins today's spelling instead of the rule.
 */
describe("the boot window degrades rather than failing the start (#1750)", () => {
  const ROUTES = [
    { name: "a", path: "/a" },
    { name: "b", path: "/b" },
  ];

  interface Outcome {
    settled: string;
    name: string | undefined;
    path: string | undefined;
    events: string[];
  }

  /** The three destructive ops, all of which land in these windows ungated. */
  const OPS = {
    clear: (router: Router) => {
      getRoutesApi(router).clear();
    },
    replace: (router: Router) => {
      getRoutesApi(router).replace([{ name: "z", path: "/z" }]);
    },
    remove: (router: Router) => {
      getRoutesApi(router).remove("a");
    },
  };

  type Window = "interceptor" | "onStart" | "$start listener";

  /** Mutates the tree from the named window, then reports how `start()` settled. */
  const bootWith = async (
    window: Window,
    op: keyof typeof OPS,
    allowNotFound: boolean,
  ): Promise<Outcome> => {
    const router: Router = createRouter(ROUTES, { allowNotFound });
    const seen: string[] = [];

    router.usePlugin(() => ({
      onTransitionSuccess: (to) => seen.push(`success:${to.name}`),
      onTransitionError: (_to, _from, error) =>
        seen.push(`error:${labelOf(error)}`),
    }));

    let fired = false;
    const wipe = (): void => {
      if (!fired) {
        fired = true;
        OPS[op](router);
      }
    };

    if (window === "interceptor") {
      getPluginApi(router).addInterceptor("start", async (next, path) => {
        wipe();

        return next(path);
      });
    } else if (window === "onStart") {
      router.usePlugin(() => ({ onStart: wipe }));
    } else {
      // The raw listener arm of the same dispatch — a plugin hook is sugar over
      // it, and a defect that reaches one must reach the other.
      getPluginApi(router).addEventListener(events.ROUTER_START, wipe);
    }

    let settled: Outcome["settled"] = "resolved";

    try {
      await router.start("/a");
    } catch (error) {
      settled = (error as RouterError).code;
    }

    const state: State | undefined = router.getState();

    router.dispose();

    return { settled, name: state?.name, path: state?.path, events: seen };
  };

  /** The outcome without its event stream — the two are asserted separately. */
  const settlement = ({
    events: _events,
    ...rest
  }: Outcome): Omit<Outcome, "events"> => rest;

  it("a root moved in the window: what the route's codec throws on the second read rejects the start", async () => {
    const refusal = new Error("decode refused");
    let moved = false;
    const router = createRouter(
      [
        {
          name: "item",
          path: "/item/:id",
          decodeParams: (channels) => {
            if (moved) {
              throw refusal;
            }

            return channels;
          },
        },
      ],
      { allowNotFound: true },
    );

    router.usePlugin((_router) => ({
      onStart: () => {
        moved = true;
        // A query-only root: the address still matches the route.
        getPluginApi(router).setRootPath("?lang");
      },
    }));

    await expect(router.start("/item/1")).rejects.toBe(refusal);
    expect(router.getState()).toBeUndefined();
    expect(router.isActive()).toBe(false);
  });

  describe.each(["clear", "replace", "remove"] as (keyof typeof OPS)[])(
    "%s",
    (op) => {
      it(`${op}(): every window SETTLES alike, with allowNotFound on`, async () => {
        const baseline = await bootWith("interceptor", op, true);
        const inOnStart = await bootWith("onStart", op, true);
        const inListener = await bootWith("$start listener", op, true);

        // The CLASS: the arm that has always degraded is the reference, and both
        // arms in front of the transition must match it. `onStart` is the one the
        // fix changes; the raw `$start` listener is the same dispatch reached
        // without the plugin sugar, and a defect in one must show in the other.
        expect(settlement(inOnStart)).toStrictEqual(settlement(baseline));
        expect(settlement(inListener)).toStrictEqual(settlement(baseline));

        // Names what they landed on, so a change that degrades ALL arms into
        // something else fails here instead of passing a comparison of three
        // equally broken outcomes.
        expect(settlement(baseline)).toStrictEqual({
          settled: "resolved",
          name: constants.UNKNOWN_ROUTE,
          path: "/a",
        });

        // ⚠ The STATE settles alike; the EVENT STREAM does NOT, and the
        // difference is asserted rather than smoothed over — it was found by
        // adding events to the comparison, and the first reading of it was
        // wrong in both directions before it was measured per window.
        //
        // Window 1 has no match to commit — `matchPath` runs after the
        // interceptor — so nothing fails and only the success fires. Windows 2
        // and 3 commit a stale match first, so the failure is ANNOUNCED before
        // the recovery: a plugin logging `onTransitionError` sees a
        // `ROUTE_NOT_FOUND` the router then recovered from. Suppressing it means
        // reaching inside the navigation pipeline, a wider change than this fix,
        // so it is pinned as a known boundary instead of left to drift.
        expect(baseline.events).toStrictEqual([
          `success:${constants.UNKNOWN_ROUTE}`,
        ]);
        expect(inOnStart.events).toStrictEqual([
          `error:${errorCodes.ROUTE_NOT_FOUND}`,
          `success:${constants.UNKNOWN_ROUTE}`,
        ]);
        expect(inListener.events).toStrictEqual(inOnStart.events);
      });

      it(`CONTROL — ${op}() without allowNotFound rejects, and alike`, async () => {
        const baseline = await bootWith("interceptor", op, false);

        const inOnStart = await bootWith("onStart", op, false);

        expect(settlement(inOnStart)).toStrictEqual(settlement(baseline));
        expect(baseline.settled).toBe(errorCodes.ROUTE_NOT_FOUND);
        expect(baseline.name).toBeUndefined();
      });
    },
  );

  it("the 404 keeps the URL the caller started with, not the rebuilt one", async () => {
    // ⚠ `startPath` and `matchedState.path` are NOT the same string whenever the
    // match rebuilds the path — a `forwardTo`, a `defaultParams` fill. Measured:
    // `start("/old")` matches `neu` at `/new`. The fallback must keep `/old`,
    // the URL the user actually came with, and that is also what the no-match
    // branch beside it uses. Every other cell here uses a path where the two
    // coincide, so without this one a "simplification" to the stale state's path
    // would pass the whole file.
    const router = createRouter(
      [
        { name: "old", path: "/old", forwardTo: "neu" },
        { name: "neu", path: "/new" },
      ],
      { allowNotFound: true },
    );
    let fired = false;

    router.usePlugin(() => ({
      onStart: () => {
        if (!fired) {
          fired = true;
          getRoutesApi(router).clear();
        }
      },
    }));

    await router.start("/old");

    expect(router.getState()?.name).toBe(constants.UNKNOWN_ROUTE);
    expect(router.getState()?.path).toBe("/old");

    router.dispose();
  });

  it("a boot the window BLOCKS with a guard still rejects — the catch is narrow", async () => {
    // ⚠ The other half of the narrowing. Widening the catch to every error would
    // turn an application's own refusal into a silent 404, and nothing else in
    // this file would notice.
    const router = createRouter([{ name: "a", path: "/a" }], {
      allowNotFound: true,
    });
    let fired = false;

    router.usePlugin(() => ({
      onStart: () => {
        if (!fired) {
          fired = true;
          getRoutesApi(router).replace([
            { name: "a", path: "/a", canActivate: () => () => false },
          ]);
        }
      },
    }));

    let settled = "resolved";

    try {
      await router.start("/a");
    } catch (error) {
      settled = (error as RouterError).code;
    }

    expect(settled).toBe(errorCodes.CANNOT_ACTIVATE);
    expect(router.getState()).toBeUndefined();

    router.dispose();
  });

  describe("a guard's failure is not a missing route, whatever its code says", () => {
    const FAILURES: readonly (readonly [label: string, thrown: Error])[] = [
      [
        "a RouterError(ROUTE_NOT_FOUND) of its own",
        new RouterError(errorCodes.ROUTE_NOT_FOUND),
      ],
      [
        "an Error that carries the code",
        Object.assign(new Error("no such page in the CMS"), {
          code: errorCodes.ROUTE_NOT_FOUND,
        }),
      ],
    ];

    it("the table registers its cells", () => {
      expect(FAILURES).toHaveLength(2);
    });

    it.each(FAILURES)(
      "%s: start() rejects with it, and commits nothing",
      async (_label, thrown) => {
        const router = createRouter(
          [
            {
              name: "a",
              path: "/a",
              canActivate: () => () => {
                throw thrown;
              },
            },
          ],
          { allowNotFound: true },
        );
        const observed: unknown[] = [];

        router.usePlugin(() => ({
          onTransitionError: (_toState, _fromState, error) => {
            observed.push(error);
          },
        }));

        const failure: unknown = await router
          .start("/a")
          .catch((error: unknown) => error);

        expect(failure).toBe(thrown);
        expect(observed).toHaveLength(1);
        expect(observed[0]).toBe(thrown);
        expect(router.getState()).toBeUndefined();

        router.dispose();
      },
    );
  });

  it("the THIRD arm settles alike too, whatever the guard's synchronicity", async () => {
    // ⚑ The arm the #1750 audit called blocked by a separate defect. It is not.
    //
    // A guard OF the start navigation is the one boot arm where
    // `isTransitioning()` is `true`, so route-CRUD there is the logged no-op —
    // except `remove()` of a route that is not the ACTIVE one, which proceeds,
    // and mid-boot nothing is active yet. The commit door then fails the start
    // `ROUTE_NOT_FOUND` on either arc: its refusal is not a cancellation, so the
    // synchronous walk does not restate it (#2788).
    const settleWith = async (guard: "sync" | "async"): Promise<Outcome> => {
      const router: Router = createRouter([{ name: "a", path: "/a" }], {
        allowNotFound: true,
      });
      const seen: string[] = [];

      router.usePlugin(() => ({
        onTransitionSuccess: (to) => seen.push(`success:${to.name}`),
        onTransitionError: (_to, _from, error) =>
          seen.push(`error:${labelOf(error)}`),
      }));

      getLifecycleApi(router).addActivateGuard("a", () =>
        guard === "sync"
          ? () => {
              getRoutesApi(router).remove("a");

              return true;
            }
          : async () => {
              await Promise.resolve();
              getRoutesApi(router).remove("a");

              return true;
            },
      );

      let settled = "resolved";

      try {
        await router.start("/a");
      } catch (error) {
        settled = (error as RouterError).code;
      }

      const state = router.getState();

      router.dispose();

      return { settled, name: state?.name, path: state?.path, events: seen };
    };

    const viaAsync = await settleWith("async");
    const viaSync = await settleWith("sync");

    // The CLASS again: synchronicity is not a reason for two different outcomes.
    expect(settlement(viaSync)).toStrictEqual(settlement(viaAsync));
    expect(settlement(viaAsync)).toStrictEqual({
      settled: "resolved",
      name: constants.UNKNOWN_ROUTE,
      path: "/a",
    });

    // And the hook agrees with itself on both arms.
    expect(viaSync.events).toStrictEqual(viaAsync.events);
  });

  it("CONTROL — an untouched boot is unaffected by the fallback", async () => {
    const router = createRouter(ROUTES, { allowNotFound: true });

    await router.start("/a");

    expect(router.getState()?.name).toBe("a");

    router.dispose();
  });
});
