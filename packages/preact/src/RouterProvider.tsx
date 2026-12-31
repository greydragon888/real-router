import { getNavigator } from "@real-router/core";
import { createRouteSource, primeErrorSource } from "@real-router/sources";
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

export interface RouteProviderProps {
  router: Router;
  children: ComponentChildren;
  announceNavigation?: boolean | RouteAnnouncerOptions;
  scrollRestoration?: ScrollRestorationOptions;
  scrollSpy?: ScrollSpyOptions;
  viewTransitions?: boolean;
}

export const RouterProvider: FunctionComponent<RouteProviderProps> = ({
  router,
  children,
  announceNavigation,
  scrollRestoration,
  scrollSpy,
  viewTransitions,
}) => {
  // What the app gives now, for the helpers below, which ask for it in a later
  // frame or event (#3335). The commit writes it, before any such frame.
  const srContainer = scrollRestoration?.scrollContainer;
  const spyContainer = scrollSpy?.scrollContainer;
  const latestRef = useRef({ announceNavigation, srContainer, spyContainer });

  useLayoutEffect(() => {
    latestRef.current = { announceNavigation, srContainer, spyContainer };
  });

  // `announceNavigation` accepts `true` (default announcer) or a
  // `RouteAnnouncerOptions` object (`{ prefix, getAnnouncementText }`) for
  // custom announcement text. `false` / `undefined` disables it.
  const announceEnabled =
    announceNavigation !== undefined && announceNavigation !== false;

  useEffect(() => {
    if (!announceEnabled) {
      return;
    }

    const announcer = createRouteAnnouncer(
      skipPageLoadCommits(router),
      () => latestRef.current.announceNavigation,
    );

    return () => {
      announcer.destroy();
    };
  }, [router, announceEnabled]);

  // Primitive deps so inline `{ mode: "restore" }` doesn't thrash on every
  // render. `scrollContainer` is no dep: the utility reads it at every use.
  const srMode = scrollRestoration?.mode;
  const srAnchor = scrollRestoration?.anchorScrolling;
  const srBehavior = scrollRestoration?.behavior;
  const srStorageKey = scrollRestoration?.storageKey;
  const srEnabled = scrollRestoration !== undefined;

  useEffect(() => {
    if (!srEnabled) {
      return;
    }

    const sr = createScrollRestoration(router, {
      mode: srMode,
      anchorScrolling: srAnchor,
      behavior: srBehavior,
      storageKey: srStorageKey,
      get scrollContainer() {
        return latestRef.current.srContainer;
      },
    });

    return () => {
      sr.destroy();
    };
  }, [router, srEnabled, srMode, srAnchor, srBehavior, srStorageKey]);

  const spySelector = scrollSpy?.selector;
  const spyRootMargin = scrollSpy?.rootMargin;
  const spyEnabled =
    scrollSpy !== undefined && spySelector !== undefined && spySelector !== "";

  const spyRef = useRef<ScrollSpy | null>(null);

  useEffect(() => {
    if (!spyEnabled) {
      return;
    }

    const spy = createScrollSpy(router, {
      selector: spySelector,
      rootMargin: spyRootMargin,
      get scrollContainer() {
        return latestRef.current.spyContainer;
      },
    });

    spyRef.current = spy;

    return () => {
      spy.destroy();
      // It would keep the page that it has seen last.
      spyRef.current = null;
    };
  }, [router, spyEnabled, spySelector, spyRootMargin]);

  // Other options may name another container.
  useEffect(() => {
    spyRef.current?.askContainer();
  }, [scrollSpy]);

  useEffect(() => {
    if (!viewTransitions) {
      return;
    }

    const vt = createViewTransitions(skipPageLoadCommits(router));

    return () => {
      vt.destroy();
    };
  }, [router, viewTransitions]);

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
    () => ({
      ...around,
      shown: (asking) => (asking === router ? shownRef.current : undefined),
    }),
    [around, router],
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
          <PageContext.Provider value={root}>{children}</PageContext.Provider>
        </RouteContext.Provider>
      </NavigatorContext.Provider>
    </RouterContext.Provider>
  );
};
