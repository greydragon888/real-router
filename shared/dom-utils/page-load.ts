import type { LeaveFn, Router, State, SubscribeFn } from "@real-router/core";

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
 * The router as a helper that speaks for navigations sees it (#3234): its
 * `subscribe` and `subscribeLeave` skip the commit `completeHydration()` makes
 * on the page the server rendered — the page load, not a navigation. Every
 * other member is the router's own.
 */
export function skipPageLoadCommits(router: Router): Router {
  const view = objectCreate(router) as Router;

  Object.defineProperties(view, {
    subscribe: {
      value: (listener: SubscribeFn) =>
        router.subscribe((state) =>
          completesPageLoad(state.route) ? undefined : listener(state),
        ),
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
