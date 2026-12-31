// packages/vue/src/setupRouteProvision.ts

import { getNavigator } from "@real-router/core";
import { createRouteSource } from "@real-router/sources";
import { nextTick, queuePostFlushCb, shallowRef } from "vue";

import { NO_PAGE } from "./context";

import type { Page } from "./context";
import type { Router, Navigator, State } from "@real-router/core";
import type { ShallowRef } from "vue";

/**
 * Shared setup for `RouterProvider` (component-scoped) and
 * `createRouterPlugin` (app-scoped). Builds the reactive route refs +
 * subscription bookkeeping in one place; callers wire the result into their
 * provide/inject mechanism and own teardown lifecycle.
 *
 * @internal
 */
export interface RouteProvision {
  navigator: Navigator;
  route: ShallowRef<State | undefined>;
  previousRoute: ShallowRef<State | undefined>;
  /** The root around all the views. */
  page: Page;
  /** Call when the owning scope tears down to release the router subscription. */
  unsubscribe: () => void;
}

export function setupRouteProvision(
  router: Router,
  around = NO_PAGE,
): RouteProvision {
  const navigator = getNavigator(router);
  const source = createRouteSource(router);
  const initial = source.getSnapshot();

  const route = shallowRef<State | undefined>(initial.route);
  const previousRoute = shallowRef<State | undefined>(initial.previousRoute);

  let shown = initial.route;

  const unsubscribe = source.subscribe(() => {
    const snapshot = source.getSnapshot();

    route.value = snapshot.route;
    previousRoute.value = snapshot.previousRoute;
    // Not in the callback itself: a `render()` of the application may run it ahead of
    // the components that show the route.
    queuePostFlushCb(() => {
      void nextTick(() => {
        shown = snapshot.route;
      });
    });
  });

  return {
    navigator,
    route,
    previousRoute,
    page: {
      ...around,
      shown: (asking) => (asking === router ? shown : undefined),
    },
    unsubscribe,
  };
}
