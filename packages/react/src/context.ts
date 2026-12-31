import { createContext } from "react";

import type { RouteContext as RouteContextType } from "./types";
import type { Router, Navigator, State } from "@real-router/core";
import type { RefObject } from "react";

// The contexts of the provider use the `<T | null>` shape with a `null` default.
// Hooks (useRouter / useRoute / useNavigator) treat a `null` read as
// "RouterProvider missing" and throw — this surfaces wiring mistakes loudly
// instead of letting consumers chase an undefined router instance.
export const RouteContext = createContext<RouteContextType | null>(null);

export const RouterContext = createContext<Router | null>(null);

export const NavigatorContext = createContext<Navigator | null>(null);

/**
 * The page that a component is on: one of a `<RouteView>`, or the root around all the
 * views. A page may hold a provider with another router, so a view is asked for one.
 */
export interface Page {
  /** The route that React has shown last. */
  shownRef: Readonly<RefObject<State | undefined>>;
  /** Whether a component on the page hears that `router` leaves a route. */
  hears: (router: Router, leaving: State) => boolean;
  /** Whether the views would keep the page for `route`. */
  keeps: (router: Router, route: State) => boolean;
}

export const PageContext = createContext<Page>({
  shownRef: { current: undefined },
  hears: () => true,
  keeps: () => true,
});
