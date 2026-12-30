import {
  afterNextRender,
  ApplicationRef,
  DestroyRef,
  inject,
} from "@angular/core";
import { getPluginApi } from "@real-router/core/api";

import {
  completeHydration,
  createScrollRestoration,
  createScrollSpy,
  createViewTransitions,
  skipPageLoadCommits,
} from "../dom-utils";
import { ROUTER } from "../tokens";
import { PAGES } from "./pages";

import type { ScrollRestorationOptions, ScrollSpyOptions } from "../dom-utils";

/**
 * Installation helpers of `provideRealRouter`, which `provideClientRouter` and
 * `startServerRouter` reuse. Each must be called inside the body of a
 * `provideEnvironmentInitializer(() => { ... })` callback so the active
 * injection context resolves `ROUTER`, `ApplicationRef`, and `DestroyRef`.
 */

/**
 * Connects the pages (#2946) ahead of what the application itself subscribes as
 * it starts: one of its listeners that waits for a microtask finds the page that
 * has opened.
 */
export function installPages(): void {
  try {
    getPluginApi(inject(ROUTER));
  } catch {
    // A test double, of one method maybe: nothing is asked of it until a
    // component reads the route.
    return;
  }

  inject(PAGES);
}

export function installScrollRestoration(
  options: ScrollRestorationOptions,
): void {
  const router = inject(ROUTER);
  // A copy: the options stay the ones of the bootstrap.
  const sr = createScrollRestoration(router, {
    mode: options.mode,
    anchorScrolling: options.anchorScrolling,
    behavior: options.behavior,
    storageKey: options.storageKey,
    scrollContainer: options.scrollContainer,
  });

  inject(DestroyRef).onDestroy(() => {
    sr.destroy();
  });
}

export function installScrollSpy(options: ScrollSpyOptions): void {
  const router = inject(ROUTER);
  // A copy: the options stay the ones of the bootstrap.
  const spy = createScrollSpy(router, {
    selector: options.selector,
    rootMargin: options.rootMargin,
    scrollContainer: options.scrollContainer,
  });

  inject(DestroyRef).onDestroy(() => {
    spy.destroy();
  });
}

export function installViewTransitions(): void {
  const router = inject(ROUTER);

  // Feature-detect `document.startViewTransition` once at install time. The
  // `appRef.tick()` listener exists ONLY to feed Angular's zoneless CD into
  // the VT utility's `setTimeout(0)`-driven snapshot capture (see comment
  // below). When `startViewTransition` is unavailable (Firefox before 144,
  // Safari before 18, SSR), `createViewTransitions` short-circuits to its
  // frozen NOOP_INSTANCE — no leave subscriber registered, no
  // `setTimeout(0)` invariant to satisfy. Installing the per-navigation
  // tick listener anyway would force a synchronous CD pass on every
  // navigation with zero benefit, doubling CD work in zoneless apps.
  // Closes review-2026-05-10 §8.2 MED (view-transitions hot path).
  const vtAvailable =
    typeof document !== "undefined" &&
    typeof document.startViewTransition === "function";

  let offTick: (() => void) | undefined;

  if (vtAvailable) {
    // Force synchronous change detection on every transition success BEFORE
    // the VT utility resolves its deferred. The utility uses `setTimeout(0)`
    // to release the new-snapshot capture, which is load-bearing because
    // Chromium blocks rAF callbacks while VT sits in the
    // `update-callback-called` phase. Angular's zoneless CD is rAF-driven by
    // default — without this synchronous tick the new DOM is not committed
    // when the browser captures the new snapshot, so old and new snapshots
    // end up identical and animations finish in ~0 ms with no visible work
    // (the inner-route `products.list ↔ products.detail` morph in the
    // example app was the canary).
    //
    // Subscribers fire in registration order; this one runs BEFORE
    // `createViewTransitions` registers its own subscriber, guaranteeing CD
    // completes first.
    const appRef = inject(ApplicationRef);
    const { pause, announce } = inject(PAGES);

    offTick = router.subscribe(() => {
      pause();
      announce(() => {
        appRef.tick();
      });
    });
  }

  const vt = createViewTransitions(skipPageLoadCommits(router));

  inject(DestroyRef).onDestroy(() => {
    offTick?.();
    vt.destroy();
  });
}

/**
 * Takes the step that ends hydration after the application's first render
 * (#3234): the router moves from the server's state to the one the address
 * shows. The announcer and the view transitions exist by then and hear the
 * commit it makes. Render callbacks do not run on the server.
 *
 * ⚠ The step's body runs a microtask after the call, so after the render
 * pass, not inside it: the commit it makes reaches the view transitions'
 * `appRef.tick()`, which Angular refuses inside a tick (NG0101).
 */
export function installHydrationCompletion(): void {
  const router = inject(ROUTER);

  afterNextRender(() => {
    completeHydration(router);
  });
}
