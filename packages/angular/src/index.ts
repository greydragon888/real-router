export { provideRealRouter, ROUTER, NAVIGATOR, ROUTE } from "./providers";

export type { RealRouterOptions } from "./providers";

// The SSR surface is the `/ssr` subpath, `@real-router/angular/ssr`.
export {
  injectRouter,
  injectNavigator,
  injectRoute,
  injectRouteNode,
  injectRouteUtils,
  injectRouterTransition,
  injectIsActiveRoute,
  injectRouteExit,
  injectRouteEnter,
} from "./functions";

export type {
  RouteExitContext,
  RouteExitHandler,
  UseRouteExitOptions,
  RouteEnterContext,
  RouteEnterHandler,
  UseRouteEnterOptions,
} from "./functions";

export { RouteView } from "./components/RouteView";

export { RouterErrorBoundary } from "./components/RouterErrorBoundary";

export { NavigationAnnouncer } from "./components/NavigationAnnouncer";

export { RouteMatch } from "./directives/RouteMatch";

export { RouteSelf } from "./directives/RouteSelf";

export { RouteNotFound } from "./directives/RouteNotFound";

export { RealLink } from "./directives/RealLink";

export { RealLinkActive } from "./directives/RealLinkActive";

export { createDirectionTracker } from "./dom-utils";

export type {
  DirectionTracker,
  ScrollRestorationOptions,
  ScrollSpyOptions,
} from "./dom-utils";

export type { RouteSignals, ErrorContext } from "./types";

export type {
  RouteSnapshot,
  RouterTransitionSnapshot,
  RouterErrorSnapshot,
} from "@real-router/sources";

export type { Navigator } from "@real-router/core";

export type { RouteUtils } from "@real-router/route-utils";
