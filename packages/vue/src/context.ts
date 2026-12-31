import type { RouteContext as RouteContextType } from "./types";
import type { HttpStatusSink } from "./utils/createHttpStatusSink";
import type { Router, Navigator, State } from "@real-router/core";
import type { InjectionKey } from "vue";

export const RouterKey: InjectionKey<Router> = Symbol("RouterKey");

export const NavigatorKey: InjectionKey<Navigator> = Symbol("NavigatorKey");

export const RouteKey: InjectionKey<RouteContextType> = Symbol("RouteKey");

/**
 * The page that a component is on: one of a `<RouteView>`, or the root around all the
 * views. A page may hold a provider with another router, so each question names one.
 */
export interface Page {
  /** The route of `router` that Vue has shown last. `undefined` for another one. */
  shown: (router: Router) => State | undefined;
  /** Whether the views would keep the page for `route`. */
  keeps: (router: Router, route: State) => boolean;
}

export const PageKey: InjectionKey<Page> = Symbol("PageKey");

/** Where no provider is around. */
export const NO_PAGE: Page = { shown: () => undefined, keeps: () => true };

export const HTTP_STATUS_KEY: InjectionKey<HttpStatusSink> =
  Symbol("HttpStatusSink");
