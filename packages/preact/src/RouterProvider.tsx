import { getNavigator } from "@real-router/core";
import { createRouteSource, primeErrorSource } from "@real-router/sources";
import { Suspense } from "preact/compat";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "preact/hooks";

import {
  NavigatorContext,
  PageContext,
  RouteContext,
  RouterContext,
} from "./context";
import {
  completeHydration,
  createRouteAnnouncer,
  createScrollRestoration,
  createScrollSpy,
  createViewTransitions,
  skipPageLoadCommits,
} from "./dom-utils";
import { mendSuspense } from "./mendSuspense";
import { RouteReaders } from "./RouteReaders";
import { useSyncExternalStore } from "./useSyncExternalStore";

import type { Page } from "./context";
import type {
  RouteAnnouncerOptions,
  ScrollRestorationOptions,
  ScrollSpy,
  ScrollSpyOptions,
} from "./dom-utils";
import type { Router } from "@real-router/core";
import type { FunctionComponent, ComponentChildren } from "preact";

// The page has one `Suspense`, for the parts outside the provider as well.
mendSuspense(Suspense);

export interface RouterProviderProps {
  router: Router;
  children: ComponentChildren;
  announceNavigation?: boolean | RouteAnnouncerOptions;
  scrollRestoration?: ScrollRestorationOptions;
  scrollSpy?: ScrollSpyOptions;
  viewTransitions?: boolean;
}

export const RouterProvider: FunctionComponent<RouterProviderProps> = ({
  router,
  children,
  announceNavigation,
  scrollRestoration,
  scrollSpy,
  viewTransitions,
}) => {
  // What the app gives now. For what may change, a text, a container or whether to
  // announce at all, a helper asks here at each use (#3335).
  const options = {
    announceNavigation,
    scrollRestoration,
    scrollSpy,
    viewTransitions,
  };
  const latestRef = useRef(options);

  // In the commit, before any frame that a helper waits for.
  useLayoutEffect(() => {
    latestRef.current = options;
  });

  // What the app gave when these effects first ran for the router. Every helper below is
  // made from it: one made for a newer option has not heard the navigation that the last
  // one was to scroll for, or to announce, in a later frame (#3353). The effects run
  // again, too, after a page has suspended under a `<Suspense>` around the provider, and
  // the app may have changed an option by then.
  const keptRef = useRef(options);
  const keptForRef = useRef<Router>(null);

  useEffect(() => {
    if (keptForRef.current !== router) {
      keptForRef.current = router;
      keptRef.current = latestRef.current;
    }
  }, [router]);

  // `announceNavigation` accepts `true` (default announcer) or a
  // `RouteAnnouncerOptions` object (`{ prefix, getAnnouncementText }`) for
  // custom announcement text.
  useEffect(() => {
    if (!keptRef.current.announceNavigation) {
      return;
    }

    const announcer = createRouteAnnouncer(
      skipPageLoadCommits(router),
      () => latestRef.current.announceNavigation,
    );

    return () => {
      announcer.destroy();
    };
  }, [router]);

  useEffect(() => {
    const given = keptRef.current.scrollRestoration;

    if (!given) {
      return;
    }

    const sr = createScrollRestoration(router, {
      mode: given.mode,
      anchorScrolling: given.anchorScrolling,
      behavior: given.behavior,
      storageKey: given.storageKey,
      get scrollContainer() {
        return latestRef.current.scrollRestoration?.scrollContainer;
      },
    });

    return () => {
      sr.destroy();
    };
  }, [router]);

  const spyRef = useRef<ScrollSpy | null>(null);

  useEffect(() => {
    const given = keptRef.current.scrollSpy;

    if (!given?.selector) {
      return;
    }

    const spy = createScrollSpy(router, {
      selector: given.selector,
      rootMargin: given.rootMargin,
      get scrollContainer() {
        return latestRef.current.scrollSpy?.scrollContainer;
      },
    });

    spyRef.current = spy;

    return () => {
      spy.destroy();
      // It would keep the page that it has seen last.
      spyRef.current = null;
    };
  }, [router]);

  // Other options may name another container.
  useEffect(() => {
    spyRef.current?.askContainer();
  }, [scrollSpy]);

  useEffect(() => {
    if (!keptRef.current.viewTransitions) {
      return;
    }

    const vt = createViewTransitions(skipPageLoadCommits(router));

    return () => {
      vt.destroy();
    };
  }, [router]);

  // `getNavigator` is cached per-router in `@real-router/core` (WeakMap) —
  // same router always returns the same Navigator ref. No `useMemo` needed.
  const navigator = getNavigator(router);

  // `createRouteSource` is NOT cached (per packages/sources/CLAUDE.md table).
  // It must be stable across renders so `useSyncExternalStore`'s deps don't
  // change identity and trigger an unsubscribe/resubscribe loop on every
  // render. `useMemo([router])` gives one source per router-instance lifetime.
  const store = useMemo(() => createRouteSource(router), [router]);

  // #778 P2: eagerly create the per-router error source so a navigation error
  // that fires BEFORE a RouterErrorBoundary mounts (a lazy app shell, a failed
  // boot navigation) is still captured. The boundary's createDismissableError
  // reuses this cached source and catches up (#765); without it the error source
  // is created lazily on boundary mount — after the error — and never sees it.
  useEffect(() => {
    primeErrorSource(router);
  }, [router]);

  // useSyncExternalStore manages the router subscription lifecycle:
  // subscribe connects to router on first listener, unsubscribes on last.
  const { route, previousRoute } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
  );

  // Stable-ref against parent re-renders: when parent re-renders RouterProvider
  // without a route change (e.g. consumer re-renders the root), navigator /
  // route / previousRoute references stay identical (the source hands back
  // the snapshot it holds). Without `useMemo` the object literal is fresh every
  // render, propagating spurious re-renders to every `useRoute()` consumer.
  // The memo bails out whenever the three deps are referentially equal.
  const routeContextValue = useMemo(
    () => ({ navigator, route, previousRoute }),
    [navigator, route, previousRoute],
  );

  const around = useContext(PageContext);
  const shownRef = useRef(route);
  const root = useMemo<Page>(
    () => ({ ...around, shown: () => shownRef.current }),
    [around],
  );

  // In a microtask. Preact renders the provider ahead of the views, and a component
  // beside them may navigate in between.
  useLayoutEffect(() => {
    if (shownRef.current !== route) {
      queueMicrotask(() => {
        shownRef.current = route;
      });
    }
  }, [route]);

  // After the first render, and after the effects above, which hear the
  // commit it makes: the router moves from the server's state to the one the
  // address shows (#3234).
  useEffect(() => {
    completeHydration(router);
  }, [router]);

  return (
    <RouterContext.Provider value={router}>
      <NavigatorContext.Provider value={navigator}>
        <RouteContext.Provider value={routeContextValue}>
          <RouteReaders value={routeContextValue}>
            <PageContext.Provider value={root}>{children}</PageContext.Provider>
          </RouteReaders>
        </RouteContext.Provider>
      </NavigatorContext.Provider>
    </RouterContext.Provider>
  );
};
