// Components
export { RouteView } from "./components/RouteView";

export { Link } from "./components/Link";

export { RouterErrorBoundary } from "./components/RouterErrorBoundary";

// Directives
export { vLink } from "./directives/vLink";

// Composables
export { useRouter } from "./composables/useRouter";

export { useNavigator } from "./composables/useNavigator";

export { useRouteUtils } from "./composables/useRouteUtils";

export { useRoute } from "./composables/useRoute";

export { useRouteNode } from "./composables/useRouteNode";

export { useRouterTransition } from "./composables/useRouterTransition";

export { useRouteExit } from "./composables/useRouteExit";

export { useRouteEnter } from "./composables/useRouteEnter";

// Plugin
export { createRouterPlugin } from "./createRouterPlugin";

// Context
export { RouterProvider } from "./RouterProvider";

export { RouterKey, NavigatorKey, RouteKey } from "./context";

// DOM utilities
export { createDirectionTracker } from "./dom-utils";

// Types
export type { RouteContext, LinkProps } from "./types";

export type { RouterErrorBoundaryProps } from "./components/RouterErrorBoundary";

export type { LinkDirectiveValue } from "./directives/vLink";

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
} from "./composables/useRouteExit";

export type {
  RouteEnterContext,
  RouteEnterHandler,
  UseRouteEnterOptions,
} from "./composables/useRouteEnter";

export type { Navigator } from "@real-router/core";

export type { RouteUtils } from "@real-router/route-utils";

export type { RouterTransitionSnapshot } from "@real-router/sources";
