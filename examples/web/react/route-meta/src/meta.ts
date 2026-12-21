import { UNKNOWN_ROUTE } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import type { Permission } from "./roles";
import type { DefaultDependencies, Route, State } from "@real-router/core";
// The interface: a plugin's and a guard's `router` is typed by it.
import type { Router } from "@real-router/core/types";

/** A field's text, or a function of the state when it depends on params. */
export type RouteText = string | ((state: State) => string);

// The fields of this app's routes. The augmentation types them in route
// literals, and `routeMeta` below reads them back with these types.
declare module "@real-router/core" {
  // A merged declaration repeats the interface's type parameters.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface Route<Dependencies extends DefaultDependencies> {
    /** The page's heading and the tab's title; a route without one shows its parent's. */
    title?: RouteText;
    /** The label of the route's breadcrumb; a route without one has no breadcrumb. */
    breadcrumb?: RouteText;
    /** What the user must hold to open the route and every route under it. */
    requiredPermissions?: readonly Permission[];
  }

  // The same fields through getRoutesApi(router).update(); null removes one.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface RouteConfigUpdate<Dependencies extends DefaultDependencies> {
    title?: RouteText | null;
    breadcrumb?: RouteText | null;
    requiredPermissions?: readonly Permission[] | null;
  }
}

export type RouteMeta = Pick<
  Route,
  "title" | "breadcrumb" | "requiredPermissions"
>;

/** The custom fields of the route `name`; `{}` for a route without any. */
export function routeMeta(router: Router, name: string): RouteMeta {
  // The record's values are `unknown` to the compiler, which lets it stand for
  // these fields unchecked: the route literals, which the augmentation types,
  // are what keeps it true.
  return getPluginApi(router).getRouteConfig(name) ?? {};
}

export function text(
  value: RouteText | undefined,
  state: State,
): string | undefined {
  return typeof value === "function" ? value(state) : value;
}

/**
 * The route and its ancestors, outermost first: `projects`,
 * `projects.project`, `projects.project.settings`. A route name holds no dot,
 * so the dotted name lists them.
 */
export function routeChain(name: string): string[] {
  const segments = name.split(".");

  return segments.map((_, index) => segments.slice(0, index + 1).join("."));
}

export const APP_NAME = "Route Meta";

/** The nearest `title` up the chain of `state`'s route. */
export function pageTitle(router: Router, state: State): string {
  if (state.name === UNKNOWN_ROUTE) {
    return "Page not found";
  }

  for (const name of routeChain(state.name).toReversed()) {
    const title = text(routeMeta(router, name).title, state);

    if (title !== undefined) {
      return title;
    }
  }

  return APP_NAME;
}
