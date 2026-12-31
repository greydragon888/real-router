import { UNKNOWN_ROUTE } from "@real-router/core";
import { createRouteExitGate } from "@real-router/sources";
import { use, useEffect, useInsertionEffect, useRef } from "react";

import { PageContext } from "../context";
import { useRouter } from "./useRouter";

import type { Page } from "../context";
import type { Router, State } from "@real-router/core";

export interface RouteExitContext {
  /** The route being left. */
  route: State;
  /** The route being navigated to. */
  nextRoute: State;
  /**
   * AbortSignal that fires when this navigation is superseded by a later
   * one (rapid clicks). Already filtered: when the handler runs,
   * `signal.aborted` is guaranteed to be `false`. Use
   * `signal.addEventListener("abort", cleanup, { once: true })` for
   * cleanup that must run on cancellation.
   */
  signal: AbortSignal;
}

export interface UseRouteExitOptions {
  /**
   * Skip the handler when `route.name === nextRoute.name`
   * (sort/filter/query-only navigations on the same route). Default:
   * `true`.
   */
  skipSameRoute?: boolean;
}

export type RouteExitHandler = (
  context: RouteExitContext,
) => void | Promise<void>;

/**
 * Does a page hear that the router leaves a route? Which route is the page's own all
 * the views around it say together: a view inside a section would take one that the
 * view around the section opens on another page.
 */
function isLeft(
  page: Page,
  router: Router,
  { name, transition: { from = UNKNOWN_ROUTE } }: State,
): boolean {
  // On the screen or not: the page may wait under a fallback.
  if (page.keeps(router, name)) {
    return true;
  }

  // The router asks no page as it puts a 404 in the place of its route, so the page has
  // its exit as the router leaves the 404. One that follows another 404, or a start, does
  // not say in whose place it is: the page is asked then too.
  const isInItsPlace =
    name === UNKNOWN_ROUTE &&
    (from === UNKNOWN_ROUTE || page.keeps(router, from));

  // On the screen whatever the route: React may not have rendered the next page yet, or
  // may hold it back.
  return page.isShown() && (isInItsPlace || page.isOnScreen());
}

