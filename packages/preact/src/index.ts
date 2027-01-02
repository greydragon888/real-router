// Components
export { RouteView } from "./components/RouteView";

export { Link } from "./components/Link";

export { RouterErrorBoundary } from "./components/RouterErrorBoundary";

// Hooks
export { useRouter } from "./hooks/useRouter";

export { useNavigator } from "./hooks/useNavigator";

export { useRouteUtils } from "./hooks/useRouteUtils";

export { useRoute } from "./hooks/useRoute";

export { useRouteNode } from "./hooks/useRouteNode";

export { useRouterTransition } from "./hooks/useRouterTransition";

export { useRouteExit } from "./hooks/useRouteExit";

export { useRouteEnter } from "./hooks/useRouteEnter";

// Context
export { RouterProvider } from "./RouterProvider";

// DOM utilities
export { createDirectionTracker } from "./dom-utils";

// Types
export type { LinkProps, RouteContext } from "./types";

export type { RouterProviderProps } from "./RouterProvider";

export type { RouterErrorBoundaryProps } from "./components/RouterErrorBoundary";

export type {
  DirectionTracker,
  RouteAnnouncerOptions,
  ScrollRestorationOptions,
  ScrollSpyOptions,
} from "./dom-utils";

export type {
  RouteViewProps,
  RouteViewMatchProps,
  RouteViewSelfProps,
  RouteViewNotFoundProps,
} from "./components/RouteView";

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

export type { Navigator } from "@real-router/core";

export type { RouteUtils } from "@real-router/route-utils";

export type { RouterTransitionSnapshot } from "@real-router/sources";
