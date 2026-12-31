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
 * views.
 */
export interface Page {
  /** The route that React has shown last. */
  shownRef: Readonly<RefObject<State | undefined>>;
  /**
   * Whether all the views around would keep the page for a route. A page may hold a
   * provider with another router, whose routes are none of theirs.
   */
  keeps: (router: Router, routeName: string) => boolean;
  /** Whether the page is the one that all the views around have shown last. */
  isShown: () => boolean;
  /** Whether its view is on the screen: a `<Suspense>` or an `<Activity>` can hide it. */
  isOnScreen: () => boolean;
}

const always = () => true;

/** By default, the page around all the views: the same one for every route. */
export const PageContext = createContext<Page>({
  shownRef: { current: undefined },
  keeps: always,
  isShown: always,
  isOnScreen: always,
});
