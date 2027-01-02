// React Server entry — type-only re-exports under `react-server` condition (RSC bundlers). See CLAUDE.md.
//
// SSR-feature prop types (`AwaitProps`, `StreamedProps`, `ClientOnlyProps`,
// `ServerOnlyProps`) live in the `/ssr.react-server` entry — Server
// Components that need them import from `@real-router/react/ssr` (resolves
// to types only under the `react-server` condition).

export type { LinkProps, RouteContext } from "./types";

export type { RouterProviderProps } from "./RouterProvider";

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

export type {
  DirectionTracker,
  RouteAnnouncerOptions,
  ScrollRestorationOptions,
  ScrollSpyOptions,
} from "./dom-utils";

export type { Navigator } from "@real-router/core";

export type { RouteUtils } from "@real-router/route-utils";

export type { RouterTransitionSnapshot } from "@real-router/sources";
