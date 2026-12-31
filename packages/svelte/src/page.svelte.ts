import { adoptThenable } from "@real-router/core/utils";
import { getContext, setContext } from "svelte";

import type { RouteExitHandler } from "./composables/useRouteExit.svelte.js";
import type { RouteContext } from "./types.js";
import type { Router, State } from "@real-router/core";
import type { Snippet } from "svelte";

/**
 * The page that a component is on: one of a `<RouteView>`, or the root around all
 * the views.
 *
 * Svelte creates the next page before it removes the one that the router has left,
 * and keeps that one for as long as its `out:` plays. The page has had its exit by
 * then, and is not asked about that of the next one (#3463).
 */
export interface Page {
  /** Called as a component is created. What it gives runs `handler` unless the exit is known to be another page's. */
  ownExit: (handler: RouteExitHandler) => RouteExitHandler;
  /** Called by a `<RouteView>` that has shown a route before, as it opens another page. */
  turn: () => void;
  /** The route that Svelte has shown last. */
  shown: () => State | undefined;
  /** Whether the views would keep the page for `route`. */
  keeps: (route: State) => boolean;
}

/** Under the router, for a widget on a page may have one of its own. */
export function setPage(router: Router, page: Page): void {
  setContext(router, page);
}

/** A provider of the app's own gives no page. */
export function getPage(router: Router): Page {
  return (
    getContext<Page | undefined>(router) ?? {
      ownExit: (handler) => handler,
      turn: () => {},
      shown: () => undefined,
      keeps: () => true,
    }
  );
}

/**
 * Makes the root the page of the components in a provider. It is a page of every
 * route: what is on the screen in it hears each exit.
 *
 * Gives the function that hands `children` to the block that renders them. An effect
 * may change the route, and Svelte then runs the blocks that show it right away, ahead
 * of any `$effect.pre`. Of those blocks this one is the first.
 *
 * It reads the route whether or not something in the app does, and so keeps the source
 * connected: one that connected for the page that reads the route would miss the
 * navigation that opened the page, and `useRouteEnter` with it.
 */
export function setRootPage(
  router: Router,
  current: RouteContext["route"],
): (children: Snippet) => Snippet {
  // A provider may be on a page of another one of the same router.
  const around = getPage(router);

  // The route that Svelte has begun to show, the one it has shown to the end, and the
  // one a view has last turned at.
  let begun: State | undefined;
  let ended: State | undefined;
  let turned: State | undefined;

  // An `$effect` stands behind the app in the provider, and what it creates with it.
  $effect(() => {
    $effect.pre(() => {
      ended = current.current;
    });
  });

  setPage(router, {
    ownExit: (handler) => {
      const onExit = around.ownExit(handler);
      let shown: State | undefined;

      $effect.pre(() => {
        shown = current.current;
      });

      // Svelte does not come to the end for an error of a page, or for data that one
      // waits for. The component may be there yet.
      const isGone = (): boolean => shown !== begun && ended === begun;

      const whenGone = (): Promise<void> =>
        new Promise((resolve) => {
          queueMicrotask(() => {
            if (isGone()) {
              resolve();
            }
          });
        });

      return (context) => {
        // Svelte has come to the component, and no page has changed the route since.
        if (shown === begun && (ended === begun || current.current === begun)) {
          return onExit(context);
        }

        // Svelte has not come to the component. By the next microtask it has come to
        // all that stay.
        if (turned !== begun || shown !== ended) {
          return Promise.resolve().then(() =>
            isGone() || context.signal.aborted ? undefined : onExit(context),
          );
        }

        // What is around a view stays, so the handler runs at once. In that microtask
        // Svelte would mount a page that sends the visitor on from an `$effect.pre`
        // which reads the route. A component that goes all the same does not hold the
        // router.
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
  });

  return (children) => {
    begun = current.current;

    return children;
  };
}