/**
 * Subscribe to the router's leave-window with the universal guards baked
 * in. Wraps `router.subscribeLeave` so consumers don't repeat the same
 * boilerplate every time:
 *
 *   - **Reentrant abort pre-check**: if `signal.aborted` is already `true`
 *     when the handler would run (rapid navigation superseded a slower
 *     one), the handler is skipped entirely. `signal.addEventListener(
 *     "abort", ...)` does not fire retroactively, so without this guard
 *     downstream cleanup would never trigger.
 *   - **Same-route skip**: by default, `route.name === nextRoute.name`
 *     short-circuits the handler — query-only navigations (sort, filter,
 *     pagination) skip the work. Opt out with `skipSameRoute: false`.
 *   - **Stable handler reference**: the handler can change identity on
 *     every render without causing resubscription — internal ref keeps
 *     the latest handler accessible to the long-lived subscription.
 *
 * Returns nothing. The handler runs until React removes the component. In a
 * `<RouteView>` the screen counts too. While the page is not on it, the handler
 * runs only as its own route is left: the page may wait under a fallback, where
 * its refs are `null`. The router puts a 404 in the place of a route without
 * asking, so until the 404 shows, such a page runs the handler as the 404 is
 * left. When the view goes from one `<RouteView.Match>` to another, the page of
 * the first, hidden with `keepAlive` or under a `<Suspense>` around the view,
 * does not run it as the next page is left.
 *
 * **A route that is left before React shows it (#3484):** a redirect from
 * `router.subscribe()` leaves it so, or a visitor who goes on while the page
 * loads, with no `<Suspense>` around. The page before is still on the screen. In
 * a `<RouteView>` it has had its exit, and the handler runs again only as the
 * router leaves a route of its own, or comes back to one. Around the view, and on
 * a page that the application switches itself, the handler runs for each one. The
 * router waits for it no longer than the component is there, and a later error
 * refuses nothing.
 *
 * ⚠ Elsewhere the hook cannot tell that a hidden page has left, and the handler
 * can run again as the next page is left: in a hand-written `switch` under a
 * `<Suspense>`, also inside a `<RouteView.Match>`; in two `<RouteView.Match>` of
 * one segment; with a `key` per id on the page; under an `<Activity>` of the
 * application. Compare `route.name`, or `route.params` where both pages have one
 * route.
 *
 * If the handler returns a Promise, the router blocks on it. If the
 * Promise resolves, navigation proceeds. If it **rejects**, the router
 * rejects `navigate()` with the handler's **original error** (a value that
 * is not an `Error` arrives wrapped in one) and emits `TRANSITION_ERROR` —
 * it is NOT re-coded to `TRANSITION_CANCELLED` (that arises when the
 * navigation's `signal` aborts: a superseding navigation, `stop()`,
 * `dispose()`, or an external `opts.signal`). A handler that rejects with a
 * `RouterError(TRANSITION_CANCELLED)` itself cancels the navigation quietly:
 * `navigate()` rejects with that error and the router emits
 * `TRANSITION_CANCEL` instead (#2787). A handler that rejects with the
 * error the router ended ANOTHER navigation with — it awaited that
 * navigation's work — fails this one with `CANNOT_DEACTIVATE` (#2786).
 *
 * **Reentrancy — no synchronous `navigate()` from the handler.** The handler
 * runs inside the transition's leave-dispatch window, so calling
 * `router.navigate(...)` (or `navigateToDefault` / `navigateToState` /
 * `navigateToNotFound`) **synchronously** in the handler body throws
 * `REENTRANT_NAVIGATION` — core bans reentrant navigation from a transition
 * listener (RFC navigation-cancellation-unification §4). To redirect on exit,
 * defer past the sync dispatch: `await` your exit work first, or
 * `queueMicrotask(() => router.navigate(...))`. A navigate issued after the
 * handler's first `await` runs once the transition settles and is allowed.
 * (Guards — `canDeactivate` — are the intended place to *block* or gate a
 * departure; `useRouteExit` is for side effects, not redirection.)
 *
 * @example Animation
 * ```tsx
 * const ref = useRef<HTMLDivElement>(null);
 *
 * useRouteExit(async ({ signal }) => {
 *   const el = ref.current;
 *   if (!el) return;
 *   el.classList.add("fade-out");
 *   const cleanup = () => el.classList.remove("fade-out");
 *   signal.addEventListener("abort", cleanup, { once: true });
 *   try {
 *     el.getBoundingClientRect();   // style flush
 *     await Promise.allSettled(el.getAnimations().map((a) => a.finished));
 *   } finally {
 *     cleanup();
 *   }
 * });
 * ```
 *
 * @example Auto-save form draft
 * ```tsx
 * useRouteExit(async ({ signal }) => {
 *   if (formState.dirty) await api.saveDraft(formState, { signal });
 * });
 * ```
 *
 * @example Cancel inflight requests
 * ```tsx
 * useRouteExit(() => {
 *   inflightController.abort();
 * });
 * ```
 *
 * @example Library-coordinated exit (motion / framer-motion)
 * ```tsx
 * const exitResolverRef = useRef<(() => void) | null>(null);
 *
 * useRouteExit(({ signal }) => {
 *   return new Promise<void>((resolve) => {
 *     exitResolverRef.current = resolve;
 *     signal.addEventListener("abort", () => resolve(), { once: true });
 *   });
 * });
 *
 * const onExitComplete = () => exitResolverRef.current?.();
 * // pass onExitComplete to <AnimatePresence>
 * ```
 *
 * @example Detecting that you are leaving a subtree
 * ```tsx
 * const inProducts = (name: string) =>
 *   name === "products" || name.startsWith("products.");
 *
 * // In the layout of the subtree: a page of it leaves with its own route.
 * useRouteExit(({ route, nextRoute }) => {
 *   if (inProducts(route.name) && !inProducts(nextRoute.name)) {
 *     // leaving the products subtree entirely — flush product-related caches
 *     productCache.clear();
 *   }
 * });
 * ```
 *
 * ⚠ Do NOT read `nextRoute.transition` here. `nextRoute` is the PENDING target,
 * and the pipeline gives it the neutral default — empty `segments`, optional
 * flags `undefined` — so the example this replaced read `[]` and `undefined`
 * whatever the navigation was. (It threw outright until real-router#1976
 * attached the field.) The real metadata is written at the COMMIT: read it in
 * `router.subscribe`, `onTransitionSuccess`, or `getState()`.
 */
export function useRouteExit(
  handler: RouteExitHandler,
  options?: UseRouteExitOptions,
): void {
  const router = useRouter();
  const page = use(PageContext);
  const handlerRef = useRef<RouteExitHandler | undefined>(handler);
  const skipSameRoute = options?.skipSameRoute ?? true;

  // The subscription below calls what the ref holds: the handler of the last
  // commit, and none from the commit that removes the component. An insertion
  // effect, because the page that opens in that commit may navigate from a
  // layout effect: React cleans up the insertion effects of the component ahead
  // of those, and the subscription behind them.
  useInsertionEffect(() => {
    handlerRef.current = handler;

    return () => {
      handlerRef.current = undefined;
    };
  });

  // The guards and the Promise passthrough live in the shared gate
  // (@real-router/sources, #1435, #3484).
  useEffect(() => {
    const gate = createRouteExitGate(
      (context) => handlerRef.current?.(context),
      {
        shown: () => page.shownRef.current,
        keeps: (route) => page.keeps(router, route.name),
      },
      { skipSameRoute },
    );
    // Ahead of the gate, which remembers the exits that the page has had.
    const off = router.subscribeLeave((context) =>
      isLeft(page, router, context.route) ? gate.onLeave(context) : undefined,
    );

    return () => {
      off();
      gate.release();
    };
  }, [router, skipSameRoute, page]);
}
