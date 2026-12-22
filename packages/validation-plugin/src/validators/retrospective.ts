// packages/validation-plugin/src/validators/retrospective.ts

import { raiser } from "@real-router/core/utils";
import { isAsyncFunction } from "@real-router/core/validation";

import type { RouteLookup } from "./forwardTo";
import type { LimitsConfig } from "@real-router/core";
import type { RouterLogger } from "@real-router/core/types";

const atNavigateToDefault = raiser("router", "navigateToDefault");
const atValidationPlugin = raiser("validation-plugin");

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
const objectEntries = Object.entries;

/**
 * Retrospective validators — run once, at `usePlugin()` time, over what the
 * router already holds. Called by the validation plugin in a try/catch with
 * rollback.
 *
 * Every function takes FACTS read from the published surface (#2382): the
 * routes as `RoutesApi.get` reports them, the one-hop forward map, the resolved
 * limits, the dependency names. None of them receives a core store.
 */

/**
 * A route as `RoutesApi.get` reports it, with the default bags typed `unknown` —
 * the pass exists to catch values the declared type rules out.
 *
 * ⚠ The codecs are typed as functions because `get()` reports nothing else:
 * core refuses a truthy codec that is not a function at every registration
 * door (#2397), drops a falsy one (#1797), and reports the function the
 * application registered (#2348).
 */
interface RouteFacts {
  name: string;
  path: string;
  defaultParams?: unknown;
  defaultSearch?: unknown;
  decodeParams?: (channels: never) => unknown;
  encodeParams?: (channels: never) => unknown;
  children?: readonly RouteFacts[];
}

// =============================================================================
// Private helpers
// =============================================================================

function walkRoutes(
  routes: readonly RouteFacts[],
  callback: (route: RouteFacts, fullName: string) => void,
  parentName = "",
): void {
  for (const route of routes) {
    const fullName = parentName ? `${parentName}.${route.name}` : route.name;

    callback(route, fullName);

    if (route.children) {
      walkRoutes(route.children, callback, fullName);
    }
  }
}

/** One slot of every route, in walk order, skipping routes that leave it unset. */
function collectSlot<Value>(
  routes: readonly RouteFacts[],
  pick: (route: RouteFacts) => Value | undefined,
): [string, Value][] {
  const entries: [string, Value][] = [];

  walkRoutes(routes, (route, fullName) => {
    const value = pick(route);

    if (value !== undefined) {
      entries.push([fullName, value]);
    }
  });

  return entries;
}

/**
 * Asserts that a function value is not async (native or transpiled), as
 * {@link isAsyncFunction} reads it.
 */
// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type -- `RouteFacts` types every codec as a function
function assertNotAsync(fn: Function, label: string, routeName: string): void {
  if (isAsyncFunction(fn)) {
    throw atValidationPlugin.type`Route "${routeName}" ${label} cannot be async`;
  }
}

// =============================================================================
// 1. validateForwardToConsistency
// =============================================================================

/**
 * Validates every one-hop forward: the target exists, and the source has every
 * path slot the target requires.
 *
 * ⚠ No cycle walk: core refuses a forwardTo cycle, and a chain past its depth,
 * at every door that populates the table, so a registered table holds neither.
 *
 * @param forwardMap - The ONE-HOP forward map, from `PluginApi.getForwardMap()`
 * @param lookup - Existence and path slots of routes that already exist
 * @throws {Error} If any forwardTo target does not exist in the tree
 * @throws {Error} If param incompatibility is detected across a forwardTo pair
 */
export function validateForwardToConsistency(
  forwardMap: Readonly<Record<string, string>>,
  lookup: RouteLookup,
): void {
  // Check target existence and param compatibility for each static mapping
  for (const [fromRoute, targetRoute] of objectEntries(forwardMap)) {
    if (!lookup.hasRoute(targetRoute)) {
      throw atValidationPlugin.plain`validateForwardToConsistency: forwardTo target "${targetRoute}" does not exist in tree (source route: "${fromRoute}")`;
    }

    // Validate param compatibility: target must not require params absent in source
    const sourceParams = new Set(lookup.getUrlParams(fromRoute));
    // A registered route lists each slot once: core refuses a name it declares
    // twice.
    const missingParams = lookup
      .getUrlParams(targetRoute)
      .filter((param) => !sourceParams.has(param));

    if (missingParams.length > 0) {
      throw atValidationPlugin.plain`validateForwardToConsistency: forwardTo target "${targetRoute}" requires params [${missingParams.join(", ")}] not available in source route "${fromRoute}"`;
    }
  }
}

