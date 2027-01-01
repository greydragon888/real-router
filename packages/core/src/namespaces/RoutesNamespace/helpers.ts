// packages/core/src/namespaces/RoutesNamespace/helpers.ts

import { assertRouteDefaultChannels } from "../../channels";
import { areParamValuesEqual } from "../../helpers";
import { putField } from "../../utils/ingest";

import type { Matcher, RouteDefinition } from "../../engine";
import type {
  DefaultDependencies,
  ForwardToCallback,
  Params,
  ParamsSearch,
  SearchParams,
  Route,
} from "../../types";
import type { RoutesStore } from "./routesStore";
import type { RouteConfig } from "./types";

// ⚑ Captured at module load, like every deciding read in `helpers.ts` — but this
// one BUILDS the guarantee rather than answering about it (#2073): the registries
// below are published by reference, so a re-pointed `Object.freeze` would remove
// the seal instead of changing a verdict.
const freeze = Object.freeze;

/** Captured like the deciding seven, but this one BUILDS the guarantee (#2072). */
const objectCreate = Object.create;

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
const hasOwn = Object.hasOwn;
const objectKeys = Object.keys;

/**
 * Creates an empty RouteConfig.
 */
export function createEmptyConfig(): RouteConfig {
  return {
    decoders: objectCreate(null) as Record<
      string,
      (channels: ParamsSearch) => ParamsSearch
    >,
    encoders: objectCreate(null) as Record<
      string,
      (channels: ParamsSearch) => ParamsSearch
    >,
    defaultParams: objectCreate(null) as Record<string, Params>,
    defaultSearch: objectCreate(null) as Record<string, SearchParams>,
    forwardMap: objectCreate(null) as Record<string, string>,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    forwardFnMap: objectCreate(null) as Record<string, ForwardToCallback<any>>,
  };
}

/**
 * Does ANY route in this config forward? The tree-wide answer behind
 * `RoutesStore.hasAnyForward` — see that field for why one boolean is worth
 * deriving (#1595).
 *
 * Deliberately NOT a field on {@link RouteConfig}: {@link assignConfigEntries}
 * enumerates that interface's values and assumes every one is a record object,
 * so a boolean there would be copied as if it had entries.
 */
export function anyForwardConfigured(config: RouteConfig): boolean {
  return (
    objectKeys(config.forwardMap).length > 0 ||
    objectKeys(config.forwardFnMap).length > 0
  );
}

/**
 * Copies every {@link RouteConfig} sub-map's entries from `source` into
 * `target` (shallow per map — entries are shared by reference). Driven by
 * `Object.keys(source)` instead of one `Object.assign` per field, so a newly
 * added config sub-field is carried over automatically with nothing to forget
 * at each copy site (#965). Both configs are produced by
 * {@link createEmptyConfig}, so every key in `source` also exists on `target`,
 * and every value is a record object — the invariant this enumeration relies on.
 */
export function assignConfigEntries(
  target: RouteConfig,
  source: RouteConfig,
): void {
  for (const key of objectKeys(source) as (keyof RouteConfig)[]) {
    Object.assign(target[key], source[key]);
  }
}

// ============================================================================
// Route Tree Helpers
// ============================================================================

/**
 * {@link paramsMatch} over the keys the COMMITTED STATE actually carries.
 *
 * That bag is the route's realised parameter surface — its path slots, plus
 * whatever any `defaultParams` on the chain put there — so a key it does not
 * carry is one the CALLER invented. Such a key reaches no URL and names nothing
 * the router knows, so it decides nothing (#1978), and both arms of
 * `isActiveRoute` say so because both ask this.
 *
 * ⚠ Asking the STATE rather than a registry is what keeps that true without a
 * chain walk: a default declared on an ANCESTOR of the committed route is
 * already merged into `state.params`, while no lookup keyed by one route name
 * can see it.
 *
 * ⚠ It does NOT make an omitted key inert — the exact arm's
 * `areStatesEqual(…, true)` sweeps the route's declared slots separately, so a
 * link that leaves one out is still refused there.
 */
export function locationParamsMatch(source: Params, target: Params): boolean {
  for (const key in source) {
    if (!hasOwn(target, key)) {
      continue;
    }

    if (!areParamValuesEqual(source[key], target[key])) {
      return false;
    }
  }

  return true;
}

