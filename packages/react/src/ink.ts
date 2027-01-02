// Ink entry point — Ink 8+

// Components
export { RouteView } from "./components/RouteView";

export { InkLink } from "./components/InkLink";

export { InkRouterProvider } from "./components/InkRouterProvider";

export { RouterErrorBoundary } from "./components/RouterErrorBoundary";

// Hooks
export { useRouteNode } from "./hooks/useRouteNode";

export { useRoute } from "./hooks/useRoute";

export { useNavigator } from "./hooks/useNavigator";

export { useRouter } from "./hooks/useRouter";

export { useRouteUtils } from "./hooks/useRouteUtils";

export { useRouterTransition } from "./hooks/useRouterTransition";

export { useRouteExit } from "./hooks/useRouteExit";

export { useRouteEnter } from "./hooks/useRouteEnter";

// Types
export type { InkLinkProps, InkRouterProviderProps } from "./ink-types";

export type { RouteContext } from "./types";

export type {
  RouteExitContext,
  RouteExitHandler,
  UseRouteExitOptions,
} from "./hooks/useRouteExit";

export type {
  RouteEnterContext,
  RouteEnterHandler,
  UseRouteEnterOptions,
} from "./hooks/useRouteEnter";

export type {
  RouteViewProps,
  RouteViewMatchProps,
  RouteViewSelfProps,
  RouteViewNotFoundProps,
} from "./components/RouteView";

export type { RouterErrorBoundaryProps } from "./components/RouterErrorBoundary";

export type { Navigator } from "@real-router/core";

export type { RouteUtils } from "@real-router/route-utils";

export type { RouterTransitionSnapshot } from "@real-router/sources";
