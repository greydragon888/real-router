import { adoptThenable } from "@real-router/core/utils";

import { guardLeaveListener } from "./guardLeaveListener.js";
import { isSameNotFoundPage } from "./routeSnapshot.js";

import type {
  RouteExitContext,
  UseRouteExitOptions,
} from "./guardLeaveListener.js";
import type { Router, State } from "@real-router/core";

type LeaveFn = Parameters<Router["subscribeLeave"]>[0];
type LeaveHandler = (context: RouteExitContext) => void | Promise<void>;

/** What an adapter knows of the page that a component is on. */
export interface ExitPage {
  /** The route that the framework has shown last. `undefined` where nobody can say. */
  shown: () => State | undefined;
  /** Whether the views around the component would keep its page for `route`. */
  keeps: (route: State) => boolean;
}

export interface RouteExitGate {
  onLeave: LeaveFn;
  /**
   * Called as the component goes. It ends the wait for the handler, if the route that
   * the router leaves has not been shown.
   */
  release: () => void;
}

/**
 * `guardLeaveListener` for an adapter that shows a route after the router has announced
 * it. The router may go on before that, with the page before still on the screen (#3484):
 *
 * - That page has had its exit. Its handler runs again only as the router leaves a route
 *   of its own, or comes back to one.
 * - The handler of a component that goes all the same does not hold the router.
 */
export function createRouteExitGate(
  handler: LeaveHandler,
  { shown, keeps }: ExitPage,
  options?: UseRouteExitOptions,
): RouteExitGate {
  // The exit that the page has had. A component around the views has none, and holds no
  // signal, nor what listens to it.
  let exit: { on: State; signal: AbortSignal } | undefined;
  let release: (() => void) | undefined;

  return {
    onLeave: guardLeaveListener((context) => {
      const { route, nextRoute, signal } = context;
      const on = shown();

      if (on === undefined) {
        return handler(context);
      }

      if (!keeps(nextRoute)) {
        if (exit?.on === on && !exit.signal.aborted && !keeps(route)) {
          return;
        }

        exit = { on, signal };
      }

      if (on === route || isSameNotFoundPage(on, route)) {
        return handler(context);
      }

      // Ahead of the handler, which may take its own component away.
      const isGone = new Promise<void>((resolve) => {
        release = () => {
          // An error that is there by then still refuses the navigation.
          queueMicrotask(resolve);
        };
      });
      const isDone = adoptThenable(handler(context)) as
        Promise<void> | undefined;

      return isDone && Promise.race([isDone, isGone]);
    }, options),
    release: () => {
      release?.();
    },
  };
}
