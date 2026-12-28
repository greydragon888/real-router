import { adoptThenable } from "@real-router/core/utils";
import { createRouteEnterGate } from "@real-router/sources";
import { onActivated, onMounted, shallowRef, watch } from "vue";

import { useIsAwake } from "../useIsAwake";
import { useRoute } from "./useRoute";

import type { State } from "@real-router/core";

export interface RouteEnterContext {
  /** The route that was just activated. */
  route: State;
  /** The route that was active immediately before this navigation. */
  previousRoute: State;
}

export type RouteEnterHandler = (context: RouteEnterContext) => unknown;

export interface UseRouteEnterOptions {
  /**
   * Skip the handler when `route.name === previousRoute.name`
   * (sort/filter/query-only navigations on the same route). Default:
   * `true`. Symmetric with `useRouteExit`'s same-name option.
   */
  skipSameRoute?: boolean;
}

/** A navigation as the pre-flush watcher saw it. */
type Landing = readonly [route: State, previousRoute: State | undefined];

/**
 * Fire `handler` when the component is entered by a navigation: once when it
 * mounts, and again after each flush in which a navigation lands while it
 * stays shown. Mirror of `useRouteExit` for the entry side.
 *
 *   - **At mount** the handler gets the navigation the component was
 *     rendered for, or the last one that landed while a `<Suspense>` held
 *     the mount back. A component mounted without a navigation (a `v-if`
 *     toggle) gets the route the router shows. A component that mounts while
 *     its kept-alive branch sleeps fires when the branch first wakes: for the
 *     navigation that wakes it or, when local state does, the last one that
 *     landed.
 *   - **While shown** it runs after the navigation's DOM is patched, inside
 *     the flush that applies it, so before `router.navigate()` settles.
 *     Navigations that land inside one flush pass give one run, with the
 *     `route` / `previousRoute` pair of the last of them. The navigation that
 *     replaces the component gives none: one that unmounts it, puts it to
 *     sleep, or makes a `<Suspense>` load the next page in its place.
 *   - **Skipped** by the shared gate of `@real-router/sources`: the first
 *     state `router.start()` commits, a navigation to the same route name
 *     (unless `skipSameRoute: false`), a second state of one transition — a
 *     page that stays through `routes.replace()` — and a `previousRoute` the
 *     provider never saw.
 *   - **Under `<KeepAlive>`** a sleeping component does not fire, and one
 *     that has been awake does not fire for the navigation that wakes it:
 *     waking is not a mount (use Vue's `onActivated` to run on show). A
 *     navigation that a default (pre-flush) `watch` undoes before Vue
 *     renders it puts nothing to sleep, and the component fires for the one
 *     that undid it.
 *
 * A throw or a rejection reaches Vue's error pipeline: `onErrorCaptured`,
 * then `app.config.errorHandler`. In a development build the info is
 * `"mounted hook"` at mount, `"activated hook"` for a mount that waited for
 * its kept-alive branch to wake, and `"watcher callback"` after it. A
 * synchronous throw is reported as a rejection, a microtask later.
 *
 * **Handler reactivity (Vue):** Vue composables run **once** during
 * `setup()`; `handler` is captured in closure at the call site. To vary
 * behavior over time, read refs/computeds inside the handler body.
 *
 * @example Direction-aware entry animation
 * ```ts
 * useRouteEnter(({ route }) => {
 *   const direction = route.context.browser?.direction;
 *   ref.value?.classList.add(
 *     direction === "back" ? "slide-from-left" : "slide-from-right",
 *   );
 * });
 * ```
 *
 * @example Analytics page-enter event (skip-initial built-in)
 * ```ts
 * useRouteEnter(({ route, previousRoute }) => {
 *   analytics.track("page_enter", {
 *     route: route.name,
 *     from: previousRoute.name,
 *   });
 * });
 * ```
 *
 * @example Reading rich transition metadata via `route.transition`
 * ```ts
 * useRouteEnter(({ route }) => {
 *   // ⚠ NOT `transition.redirected` — the router never sets it (it only ever
 *   // carries what a caller passed as `{ redirected: true }`), so branching on
 *   // it here is silently dead for a `forwardTo` or a guard redirect.
 *   // `from` needs no check: this hook does not fire without one.
 *   showToast(`Arrived from ${route.transition.from}`);
 * });
 * ```
 */
export function useRouteEnter(
  handler: RouteEnterHandler,
  options?: UseRouteEnterOptions,
): void {
  const { route, previousRoute } = useRoute();
  const skipSameRoute = options?.skipSameRoute ?? true;
  // Owns skip-initial, same-route, dedupe and the `!previousRoute` guard that
  // backs the non-nullable `RouteEnterContext.previousRoute` (#1218).
  const gate = createRouteEnterGate();
  const isAwake = useIsAwake();
  let latest: Landing = [route.value, previousRoute.value];
  // The pre-flush watcher writes it while the component is awake, the
  // post-flush one dispatches it once the flush has patched the DOM.
  const landed = shallowRef(latest);
  // Set when `enter` runs while the component is awake. One that mounts while
  // its kept-alive branch sleeps enters from `onActivated` when the branch
  // first wakes.
  let seen = false;

  const enter = ([current, previous]: Landing): unknown => {
    if (!isAwake()) {
      return undefined;
    }

    seen = true;

    const context = gate(current, previous, skipSameRoute);

    if (!context) {
      return undefined;
    }

    // A value returned to Vue's hook or watch is reported from a `.catch`,
    // outside the post-flush queue that a rethrow would leave stuck (#3116).
    try {
      return adoptThenable(handler(context));
    } catch (error) {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- preserve the original throw shape of the user's handler
      return Promise.reject(error);
    }
  };

  onMounted((): unknown => enter(latest));
  onActivated((): unknown => {
    if (!seen) {
      return enter(latest);
    }

    // Waking is not an entry, but the gate has to hear of the navigation that
    // woke the page: a later state of that transition is none either (#2946).
    gate(...latest, skipSameRoute);

    return undefined;
  });

  watch(route, (current) => {
    latest = [current, previousRoute.value];

    if (isAwake()) {
      landed.value = latest;
    }
  });
  watch(landed, enter, { flush: "post" });
}
