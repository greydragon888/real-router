import {
  ChangeDetectorRef,
  computed,
  DestroyRef,
  inject,
  InjectionToken,
  signal,
  untracked,
} from "@angular/core";
import { createLiveRouteSource, createRouteSource } from "@real-router/sources";

import { ROUTER } from "../tokens";
import { renderNow } from "./render";

import type { Signal } from "@angular/core";
import type { Router, State } from "@real-router/core";
import type { RouteSnapshot } from "@real-router/sources";

/** A page of a `RouteView`, as what is in it asks about it. */
export interface Page {
  /** The route its readers keep: this page is left, or one around it. */
  readonly left: Signal<RouteSnapshot | null>;
  /** The page is left: its readers keep the route it was shown for. */
  readonly hold: () => void;
  /** It is not left after all, or it is gone: they follow the router. */
  readonly release: () => void;
  /** The state of the router it has gone for. */
  goneFor: State | null | undefined;
  /** It threw as it was created: Angular has no view of it to render. */
  isBroken: boolean;
}

export function createPage(around: Page | null, pages: Pages): Page {
  const held = signal<RouteSnapshot | null>(null);
  const left = computed(() => held() ?? around?.left() ?? null);

  return {
    left,
    hold: () => {
      held.set(untracked(() => left() ?? pages.routeState()));
    },
    release: () => {
      held.set(null);
    },
    goneFor: null,
    isBroken: false,
  };
}

/** What a `RouteView` keeps for its content and for what its page creates. */
export interface Shown {
  /** Of its application: a page may hold a widget with a router of its own. */
  readonly pages: Pages | null;
  /** The page the view is in. */
  readonly around: Page | null;
  /** The page it shows. */
  page: Page | null;
}

export const SHOWN = new InjectionToken<Shown>("SHOWN");

/** Those of the router that the component reads: an application may give it one of its own. */
export function injectPages(): Pages | null {
  const pages = inject(PAGES, { optional: true });

  return pages?.router === inject(ROUTER, { optional: true }) ? pages : null;
}

export function createShown(): Shown {
  const pages = injectPages();

  return {
    pages,
    around: injectPage(pages, { skipSelf: true }),
    page: null,
  };
}

/**
 * The page a component is created in. A render ahead of the adapter's listeners
 * can still create one in a page the router has left.
 */
export function injectPage(
  pages: Pages | null,
  options?: { skipSelf: true },
): Page | null {
  const shown = inject(SHOWN, { ...options, optional: true });

  pages?.pause();

  return shown?.pages === pages ? shown.page : null;
}

/**
 * The outlet of a `RouteView`. It waits while a page is to open in it, and
 * while the one it shows is paused: that one goes, or comes back.
 */
export interface Outlet {
  /** Its page, once left, keeps its route and stays out of change detection. */
  readonly pause: () => void;
  /** If it waits, it has its turn in the next pass of Angular. */
  readonly ask: () => void;
  /** If it waits, it has its turn now. */
  readonly open: () => void;
}

/**
 * The pages of an application between two routes (#2946). The signals of the
 * route change during the announcement of a navigation, and Angular runs the
 * effects of a page on the next change detection that reaches it, so a page the
 * router has left would run for the route of the next one.
 */
export interface Pages {
  readonly router: Router;
  readonly outlets: Set<Outlet>;
  /** The signal `ROUTE` gives to its readers. */
  readonly readRoute: () => Signal<RouteSnapshot>;
  readonly routeState: Signal<RouteSnapshot>;
  /** That signal for a component created now, which may be ahead of its turn. */
  readonly routeFor: (page: Page | null) => Signal<RouteSnapshot>;
  /** Ahead of anything of the adapter's that a navigation changes: the pages that are left stop. */
  readonly pause: () => void;
  /** Runs what a listener of the router renders: no outlet has its turn in it. */
  readonly announce: (render: () => void) => void;
  /**
   * Whether an outlet has to wait for its turn: core refuses a navigation while
   * it announces one, and a page may navigate as it opens. The turn comes in a
   * microtask, or in a pass of Angular ahead of it. Past the limit of redirects
   * it comes with the next navigation.
   */
  readonly postpones: () => boolean;
  /** The page is gone: what outlives it follows the router. */
  readonly end: (page: Page) => void;
  /** Whether a component leaves the navigation the listeners hear of to the next pass of Angular. */
  readonly waits: (page: Page | null) => boolean;
}

export const PAGES = new InjectionToken<Pages>("PAGES");

/** Angular's own router follows about as many redirects in a row. */
const MAX_REDIRECTS = 30;

/**
 * What a listener of the router throws is thrown in a microtask of its own, and
 * so is what a page throws in its turn: the turn goes on, and the test of an
 * application fails.
 */
export function rethrowLater(error: unknown): void {
  queueMicrotask(() => {
    throw error;
  });
}

