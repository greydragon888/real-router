import { createContext } from "preact";
import { useContext } from "preact/hooks";

import type { RouteContext as RouteContextType } from "./types";
import type { Router, Navigator, State } from "@real-router/core";
import type { Context } from "preact";

export const RouteContext = createContext<RouteContextType | null>(null);

export const RouterContext = createContext<Router | null>(null);

export const NavigatorContext = createContext<Navigator | null>(null);

/**
 * The page that a component is on: one of a `<RouteView>`, or the root around all the
 * views. A page may hold a provider with another router, so each question names one.
 */
export interface Page {
  /** The route of `router` that Preact has shown last. `undefined` for another one. */
  shown: (router: Router) => State | undefined;
  /** Whether the views would keep the page for `route`. */
  keeps: (router: Router, route: State) => boolean;
}

export const PageContext = createContext<Page>({
  shown: () => undefined,
  keeps: () => true,
});

export function createUseContextOrThrow<T>(
  context: Context<T | null>,
  hookName: string,
): () => T {
  return () => {
    const value = useContext(context);

    if (!value) {
      throw new Error(`${hookName} must be used within a RouterProvider`);
    }

    return value;
  };
}
