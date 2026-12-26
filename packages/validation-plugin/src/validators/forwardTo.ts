// packages/validation-plugin/src/validators/forwardTo.ts

import { resolveForwardChain } from "@real-router/core";
import { internalDefect, raiser, putField } from "@real-router/core/utils";
import { buildParamMeta } from "@real-router/core/validation";

import { getTypeDescription } from "../type-guards";

import type { Route, DefaultDependencies } from "@real-router/core";

const atAddRoute = raiser("router", "addRoute");

/**
 * What a route validator asks about the table that ALREADY exists (#2382).
 *
 * ⚑ Two questions, both data — so the route matcher is not handed to them. For
 * the registered table both are answered by a walk of `PluginApi.getTree()`. The
 * table a `replace()` batch joins holds the root path and no route, and its
 * lookup answers accordingly (#2562).
 */
export interface RouteLookup {
  hasRoute: (name: string) => boolean;
  /**
   * The paths from the root path down to a route the table holds, as declared.
   * `""` is the root node's name, so it asks for the root path alone.
   */
  pathsTo: (name: string) => string[];
}

/**
 * Intrinsics captured at module load (#1971).
 *
 * ⚑ These DECIDE — each answers "what is on this object" for a value this module
 * did not build, so read off the live global they are the weakest point of every
 * check built on them. `guards.ts` states the doctrine and its measurement: one
 * naive `Object.hasOwn` polyfill walked straight through five sibling readers
 * while the single captured guard held.
 *
 * ⚠ Capture narrows the window from "any time after boot" to "before this module
 * loads". It does not close it — a shim evaluated ahead of core still wins
 * (#1798), which is the doctrine's own caveat and travels with it.
 */
const objectKeys = Object.keys;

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

// ============================================================================
// ForwardTo Validation
// ============================================================================

/** A splat with a segment after it: a URL carries one only as its last segment. */
const INNER_SPLAT = /\/\*[^/]+(?=\/+[^/])/gu;

/**
 * The params a route's URL carries, given the paths from the root path down to
 * it (#2570). A `~` path starts the URL over, and a splat inside it is left out,
 * so these are not the params declared on the way: `PluginApi.getUrlParams` lists
 * those, and leaves the root path's out. Each path is read with core's
 * `buildParamMeta`, so a name is core's own reading of it (#2569).
 */
function urlParamsOf(paths: readonly string[]): Set<string> {
  let url = "";

  for (const path of paths) {
    const above = path.startsWith("~") ? "" : url;

    url = `${above}/${buildParamMeta(path).pathPattern}`;
  }

  return new Set(buildParamMeta(url.replaceAll(INNER_SPLAT, "")).urlParams);
}

/** The params a forward's target needs that its source does not hold. */
export function missingForwardParams(
  sourcePaths: readonly string[],
  targetPaths: readonly string[],
): string[] {
  const held = urlParamsOf(sourcePaths);

  return [...urlParamsOf(targetPaths)].filter((param) => !held.has(param));
}

function collectPathsToRoute<Dependencies extends DefaultDependencies>(
  routes: readonly Route<Dependencies>[],
  routeName: string,
  parentName = "",
  paths: string[] = [],
): string[] {
  for (const route of routes) {
    const fullName = parentName ? `${parentName}.${route.name}` : route.name;
    const currentPaths = [...paths, route.path];

    if (fullName === routeName) {
      return currentPaths;
    }

    if (route.children && routeName.startsWith(`${fullName}.`)) {
      // eslint-disable-next-line unicorn/no-useless-recursion -- intentional route-tree descent; a loop rewrite needs a labeled break and obscures path resolution
      return collectPathsToRoute(
        route.children,
        routeName,
        fullName,
        currentPaths,
      );
    }
  }

  /* v8 ignore next -- @preserve unreachable: callers validate existence */
  throw internalDefect.plain`collectPathsToRoute: route "${routeName}" not found`;
}

