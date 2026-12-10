import { fc } from "@fast-check/vitest";
import { createRouter, errorCodes } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";

import type { RouterTransitionSnapshot } from "../../src/types.js";
import type { Route, Router, Params, SearchParams } from "@real-router/core";

// =============================================================================
// Fixed Route Fixture
// =============================================================================

export const ROUTES: Route[] = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [
      { name: "list", path: "/" },
      { name: "view", path: "/:id" },
      { name: "edit", path: "/:id/edit" },
    ],
  },
  {
    name: "admin",
    path: "/admin",
    children: [
      { name: "dashboard", path: "/" },
      { name: "settings", path: "/settings" },
    ],
  },
  { name: "search", path: "/search?q&page" },
];

// =============================================================================
// Route Name Constants
// =============================================================================

export const NAVIGABLE_ROUTE_NAMES = [
  "home",
  "users.list",
  "users.view",
  "users.edit",
  "admin.dashboard",
  "admin.settings",
  "search",
] as const;

export const NODE_NAMES = [
  "",
  "home",
  "users",
  "admin",
  "search",
  "users.list",
  "admin.dashboard",
] as const;

// =============================================================================
// Generators (Arbitraries)
// =============================================================================

export const arbRouteName = fc.constantFrom(
  ...(NAVIGABLE_ROUTE_NAMES as unknown as [string, ...string[]]),
);

export const arbNodeName = fc.constantFrom(
  ...(NODE_NAMES as unknown as [string, ...string[]]),
);

// Stateless PATH-channel builder: the optional `seed` parameter lets callers
// thread a unique value through `users.view` / `users.edit` ids, avoiding
// SAME_STATES on consecutive identical-route navigations without relying on a
// hidden module-level counter. Single-shot tests can omit the seed (default 1).
export function paramsForRoute(name: string, seed = 1): Params {
  switch (name) {
    case "users.view":
    case "users.edit": {
      const safeSeed = Math.abs(seed) || 1;

      return { id: `u${String(safeSeed)}` };
    }
    default: {
      return {};
    }
  }
}

// QUERY-channel builder. `search` is the ONE route in the fixture that declares
// query names (`/search?q&page`), and they belong here rather than in the path
// bag: the channel guard refuses a `?`-declared name handed in `params`, and
// every source under test reads the two channels separately anyway.
export function searchForRoute(name: string): SearchParams {
  return name === "search" ? { q: "test", page: "1" } : {};
}

/**
 * Both channels as a positional pair, for the call sites that just forward them
 * into `navigate(name, params, search)`. Spreading one call keeps ~70 fixtures
 * from having to name a variable each — and keeps the two halves impossible to
 * mix up, which is the mistake the split exists to make unrepresentable.
 */
export function channelsForRoute(
  name: string,
  seed = 1,
): [Params, SearchParams] {
  return [paramsForRoute(name, seed), searchForRoute(name)];
}

export interface NavigationAction {
  name: string;
  params: Params;
  search: SearchParams;
}

export const arbNavigation: fc.Arbitrary<NavigationAction> = arbRouteName.map(
  (name) => ({
    name,
    params: paramsForRoute(name),
    search: searchForRoute(name),
  }),
);

// Sequence arbitrary: derive the params seed from `(fc.integer × 32) + index`.
// The 32× factor exceeds `maxLength` (20), so two distinct positions in the
// array cannot collide — guarantees unique ids for adjacent users.view /
// users.edit navigations across any combination of seeds and indices, while
// still letting fast-check shrink through the seed space.
export const arbNavigationSeq: fc.Arbitrary<NavigationAction[]> = fc
  .array(fc.tuple(arbRouteName, fc.integer({ min: 0, max: 1_000_000 })), {
    minLength: 1,
    maxLength: 20,
  })
  .map((pairs) =>
    pairs.map(([name, seed], index): NavigationAction => ({
      name,
      params: paramsForRoute(name, seed * 32 + index + 1),
      search: searchForRoute(name),
    })),
  );

export const arbListenerCount = fc.integer({ min: 1, max: 10 });

