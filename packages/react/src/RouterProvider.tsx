import { useEffect, useLayoutEffect, useRef } from "react";

import {
  completeHydration,
  createRouteAnnouncer,
  createScrollRestoration,
  createScrollSpy,
  createViewTransitions,
  skipPageLoadCommits,
} from "./dom-utils";
import { RouterProviderCore } from "./RouterProviderCore";

import type {
  RouteAnnouncerOptions,
  ScrollRestorationOptions,
  ScrollSpy,
  ScrollSpyOptions,
} from "./dom-utils";
import type { Router } from "@real-router/core";
import type { FC, ReactNode } from "react";

export interface RouteProviderProps {
  router: Router;
  children: ReactNode;
  announceNavigation?: boolean | RouteAnnouncerOptions;
  scrollRestoration?: ScrollRestorationOptions;
  scrollSpy?: ScrollSpyOptions;
  viewTransitions?: boolean;
}

/**
 * DOM-aware router provider: wraps {@link RouterProviderCore} (contexts +
 * subscription wiring) and layers the opt-in DOM-feature effects — announcer,
 * scroll restoration, scroll spy, view transitions — on top. The factory
 * imports live here (not in the core) so terminal targets that compose only the
 * core never pull the dom-utils implementation into their chunk (#800).
 */
export const RouterProvider: FC<RouteProviderProps> = ({
  router,
  children,
  announceNavigation,
  scrollRestoration,
  scrollSpy,
  viewTransitions,
}) => {
  // What the app gives now, for the helpers below, which ask for it in a later
  // frame or event (#3335). A page that opens in the same commit may navigate from
  // its layout effect, ahead of this one: the position saved then is read from the
  // box of the page before it.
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

  // After the first render, and after the helpers above, which hear the commit
  // it makes: the router moves from the server's state to the one the address
  // shows (#3234).
  useEffect(() => {
    completeHydration(router);
  }, [router]);

  return <RouterProviderCore router={router}>{children}</RouterProviderCore>;
};
