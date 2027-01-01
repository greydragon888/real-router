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
 * views. A page may hold a provider with another router, so `keeps` names one.
 */
export interface Page {
  /** The route that Preact has shown last, of the router of the provider around it. */
  shown: () => State | undefined;
  /** Whether the views would keep the page for `route`. */
  keeps: (router: Router, route: State) => boolean;
}

// Each provider gives `shown`, and a hook of the adapter throws without a provider.
export const PageContext = createContext({
  keeps: () => true,
} as unknown as Page);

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
