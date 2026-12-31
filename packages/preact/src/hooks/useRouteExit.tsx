import { createRouteExitGate } from "@real-router/sources";
import { useContext, useEffect, useLayoutEffect, useRef } from "preact/hooks";

import { PageContext } from "../context";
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
 *   - **Stable handler reference**: the handler can change identity on
 *     every render without causing resubscription — internal ref keeps
 *     the latest handler accessible to the long-lived subscription.
 *   - **Only once the page is shown**: the hook listens from a `useEffect`,
 *     which Preact runs after the paint. A page left before that runs no
 *     handler, since the elements that it reads may not exist yet.
 *
 * Returns nothing — the subscription's lifecycle is bound to the
 * component's mount.
 *
 * **A route that is left before Preact shows it (#3484):** a redirect from
 * `router.subscribe()` leaves it so, with the page before still on the screen. In
 * a `<RouteView>` that page has had its exit, and the handler runs again only as
 * the router leaves a route of its own, or comes back to one. Around the view, and
 * on a page that the application switches itself, the handler runs for each one.
 * The router waits for it no longer than the component is there, and a later error
 * refuses nothing.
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
  const handlerRef = useRef(handler);
  const shownRef = useRef(false);
  const skipSameRoute = options?.skipSameRoute ?? true;
  const page = useContext(PageContext);

  // Keep the latest handler accessible to the subscription without
  // resubscribing on every render — the subscription registers the
  // wrapper once and dispatches to whatever ref points to.
  // useLayoutEffect (synchronous, post-render, pre-paint) updates the
  // ref before the browser can dispatch any router events that could
  // observe a stale closure.
  useLayoutEffect(() => {
    handlerRef.current = handler;
    // Here, and not once beside the cleanup below: Preact may drop a layout
    // effect that runs once (the reason is in `useSyncExternalStore`).
    shownRef.current = true;
  });

  // A page falls silent as it unmounts. Preact leaves the cleanup of the
  // `useEffect` below until after the next paint, and a navigation that starts
  // before it would call the handler of a page that is gone (#2659).
  useLayoutEffect(
    () => () => {
      shownRef.current = false;
    },
    [],
  );

  // Not a layout effect: Preact runs those of a render that suspended with those
  // of its retry and never cleans them up, while it drops the `useEffect` (#3470).
  // The guards and the Promise passthrough live in the shared gate
  // (@real-router/sources, #1435, #3484). The ref-thunk keeps the latest handler
  // reachable from the long-lived subscription without resubscribing on every render.
  useEffect(() => {
    const gate = createRouteExitGate(
      (context) => (shownRef.current ? handlerRef.current(context) : undefined),
      {
        shown: () => page.shown(router),
        keeps: (route) => page.keeps(router, route),
      },
      { skipSameRoute },
    );
    const off = router.subscribeLeave(gate.onLeave);

    return () => {
      off();
      gate.release();
    };
  }, [router, skipSameRoute, page]);
}
