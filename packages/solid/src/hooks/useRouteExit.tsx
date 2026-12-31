import { createRouteExitGate } from "@real-router/sources";
import { onSettled, runWithOwner, untrack } from "solid-js";

import { usePage } from "../page";
import { useRouter } from "./useRouter";

import type { State } from "@real-router/core";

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
 *   - **Its own page alone**: the handler runs on the exit from the page that
 *     the component is on, and not on that of a page which takes its place and
 *     sends the visitor on from its body (#3463). Around the pages, and on a
 *     page that the application switches itself, the handler may then run in the
 *     next microtask: Solid has not said before whether the component stays.
 *
 * Returns nothing. The subscription lives from `onSettled` to the cleanup of
 * the component, so a page left before Solid has shown it runs no handler
 * (#3138): one that waits for its data, or stands under a `<Loading>` with its
 * fallback on the page.
 *
 * **A route that is left before Solid shows it (#3484):** the second of two
 * navigations in one task leaves it so, unless a handler held the first. The page
 * before is still on the screen. In a `<RouteView>` it has had its exit, and the
 * handler runs again only as the router leaves a route of its own, or comes back
 * to one. Around the view, and on a page that the application switches itself, the
 * handler runs for each one. The router waits for it no longer than the component
 * is there, and a later error refuses nothing.
 *
 * If the handler returns a Promise, the router blocks on it. If the
 * Promise resolves, navigation proceeds. If it **rejects**, the router
 * rejects `navigate()` with the handler's **original error** (a value that
 * is not an `Error` arrives wrapped in one) and emits `TRANSITION_ERROR` —
 * it is NOT re-coded to `TRANSITION_CANCELLED` (that arises when the
 * navigation's `signal` aborts). A handler that rejects with a
 * `RouterError(TRANSITION_CANCELLED)` itself cancels the navigation quietly:
 * `navigate()` rejects with that error and the router emits
 * `TRANSITION_CANCEL` instead (#2787). A handler that rejects with the
 * error the router ended ANOTHER navigation with — it awaited that
 * navigation's work — fails this one with `CANNOT_DEACTIVATE` (#2786).
 *
 * **Handler reactivity (Solid)**: Solid components run **once** at mount;
 * `handler` is captured in closure at the call site. If you need
 * different behavior across renders, derive it from a signal inside the
 * handler body — do not rely on swapping the handler reference.
 *
 * @example Animation
 * ```tsx
 * let ref: HTMLDivElement | undefined;
 *
 * useRouteExit(async ({ signal }) => {
 *   const el = ref;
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
 * @example Detecting that you are leaving a subtree
 * ```tsx
 * const inProducts = (name: string) =>
 *   name === "products" || name.startsWith("products.");
 *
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
 * flags `undefined` — whatever the navigation is. The real metadata is written
 * at the COMMIT: read it in `router.subscribe`, `onTransitionSuccess`, or
 * `getState()`.
 */
export function useRouteExit(
  handler: RouteExitHandler,
  options?: UseRouteExitOptions,
): void {
  const router = useRouter();
  const skipSameRoute = options?.skipSameRoute ?? true;

  // The handler is captured at init (Solid composables run once).
  const page = usePage(router);
  const gate = createRouteExitGate(page.ownExit(handler), page, {
    skipSameRoute,
  });

  // The guards and the Promise passthrough live in the shared gate
  // (@real-router/sources, #1435, #3484).
  // A page may navigate from its body, and the handler is no part of that page: it
  // may write a signal, and a read in it is not one of the page's.
  onSettled(() => {
    const off = router.subscribeLeave((leave) =>
      runWithOwner(null, () => untrack(() => gate.onLeave(leave))),
    );

    return () => {
      off();
      gate.release();
    };
  });
}