/**
 * A route name for a DIAGNOSTIC, obtained without reading the caller's value.
 *
 * `isActiveRoute`'s two handlers interpolate the name into the message they log
 * before answering `false`. `name` is typed `string`, but a caller may hand core
 * an object whose `toString` is application code, so interpolating it directly
 * puts a throw INSIDE the handler that exists to absorb one — out of the
 * predicate and into the render (#1946). `typeof` invokes nothing, and the name
 * still prints wherever it is worth printing.
 *
 * ⚠ Not a validation seam. Bare core degrades and
 * `@real-router/validation-plugin` diagnoses; this only decides what a message
 * may safely say.
 */
export function describeRouteName(name: string): string {
  return typeof name === "string" ? name : "<non-string>";
}

/**
 * Checks if all params from source exist with same values in target.
 * Small function body allows V8 inlining.
 */
export function paramsMatch(source: Params, target: Params): boolean {
  for (const key in source) {
    // Provenance-tolerant per value (#1554) — `isActiveRoute` compares a caller
    // bag against the COMMITTED state, whose values may have come from the URL
    // parser (`?tab=2` → `2`) while the caller wrote strings. Both of that
    // predicate's arms reach this function, and its exact arm reaches
    // `areParamValuesEqual` through `areStatesEqual` as well, so one location
    // gets one answer whichever arm asks (#1978).
    if (!areParamValuesEqual(source[key], target[key])) {
      return false;
    }
  }

  return true;
}

/**
 * Sanitizes a route by keeping only essential properties.
 */
export function sanitizeRoute<Dependencies extends DefaultDependencies>(
  route: Route<Dependencies>,
): RouteDefinition {
  const sanitized: RouteDefinition = {
    name: route.name,
    path: route.path,
  };

  if (route.children) {
    // ⚑ `putField`, not `sanitized.children = …` (#1852 / #2139). `sanitized` is
    // an object literal with `name` and `path` on it and nothing else, so this
    // key has no own slot to overwrite and a plain assignment walks the
    // prototype. Measured under an ambient `children` accessor: with a setter
    // the children went into it and `sanitized` never got them; with a getter
    // alone the assignment threw in strict mode and a legal registration became
    // an error.
    putField(
      sanitized,
      "children",
      route.children.map((child) => sanitizeRoute(child)),
    );
  }

  return sanitized;
}

/**
 * Collects the FULL dotted names of `node` and every real descendant of it,
 * into `into`. `fullName` is the node's own full name — children extend it,
 * because a nested definition carries a BARE name.
 */
function collectDefinitionNames(
  node: RouteDefinition,
  fullName: string,
  into: Set<string>,
): void {
  into.add(fullName);

  if (node.children) {
    for (const child of node.children) {
      collectDefinitionNames(child, `${fullName}.${child.name}`, into);
    }
  }
}

/**
 * Removes `routeName` from `definitions` and reports the full dotted names it
 * ACTUALLY took with it — the spliced node plus its real `children`, and
 * nothing else. `undefined` when the name is not a definition at all.
 *
 * ⚑ The returned set is the AUTHORITY on "what this removal removed" (#1757):
 * the config/lifecycle purge and the `TREE_CHANGED` payload both read it.
 * Testing a name for the string prefix `${routeName}.` answers a strictly
 * WIDER question, because the lifecycle registry also holds names that are no
 * route — an external guard registered for `x.ghost` while `x` has no child
 * `ghost` — and the prefix claims them. Clearing that guard by prefix
 * unregisters a blocking `canActivate` that a route `x.ghost` added later
 * would need — a fail-open.
 *
 * Structural rather than lexical: a real child is inside the spliced node and
 * is collected; a name that is no route is in no node and is not. The
 * active-route refusal asks the prefix instead (`validateRemoveRoute`): a
 * committed state names a route, and a route name carries no dot.
 */
export function spliceSubtree(
  definitions: RouteDefinition[],
  routeName: string,
  parentPrefix = "",
): Set<string> | undefined {
  for (let i = 0; i < definitions.length; i++) {
    const route = definitions[i];
    const fullName = parentPrefix
      ? `${parentPrefix}.${route.name}`
      : route.name;

    if (fullName === routeName) {
      definitions.splice(i, 1);

      const removed = new Set<string>();

      collectDefinitionNames(route, fullName, removed);

      return removed;
    }

    if (route.children && routeName.startsWith(`${fullName}.`)) {
      const removed = spliceSubtree(route.children, routeName, fullName);

      if (removed) {
        return removed;
      }
    }
  }

  return undefined;
}

/**
 * Clears configuration entries that match the predicate.
 */
export function clearConfigEntries<T>(
  config: Record<string, T>,
  matcher: (key: string) => boolean,
): void {
  for (const key of objectKeys(config)) {
    if (matcher(key)) {
      delete config[key];
    }
  }
}

