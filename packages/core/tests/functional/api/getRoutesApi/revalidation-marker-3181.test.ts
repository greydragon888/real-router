import { beforeAll, describe, expect, it, vi } from "vitest";

import { createRouter, events, UNKNOWN_ROUTE } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";

import type { GuardFn, Route, Router } from "@real-router/core";

/**
 * Every `TRANSITION_SUCCESS` of `replace()`'s revalidation carries
 * `revalidate: true`, on every arm (#3181). The marker names the operation, not
 * its outcome, so the arms that land on `UNKNOWN_ROUTE` carry it too, and a
 * direct `navigateToNotFound()` — a departure, not a revalidation — carries none.
 *
 * Each row asserts where the router starts, where it lands, and how many times
 * the refusing guard was asked: the two arms that land on `UNKNOWN_ROUTE` emit
 * the same opts, so the guard's count tells the refused branch from the
 * vanished one, and the start tells a 404 origin from a route. Each row also
 * hands out the very object a revalidation that keeps its route does: both
 * commit sites announce with one constant, which an equal copy would not be.
 */

const ROUTES: Route[] = [
  { name: "a", path: "/a" },
  { name: "b", path: "/b" },
];

const REVALIDATION = { replace: true, revalidate: true };

interface Seen {
  readonly hook: unknown[];
  readonly listener: unknown[];
}

function watch(router: Router): Seen {
  const seen: Seen = { hook: [], listener: [] };

  router.usePlugin(() => ({
    onTransitionSuccess: (_toState, _fromState, opts) => {
      seen.hook.push(opts);
    },
  }));
  getPluginApi(router).addEventListener(
    events.TRANSITION_SUCCESS,
    (_toState, _fromState, opts) => {
      seen.listener.push(opts);
    },
  );

  return seen;
}

/** Starts the router on route `a` at `/a`. */
async function onRoute(router: Router): Promise<void> {
  await router.start("/a");
}

/** Starts the router, then leaves it on `UNKNOWN_ROUTE` at `/gone`. */
async function onNotFound(router: Router): Promise<void> {
  await router.start("/a");
  router.navigateToNotFound("/gone");
}

interface Row {
  readonly arm: string;
  readonly enter: (router: Router) => Promise<void>;
  /** The route `enter` leaves the router on. */
  readonly from: string;
  /** The batch, given the guard a refusing owner answers with. */
  readonly batch: (refuse: GuardFn) => Route[];
  readonly lands: string;
  /** How many times `refuse` is asked. */
  readonly consulted: number;
}

const ROWS: readonly Row[] = [
  {
    arm: "the route survives",
    enter: onRoute,
    from: "a",
    batch: () => [
      { name: "a", path: "/a" },
      { name: "c", path: "/c" },
    ],
    lands: "a",
    consulted: 0,
  },
  {
    arm: "the path's new owner allows",
    enter: onRoute,
    from: "a",
    batch: () => [{ name: "z", path: "/a" }],
    lands: "z",
    consulted: 0,
  },
  {
    arm: "no route matches the path",
    enter: onRoute,
    from: "a",
    batch: () => [{ name: "b", path: "/b" }],
    lands: UNKNOWN_ROUTE,
    consulted: 0,
  },
  {
    arm: "the path's new owner refuses",
    enter: onRoute,
    from: "a",
    batch: (refuse) => [{ name: "z", path: "/a", canActivate: () => refuse }],
    lands: UNKNOWN_ROUTE,
    consulted: 1,
  },
  {
    arm: "a 404 path gains an owner that allows",
    enter: onNotFound,
    from: UNKNOWN_ROUTE,
    batch: () => [{ name: "g", path: "/gone" }],
    lands: "g",
    consulted: 0,
  },
  {
    arm: "a 404 path still matches nothing",
    enter: onNotFound,
    from: UNKNOWN_ROUTE,
    batch: () => [{ name: "b", path: "/b" }],
    lands: UNKNOWN_ROUTE,
    consulted: 0,
  },
  {
    arm: "a 404 path gains an owner that refuses",
    enter: onNotFound,
    from: UNKNOWN_ROUTE,
    batch: (refuse) => [
      { name: "g", path: "/gone", canActivate: () => refuse },
    ],
    lands: UNKNOWN_ROUTE,
    consulted: 1,
  },
];

describe("#3181 — replace()'s revalidation announces itself on every arm", () => {
  /** What a revalidation that keeps its route hands out, compared by identity. */
  let kept: unknown;

  beforeAll(async () => {
    const router = createRouter(ROUTES);

    await router.start("/a");

    const seen = watch(router);

    getRoutesApi(router).replace(ROUTES);
    kept = seen.hook[0];
    router.dispose();
  });

  it("counts its rows, landings, refusals and origins", () => {
    // Counted outside the `each` below: an `it.each` over an empty table
    // registers no cells and still exits green, and a row moved to another
    // arm or origin passes its own cell.
    expect(ROWS).toHaveLength(7);
    expect(ROWS.filter((row) => row.lands === UNKNOWN_ROUTE)).toHaveLength(4);
    expect(ROWS.filter((row) => row.consulted > 0)).toHaveLength(2);
    expect(ROWS.filter((row) => row.from === UNKNOWN_ROUTE)).toHaveLength(3);
  });

  it.each(ROWS)(
    "marks the emit when $arm",
    async ({ batch, consulted, enter, from, lands }) => {
      const router = createRouter(ROUTES);

      await enter(router);

      expect(router.getState()?.name).toBe(from);

      const seen = watch(router);
      const refuse = vi.fn<GuardFn>(() => false);

      getRoutesApi(router).replace(batch(refuse));

      expect(router.getState()?.name).toBe(lands);
      expect(refuse).toHaveBeenCalledTimes(consulted);
      expect(seen.hook).toStrictEqual([REVALIDATION]);
      expect(seen.listener).toStrictEqual([REVALIDATION]);
      expect(seen.hook[0]).toBe(kept);
      expect(Object.isFrozen(seen.hook[0])).toBe(true);
      expect(seen.listener[0]).toBe(seen.hook[0]);

      router.dispose();
    },
  );

  it("CONTROL — a direct navigateToNotFound() carries no marker", async () => {
    const router = createRouter(ROUTES);

    await router.start("/a");

    const seen = watch(router);

    router.navigateToNotFound("/gone");

    expect(router.getState()?.name).toBe(UNKNOWN_ROUTE);
    expect(seen.hook).toStrictEqual([{ replace: true }]);
    expect(seen.listener).toStrictEqual([{ replace: true }]);
    expect(Object.isFrozen(seen.hook[0])).toBe(true);

    router.dispose();
  });
});
