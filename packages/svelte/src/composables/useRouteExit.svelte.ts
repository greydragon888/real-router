import { createRouteExitGate } from "@real-router/sources";
import { untrack } from "svelte";

import { getPage } from "../page.svelte.js";
import { useRouter } from "./useRouter.svelte.js";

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
 *   - **Its own page alone**: the handler runs on the exit from the page that
 *     the component is on, and not on that of a page which takes its place and
 *     sends the visitor on from its `<script>` (#3463). Around the pages, and on
 *     a page that the application switches itself, the handler may then run in
 *     the next microtask: Svelte has not said before whether the component
 *     stays.
 *
 * The handler goes with the component. Must be called during component
 * initialization (synchronous in `<script>`).
 *
 * **Only once mounted:** the handler subscribes in an `$effect`, when `bind:this`
 * has run, and a page left before that effect runs nothing (#3376). Such is one
 * that sends the visitor on from its `<script>` or an `$effect.pre`, or from an
 * `$effect` or `onMount` that runs first: of a component in it, or its own above
 * this call. So is one left while its `<script>` waits for an `await`.
 *
 * **A route that is left before Svelte shows it (#3484):** the second of two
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
 * **Handler reactivity (Svelte):** Svelte composables run **once** at
 * component init; `handler` is captured in closure at the call site. To
 * vary behavior over time, read `$state` / `$derived` values inside the
 * handler body — do not rely on swapping the handler reference.
 *
 * @example Animation
 * ```svelte
 * <script lang="ts">
 *   import { useRouteExit } from "@real-router/svelte";
 *   let el: HTMLDivElement;
 *
 *   useRouteExit(async ({ signal }) => {
 *     if (!el) return;
 *     el.classList.add("fade-out");
 *     const cleanup = () => el.classList.remove("fade-out");
 *     signal.addEventListener("abort", cleanup, { once: true });
 *     try {
 *       el.getBoundingClientRect();
 *       await Promise.allSettled(el.getAnimations().map((a) => a.finished));
 *     } finally {
 *       cleanup();
 *     }
 *   });
 * </script>
 *
 * <div bind:this={el}>...</div>
 * ```
 *
 * @example Detecting that you are leaving a subtree
 * ```svelte
 * <script lang="ts">
 *   const inProducts = (name: string) =>
 *     name === "products" || name.startsWith("products.");
 *
 *   useRouteExit(({ route, nextRoute }) => {
 *     if (inProducts(route.name) && !inProducts(nextRoute.name)) {
 *       productCache.clear();
 *     }
 *   });
 * </script>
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

  // The handler is captured at init (Svelte composables run once).
  const page = getPage(router);
  const gate = createRouteExitGate(page.ownExit(handler), page, {
    skipSameRoute,
  });

  // The guards and the Promise passthrough live in the shared gate
  // (@real-router/sources, #1435, #3484).
  // An effect of the app may navigate. What the handler reads is not its dependency.
  $effect(() => {
    const off = router.subscribeLeave((leave) =>
      untrack(() => gate.onLeave(leave)),
    );

    return () => {
      off();
      gate.release();
    };
  });
}