export function createPages(router: Router): Pages {
  const outlets: Pages["outlets"] = new Set();
  const source = createLiveRouteSource(router);
  const live = signal(source.getSnapshot());
  const routeState = live.asReadonly();
  let pausedFor: State | undefined;
  let askedFor: State | undefined;
  let isInConstructor = false;
  let isRendering = false;
  let isPostponed = false;
  let isOpening = false;
  let isRead = false;
  /** How many navigations the opening pages have made since one from elsewhere. */
  let redirects = 0;
  let isInRounds = false;

  const pause = (): void => {
    const state = router.getState();

    if (state !== pausedFor) {
      pausedFor = state;
      redirects = isInRounds ? redirects + 1 : 0;

      for (const outlet of outlets) {
        outlet.pause();
      }
    }
  };

  const followRoute = (): void => {
    pause();
    live.set(source.getSnapshot());
  };

  // A page may navigate as it opens: the round after opens the next one.
  const open = (): void => {
    let state: State | undefined;

    isInRounds = true;

    do {
      state = pausedFor;

      for (const outlet of outlets) {
        outlet.open();
      }
    } while (state !== pausedFor);

    isInRounds = false;
    isOpening = false;

    if (redirects > MAX_REDIRECTS) {
      rethrowLater(
        new Error(
          `RouteView has opened more than ${MAX_REDIRECTS} pages in a row that each sent the visitor on, and stopped at "${pausedFor?.name}". Do two of them send the visitor to each other?`,
        ),
      );
    }
  };

  // Connected ahead of the first reader, who then finds the route the router
  // came from, and the one that a page left ahead of it was shown for.
  inject(DestroyRef).onDestroy(
    source.subscribe(() => {
      // Asked for here, ahead of the application's own listeners: one that waits
      // for a microtask to read the page finds the next one.
      if (!isOpening) {
        isOpening = true;
        // Not `queueMicrotask`, which the fake timers of a test may hold back.
        void Promise.resolve().then(open);
      }

      if (!isRead) {
        followRoute();
      }
    }),
  );

  return {
    router,
    outlets,
    routeState,
    // Its listener moves to where the first reader of the route subscribes: a
    // page destroyed ahead of it reads the route it was shown for, through a
    // service of the application as well.
    readRoute: () => {
      isRead = true;
      inject(DestroyRef).onDestroy(
        createRouteSource(router).subscribe(followRoute),
      );
      // A listener of the application's may be that reader, ahead of the one above.
      followRoute();

      return routeState;
    },
    // Until the signal has its turn, the component reads what it is about to
    // tell.
    routeFor: (page) => {
      const told = untracked(routeState);
      const next = source.getSnapshot();

      if (!page && next === told) {
        return routeState;
      }

      return computed(() => {
        const left = page?.left();

        if (left) {
          return left;
        }

        const route = routeState();

        return route === told ? next : route;
      });
    },
    pause,
    announce: (render) => {
      isRendering = true;

      try {
        render();
      } finally {
        isRendering = false;

        // Asked in the render itself, Angular would run it over and over.
        if (isPostponed) {
          isPostponed = false;

          for (const outlet of outlets) {
            outlet.ask();
          }
        }
      }
    },
    postpones: () => {
      isPostponed ||= isRendering;

      return isRendering || redirects > MAX_REDIRECTS;
    },
    end: (page) => {
      page.goneFor = router.getState();
      page.release();
    },
    // In a navigation made from a constructor a view would create or destroy its
    // pages in the middle of a creation. What a page has left behind may be
    // about to go: a layout drops the template the page gave it in its own turn.
    waits: (page) => {
      const state = router.getState();

      // Asked once for a state: out of a context Angular answers with a throw.
      if (state !== askedFor) {
        askedFor = state;
        isInConstructor = isConstructing();
      }

      return isInConstructor || page?.goneFor === state;
    },
  };
}

/**
 * Whether the constructor of a component is on the stack: Angular sets the
 * context of a component for it, and for nothing it calls while it renders. An
 * interceptor and the constructor of a service run in that of the application.
 */
function isConstructing(): boolean {
  try {
    return inject(ChangeDetectorRef, { optional: true }) !== null;
  } catch {
    return false;
  }
}

/**
 * Renders a component in the task of the navigation (#1466), unless its page is
 * left: a view renders when it is asked to, detached or not.
 */
export function createRender(
  cdr: ChangeDetectorRef,
  pages: Pages | null,
  page: Page | null,
): () => void {
  const render = (): void => {
    renderNow(cdr);
  };

  return () => {
    pages?.pause();

    if (page?.isBroken || untracked(() => page?.left())) {
      return;
    }

    if (pages?.waits(page)) {
      cdr.markForCheck();
    } else if (pages) {
      pages.announce(render);
    } else {
      render();
    }
  };
}
