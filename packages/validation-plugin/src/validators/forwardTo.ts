// packages/validation-plugin/src/validators/forwardTo.ts

import { raiser } from "@real-router/core/utils";

import { getTypeDescription } from "../type-guards";

import type { Route, DefaultDependencies } from "@real-router/core";

const atAddRoute = raiser("router", "addRoute");

/**
 * What a route validator asks about the table that ALREADY exists (#2382).
 *
 * ⚑ One question, so the route matcher is not handed to them: a walk of
 * `PluginApi.getTree()` answers it.
 */
export interface RouteLookup {
  hasRoute: (name: string) => boolean;
}

// ============================================================================
// Route Property Validation
// ============================================================================

/**
 * A batch route's name as the table holds it: `${parent}.${name}` under
 * `{ parent }` (#2566), which is also how a nested route is named.
 *
 * ⚠ Built from strings only, joined as core joins them (an empty parent adds
 * nothing). Both batch walks run before the names are judged, so either part
 * may still be anything; a name that is not a string is passed on as it is.
 */
export function nameInTable<Name>(
  parentName: unknown,
  name: Name,
): Name | string {
  return typeof parentName === "string" &&
    parentName !== "" &&
    typeof name === "string"
    ? `${parentName}.${name}`
    : name;
}

/**
 * Refuses a `forwardTo` that is neither a route name nor a function, as `update`
 * does (#1787). An async callback does not reach it: `guardNoAsyncCallbacks`
 * refuses one first at both batch positions.
 */
function validateForwardToProperty(forwardTo: unknown, fullName: string): void {
  if (forwardTo === undefined) {
    return;
  }

  if (typeof forwardTo !== "string" && typeof forwardTo !== "function") {
    throw atAddRoute.type`forwardTo must be a string or function for route "${fullName}", got ${getTypeDescription(forwardTo)}`;
  }
}

/**
 * A route's own default bag: a plain object, or absent. Read with `typeof` and
 * `Array.isArray` only — the bag belongs to the application and may be
 * Proxy-backed, so a check that enumerated it would invoke its accessors.
 */
function assertPlainBag(
  bag: unknown,
  slot: "defaultParams" | "defaultSearch",
  fullName: string,
): void {
  if (bag === undefined) {
    return;
  }

  if (bag === null || typeof bag !== "object" || Array.isArray(bag)) {
    throw atAddRoute.type`${slot} must be an object for route "${fullName}", got ${getTypeDescription(bag)}`;
  }
}

export function validateRouteProperties<
  Dependencies extends DefaultDependencies,
>(route: Route<Dependencies>, fullName: string): void {
  // ⚑ A guard that is not a function never reaches here: the check at each
  // batch position runs `guardRouteCallbacks` over the batch first.
  assertPlainBag(route.defaultParams, "defaultParams", fullName);
  // ⚑ `Route.defaultSearch` is a `SearchParams` bag, unlike `Options.defaultSearch`
  // which may legally be a callback — the two slots spell the same name and the
  // predicate must not be shared (#1787).
  assertPlainBag(route.defaultSearch, "defaultSearch", fullName);

  validateForwardToProperty(route.forwardTo, fullName);

  if (route.children) {
    for (const child of route.children) {
      const childFullName = nameInTable(fullName, child.name);

      validateRouteProperties(child, childFullName);
    }
  }
}
