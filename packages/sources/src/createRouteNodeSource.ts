import { BaseSource } from "./BaseSource";
import { noopDestroy } from "./internal/noopDestroy.js";
import {
  catchUpSnapshot,
  isSameNotFoundPage,
  nodeRoute,
} from "./routeSnapshot.js";

import type {
  RouteNodeSnapshot,
  RouterSource,
  RouteSnapshot,
} from "./types.js";
import type { Router, State } from "@real-router/core";

/** One source of a node, as its two factories give it out. */
interface NodeSources {
  readonly told: RouterSource<RouteNodeSnapshot>;
  readonly live: RouterSource<RouteNodeSnapshot>;
}

const nodeSourcesCache = new WeakMap<Router, Map<string, NodeSources>>();

/**
 * Creates a source scoped to a specific route node.
 *
 * **Per-router + per-nodeName cache:** repeated calls with the same
 * `(router, nodeName)` return the same shared instance. `N` consumers
 * calling `createRouteNodeSource(r, "users")` produce one router subscription
 * shared across all of them.
 *
 * Uses a lazy-connection pattern: the router subscription is created when the
 * first listener subscribes and removed when the last listener unsubscribes.
 * This is compatible with React's useSyncExternalStore and Strict Mode.
 *
 * `destroy()` on the returned source is a no-op — the shared instance lives
 * as long as the router itself (the WeakMap entry releases automatically on
 * router GC).
 */
export function createRouteNodeSource(
  router: Router,
  nodeName: string,
): RouterSource<RouteNodeSnapshot> {
  return getNodeSources(router, nodeName).told;
}

/**
 * The source of `createRouteNodeSource`, read ahead of its turn: for an adapter
 * that renders inside the announcement of a navigation, as Angular's does.
 *
 * Router listeners run in the order they subscribed, so a component that an
 * earlier one creates reads its node before the source has heard of the
 * navigation. `getSnapshot()` gives such a read what the source is about to
 * tell, and its listeners are told in their turn all the same. The snapshot of
 * `createRouteNodeSource` stays with what was told last: in an adapter that
 * renders later, a reader ahead of the ones around it shows another route.
 */
export function createLiveRouteNodeSource(
  router: Router,
  nodeName: string,
): RouterSource<RouteNodeSnapshot> {
  return getNodeSources(router, nodeName).live;
}

/**
 * The route source read ahead of its turn, as `createLiveRouteNodeSource` is.
 * One per call, as `createRouteSource` is: a shared one would stand in the
 * router's list where its first reader subscribed. `destroy()` is a no-op: the
 * source holds the router only while it has a listener.
 */
export function createLiveRouteSource(
  router: Router,
): RouterSource<RouteSnapshot> {
  return buildNodeSources(router, "", () => true).live;
}

function getNodeSources(router: Router, nodeName: string): NodeSources {
  let perRouter = nodeSourcesCache.get(router);

  if (!perRouter) {
    perRouter = new Map();
    nodeSourcesCache.set(router, perRouter);
  }

  let cached = perRouter.get(nodeName);

  if (!cached) {
    // Built once per source, which is cached per (router, nodeName).
    cached = buildNodeSources(
      router,
      nodeName,
      router.shouldUpdateNode(nodeName),
    );
    perRouter.set(nodeName, cached);
  }

  return cached;
}

function buildNodeSources(
  router: Router,
  nodeName: string,
  shouldUpdate: ReturnType<Router["shouldUpdateNode"]>,
): NodeSources {
  let routerUnsubscribe: (() => void) | null = null;

  const disconnect = (): void => {
    const unsub = routerUnsubscribe;

    routerUnsubscribe = null;
    unsub?.();
  };

  // The router state the snapshot was last computed against — by the router
  // listener once an announcement passes `shouldUpdate`, by `reconcile` while
  // disconnected. An announcement the filter drops leaves it behind, so the
  // next disconnected read recomputes.
  let computedFor = router.getState();

  // The state the source heard of last: the router's at the connect, then the
  // one of each announcement. While the router is on it, there is nothing to
  // hear.
  let heardAt = computedFor;

  // What the source tells for the state it was asked about last, `undefined`
  // when it keeps the snapshot it has: one object for a read ahead of the
  // source's turn and for the turn itself.
  let answered: State | undefined;
  let answer: RouteNodeSnapshot | undefined;

  const answerTo = (
    route: State,
    previousRoute: State | undefined,
  ): RouteNodeSnapshot | undefined => {
    if (route !== answered) {
      answered = route;
      answer =
        shouldUpdate(route, previousRoute) &&
        !isSameNotFoundPage(computedFor, route)
          ? { route: nodeRoute(route, nodeName), previousRoute }
          : undefined;
    }

    return answer;
  };

  // A page that stays through `replace()` keeps its `transition`. A listener that
  // calls it can commit a state equal to the one being announced, and core
  // announces no such state, so the source is not going to tell it either.
  const isHeard = (state: State): boolean =>
    state === heardAt ||
    (state.transition === heardAt?.transition &&
      state.path === heardAt.path &&
      router.areStatesEqual(state, heardAt, false));

  const source = new BaseSource<RouteNodeSnapshot>(
    { route: nodeRoute(computedFor, nodeName), previousRoute: undefined },
    {
      // Without listeners the source holds no router subscription, so a remount
      // after a navigation it did not see — an error boundary that showed its
      // fallback, an Activity hide/show — reads through this catch-up.
      reconcile: (current) => {
        const state = router.getState();

        if (state === computedFor) {
          return current;
        }

        computedFor = state;

        return catchUpSnapshot(current, nodeRoute(state, nodeName));
      },
      onFirstSubscribe: () => {
        heardAt = router.getState();
        routerUnsubscribe = router.subscribe(({ route, previousRoute }) => {
          const next = answerTo(route, previousRoute);

          heardAt = route;

          if (next) {
            computedFor = route;
            source.updateSnapshot(next);
          }
        });
      },
      onLastUnsubscribe: disconnect,
    },
  );

  // The no-op destroy: the source lives with the router.
  const told: RouterSource<RouteNodeSnapshot> = {
    subscribe: source.subscribe,
    getSnapshot: source.getSnapshot,
    destroy: noopDestroy,
  };

  return {
    told,
    // The test of a component may give it a router of `getState` and `subscribe`
    // alone: the source of that one knows what it was told.
    live:
      "areStatesEqual" in router
        ? {
            ...told,
            getSnapshot: () => {
              const state = routerUnsubscribe ? router.getState() : undefined;

              return state === undefined || isHeard(state)
                ? source.getSnapshot()
                : (answerTo(state, router.getPreviousState()) ??
                    source.getSnapshot());
            },
          }
        : told,
  };
}