// Covers the full options surface, including the hash-aware branch (#532).
// `fc.option` with `freq: 4` draws `undefined` one time in four, so most runs
// carry a `hash`. The key is built conditionally because
// `ActiveRouteSourceOptions.hash` uses
// `exactOptionalPropertyTypes: true` — `{ hash: undefined }` would not
// type-check.
const arbActiveOptionsBase = fc.record(
  {
    strict: fc.boolean(),
    ignoreQueryParams: fc.boolean(),
  },
  { requiredKeys: [] },
);
const arbHashOption = fc.option(
  fc.string({ minLength: 0, maxLength: 16 }).filter((s) => !s.includes("#")),
  { nil: undefined, freq: 4 },
);

export const arbActiveOptions: fc.Arbitrary<{
  strict?: boolean;
  ignoreQueryParams?: boolean;
  hash?: string;
}> = fc
  .tuple(arbActiveOptionsBase, arbHashOption)
  .map(([base, hash]) => (hash === undefined ? base : { ...base, hash }));

// Without a URL plugin a non-empty fragment pins a source and its oracle to
// false, so a property that must see the answer flip draws "" or no fragment.
export const arbActiveOptionsWithoutFragment: typeof arbActiveOptions =
  arbActiveOptions.map(({ hash, ...options }) =>
    hash === undefined ? options : { ...options, hash: "" },
  );

export const arbDestroyCount = fc.integer({ min: 1, max: 5 });

// =============================================================================
// Forwarding Fixture (#2947)
// =============================================================================

/**
 * A tree where a link's active answer is not a comparison of route names:
 * forwards outside the link's subtree, to a sibling, through a second hop and
 * by a callback, a forward that carries `defaultParams`, `defaultParams` with
 * no forward, and a path param with no default.
 */
export const FORWARDING_ROUTES: Route[] = [
  { name: "home", path: "/", forwardTo: "dashboard" },
  {
    name: "dashboard",
    path: "/dashboard",
    children: [{ name: "stats", path: "/stats" }],
  },
  { name: "settings", path: "/settings" },
  {
    name: "users",
    path: "/users",
    forwardTo: "users.list",
    children: [
      { name: "list", path: "/list" },
      { name: "view", path: "/:id" },
      { name: "old", path: "/old", forwardTo: "users.list" },
    ],
  },
  { name: "chainA", path: "/a", forwardTo: "chainB" },
  { name: "chainB", path: "/b", forwardTo: "dashboard.stats" },
  { name: "landing", path: "/landing", forwardTo: () => "settings" },
  { name: "items", path: "/items/:id" },
  {
    name: "latest",
    path: "/latest",
    forwardTo: "items",
    defaultParams: { id: "1" },
  },
  { name: "page", path: "/page/:id", defaultParams: { id: "1" } },
];

/** The names a link on the forwarding fixture carries. */
export const FORWARDING_LINK_NAMES = [
  "home",
  "dashboard",
  "dashboard.stats",
  "settings",
  "users",
  "users.list",
  "users.view",
  "users.old",
  "chainA",
  "chainB",
  "landing",
  "items",
  "latest",
  "page",
] as const;

const FORWARDING_NAVIGATIONS: readonly NavigationAction[] = [
  { name: "home", params: {}, search: {} },
  { name: "dashboard", params: {}, search: {} },
  { name: "dashboard.stats", params: {}, search: {} },
  { name: "settings", params: {}, search: {} },
  { name: "users", params: {}, search: {} },
  { name: "users.view", params: { id: "5" }, search: {} },
  { name: "users.old", params: {}, search: {} },
  { name: "chainA", params: {}, search: {} },
  { name: "landing", params: {}, search: {} },
  { name: "items", params: { id: "1" }, search: {} },
  { name: "items", params: { id: "7" }, search: {} },
  { name: "latest", params: {}, search: {} },
  { name: "page", params: { id: "1" }, search: {} },
  { name: "page", params: { id: "7" }, search: {} },
];

export const arbForwardingLinkName = fc.constantFrom(...FORWARDING_LINK_NAMES);

// A link without params, or with an `id` the fixture's defaults do or do not hold.
export const arbForwardingLinkParams: fc.Arbitrary<Params | undefined> =
  fc.constantFrom(undefined, { id: "1" }, { id: "7" });

export const arbForwardingNavigationSeq: fc.Arbitrary<NavigationAction[]> =
  fc.array(fc.constantFrom(...FORWARDING_NAVIGATIONS), {
    minLength: 1,
    maxLength: 12,
  });

