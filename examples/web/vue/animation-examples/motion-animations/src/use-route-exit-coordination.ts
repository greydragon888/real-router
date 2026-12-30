import { useRouteExit, useRouterTransition } from "@real-router/vue";
import { computed } from "vue";

import type { ComputedRef } from "vue";

export interface RouteExitCoordination {
  /**
   * `true` from the moment the router lets go of the page until it is done
   * with the navigation. Use it as the `v-if` of the page-level element under
   * `<Transition>`: Vue plays the `leave` transition on the page that is
   * there, and nothing comes in its place until the router has moved.
   */
  isLeaving: ComputedRef<boolean>;
  /** Pass to `<Transition>`'s `@before-enter` event: a page is coming in. */
  onBeforeEnter: () => void;
  /**
   * Pass to `<Transition>`'s `@after-leave` event: the page is off the
   * screen. Resolves the Promise returned by `useRouteExit`'s handler,
   * unblocking the router so it commits the new state — only then does the
   * next page come in.
   */
  onAfterLeave: () => void;
}

/**
 * Router-coordinated bridge between the leave-window and Vue's
 * built-in `<Transition>` component. The router blocks on a Promise
 * we return from `useRouteExit`; the Promise resolves when
 * `<Transition>` fires its `@after-leave` event (or when the
 * navigation is superseded — the abort signal forwards through to
 * keep the router pipeline drainable).
 *
 * URL and UI stay in lock-step — same semantics as
 * `route-animations/` and `page-animations/`, but driven by Vue's
 * transition lifecycle instead of `getAnimations()`.
 *
 * Why the page is taken away rather than re-keyed: a new `:key` during
 * the exit puts a second copy of the page being left on the screen. A
 * page that sends the visitor on as it opens would do so again in that
 * copy, and again in the next one.
 *
 * Same-route navigations (e.g. sort / filter param changes on the
 * same route name) skip the page-level exit / entry, as `useRouteExit`
 * does by default (`skipSameRoute: true`).
 *
 * Vue handler-reactivity caveat: the composable runs once at
 * `setup()`, so `isPageThere` and `onPageGone` live as plain `let`
 * variables in the closure (equivalent role to React's `useRef`).
 */
export function useRouteExitCoordination(): RouteExitCoordination {
  const transition = useRouterTransition();
  const isLeaving = computed(() => {
    const { isLeaveApproved, fromRoute, toRoute } = transition.value;

    return isLeaveApproved && fromRoute?.name !== toRoute?.name;
  });

  let isPageThere = true;
  let onPageGone: (() => void) | null = null;

  useRouteExit(({ signal }) => {
    // The page may have gone for a navigation that this one calls off, and the
    // next one may not have come yet: there is no exit to wait for.
    if (!isPageThere) {
      return;
    }

    return new Promise<void>((resolve) => {
      onPageGone = resolve;
      // Wrapped in a no-arg arrow because `addEventListener` passes
      // the Event to its callback, but `resolve` accepts only
      // `void | PromiseLike<void>`.
      signal.addEventListener(
        "abort",
        () => {
          resolve();
        },
        { once: true },
      );
    });
  });

  const onBeforeEnter = (): void => {
    isPageThere = true;
  };

  const onAfterLeave = (): void => {
    isPageThere = false;
    onPageGone?.();
    onPageGone = null;
  };

  return { isLeaving, onBeforeEnter, onAfterLeave };
}