function collectRouteNames<Dependencies extends DefaultDependencies>(
  routes: readonly Route<Dependencies>[],
  parentName = "",
): Set<string> {
  const names = new Set<string>();

  for (const route of routes) {
    const fullName = parentName ? `${parentName}.${route.name}` : route.name;

    names.add(fullName);

    if (route.children) {
      for (const childName of collectRouteNames(route.children, fullName)) {
        names.add(childName);
      }
    }
  }

  return names;
}

function collectForwardMappings<Dependencies extends DefaultDependencies>(
  routes: readonly Route<Dependencies>[],
  parentName = "",
): Map<string, string> {
  const mappings = new Map<string, string>();

  for (const route of routes) {
    const fullName = parentName ? `${parentName}.${route.name}` : route.name;

    if (route.forwardTo && typeof route.forwardTo === "string") {
      mappings.set(fullName, route.forwardTo);
    }

    if (route.children) {
      for (const [key, value] of collectForwardMappings(
        route.children,
        fullName,
      )) {
        mappings.set(key, value);
      }
    }
  }

  return mappings;
}

/** `RouteLookup.pathsTo` for a route of the batch. */
type BatchPaths = RouteLookup["pathsTo"];

function validateSingleForward(
  fromRoute: string,
  targetRoute: string,
  pathsTo: BatchPaths,
  batchNames: Set<string>,
  lookup: RouteLookup,
): void {
  const exists = lookup.hasRoute(targetRoute);
  const existsInBatch = batchNames.has(targetRoute);

  // Core refuses the same targets in the same words, below this check (#3063);
  // `bare-core-message-parity.test.ts` holds the two answers together.
  if (!exists && !existsInBatch) {
    throw atAddRoute.plain`forwardTo target "${targetRoute}" does not exist for route "${fromRoute}"`;
  }

  const missingParams = missingForwardParams(
    pathsTo(fromRoute),
    exists ? lookup.pathsTo(targetRoute) : pathsTo(targetRoute),
  );

  if (missingParams.length > 0) {
    throw atAddRoute.plain`forwardTo target "${targetRoute}" requires params [${missingParams.join(", ")}] that are not available in source route "${fromRoute}"`;
  }
}

export function validateForwardToTargets<
  Dependencies extends DefaultDependencies,
>(
  routes: readonly Route<Dependencies>[],
  existingForwardMap: Readonly<Record<string, string>>,
  lookup: RouteLookup,
  parentName?: string,
): void {
  // ⚑ Added under { parent }, a batch route is the table's
  // `${parent}.${short}`, and a `forwardTo` names routes by those full names.
  // So every question about the batch — which names it holds, the paths down
  // to one of them, the key its forward sits under — starts from the parent
  // (#1224, #2566).
  const batchNames = collectRouteNames(routes, parentName);
  // The table holds the parent: the check at the batch position refuses one it
  // does not hold before this walk runs.
  const pathsAbove = lookup.pathsTo(parentName ?? "");
  // The paths walk starts inside the batch, so the parent is cut off the name
  // once here rather than joined to every name the walk compares.
  const pathsTo: BatchPaths = (fullName) => [
    ...pathsAbove,
    ...collectPathsToRoute(
      routes,
      parentName ? fullName.slice(parentName.length + 1) : fullName,
    ),
  ];

  const batchForwards = collectForwardMappings(routes, parentName);

  const combinedForwardMap: Record<string, string> = { ...existingForwardMap };

  for (const [from, to] of batchForwards) {
    // A ROUTE NAME as the key (#1852): an ambient accessor under it made
    // `routesApi.add()` throw, so the routes were never registered — the
    // validator becoming the failure.
    putField(combinedForwardMap, from, to);
  }

  for (const [fromRoute, targetRoute] of batchForwards) {
    validateSingleForward(fromRoute, targetRoute, pathsTo, batchNames, lookup);
  }

  for (const fromRoute of objectKeys(combinedForwardMap)) {
    resolveForwardChain(fromRoute, combinedForwardMap);
  }
}
