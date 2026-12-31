import { createRouteExitGate } from "@real-router/sources";
import { inject, onDeactivated, onScopeDispose } from "vue";

import { NO_PAGE, PageKey } from "../context";
import { untracked } from "../untracked";
import { useIsAwake } from "../useIsAwake";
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
 *     one), the handler is skipped entirely.
 *   - **Same-route skip**: by default, `route.name === nextRoute.name`
 *     short-circuits the handler — query-only navigations skip the work.
 *     Opt out with `skipSameRoute: false`.
 *
 * Cleanup is bound to the component's effect scope via `onScopeDispose`.
 *
 * **A route that is left before Vue shows it (#3484):** a redirect from
 * `router.subscribe()` leaves it so, or one from a `watch` of the route, with the
 * page before still on the screen. In a `<RouteView>` that page has had its exit,
 * and the handler runs again only as the router leaves a route of its own, or
 * comes back to one. Around the view, and on a page that the application switches
 * itself, the handler runs for each one. The router waits for it no longer than
 * the component is there and awake, and a later error refuses nothing.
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
 * **Handler reactivity (Vue):** Vue composables run **once** during
 * `setup()`; `handler` is captured in closure at the call site. To vary
 * behavior over time, read refs/computeds inside the handler body — do
 * not rely on swapping the handler reference.
 *
 * **Only while shown:** the handler runs once the component's own
 * `onMounted` has run, while it is not asleep under `<KeepAlive>` (#1221), so
 * a sleeping component's async exit never blocks the navigations of the pages
 * that are shown. A page left before then runs nothing: while a `<Suspense>`
 * holds its mount back, or in the flush that mounts it, from a post-flush
 * watcher or an `onMounted` that runs first (a child's, a sibling's that Vue
 * mounts first, or its own registered before this call). Nor does a
 * kept-alive page left in the flush that wakes it, before its `onActivated`
 * runs.
 *
 * @example Animation
 * ```ts
 * const ref = useTemplateRef<HTMLDivElement>("box");
 *
 * useRouteExit(async ({ signal }) => {
 *   const el = ref.value;
 *   if (!el) return;
 *   el.classList.add("fade-out");
 *   const cleanup = () => el.classList.remove("fade-out");
 *   signal.addEventListener("abort", cleanup, { once: true });
 *   try {
 *     el.getBoundingClientRect();
 *     await Promise.allSettled(el.getAnimations().map((a) => a.finished));
 *   } finally {
 *     cleanup();
 *   }
 * });
 * ```
 *
 * @example Auto-save form draft
 * ```ts
 * useRouteExit(async ({ signal }) => {
 *   if (formState.value.dirty) {
 *     await api.saveDraft(formState.value, { signal });
 *   }
 * });
 * ```
 *
 * @example Detecting that you are leaving a subtree
 * ```ts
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
  // The subscription lives as long as the component's scope, which a sleeping
  // component under <KeepAlive> keeps; the check holds a component that is not
  // awake out of the leave cycle, where an async handler would block every
  // navigation (#1221).
  const isAwake = useIsAwake();

  const page = inject(PageKey, NO_PAGE);

  // The guards and the Promise passthrough live in the shared gate
  // (@real-router/sources, #1435, #3484); the handler is captured at init (Vue's
  // setup runs once).
  const gate = createRouteExitGate(
    handler,
    {
      shown: () => page.shown(router),
      keeps: (route) => page.keeps(router, route),
    },
    { skipSameRoute },
  );

  const off = router.subscribeLeave((leaveState) => {
    if (!isAwake()) {
      return;
    }

    // An effect of the app may navigate. What the handler reads is not its dependency.
    return untracked(() => gate.onLeave(leaveState));
  });

  onScopeDispose(() => {
    off();
    gate.release();
  });
  onDeactivated(gate.release);
}