// =============================================================================
// 2. validateRouteProperties
// =============================================================================

/** Every entry of a default-bag slot is a plain object, or the route is bad. */
function assertPlainBagSlot(
  slot: [string, unknown][],
  slotName: "defaultParams" | "defaultSearch",
): void {
  for (const [routeName, bag] of slot) {
    if (bag === null || typeof bag !== "object" || Array.isArray(bag)) {
      throw atValidationPlugin.type`validateRoutePropertiesStore: route "${routeName}" ${slotName} must be a plain object, got ${Array.isArray(bag) ? "array" : typeof bag}`;
    }
  }
}

/**
 * Validates route properties for every registered route: the codecs are
 * synchronous, and the default bags are plain objects.
 * Adapted from: validateRouteProperties() in forwardToValidation.ts
 *
 * ⚠ A `forwardTo` callback is not judged here: core refuses an async one at
 * every registration door, `createRouter` included, and a `forwardTo` that is
 * neither a route name nor a function (#2394, #3111).
 *
 * @param routes - Every top-level route, nested, as `RoutesApi.get` reports it
 * @throws {TypeError} If any decoder/encoder is async
 * @throws {TypeError} If any defaultParams or defaultSearch is not a plain object
 */
export function validateRoutePropertiesStore(
  routes: readonly RouteFacts[],
): void {
  const decoders = collectSlot(routes, (route) => route.decodeParams);
  const encoders = collectSlot(routes, (route) => route.encodeParams);

  // The codecs must be synchronous: matchPath / buildPath read their answer at once.
  for (const [routeName, decoder] of decoders) {
    assertNotAsync(decoder, "decoder", routeName);
  }

  for (const [routeName, encoder] of encoders) {
    assertNotAsync(encoder, "encoder", routeName);
  }

  // The two default bags carry the same rule, one slot apart (#1787).
  // ⚠ Reachable only for a TRUTHY value: core drops a falsy structural field
  // before anything is stored, so this pass has nothing left to read for one.
  // `structural-field-coverage-authority-1787` derives that boundary.
  assertPlainBagSlot(
    collectSlot(routes, (route) => route.defaultParams),
    "defaultParams",
  );
  assertPlainBagSlot(
    collectSlot(routes, (route) => route.defaultSearch),
    "defaultSearch",
  );
}

// =============================================================================
// 3. validateDependenciesStructure
// =============================================================================

/**
 * Validates the resolved limits.
 *
 * ⚠ No walk of the dependency record: core refuses a getter at every
 * dependency door, and no published door hands the record out.
 *
 * @param limits - The resolved limits, from `PluginApi.getResolvedLimits()`
 * @throws {TypeError} If a limit is not an integer
 */
export function validateDependenciesStructure(
  limits: Readonly<LimitsConfig>,
): void {
  for (const [key, value] of objectEntries(limits)) {
    // ⚑ `Number.isInteger`, not `typeof === "number"`. Core coerces the caller's
    // limits ONCE at construction (#1875), so every resolved limit is already
    // `typeof "number"` — and `Number(undefined)`, `Number("abc")` and
    // `Number({})` are all `NaN`, which passes a `typeof` test. The values
    // worth rejecting are spread across that type; `retrospective.test.ts`
    // owns which ones and reds on both `typeof` and `isFinite`. This also lands
    // the check on the same predicate `validateLimitValue` already uses, so the
    // two mirrors agree.
    if (!Number.isInteger(value)) {
      throw atValidationPlugin.type`validateDependenciesStructure: deps.limits.${key} must be an integer, got ${String(value)}`;
    }
  }
}

// =============================================================================
// 4. validateLimitsConsistency
// =============================================================================

/**
 * Validates that the dependency count does not exceed the resolved limit.
 *
 * @param dependencyCount - How many dependencies the router holds
 * @param maxDeps - `maxDependencies` from the resolved limits
 * @throws {RangeError} If dependency count exceeds maxDependencies limit (#1225:
 *   `>` not `>=` — an at-limit store is legal, mirroring the live limiter)
 */
