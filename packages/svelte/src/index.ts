// Components
export { default as RouteView } from "./components/RouteView.svelte";

export { default as Link } from "./components/Link.svelte";

export { default as Lazy } from "./components/Lazy.svelte";

export { default as RouterErrorBoundary } from "./components/RouterErrorBoundary.svelte";

// Composables
export { useRouter } from "./composables/useRouter.svelte.js";

export { useNavigator } from "./composables/useNavigator.svelte.js";

export { useRouteUtils } from "./composables/useRouteUtils.svelte.js";

export { useRoute } from "./composables/useRoute.svelte.js";

export { useRouteNode } from "./composables/useRouteNode.svelte.js";

export { useRouterTransition } from "./composables/useRouterTransition.svelte.js";

export { useRouteExit } from "./composables/useRouteExit.svelte.js";

export { useRouteEnter } from "./composables/useRouteEnter.svelte.js";

// Attachments
export { link } from "./attachments/link.js";

export type { LinkAttachmentParams } from "./attachments/link.js";

// Context
export { default as RouterProvider } from "./RouterProvider.svelte";

export { ROUTER_KEY, NAVIGATOR_KEY, ROUTE_KEY } from "./context.js";

// DOM utilities
export { createDirectionTracker } from "./dom-utils/index.js";

// Types
export type {
  LinkProps,
  RouteContext,
  RouterErrorBoundaryProps,
} from "./types.js";

export type {
  DirectionTracker,
  RouteAnnouncerOptions,
  ScrollRestorationOptions,
  ScrollSpyOptions,
} from "./dom-utils/index.js";

export type {
  RouteExitContext,
  RouteExitHandler,
  UseRouteExitOptions,
} from "./composables/useRouteExit.svelte.js";

export type {
  RouteEnterContext,
  RouteEnterHandler,
  UseRouteEnterOptions,
} from "./composables/useRouteEnter.svelte.js";

export type { Navigator } from "@real-router/core";

export type { RouteUtils } from "@real-router/route-utils";

export type {
  RouterTransitionSnapshot,
  RouterErrorSnapshot,
} from "@real-router/sources";
