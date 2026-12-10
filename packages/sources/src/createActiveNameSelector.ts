import { noopDestroy } from "./internal/noopDestroy.js";
import { notifyIsolated, rethrowLater } from "./internal/notifyIsolated.js";

import type { Router } from "@real-router/core";

export interface ActiveNameSelector {
  /**
   * Subscribes to active-state changes of a specific route name.
   * Listener is called only when `isActive(routeName)` for this name transitions.
   * Returns an unsubscribe function.
   */
  subscribe: (routeName: string, listener: () => unknown) => () => void;
  /**
   * `router.isActiveRoute(routeName)` for the router's current state; `""` is
   * `true` whenever the router has a state. A subscribed name reads the answer
   * cached when it was registered or at the latest transition since; any other
   * name is answered on the spot.
   */
  isActive: (routeName: string) => boolean;
  /** No-op on the cached wrapper. */
  destroy: () => void;
}

const selectorCache = new WeakMap<Router, ActiveNameSelector>();

/**
 * Per-router cached selector: one shared router subscription serves any number
 * of distinct `routeName` consumers, and each transition asks
 * `router.isActiveRoute` once per subscribed name (#2947).
 *
 * **When to use:** framework `Link` components that need an active boolean
 * without custom `params` / `activeStrict` / `ignoreQueryParams` — e.g. the
 * common navigation-link case. Multiple `<Link>` components with different
 * `routeName` share ONE `router.subscribe` handle instead of creating one
 * per Link (which is what `createActiveRouteSource(router, name)` does — it
 * caches per-name, so N names = N subscriptions).
 *
 * **When NOT to use:** Link needs `activeStrict: true`, custom `routeParams`,
 * or `ignoreQueryParams: false`. Fall back to `createActiveRouteSource` —
 * its cache handles the full argument surface.
 *
 * Vue / React / Preact / Svelte / Angular reach it through
 * `createActiveSource`; Solid's `RouterProvider` builds its `routeSelector` on
 * it (`packages/solid/src/createRouteSelector.ts`).
 */
export function createActiveNameSelector(router: Router): ActiveNameSelector {
  const cached = selectorCache.get(router);

  if (cached) {
    return cached;
  }

  // listeners per-name — re-evaluated on every router transition
  const listenersByName = new Map<string, Set<() => unknown>>();
  // cached active state per-name — for diffing before notifying
  const activeByName = new Map<string, boolean>();

  let routerUnsubscribe: (() => void) | null = null;

  // Core answers every non-empty name (#2947): `isActiveRoute` lights a link
  // to a forwarding route on the page it lands on and builds the target with
  // the route's defaults, so no comparison of route names can stand in for it.
  const verdict = (routeName: string): boolean => {
    if (!router.getState()) {
      return false;
    }

    // Empty string represents the root of the name hierarchy — every named
    // route is its descendant, symmetric with `createRouteNodeSource("")`,
    // which is always-active when a route is current. Core answers `""` with
    // `false` and a warning, so it is not asked.
    if (routeName === "") {
      return true;
    }

    return router.isActiveRoute(routeName);
  };

  // Diffs and notifies a single route name on a router transition. Extracted
  // from the subscribe callback so the fan-out loop stays a trivial
  // isolate-per-name shell (#1478) — the recompute below (`verdict`) runs
  // OUTSIDE the per-listener `try`, so the caller wraps this whole call in a
  // per-name `try` too.
  //
  // Every name is asked on every transition: a link to a forwarding route
  // turns on and off on navigations between routes its name is not related
  // to (#2947).
  const notifyName = (
    routeName: string,
    listeners: Set<() => unknown>,
  ): void => {
    // activeByName always has an entry for names present in listenersByName —
    // subscribe() seeds it, and we only iterate over listenersByName.
    const prevActive = activeByName.get(routeName) === true;
    const nextActive = verdict(routeName);

    if (prevActive === nextActive) {
      return;
    }

    activeByName.set(routeName, nextActive);
    // Per-listener failure isolation — mirrors `BaseSource.updateSnapshot`
    // (INVARIANTS "BaseSource 3"). Without it, one throwing Link listener would
    // abort notifications to the remaining listeners of this name (#767).
    // `activeByName.set` already ran above, so the per-name diff is committed
    // before any listener fires. `notifyIsolated` re-throws asynchronously so
    // the genuine bug still surfaces to global error handlers.
    for (const listener of listeners) {
      notifyIsolated(listener);
    }
  };

  const connect = (): void => {
    routerUnsubscribe = router.subscribe(() => {
      for (const [routeName, listeners] of listenersByName) {
        // Per-name exception isolation (#1478): `notifyName`'s recompute runs
        // OUTSIDE its per-listener `try`. A throw from it for one name would
        // unwind this shared subscribe callback, skipping every later name's
        // diff/notify and leaving their `activeByName` stale — structurally the
        // #767 failure mode one level up. `router.isActiveRoute` runs the
        // checks registered at `isActiveRoute:entry`, which may refuse a name;
        // isolate it the same way, re-throwing asynchronously so the refusal
        // still surfaces.
        try {
          notifyName(routeName, listeners);
        } catch (error) {
          rethrowLater(error);
        }
      }
    });
  };

  const disconnect = (): void => {
    const unsub = routerUnsubscribe;

    routerUnsubscribe = null;
    unsub?.();
  };

  const subscribe = (
    routeName: string,
    listener: () => unknown,
  ): (() => void) => {
    let listeners = listenersByName.get(routeName);

    if (!listeners) {
      // Asked BEFORE the name is registered: a name core refuses throws here
      // and leaves no entry behind, rather than an empty one every later
      // transition asks again.
      const active = verdict(routeName);

      // Connected BEFORE the name is registered: a subscription the router
      // refuses (its listener limit) throws here and leaves no entry behind,
      // so a registered name always has a connected selector to answer it.
      if (!routerUnsubscribe) {
        connect();
      }

      listeners = new Set();
      listenersByName.set(routeName, listeners);
      activeByName.set(routeName, active);
    }

    listeners.add(listener);

    let unsubscribed = false;

    return () => {
      if (unsubscribed) {
        return;
      }

      unsubscribed = true;

      // Stale-generation guard: if this name's registered Set is no longer the
      // one this closure captured, its generation was already fully torn down
      // (all listeners removed → Set deleted) and possibly re-created by a later
      // subscribe. Deleting / disconnecting against the stale Set would delete
      // the LIVE generation's map entry (the empty stale Set trips
      // `size === 0`), orphaning its subscribers. Nothing left for us to clean
      // up here — bail (#1206).
      if (listenersByName.get(routeName) !== listeners) {
        return;
      }

      listeners.delete(listener);

      if (listeners.size === 0) {
        listenersByName.delete(routeName);
        activeByName.delete(routeName);
      }

      if (listenersByName.size === 0) {
        disconnect();
      }
    };
  };

  const isActive = (routeName: string): boolean => {
    const cachedActive = activeByName.get(routeName);

    if (cachedActive !== undefined) {
      return cachedActive;
    }

    // Not subscribed — compute on demand.
    return verdict(routeName);
  };

  const selector: ActiveNameSelector = {
    subscribe,
    isActive,
    destroy: noopDestroy,
  };

  selectorCache.set(router, selector);

  return selector;
}