export async function createStartedForwardingRouter(): Promise<Router> {
  const router = createRouter(FORWARDING_ROUTES);

  await router.start("/settings");

  return router;
}

// =============================================================================
// Router Factory Helpers
// =============================================================================

export function createFixtureRouter(): Router {
  return createRouter(ROUTES);
}

export async function createStartedRouter(): Promise<Router> {
  const router = createFixtureRouter();

  await router.start("/");

  return router;
}

export async function createRouterWithAsyncGuard(
  guardedRoute: string,
): Promise<{
  router: Router;
  resolveGuard: (value: boolean) => void;
}> {
  const router = createFixtureRouter();

  await router.start("/");

  let resolveGuard!: (value: boolean) => void;

  const lifecycle = getLifecycleApi(router);

  lifecycle.addActivateGuard(guardedRoute, () => () => {
    return new Promise<boolean>((resolve) => {
      resolveGuard = resolve;
    });
  });

  return { router, resolveGuard };
}

export async function executeNavigations(
  router: Router,
  navigations: NavigationAction[],
): Promise<void> {
  for (const nav of navigations) {
    await router.navigate(nav.name, nav.params, nav.search);
  }
}

/**
 * Navigates and swallows only `SAME_STATES`, which a generated sequence hits by
 * repeating the page it is on. Any other refusal means the fixture and the
 * sequence disagree — a renamed route would otherwise freeze the router and
 * leave the property comparing one state over and over — so it is thrown.
 */
export async function navigateAllowingSameState(
  router: Router,
  nav: NavigationAction,
): Promise<void> {
  try {
    await router.navigate(nav.name, nav.params, nav.search);
  } catch (error) {
    if ((error as { code?: unknown }).code !== errorCodes.SAME_STATES) {
      throw error;
    }
  }
}

// =============================================================================
// Oracles
// =============================================================================

/**
 * Mirrors `createActiveRouteSource`'s `computeActive` for use as a test oracle.
 * Without a URL-publishing plugin (browser/navigation), `state.context.url` is
 * undefined → `readContextHash` returns `""`. The fixture router used by
 * property tests has no such plugin, so any non-empty `hash` option resolves
 * to "always false" — matching the documented behaviour.
 */
export function expectedActive(
  router: Router,
  routeName: string,
  params: Params | undefined,
  search: SearchParams | undefined,
  strict: boolean,
  ignoreQueryParams: boolean,
  hash: string | undefined,
): boolean {
  if (
    !router.isActiveRoute(routeName, params, search, strict, ignoreQueryParams)
  ) {
    return false;
  }
  if (hash === undefined) {
    return true;
  }

  const ctx = router.getState()?.context as
    { url?: { hash?: string } } | undefined;
  const contextHash = ctx?.url?.hash ?? "";

  return contextHash === hash;
}

// =============================================================================
// Shared snapshot constants
// =============================================================================

export const IDLE_TRANSITION: RouterTransitionSnapshot = {
  isTransitioning: false,
  isLeaveApproved: false,
  toRoute: null,
  fromRoute: null,
};

// =============================================================================
// Navigation-sequence predicates
// =============================================================================

/**
 * Filters out sequences that would trigger SAME_STATES inside the router:
 *
 * - first action must not be "home" (router boots at "/", which routes to home)
 * - no two adjacent actions may target the same route, EXCEPT
 *   `users.view` / `users.edit`, whose params come from a counter and produce
 *   distinct states for back-to-back hits.
 */
export function avoidsSameStateNavigations(
  navigations: NavigationAction[],
): boolean {
  return (
    navigations[0]?.name !== "home" &&
    navigations.every(
      (nav, i) =>
        i === 0 ||
        nav.name !== navigations[i - 1].name ||
        nav.name === "users.view" ||
        nav.name === "users.edit",
    )
  );
}

// =============================================================================
// numRuns constants
// =============================================================================

export const NUM_RUNS = {
  standard: 100,
  // Used for lifecycle (subscribe/unsubscribe) properties that need a few
  // shrinking cycles — kept lower than `standard` because shrinking is
  // dominated by setup/teardown of fresh routers.
  lifecycle: 50,
  // Async navigation tests serialise heavily on microtasks; bumping to 50
  // gives more coverage of guard-resolve / cancel races without ballooning
  // the suite duration.
  async: 50,
} as const;