/**
 * Used by matchPath() when trailingSlash is "preserve": the matcher's
 * buildPath() with an unset trailingSlash mode strips trailing slashes,
 * but "preserve" means the source path's trailing-slash choice wins.
 * If the source had a trailing slash, re-attach it to the rewritten path.
 * The reverse case (rewritten has trailing, source does not) is not
 * reachable with the current matcher — it never adds a trailing slash
 * with undefined mode.
 */
export function matchSourceTrailingSlash(
  sourcePath: string,
  rewrittenPath: string,
): string {
  const queryIndex = rewrittenPath.search(/[?#]/);
  const pathPart =
    queryIndex === -1 ? rewrittenPath : rewrittenPath.slice(0, queryIndex);

  // Stryker disable next-line LogicalOperator: equivalent — buildPath strips trailing slashes, so the rewritten path never ends with "/" unless it IS "/" (already caught by the `=== "/"` operand). `endsWith("/")` is unreachable-true, so `||` ≡ `&&`.
  if (pathPart === "/" || pathPart.endsWith("/")) {
    return rewrittenPath;
  }

  const sourceQueryIndex = sourcePath.search(/[?#]/);
  const sourcePathPart =
    sourceQueryIndex === -1
      ? sourcePath
      : sourcePath.slice(0, sourceQueryIndex);

  if (!(sourcePathPart.length > 1 && sourcePathPart.endsWith("/"))) {
    return rewrittenPath;
  }

  const querySuffix = queryIndex === -1 ? "" : rewrittenPath.slice(queryIndex);

  return `${pathPart}/${querySuffix}`;
}

// =============================================================================
// The query-channel registry — ONE derivation, shared by every reader (#1556)
// =============================================================================

/**
 * The answer this registry gives for a route that does NOT EXIST, shared for
 * the reason {@link NO_QUERY_NAMES} is (#2347) — and, like it, deliberately not
 * recorded: `areStatesEqual` reads this registry with BOTH operands' name, and
 * those names are the caller's.
 */
const NO_URL_NAMES: readonly string[] = freeze([]);

/**
 * The path slots the route's URL prints, each once, but for the root path's:
 * the root belongs to no route (#2895). Cached per route name.
 *
 * ⚑ Which slots the URL prints is the matcher's answer, and the segments say
 * only which of them are the route's own. Read alone, they name twice a param
 * that a `~` path repeats, and they name a splat above the route, which is not
 * in its URL (#2578).
 *
 * Store-level rather than a namespace method so the config-time channel check
 * reads the SAME registry the URL build prints from. A second derivation is
 * exactly the drift #1556 removed.
 */
export function urlParamsFor(
  matcher: Matcher,
  name: string,
  cache: Map<string, readonly string[]>,
): readonly string[] {
  const cached = cache.get(name);

  // Stryker disable next-line BlockStatement: equivalent — cache short-circuit; emptying the early-return recomputes the identical value (deterministic per route name) and re-caches it. (ConditionalExpression stays live: `→true` returns undefined on a cache miss = killed.)
  if (cached !== undefined) {
    return cached;
  }

  const segments = matcher.getSegmentsByName(name);

  // `undefined` means NO SUCH ROUTE — `matchSegments` is a required slot every
  // registration fills — so this arm answers without recording the asking,
  // exactly as {@link queryParamsFor} does (#2347).
  if (!segments) {
    return NO_URL_NAMES;
  }

  const own = new Set(segments.flatMap(({ paramMeta }) => paramMeta.urlParams));
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- the route exists
  const printed = [...matcher.getBuildParams(name)!];
  const result = freeze(printed.filter((param) => own.has(param)));

  cache.set(name, result);

  return result;
}

/** Store-bound {@link urlParamsFor}. */
export function urlParamsOf<Dependencies extends DefaultDependencies>(
  store: RoutesStore<Dependencies>,
  name: string,
): readonly string[] {
  return urlParamsFor(store.matcher, name, store.urlParamsCache);
}

/**
 * The answer BOTH query registries give for a route that does NOT EXIST — the
 * only condition that reaches it. A route that exists but declares nothing owns
 * a frozen empty array of its own, built at registration.
 *
 * Frozen and shared for the reason a cache entry is: every door of this
 * registry hands back something no caller can edit (#2137), and the gate reads
 * it per navigation.
 *
 * ⚑ SHARED rather than one per name, which is what {@link queryParamsFor} had
 * to stop building. Storing a fresh empty under the asked-for name let a name
 * no route carries leave a record the tree held until its next REBUILD, on a
 * key set the CALLER chose — and made two different absent names answer with
 * two different arrays while {@link printedQueryParamsFor} answered both with
 * this one (#2347).
 */
const NO_QUERY_NAMES: readonly string[] = freeze([]);

/**
 * The route's declared `?query` names minus its path slots — the registry that
 * decides which CHANNEL owns a key (#1556), with the `/items/:id?id` carve-out
 * (#843 / #1549) falling out of the subtraction rather than being re-decided.
 * What the build PRINTS is the same declarations without the subtraction —
 * {@link printedQueryParamsFor}.
 */
export function queryParamsFor(
  matcher: Matcher,
  name: string,
  urlCache: Map<string, readonly string[]>,
  queryCache: Map<string, readonly string[]>,
): readonly string[] {
  const cached = queryCache.get(name);

  // Stryker disable next-line BlockStatement: equivalent — cache short-circuit; emptying the early-return recomputes the identical value (deterministic per route name) and re-caches it. (ConditionalExpression stays live: `→true` returns undefined on a cache miss = killed.)
  if (cached !== undefined) {
    return cached;
  }

  const declared = matcher.getDeclaredQueryParams(name);

  // ⚠ Answered WITHOUT a cache write, because the miss is "no such route" and
  // the name came from the caller (#2347). `undefined` here means exactly that:
  // `declaredQueryParams` is a required slot every registration fills, so a
  // route that exists always answers with an array. Caching this arm recorded
  // the asking — on a key set nothing validates, freed only by a tree rebuild.
  if (!declared) {
    return NO_QUERY_NAMES;
  }

  const urlParams = urlParamsFor(matcher, name, urlCache);

  // ⚑ `filter` performs ArraySpeciesCreate on its RECEIVER, so
  // `declared.constructor` decides the class of the array cached here and
  // re-read on every navigation — measured, with a subclass planted on that
  // slot `getQueryParams` answered with an instance of it. What closes that is
  // the freeze on `declaredQueryParams` at its SOURCE, not the build form —
  // a species-free loop here earns nothing while the source is sealed, which
  // is why this stays the plain `filter` (#2137).
  const frozen = freeze(declared.filter((param) => !urlParams.includes(param)));

  queryCache.set(name, frozen);

  return frozen;
}

/**
 * The route's declared `?query` names AS PRINTED — path-slot collisions LEFT IN
 * (#1932). The twin of {@link queryParamsFor}, and the difference between them
 * is the whole point: that one answers **which channel owns a key**, this one
 * answers **whether the build will show it**. For `/items/:id?id` those differ.
 *
 * ⚑ No cache and no copy: this IS the matcher's own array, frozen at its source
 * (#2137), so there is nothing to derive and nothing to protect. `queryParamsFor`
 * caches because it SUBTRACTS and would otherwise re-filter per navigation.
 *
 * ⚠ Only the mode gate wants this one. The channel guard, the default withhold
 * and the undeclared-key diagnostic all classify, so they read the subtracted
 * registry — `port.ts` names which member serves which.
 */
export function printedQueryParamsFor(
  matcher: Matcher,
  name: string,
): readonly string[] {
  return matcher.getDeclaredQueryParams(name) ?? NO_QUERY_NAMES;
}

/** Store-bound {@link queryParamsFor}. */
export function queryParamsOf<Dependencies extends DefaultDependencies>(
  store: RoutesStore<Dependencies>,
  name: string,
): readonly string[] {
  return queryParamsFor(
    store.matcher,
    name,
    store.urlParamsCache,
    store.queryParamsCache,
  );
}

/**
 * {@link queryParamsFor} for one attempt at a registration door, with caches of
 * its own.
 *
 * ⚑ Not the store's: a door judges PREPARED artifacts, before any swap, and the
 * store's caches answer about the tree that stands.
 */
export function queryParamsReader(
  matcher: Matcher,
): (name: string) => readonly string[] {
  const urlCache = new Map<string, readonly string[]>();
  const queryCache = new Map<string, readonly string[]>();

  return (name) => queryParamsFor(matcher, name, urlCache, queryCache);
}

/**
 * Store-layer adapter for {@link assertRouteDefaultChannels}: supplies the
 * declared-query accessor the pure rule takes as data.
 */
export function assertRouteDefaultChannelsFor(
  matcher: Matcher,
  config: RouteConfig,
  method: string,
): void {
  assertRouteDefaultChannels(
    config.defaultParams,
    queryParamsReader(matcher),
    method,
  );
}
