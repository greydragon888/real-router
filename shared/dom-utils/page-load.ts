import { events } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import type {
  LeaveFn,
  Router,
  State,
  SubscribeFn,
  Unsubscribe,
} from "@real-router/core";

const objectCreate = Object.create;

/** The mark `completeHydration()` puts on its commit (`@real-router/ssr-utils`). */
const markOf = (
  state: State,
): { completes?: unknown; keepsPage?: unknown } | undefined =>
  (
    state.context as {
      hydration?: { completes?: unknown; keepsPage?: unknown };
    }
  ).hydration;

/** Whether `state` is the commit `completeHydration()` makes (#3234). */
export const completesHydration = (state: State): boolean =>
  markOf(state)?.completes === true;

/**
 * Whether `state` is the commit `completeHydration()` makes on the page the
 * server rendered (#3234).
 */
const completesPageLoad = (state: State): boolean =>
  markOf(state)?.keepsPage === true;

/**
 * The path of a page. `trailingSlash: "preserve"` keeps the slash of the address
 * that was opened, and the next navigation prints none.
 */
export const pathnameOf = (path: string): string =>
  path.split("?", 1)[0].replace(/\/$/, "");

/**
 * Whether both stand at one path: a new query, a new hash or a reload keeps it. To the
 * scroll helpers that is one page: a visit goes on after a 404 at its path.
 */
export const hasSamePath = (route: State, previousRoute: State): boolean =>
  pathnameOf(route.path) === pathnameOf(previousRoute.path);

/**
 * Subscribes to the navigations: the page load does not reach `listener`. That
 * is the first page, when the router shows none yet, and the commit
 * `completeHydration()` makes on the page the server rendered. Once the start has
 * failed, the next page is a navigation, whoever opens it (#3364); another
 * `start()` loads the page anew.
 *
 * The page after a failed start is left out all the same when it waits for its
 * guard as the subscription is made, or when `getPluginApi` refuses the router, as
 * it does a `Proxy` around one. The page load reaches `listener` when the
 * subscription is made in a plugin's `onStart` or `onTransitionStart`, where
 * `isLeaveApproved()` answers as after a failed start.
 */
function subscribeToNavigations(
  router: Router,
  listener: SubscribeFn,
): Unsubscribe {
  let isFirstPage = router.getState() === undefined;
  let isLoadPending = true;

  const unsubscribe = router.subscribe((state) => {
    const isPageLoad =
      (isFirstPage && isLoadPending) || completesPageLoad(state.route);

    isFirstPage = false;

    return isPageLoad ? undefined : listener(state);
  });

  // A page is shown: the load is over.
  if (!isFirstPage) {
    return unsubscribe;
  }

  let api: ReturnType<typeof getPluginApi>;

  try {
    api = getPluginApi(router);
  } catch {
    return unsubscribe;
  }

  // The load goes on while a navigation waits for its guard: the start's own,
  // or the one that has taken its place.
  const checkLoad = (): void => {
    isLoadPending &&= router.isLeaveApproved();
  };

  checkLoad();

  const removers = [
    unsubscribe,
    api.addEventListener(events.ROUTER_START, () => {
      isLoadPending = true;
    }),
    api.addEventListener(events.TRANSITION_ERROR, checkLoad),
    // A navigation that takes the place of the cancelled one starts right after.
    api.addEventListener(events.TRANSITION_CANCEL, () => {
      queueMicrotask(checkLoad);
    }),
  ];

  return () => {
    for (const remove of removers) {
      remove();
    }
  };
}

/**
 * The router as a helper that speaks for navigations sees it: its `subscribe`
 * skips the page load, and its `subscribeLeave` the commit `completeHydration()`
 * makes on the page the server rendered (#3234). Every other member is the
 * router's own.
 */
export function skipPageLoadCommits(router: Router): Router {
  const view = objectCreate(router) as Router;

  Object.defineProperties(view, {
    subscribe: {
      value: (listener: SubscribeFn) =>
        subscribeToNavigations(router, listener),
    },
    subscribeLeave: {
      value: (listener: LeaveFn) =>
        router.subscribeLeave((state) =>
          completesPageLoad(state.nextRoute) ? undefined : listener(state),
        ),
    },
  });

  return view;
}

/**
 * The step that ends hydration, taken once the UI has rendered (#3234): the
 * router moves from the server's state to the one the address shows. Nothing,
 * when `hydrateRouter` left no step to take.
 *
 * The step's promise is dropped: a promise chained from it without a
 * rejection handler would report a failure of the step as unhandled.
 */
export function completeHydration(router: Router): void {
  void (
    router as { completeHydration?: () => Promise<void> }
  ).completeHydration?.();
}
