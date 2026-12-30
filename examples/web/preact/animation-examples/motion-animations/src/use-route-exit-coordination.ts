import { useRouteExit, useRouterTransition } from "@real-router/preact";
import { useCallback, useRef } from "preact/hooks";

export interface RouteExitCoordination {
  /**
   * `true` from the moment the router lets go of the page until it is done
   * with the navigation. Leave the page-level `<motion.div>` out of
   * `<AnimatePresence>` meanwhile: AnimatePresence plays the exit on the page
   * that is there, and nothing comes in its place until the router has moved.
   */
  isLeaving: boolean;
  /**
   * Goes on the page-level `<motion.div>`. AnimatePresence takes the page off
   * the screen once its exit has played, and the router moves then. The ref
   * says so at once; `onExitComplete` comes from an effect, and under Preact a
   * frame later, when motion no longer knows where the `layoutId` elements
   * stood.
   */
  pageRef: (page: HTMLDivElement | null) => void;
}

/**
 * Router-coordinated bridge between the leave-window and motion's
 * `<AnimatePresence>`. The router blocks on a Promise we return from
 * `useRouteExit`; the Promise resolves when the page has left the screen
 * (or when the navigation is superseded — the abort signal forwards
 * through to keep the router pipeline drainable).
 *
 * URL and UI stay in lock-step — same semantics as `route-animations/`
 * and `page-animations/`, but driven by motion's lifecycle instead of
 * `getAnimations()`.
 *
 * Why the page is taken away rather than re-keyed: a new `key` during the
 * exit puts a second copy of the page being left on the screen. A page that
 * sends the visitor on as it opens would do so again in that copy, and again
 * in the next one.
 *
 * Same-route navigations (e.g. sort / filter param changes on the same route
 * name) skip the page-level exit / entry, as `useRouteExit` does by default
 * (`skipSameRoute: true`).
 */
export function useRouteExitCoordination(): RouteExitCoordination {
  const { isLeaveApproved, fromRoute, toRoute } = useRouterTransition();
  const isPageThereRef = useRef(false);
  const onPageGoneRef = useRef<(() => void) | null>(null);

  useRouteExit(({ signal }) => {
    // The page may have gone for a navigation that this one calls off, and the
    // next one may not have come yet: there is no exit to wait for.
    if (!isPageThereRef.current) {
      return;
    }

    return new Promise<void>((resolve) => {
      onPageGoneRef.current = resolve;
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

  const pageRef = useCallback((page: HTMLDivElement | null): void => {
    isPageThereRef.current = page !== null;

    if (!page) {
      onPageGoneRef.current?.();
      onPageGoneRef.current = null;
    }
  }, []);

  return {
    isLeaving: isLeaveApproved && fromRoute?.name !== toRoute?.name,
    pageRef,
  };
}