export function validateLimitsConsistency(
  dependencyCount: number,
  maxDeps: number,
): void {
  // `>`, not `>=` (#1225): the live limiter (`validateDependencyLimit`) counts
  // BEFORE the insert, so a store may legally REACH exactly maxDependencies. This
  // retrospective pass checks committed STATE (re-run on usePlugin AND every
  // cloneRouter), so it must accept an at-limit store and reject only one that
  // STRICTLY exceeds the limit — else every SSR per-request clone of an at-limit
  // base throws.
  if (maxDeps > 0 && dependencyCount > maxDeps) {
    throw atValidationPlugin.range`validateLimitsConsistency: dependency count (${dependencyCount}) exceeds maxDependencies limit (${maxDeps})`;
  }
}

// =============================================================================
// 5. validateResolvedDefaultRoute
// =============================================================================

/**
 * Validates that a resolved defaultRoute name points to a route that exists
 * in the tree. Called at two places:
 *
 *   1. At plugin registration (retrospective) — with the static string value
 *      of options.defaultRoute, if any.
 *   2. At runtime inside resolveDefault() — with the return value of a
 *      DefaultRouteCallback, on every navigateToDefault(). (`start()` has no
 *      `defaultRoute` fallback — measured, it consults the option zero times.)
 *
 * No-op for empty string (means "no default configured" — handled upstream by
 * NavigationNamespace.navigateToDefault).
 */
/** Shared predicate; each door owns its own head, so no prefix travels as data. */
function namesNoRoute(
  routeName: unknown,
  lookup: RouteLookup,
): routeName is string {
  return (
    typeof routeName === "string" &&
    routeName !== "" &&
    !lookup.hasRoute(routeName)
  );
}

/**
 * The retrospective pass, for a `defaultRoute` configured as a STRING. No call
 * reaches it — the sweep runs over a table that is already registered — so the
 * refusal names the package rather than a door.
 */
export function validateConfiguredDefaultRoute(
  routeName: unknown,
  lookup: RouteLookup,
): void {
  if (namesNoRoute(routeName, lookup)) {
    throw atValidationPlugin.plain`defaultRoute resolved to non-existent route: "${routeName}"`;
  }
}

/**
 * The runtime pass, for a `defaultRoute` configured as a CALLBACK. Reached from
 * `navigateToDefault()` alone, so the caller made a call they can look up and the
 * refusal names it. ⚠ It arrives as a rejected promise: the `catch` around
 * `resolveDefault()` preserves the user callback's throw shape.
 */
export function validateResolvedDefaultRoute(
  routeName: unknown,
  lookup: RouteLookup,
): void {
  if (namesNoRoute(routeName, lookup)) {
    throw atNavigateToDefault.plain`defaultRoute callback resolved to non-existent route: "${routeName}"`;
  }
}

/**
 * Reports EXTERNAL guards bound to a name the route tree does not carry
 * (#2049).
 *
 * ⚑ **Why this cannot live at the door.** Registering a guard before its route
 * exists is a declared, working capability — register for `"later"`, add the
 * route, navigate, and the guard fires. At `addActivateGuard` a typo and a
 * not-yet-added route are therefore indistinguishable, and a reject there would
 * retire the capability. `start()` is the first moment they come apart: the tree
 * is built by then, so a guard naming nothing is a typo or a route the
 * application will add later, and the second is rare after boot.
 *
 * ⚠ **A warning, not a throw, unlike `validateResolvedDefaultRoute` one door
 * over.** A `defaultRoute` naming nothing is unusable, so that one throws. A
 * guard for a route added after `start()` is unusual but legitimate — the
 * capability above is not scoped to before-start — so this reports and steps
 * aside.
 *
 * ⚠ **EXTERNAL origins only.** A definition guard arrives attached to a route in
 * the config, so its name cannot be a typo by construction; reporting it would
 * be noise no caller could act on. `PluginApi.getExternalGuardNames()` hands
 * out exactly that origin, each name once.
 */
export function warnOrphanedGuards(
  guardNames: readonly string[],
  lookup: RouteLookup,
  logger: RouterLogger,
): void {
  for (const name of guardNames) {
    if (!lookup.hasRoute(name)) {
      logger.warn(
        "router.start",
        `Guard registered for route "${name}", which the route tree does not contain. ` +
          `It will never run unless that route is added. Check the name for a typo.`,
      );
    }
  }
}
