import { getNavigator } from "@real-router/core";
import { createRouteSource, primeErrorSource } from "@real-router/sources";
import {
  useContext,
  useEffect,
  useInsertionEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";

import {
  NavigatorContext,
  PageContext,
  RouteContext,
  RouterContext,
} from "./context";

import type { Page } from "./context";
import type { Router } from "@real-router/core";
import type { FC, ReactNode } from "react";

export interface RouterProviderCoreProps {
  router: Router;
  children: ReactNode;
}

/**
 * DOM-free provider core: router / route / navigator contexts plus the
 * `useSyncExternalStore` subscription wiring, with **no** dom-utils dependency.
 *
 * Split out of `RouterProvider` (#800) so the terminal `/ink` entry can compose
 * only this: `InkRouterProvider` renders `RouterProviderCore` directly, keeping
 * the scroll-spy / view-transitions / announcer / scroll-restore factories — all
 * structurally unreachable in a terminal — out of the chunk reachable from
 * `dist/esm/ink.mjs`. The DOM-aware `RouterProvider` wraps this core and layers
 * the opt-in DOM-feature effects on top.
 */
export const RouterProviderCore: FC<RouterProviderCoreProps> = ({
  router,
  children,
}) => {
  const navigator = useMemo(() => getNavigator(router), [router]);

  // useSyncExternalStore manages the router subscription lifecycle:
  // subscribe connects to router on first listener, unsubscribes on last.
  // This is Strict Mode safe — no useEffect cleanup needed.
  //
  // Activity note (#765): that same first-listener/last-listener contract means
  // a Provider mounted UNDER a React <Activity> / keepAlive boundary drops its
  // subscription while hidden, so a navigation that lands during the hidden
  // window is not observed live. createRouteSource answers a read made with no
  // listener from router.getState() (#2909), so the re-shown Provider's first
  // render reads the CURRENT route, not a stale snapshot.
  // Mounting RouterProvider at the app root (above any Activity boundary) stays
  // the recommended composition: it keeps the subscription live throughout
  // instead of relying on the catch-up. See the "RouterProvider under
  // <Activity>" gotcha in CLAUDE.md and the P1 regression in
  // tests/integration/reactive-lifecycle.test.tsx.
  const store = useMemo(() => createRouteSource(router), [router]);

  // #778 P2: eagerly create the per-router error source so a navigation error
  // that fires BEFORE a RouterErrorBoundary mounts (a lazy app shell, a failed
  // boot navigation) is still captured. The boundary's createDismissableError
  // reuses this cached source and catches up (#765); without it the error source
  // is created lazily on boundary mount — after the error — and never sees it.
  useEffect(() => {
    primeErrorSource(router);
  }, [router]);
  // Use snapshot reference directly. The route source returns the SAME snapshot
  // until the router announces the next navigation, so a render of the provider
  // alone keeps the context value and RouteContext consumers do not re-render.
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot, // SSR: router returns same state on server and client
  );

  const routeContextValue = useMemo(
    () => ({
      navigator,
      route: snapshot.route,
      previousRoute: snapshot.previousRoute,
    }),
    [navigator, snapshot],
  );

  const around = useContext(PageContext);
  const shownRef = useRef(snapshot.route);
  const root = useMemo<Page>(() => ({ ...around, shownRef }), [around]);

  // Ahead of the layout effects of the page that opens in the same commit: one
  // of them may navigate.
  useInsertionEffect(() => {
    shownRef.current = snapshot.route;
  }, [snapshot]);

  return (
    <RouterContext.Provider value={router}>
      <NavigatorContext.Provider value={navigator}>
        <RouteContext.Provider value={routeContextValue}>
          <PageContext.Provider value={root}>{children}</PageContext.Provider>
        </RouteContext.Provider>
      </NavigatorContext.Provider>
    </RouterContext.Provider>
  );
};
