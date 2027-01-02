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

export interface RouterProviderProps {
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
export const RouterProvider: FC<RouterProviderProps> = ({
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

  // A page that opens in the same commit may navigate from its layout effect, ahead of
  // this one: the position saved then is read from the box of the page before it.
  useLayoutEffect(() => {
    latestRef.current = options;
  });

  // What the app gave when these effects first ran for the router. Every helper below is
  // made from it: one made for a newer option has not heard the navigation that the last
  // one was to scroll for, or to announce, in a later frame (#3353). The effects run
  // again, too, when an `<Activity>` around the provider shows it, and the app may have
  // changed an option by then.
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

  // After the first render, and after the helpers above, which hear the commit
  // it makes: the router moves from the server's state to the one the address
  // shows (#3234).
  useEffect(() => {
    completeHydration(router);
  }, [router]);

  return <RouterProviderCore router={router}>{children}</RouterProviderCore>;
};
