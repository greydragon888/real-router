import { adoptThenable } from "@real-router/core/utils";
import {
  createContext,
  createEffect,
  createMemo,
  onCleanup,
  useContext,
} from "solid-js";

import type { RouteExitHandler } from "./hooks/useRouteExit";
import type { RouteState } from "./types";
import type { Router, State } from "@real-router/core";
import type { Accessor } from "solid-js";

/**
 * The page that a component is on: one of a `<RouteView>`, or the root around all
 * the views.
 *
 * Solid creates the next page before it removes the one that the router has left,
 * and keeps that one on the screen while the next one waits for its data. The page
 * has had its exit by then: its handlers hear no other (#3463).
 */
export interface Page {
  router: Router;
  /** Called as a component is created. What it gives runs `handler` unless the exit is known to be another page's. */
  ownExit: (handler: RouteExitHandler) => RouteExitHandler;
  /** Called by a `<RouteView>` that is on the screen, as it opens another page. */
  turn: () => void;
  /** The route that Solid has shown last. */
  shown: () => State | undefined;
  /** Whether the views would keep the page for `route`. */
  keeps: (route: State) => boolean;
}

export const PageContext = createContext<Page | null>(null);

/** A provider of the app's own gives no page, or one of another router. */
export function usePage(router: Router): Page {
  const page = useContext(PageContext);

  return page?.router === router
    ? page
    : {
        router,
        ownExit: (handler) => handler,
        turn: () => {},
        shown: () => undefined,
        keeps: () => true,
      };
}

/** The root is a page of every route: what is on the screen in it hears each exit. */
export function createRootPage(
  router: Router,
  routeState: Accessor<RouteState>,
): Page {
  // A provider may be on a page of another one of the same router.
  const around = usePage(router);

  // The route that Solid has begun to show, the one it has shown, and the one a view
  // has last turned at.
  let begun: State | undefined;
  let ended: State | undefined;
  let turned: State | undefined;

  // The provider comes ahead of the components in it: here before the next page is
  // created, and in the second function once the last one is gone.
  createEffect(
    () => {
      begun = routeState().route;

      return begun;
    },
    (route) => {
      ended = route;
    },
  );

  return {
    router,
    ownExit: (handler) => {
      const onExit = around.ownExit(handler);
      let shown: State | undefined;

      createMemo(() => {
        shown = routeState().route;
      });
      onCleanup(() => {
        shown = undefined;
      });

      // By the name. A component that the app replaces for another param has had no exit,
      // and stays on the screen for as long as the next one waits for its data.
      const isGone = (): boolean => shown?.name !== begun?.name;

      const whenGone = (): Promise<void> =>
        new Promise((resolve) => {
          queueMicrotask(() => {
            if (isGone()) {
              resolve();
            }
          });
        });

      return (context) => {
        if (ended === begun) {
          return onExit(context);
        }

        // Solid is showing a route, and does not say which components stay. By the
        // next microtask it has come to those that do, and removed the others.
        if (turned !== begun) {
          return Promise.resolve().then(() =>
            isGone() || context.signal.aborted ? undefined : onExit(context),
          );
        }

        // What is around a view stays, so the handler runs at once. In that microtask
        // Solid would mount a page that sends the visitor on from its body. A
        // component that goes all the same does not hold the router.
        const isDone = adoptThenable(onExit(context)) as
          Promise<void> | undefined;

        return isDone && Promise.race([isDone, whenGone()]);
      };
    },
    turn: () => {
      turned = begun;
      around.turn();
    },
    shown: () => ended,
    keeps: around.keeps,
  };
}
