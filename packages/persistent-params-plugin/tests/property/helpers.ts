import { fc } from "@fast-check/vitest";
import { createRouter } from "@real-router/core";

import { persistentParamsPluginFactory } from "@real-router/persistent-params-plugin";

import type {
  ParamValue,
  QueryParamsMode,
  Route,
  Router,
  SearchParamPrimitive,
  SearchParamValue,
} from "@real-router/core";
import type { PersistentParamsConfig } from "@real-router/persistent-params-plugin";

// =============================================================================
// Fixed Route Fixture
// =============================================================================

export const ROUTES: Route[] = [
  { name: "home", path: "/" },
  { name: "routeA", path: "/a/:id" },
  { name: "routeB", path: "/b/:id" },
  { name: "routeC", path: "/c/:id" },
];

// =============================================================================
// Unique ID Generator
// IIFE-wrapped to avoid module-level let (per project conventions)
// =============================================================================

/**
 * Returns a globally unique string ID across all test runs.
 * Prevents SAME_STATES errors when navigating to the same route with the same
 * effective params after plugin injection.
 */
export const nextId: () => string = (() => {
  let counter = 0;

  return () => String(++counter);
})();

// =============================================================================
// Param Name / Value Constants
// =============================================================================

export const PARAM_NAMES = [
  "lang",
  "theme",
  "mode",
  "version",
  "flag",
] as const;

export const PARAM_VALUES = [
  "en",
  "fr",
  "dark",
  "light",
  "dev",
  "prod",
  "v1",
  "v2",
] as const;

// =============================================================================
// Generators (Arbitraries)
// =============================================================================

export const arbParamName = fc.constantFrom(
  ...(PARAM_NAMES as unknown as [string, ...string[]]),
);

export const arbParamValue = fc.constantFrom(
  ...(PARAM_VALUES as unknown as [string, ...string[]]),
);

export const arbTwoDifferentParamNames: fc.Arbitrary<[string, string]> = fc
  .tuple(arbParamName, arbParamName)
  .filter(([a, b]) => a !== b);

export const arbTwoDistinctValues: fc.Arbitrary<[string, string]> = fc
  .tuple(arbParamValue, arbParamValue)
  .filter(([a, b]) => a !== b);

/**
 * A value `state.params` holds besides a URL string: what a route codec decodes
 * (a `Date`, an object, an array) and app-level data under a key the route
 * declares nowhere. Bare core carries each of them (#2939).
 */
export const arbStateValue: fc.Arbitrary<ParamValue> = fc.oneof(
  fc.string(),
  fc.double(),
  fc.boolean(),
  fc.constant(null),
  fc.date({ noInvalidDate: true }),
  fc.dictionary(fc.constantFrom("a", "b", "c"), fc.integer()),
  fc.array(fc.string(), { maxLength: 3 }),
);

/** A stored value no generated slot value equals — `PARAM_VALUES` lacks it. */
export const STORED = "stored";

/** One value a query string carries for a key (#3159). */
export const arbQueryPrimitive: fc.Arbitrary<SearchParamPrimitive> = fc.oneof(
  fc.string({ maxLength: 12 }),
  fc.double({ noNaN: true, noDefaultInfinity: true }),
  fc.boolean(),
  fc.constant(null),
);

/** A value a query string carries — a primitive or an array of them. The plugin stores it (#3159). */
export const arbQueryValue: fc.Arbitrary<SearchParamValue> = fc.oneof(
  arbQueryPrimitive,
  fc.array(arbQueryPrimitive, { maxLength: 4 }),
);

/**
 * A value only code passes for a key, `undefined` (a removal) among them. None
 * comes back from the URL bare core prints for it as itself, and the plugin
 * does not store it (#3159).
 */
export const arbCodeOnlyValue: fc.Arbitrary<unknown> = fc.oneof(
  fc.constant(undefined),
  fc.date(),
  fc.dictionary(fc.string({ maxLength: 5 }), fc.string({ maxLength: 5 }), {
    maxKeys: 3,
  }),
  fc.func(fc.string()),
  fc.bigInt(),
  fc.constant(Symbol("value")),
  fc.constant(Number.NaN),
  fc.constant(Number.POSITIVE_INFINITY),
  fc.constant(Number.NEGATIVE_INFINITY),
);

/** A code-only value alone, or among query values in an array. */
export const arbUnstorableValue: fc.Arbitrary<unknown> = fc.oneof(
  arbCodeOnlyValue,
  fc
    .tuple(
      fc.array(arbQueryPrimitive, { maxLength: 2 }),
      arbCodeOnlyValue,
      fc.array(arbQueryPrimitive, { maxLength: 2 }),
    )
    .map(([before, value, after]) => [...before, value, ...after]),
);

// =============================================================================
// Router Factory Helpers
// =============================================================================

/**
 * `queryParamsMode: "default"` admits into `state.search` only a query key the
 * target route declares, the root's declarations included. The plugin declares
 * the tracked keys on the root (`?a&b`), so they ride every route; any other
 * key is dropped before it commits, which is why a property about an UNTRACKED
 * key passes `"loose"`.
 */
export function createRouterWithPlugin(
  paramNames: string[],
  queryParamsMode: QueryParamsMode = "default",
): Router {
  const router = createRouter(ROUTES, { queryParamsMode });

  router.usePlugin(persistentParamsPluginFactory(paramNames));

  return router;
}

export async function createStartedRouter(
  paramNames: string[],
  queryParamsMode?: QueryParamsMode,
): Promise<Router> {
  const router = createRouterWithPlugin(paramNames, queryParamsMode);

  await router.start("/");

  return router;
}

/** The default of the `slotted` route's slot — no stored value equals it. */
export const SLOT_DEFAULT = "slot-default";

/**
 * A started router whose `slotted` route declares a PATH slot named `name`,
 * which owns that name on its route (`/s/:lang`), and gives it a default.
 */
export async function createStartedRouterWithSlot(
  name: string,
  config: PersistentParamsConfig,
): Promise<Router> {
  const router = createRouter(
    [
      ...ROUTES,
      {
        name: "slotted",
        path: `/s/:${name}`,
        defaultParams: { [name]: SLOT_DEFAULT },
      },
    ],
    { queryParamsMode: "default" },
  );

  router.usePlugin(persistentParamsPluginFactory(config));

  await router.start("/");

  return router;
}

export async function createStartedRouterWithDefaults(
  defaults: Record<string, string>,
): Promise<Router> {
  const router = createRouter(ROUTES, { queryParamsMode: "default" });

  router.usePlugin(persistentParamsPluginFactory(defaults));

  await router.start("/");

  return router;
}

// =============================================================================
// numRuns constants
// =============================================================================

export const NUM_RUNS = {
  async: 50,
  standard: 50,
} as const;
