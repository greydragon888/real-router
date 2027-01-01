import { errorCodes, REVALIDATE_OPTS } from "../constants";
import { nodeToDefinition } from "../engine";
import { assertTreeChangeListener, guardRouteStructure } from "../guards";
import {
  getInternals,
  POSITION,
  runChecks,
  throwIfDisposed,
} from "../internals";
import {
  assertForwardsFollowable,
  assertRemovalKeepsForwards,
} from "../namespaces/RoutesNamespace/forwardRule";
import {
  assertRouteDefaultChannelsFor,
  clearConfigEntries,
  spliceSubtree,
} from "../namespaces/RoutesNamespace/helpers";
import {
  validateRemoveRoute,
  warnRemovalDuringNavigation,
} from "../namespaces/RoutesNamespace/routeGuards";
import {
  adoptForwardState,
  adoptRouteArtifacts,
  assertAddable,
  assertNoDuplicateNamesInBatch,
  assertNoDottedNamesInBatch,
  assertNonEmptyNamesInBatch,
  assertNoInternalNamesInBatch,
  assertNoInternalRouteName,
  buildAddArtifacts,
  buildReplaceArtifacts,
  commitRouteUpdate,
  compileArtifactGuards,
  logForwardWarnings,
  rebuildTreeInPlace,
  refreshForwardMap,
  registeredCodec,
  resetStore,
} from "../namespaces/RoutesNamespace/routesStore";
import { perBuild } from "../perBuild";
import { raiser } from "../RouterError";
import { getTransitionPath } from "../transitionPath";
import { putField } from "../utils/ingest";
import { throwIfReentrantTreeMutation } from "./helpers";

import type { RouteDefinition, RouteTree } from "../engine";
import type { RouterInternals } from "../internals";
import type { RouteLifecycleNamespace, RouteConfig } from "../namespaces";
import type { RoutesStore } from "../namespaces/RoutesNamespace";
import type {
  DefaultDependencies,
  ForwardToCallback,
  Params,
  ParamsSearch,
  SearchParams,
  Router,
  State,
  TransitionMeta,
  TreeChangedEvent,
  UrlChannels,
  TreeStructuralPatch,
  GuardFnFactory,
  Route,
} from "../types";
import type { RoutesApi } from "./types";

const atClear = raiser("router", "clear");

/** Captured like the deciding seven, but this one BUILDS the guarantee (#2073). */
const freeze = Object.freeze;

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

// ============================================================================
// Helpers
// ============================================================================

/** `removeRoute`'s "removed, but nobody is listening" payload. */
const EMPTY_SUBTREE: readonly never[] = Object.freeze([]);

/**
 * Clears all config entries and lifecycle handlers for exactly the routes the
 * removal took out of the tree — `removedNames` is the splice's own report, not
 * a name-prefix guess (#1757).
 */
function clearRouteConfigurations<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  removedNames: ReadonlySet<string>,
  config: RouteConfig,
  routeCustomFields: Record<string, Record<string, unknown>>,
  lifecycleNamespace: RouteLifecycleNamespace<Dependencies>,
): void {
  // ⚑ The set comes from the SPLICE (`spliceSubtree`), not from the name string
  // (#1757). `name === routeName || name.startsWith(routeName + ".")` asks a
  // strictly wider question: the lifecycle registry also holds names that are
  // no route — an external guard registered for `x.ghost` while `x` has no
  // child `ghost` — and the prefix claims them. Clearing by prefix would
  // unregister that guard, and a route `x.ghost` added later would be freely
  // activatable, with no log — a FAIL-OPEN.
  const shouldClear = (name: string): boolean => removedNames.has(name);

  clearConfigEntries(config.decoders, shouldClear);
  clearConfigEntries(config.encoders, shouldClear);
  clearConfigEntries(config.defaultParams, shouldClear);
  clearConfigEntries(config.defaultSearch, shouldClear);
  clearConfigEntries(config.forwardMap, shouldClear);
  clearConfigEntries(config.forwardFnMap, shouldClear);
  clearConfigEntries(routeCustomFields, shouldClear);

  // Clear forwardMap entries pointing TO the deleted route (or its descendants)
  clearConfigEntries(config.forwardMap, (key) =>
    shouldClear(config.forwardMap[key]),
  );

  // Clear lifecycle handlers
  const [canDeactivateFactories, canActivateFactories] =
    lifecycleNamespace.getFactories();

  for (const name of objectKeys(canActivateFactories)) {
    if (shouldClear(name)) {
      // Route removed from the tree — both origin slots go (route no longer exists).
      lifecycleNamespace.clearCanActivate(name, "both");
    }
  }

  for (const name of objectKeys(canDeactivateFactories)) {
    if (shouldClear(name)) {
      lifecycleNamespace.clearCanDeactivate(name, "both");
    }
  }
}

/**
 * Re-attaches the stored config (forwardTo / defaultParams / encode-decode) and
 * lifecycle guards for `lookupName` onto `route`, then returns it (mutates in
 * place). Shared by {@link enrichRoute} (nested, bare `name`) and
 * {@link buildFlatRoute} (flat, full dotted `name`) — one source of truth for
 * the route-config field set.
 */
function assignRouteConfig<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  route: Route<Dependencies>,
  lookupName: string,
  config: RouteConfig,
  factories: [
    Record<string, GuardFnFactory<Dependencies>>,
    Record<string, GuardFnFactory<Dependencies>>,
  ],
): Route<Dependencies> {
  const forwardToFn = config.forwardFnMap[lookupName];
  const forwardToStr = config.forwardMap[lookupName];

  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  if (forwardToFn !== undefined) {
    route.forwardTo = forwardToFn;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  } else if (forwardToStr !== undefined) {
    route.forwardTo = forwardToStr;
  }

  if (lookupName in config.defaultParams) {
    route.defaultParams = config.defaultParams[lookupName];
  }

  if (lookupName in config.defaultSearch) {
    route.defaultSearch = config.defaultSearch[lookupName];
  }

  if (lookupName in config.decoders) {
    route.decodeParams = registeredCodec(config.decoders[lookupName]);
  }

  if (lookupName in config.encoders) {
    route.encodeParams = registeredCodec(config.encoders[lookupName]);
  }

  const [canDeactivateFactories, canActivateFactories] = factories;

  if (lookupName in canActivateFactories) {
    route.canActivate = canActivateFactories[lookupName];
  }

  if (lookupName in canDeactivateFactories) {
    route.canDeactivate = canDeactivateFactories[lookupName];
  }

  return route;
}

/**
 * Builds a full Route object from a bare RouteDefinition by re-attaching
 * config entries and lifecycle factories.
 *
 * RECURSIVE — call with the factories tuple obtained ONCE from
 * `lifecycleNamespace.getFactories()` and pass it through to children.
 */
function enrichRoute<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  routeDef: RouteDefinition,
  routeName: string,
  config: RouteConfig,
  factories: [
    Record<string, GuardFnFactory<Dependencies>>,
    Record<string, GuardFnFactory<Dependencies>>,
  ],
): Route<Dependencies> {
  const route: Route<Dependencies> = {
    name: routeDef.name,
    path: routeDef.path,
  };

  assignRouteConfig(route, routeName, config, factories);

  if (routeDef.children) {
    // ⚑ `putField`, the same write rule the registration walk carries
    // (#1852 / #2139). `route` is a literal with `name` and `path` on it, so
    // `children` has no own slot and a plain assignment walks the prototype.
    // Measured on this door: under an ambient `children` setter `get(name)`
    // returned a route whose children had gone into the setter, and under a
    // getter-only accessor it THREW instead of answering.
    putField(
      route as unknown as Record<string, unknown>,
      "children",
      routeDef.children.map((child) =>
        enrichRoute(child, `${routeName}.${child.name}`, config, factories),
      ),
    );
  }

  return route;
}

// ============================================================================
// TREE_CHANGED payload helpers
// ============================================================================

/**
 * Builds a single FLAT `Route` for `fullName` from the store config + lifecycle
 * factories — `name` is the FULL dotted name and there is no `children` array
 * (consumers want a flat, by-name list). Frozen on construction.
 */
function buildFlatRoute<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  fullName: string,
  path: string,
  config: RouteConfig,
  factories: [
    Record<string, GuardFnFactory<Dependencies>>,
    Record<string, GuardFnFactory<Dependencies>>,
  ],
): Route<Dependencies> {
  const route: Route<Dependencies> = { name: fullName, path };

  assignRouteConfig(route, fullName, config, factories);

  return freeze(route);
}

/**
 * Walks the store's definitions depth-first, building a FLAT
 * `Map<fullName, Route>` for every node whose full dotted name satisfies
 * `include`. Reads the live store, so call it at the right moment relative to
 * the mutation (before for removed, after for added).
 */
function collectFlatRoutes<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  store: RoutesStore<Dependencies>,
  include: (fullName: string) => boolean,
): Map<string, Route<Dependencies>> {
  const result = new Map<string, Route<Dependencies>>();
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- guaranteed set after wiring
  const factories = store.lifecycleNamespace!.getFactories();

  const walk = (defs: readonly RouteDefinition[], parentName: string): void => {
    for (const def of defs) {
      const fullName = parentName ? `${parentName}.${def.name}` : def.name;

      if (include(fullName)) {
        result.set(
          fullName,
          buildFlatRoute(fullName, def.path, store.config, factories),
        );
      }

      if (def.children) {
        walk(def.children, fullName);
      }
    }
  };

  walk(store.definitions, "");

  return result;
}

/**
 * Collects the routes named by `removedNames` as a FLAT, frozen array — the
 * `TREE_CHANGED` payload for a removal.
 *
 * MUST be called AFTER the definitions splice (so the set is known) and BEFORE
 * `rebuildTreeInPlace` + `clearRouteConfigurations` (so the store still carries
 * the config and the tree the payload is built from).
 *
 * ⚑ Driven by the splice's own set (#1757), the set the purge clears, so the
 * event names exactly the routes the removal took out.
 */
function collectSubtree<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  store: RoutesStore<Dependencies>,
  removedNames: ReadonlySet<string>,
): readonly Route<Dependencies>[] {
  const subtree = collectFlatRoutes(store, (fullName) =>
    removedNames.has(fullName),
  );

  return freeze([...subtree.values()]);
}

/**
 * Builds the FLAT, frozen payload array for an `add`, walking only the input
 * routes — O(added), not O(tree). `path` is taken from the input verbatim
 * (`sanitizeRoute` never rewrites it); config fields are read from the
 * post-commit store by full name. `add` never removes, so the input subtree is
 * exactly what changed.
 */
function collectAddedRoutes<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  routes: readonly Route<Dependencies>[],
  parentName: string | undefined,
  store: RoutesStore<Dependencies>,
): readonly Route<Dependencies>[] {
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- guaranteed set after wiring
  const factories = store.lifecycleNamespace!.getFactories();
  const result: Route<Dependencies>[] = [];

  const walk = (
    input: readonly Route<Dependencies>[],
    parent: string,
  ): void => {
    for (const route of input) {
      const fullName = parent ? `${parent}.${route.name}` : route.name;

      result.push(
        buildFlatRoute(fullName, route.path, store.config, factories),
      );

      if (route.children) {
        walk(route.children, fullName);
      }
    }
  };

  walk(routes, parentName ?? "");

  return freeze(result);
}

/** Diffs two flat route maps by full name into frozen removed/added arrays. */
function diffFlatRoutes<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  before: ReadonlyMap<string, Route<Dependencies>>,
  after: ReadonlyMap<string, Route<Dependencies>>,
): {
  removed: readonly Route<Dependencies>[];
  added: readonly Route<Dependencies>[];
} {
  const removed: Route<Dependencies>[] = [];
  const added: Route<Dependencies>[] = [];

  for (const [fullName, route] of before) {
    if (!after.has(fullName)) {
      removed.push(route);
    }
  }

  for (const [fullName, route] of after) {
    if (!before.has(fullName)) {
      added.push(route);
    }
  }

  return { removed: freeze(removed), added: freeze(added) };
}

/**
 * Builds the structural subset of an `update()` patch (forwardTo /
 * defaultParams / encodeParams / decodeParams) from the already-destructured
 * update fields — so user getters are not re-invoked. A guard-only patch yields
 * an empty object → the caller emits no TREE_CHANGED (O-7: guards are
 * invoked-on-demand, not cached, so they need no observation channel).
 *
 * The returned envelope is a fresh object (caller's patch untouched) and is
 * frozen on construction. Nested values (e.g. `defaultParams`) are kept by
 * reference — the same objects the router stored — so exotic inputs (circular
 * refs, class instances) are tolerated, matching `update()`'s existing contract.
 */
function buildStructuralPatch<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(fields: {
  forwardTo?: string | ForwardToCallback<Dependencies> | null | undefined;
  defaultParams?: Params | null | undefined;
  defaultSearch?: SearchParams | null | undefined;
  decodeParams?: ((channels: UrlChannels) => ParamsSearch) | null | undefined;
  encodeParams?: ((channels: ParamsSearch) => ParamsSearch) | null | undefined;
}): Readonly<TreeStructuralPatch<Dependencies>> {
  const patch: TreeStructuralPatch<Dependencies> = {};

  if (fields.forwardTo !== undefined) {
    patch.forwardTo = fields.forwardTo;
  }

  if (fields.defaultParams !== undefined) {
    patch.defaultParams = fields.defaultParams;
  }

  if (fields.defaultSearch !== undefined) {
    patch.defaultSearch = fields.defaultSearch;
  }

  if (fields.encodeParams !== undefined) {
    patch.encodeParams = fields.encodeParams;
  }

  if (fields.decodeParams !== undefined) {
    patch.decodeParams = fields.decodeParams;
  }

  return freeze(patch);
}

// ============================================================================
// CRUD operations
// ============================================================================

/**
 * Adds one or more routes to the router, and returns what the build found to
 * warn of: the door logs it.
 *
 * Takes the SNAPSHOT, not the caller's array, so every guard below this
 * validates what registration stores.
 */
function addRoutes<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  store: RoutesStore<Dependencies>,
  batch: readonly Route<Dependencies>[],
  parentName: string | undefined,
  isActive: boolean,
): readonly string[] {
  // Prepare-then-commit (issue #698): reject the silent-corruption cases
  // up front (dup name vs existing, missing parent), build the merged tree /
  // config into locals (a forwardTo that is async, circular or names no route
  // throws here, as does an invalid constraint), then swap atomically. A
  // rejected add leaves the store untouched.
  assertAddable(store, batch, parentName);

  const artifacts = buildAddArtifacts(store, batch, parentName);

  // Config-time channel check on the PREPARED artifacts, in PREPARE — the same
  // position `replace` gives it, and for the same reason (a throw must precede
  // every mutation, not merely the swap).
  assertRouteDefaultChannelsFor(
    artifacts.matcher,
    artifacts.config,
    "addRoute",
  );

  // ⚑ The forwards this batch brings. The ones that stand were judged when they
  // came, and a batch moves neither their ends nor their params.
  assertForwardsFollowable(
    artifacts.matcher,
    artifacts.config,
    { method: "addRoute", isActive },
    objectKeys(artifacts.config.forwardMap).filter(
      (source) => !hasOwn(store.config.forwardMap, source),
    ),
  );

  // Pre-flight the #961 handler-limit into PREPARE so a limit-exceeding batch
  // aborts before the swap (#1046). `add` does not clear guards, so the
  // projection runs against the live union count (clearsDefinition = false).
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- guaranteed set after wiring
  store.lifecycleNamespace!.preflightHandlerLimit(
    artifacts.pendingCanActivate.keys(),
    artifacts.pendingCanDeactivate.keys(),
    false,
  );

  adoptRouteArtifacts(store, artifacts);

  return artifacts.forwardWarnings;
}

/**
 * Commits a revalidated state after `replace()` and emits `TRANSITION_SUCCESS`
 * so `router.subscribe` / adapters re-render (#950). The emit carries
 * `REVALIDATE_OPTS` — the single distinguishable marker (`revalidate: true`) a
 * plugin's `onTransitionSuccess` can read to special-case a revalidation vs a
 * real navigation (#1201).
 */
function commitRevalidated<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  ctx: RouterInternals<Dependencies>,
  nextState: State,
  fromState: State,
): void {
  // ⚑ No ownership check here, and that is a consequence of the window (#1758
  // / #1759): every writer of `store.matcher` sits behind a route-CRUD entry
  // point the window refuses, so the URL's owner cannot move between the match
  // and the commit. The property lives where it can still FAIL —
  // `revalidation-window-doors-1758.test.ts` derives the writer set from `src`
  // and asserts each door consults the window.
  //
  // ⚠ The removal is justified BY the ban. Relaxing the window's rule brings
  // the door's question back, and the ratchet is where that would surface.

  // Through the machine (`SYSTEM_COMMIT`), so the write and the announce are
  // one table fact rather than two statements here. No SURVIVING route's
  // external factory is re-invoked between `replace()`'s entry
  // `throwIfDisposed()` and this line — `clearDefinitionGuards`'s re-derivation
  // READS the survivor's stored compiled form instead of re-running its factory
  // (#1192 / #1627 / #1649) — which is what makes unreachable the arc where a
  // `dispose()` from such a factory lets the swap finish and commit on a dead
  // router with zero events. The NEW batch's factories DO run; see below.
  //
  // ⚠ It does NOT follow that `replace()` "executes nothing of the caller's
  // between the two points". It executes at LEAST four other things, all
  // above: the NEW batch's
  // guard factories (`compileArtifactGuards` → `compileFactory`, which is
  // `factory(router, getDependency)`), the `TREE_CHANGED` handlers, the route's
  // own codec invoked by the revalidating `matchPath`, and the new
  // route's activation guards it consults (#1201). ⚠ A fix's scope is not the
  // window's scope, and reading one for the other is what makes the question
  // above look unnecessary (#1753). ⚑ "At least four" on purpose: an
  // enumeration passed off as exhaustive is the failure this very ⚠ names, and
  // the shortest way to commit it is to count what one change touched.
  //
  // ⚑ The liveness this line relies on is KEPT, and deliberately: it covers a
  // router disposed or stopped by some OTHER means between the entry check and
  // here, which `replace()` does not cause but cannot rule out. No separate
  // re-check is needed for it — a dead router simply has no edge to take, and
  // `systemCommit` turns that silent refusal into the
  // throw the callers were already promised — `ROUTER_DISPOSED` after a
  // `dispose()`, `ROUTER_NOT_STARTED` after a `stop()`, since the machine is
  // then IDLE rather than DISPOSED (measured; #1644 split the two codes).
  ctx.systemCommit(nextState, fromState, REVALIDATE_OPTS);
}

/**
 * Atomically replaces all routes with a new set (HMR / code-splitting).
 * Prepare-then-commit (issue #698): the new set is fully built into locals
 * first — a forwardTo that is circular, async or names no route, or an invalid
 * path, throws here, leaving the existing tree intact — then committed.
 */
function replaceRoutes<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  store: RoutesStore<Dependencies>,
  batch: readonly Route<Dependencies>[],
  ctx: RouterInternals<Dependencies>,
  isActive: boolean,
  readState: () => State | undefined,
  onCommitted?: () => void,
): void {
  // Reject the silent-corruption cases `assertAddable` catches for `add`, BEFORE
  // building/swapping, so bare-core parity is symmetric (#1047): within-batch
  // duplicate names (#968) and reserved "@@" names (#954). Two routes at one URL
  // are the matcher's to refuse, in the build below. methodName is "addRoute" to
  // match validation-plugin (which reports "addRoute" for replace batches too),
  // so the no-plugin error is identical to the with-plugin one.
  assertNoInternalNamesInBatch(batch, "addRoute");
  assertNonEmptyNamesInBatch(batch, "addRoute");
  assertNoDottedNamesInBatch(batch, "addRoute");
  assertNoDuplicateNamesInBatch(batch, "", "addRoute");

  // Build the whole new set BEFORE touching the store.
  const artifacts = buildReplaceArtifacts(
    batch,
    store.rootPath,
    store.matcherOptions,
  );

  // Config-time channel check BEFORE clearDefinitionGuards mutates. Inside
  // `adoptRouteArtifacts`, one line before the swap, is early enough for `add`
  // and too late here: a refused batch would leave the tree intact and the old
  // definition guards ERASED, so a guarded route becomes freely activatable.
  // Same fail-open shape #1046 and #1193 hoisted their own throws out of.
  assertRouteDefaultChannelsFor(
    artifacts.matcher,
    artifacts.config,
    "addRoute",
  );
  assertForwardsFollowable(artifacts.matcher, artifacts.config, {
    method: "addRoute",
    isActive,
  });

  // Pre-flight the #961 handler-limit BEFORE clearDefinitionGuards mutates, so a
  // limit-exceeding batch aborts with BOTH the tree and the definition guards
  // intact (#1046). replace clears definition guards first, so the projection
  // runs against the surviving external guards (clearsDefinition = true).
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- guaranteed set after wiring
  store.lifecycleNamespace!.preflightHandlerLimit(
    artifacts.pendingCanActivate.keys(),
    artifacts.pendingCanDeactivate.keys(),
    true,
  );

  // Pre-compile the new batch's guard factories in the PREPARE phase — BEFORE
  // clearDefinitionGuards — so a compile-throwing factory (or a non-function)
  // aborts here with BOTH the tree AND the old definition guards intact (#1193,
  // mirror of the #1046 handler-limit hoist). adoptRouteArtifacts then installs
  // these pre-compiled functions without re-running the factories.
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- guaranteed set after wiring
  const compiledGuards = compileArtifactGuards(artifacts, store.depsStore!);

  // Clear definition lifecycle handlers (preserve external guards), then swap.
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- guaranteed set after wiring
  store.lifecycleNamespace!.clearDefinitionGuards();
  adoptRouteArtifacts(store, artifacts, compiledGuards);

  // ⚑ Again, between the write and the announcement, as in `add` (#1859).
  throwIfDisposed(ctx.isDisposed);

  // ⚑ The window OPENS here (#1758 / #1759) — before the emit, because the
  // emit is its FIRST actor. Everything until the commit runs application code
  // the router cannot see into (a `subscribeChanges` handler, the route's
  // codec invoked by the revalidating `matchPath`, the new route's
  // activation guards) while the tree has already been swapped and the committed
  // state has NOT been revalidated. Unguarded, route-CRUD from there commits a
  // bag the route cannot build (#1758) and a navigation leaves the state on a
  // route the batch drops (#1759).
  //
  // ⚠ ONE window, not a permission per door: what a piece of application code
  // may do follows from the state the router is in, not from which door it
  // arrived through.
  //
  // ⚠ The `finally` is load-bearing exactly as the preparing flag's is: left
  // raised, every later CRUD call and every later navigation on this router is
  // refused. And it cannot be skipped on the happy path — the codec is not
  // isolated, so its throw, a `noMatch()` from `decodeParams` aside, leaves
  // through `replace()` itself.
  store.revalidating = true;

  // ⚑ Read where the window opens, not at `replace()`'s entry (#2786):
  // application code runs above — the batch's guard factories among it — and
  // a navigation started there can commit before this line. One started after
  // it is refused by the window.
  const currentState = readState();

  try {
    // TREE_CHANGED fires here (O-5): the new tree is committed but state is not
    // yet revalidated, so the handler sees the new tree and the still-old state.
    onCommitted?.();

    // Revalidate the active state against the new tree AND notify subscribers
    // (#950). A structural replace can change or drop the currently-active state;
    // emitting TRANSITION_SUCCESS makes router.subscribe / useSyncExternalStore
    // adapters re-render instead of rendering the pre-replace state. (This is the
    // one structural mutation that emits a transition event — clear() stays a
    // silent reset; the asymmetry is deliberate, see #950.)
    if (currentState !== undefined) {
      const revalidated = ctx.matchPath(currentState.path, ctx.getOptions());

      if (revalidated) {
        if (revalidated.name === currentState.name) {
          // Survivor — the URL still maps to the route the user was already on.
          // Keep it WITHOUT re-running guards: the user legitimately reached this
          // route via a real navigation, and `replace()` is not a navigation they
          // performed, so re-checking guards here would evict them on a stateful
          // or async guard (parity with `update()`, which never revalidates the
          // active state). Keep the prior `transition`, the object itself
          // (#2946): the page was entered once. Emit so subscribers see the
          // revalidated state (#1201). Carry the prior `context` (#1236): the
          // route name and path are unchanged, so the plugin data written into
          // `state.context.<namespace>` (SSR data, rsc, navigation, …) is still
          // valid — the matchPath-rebuilt state would otherwise wipe it, and
          // revalidation re-runs neither the loader nor the start interceptor to
          // bring it back.
          // ⚑ This object is never published: the commit door copies what it is
          // handed and commits its own (#1792), so nothing here freezes — and
          // nothing outside `commitRevalidated` ever holds it. The `context` line
          // still does its job: its CONTENTS are what survive the revalidation,
          // which is what #1236 is about. Its identity does not, so a plugin that
          // cached the context object itself across a `replace()` writes into an
          // object the router no longer holds.
          const nextState: State = {
            ...revalidated,
            context: currentState.context,
            transition: currentState.transition,
          };

          commitRevalidated(ctx, nextState, currentState);
        } else {
          // Route-identity change — the URL is now owned by a DIFFERENT route (an
          // ownership reshuffle, or a newly-added `forwardTo` that teleports the
          // state). Consult the new route's ACTIVATION guards (#1201): commit on
          // pass; on a block — or an async guard that cannot be evaluated
          // synchronously (mirrors `canNavigateTo`) — route to not-found rather
          // than silently activating a guarded route.
          //
          // ⚠ ACTIVATION ONLY — the deactivate list is deliberately empty (#1652).
          // `canNavigateTo` collapses both halves into ONE boolean, and this arm
          // routes every `false` to not-found. That reading is right for "cannot
          // ENTER" and exactly backwards for "do not LEAVE": the guard exists to
          // keep the user where they are, and eviction to a 404 is the worst
          // outcome available. Measured against the routing arm: with no
          // `canDeactivate` the user reaches the new route, WITH a refusing one
          // they land on UNKNOWN_ROUTE — a guard honoured that way makes the
          // result worse than no guard at all.
          //
          // Not asking is what the other two revalidation arms already do, each
          // with its reason written beside it (survivor: the user was legitimately
          // here, #1201; vanished: the route whose guard would speak is gone). So
          // this removes the odd one out rather than adding a mechanism: a tree
          // swap is an operation the APPLICATION performed, not a departure the
          // user chose, and `canDeactivate` has no "stay" branch to offer here —
          // after the swap the old route may not exist, or may live at another
          // path, so a retained state would point at a route that no longer owns
          // its URL. Checking for unsaved work before swapping the tree is the
          // caller's job; the router does not promise to veto its own API.
          //
          // Side effect worth naming: the refusal does NOT short-circuit ahead
          // of the activation guards, so "may the user be on the new route" is
          // always asked.
          const { toDeactivate, toActivate, intersection } = getTransitionPath(
            revalidated,
            currentState,
            ctx.getMetaForState,
          );

          const allowed =
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- guaranteed set after wiring
            store.lifecycleNamespace!.canNavigateTo(
              [],
              toActivate,
              revalidated,
              currentState,
              "replace",
            );

          if (allowed) {
            // ⚑ BUILT rather than copied (#2007). The survivor arm above copies
            // the prior meta because the route did NOT change; here it did, and a
            // copy names a route the new tree no longer holds — `segments` said
            // the departed route had just activated. The vanished arm below
            // already builds one (`commitNotFound`), so this removes the odd one
            // out of three rather than adding a mechanism, and it spends nothing:
            // the three fields it needs were computed one statement up and two of
            // them dropped on the floor.
            //
            // ⚠ `replace` is DERIVED here, not inherited. Every revalidation
            // commit announces with `REVALIDATE_OPTS`, the vanished arm's
            // included, so a revalidation commit is a replace by construction;
            // the copied value agreed only because `start()` happened to set
            // it, which is the right answer for the wrong reason.
            // Nothing here freezes, for the reason the survivor arm above
            // states: the commit door copies what it is handed and seals its own
            // (#1792 / #2140). Sealing `getTransitionPath`'s answer would reach
            // further than uselessly — those arrays are CACHED and handed to
            // other callers.
            const transition: TransitionMeta = {
              phase: "activating",
              from: currentState.name,
              reason: "success",
              replace: true,
              segments: {
                deactivated: toDeactivate,
                activated: toActivate,
                intersection,
              },
            };

            const nextState: State = { ...revalidated, transition };

            commitRevalidated(ctx, nextState, currentState);
          } else {
            // The REVALIDATION door, for the rule the consult itself follows:
            // revalidation does not consult deactivate guards (#1652). Calling
            // the departure door here would let the fallback throw
            // CANNOT_DEACTIVATE out of a route-CRUD call, which is the shape
            // #1643 keeps for user-initiated departures only. The two doors are
            // different FUNCTIONS rather than one taking a flag (#1981), so they
            // cannot be confused at the call site.
            ctx.revalidateToNotFound(currentState.path);
          }
        }
      } else {
        // No route of the new tree takes the active path: its route is gone or
        // moved, or a codec answered `noMatch()`. Surface it as not-found
        // (commits UNKNOWN_ROUTE + emits TRANSITION_SUCCESS) so the change is
        // observable, rather than silently clearing the state.
        //
        // No deactivation consult (#1643): the application swapped the tree, the
        // user chose no departure, and there is no "stay" to offer.
        ctx.revalidateToNotFound(currentState.path);
      }
    }
  } finally {
    store.revalidating = false;
  }

  // Last, as in `add`: the page is settled by now.
  logForwardWarnings(artifacts.forwardWarnings, ctx.logger);
}

/**
 * Removes a route and all its children.
 *
 * @returns the removed subtree when `wantSubtree` is set, an empty array when it
 * is not, and `undefined` when the name is not a route. Three outcomes, so a
 * caller distinguishing "removed" from "not found" must test for `undefined` —
 * an empty array is a successful removal.
 */
function removeRoute<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  store: RoutesStore<Dependencies>,
  name: string,
  wantSubtree: boolean,
  isActive: boolean,
): readonly Route<Dependencies>[] | undefined {
  // `store.definitions` is a fresh tree-derived snapshot — mutate it locally,
  // then commit the mutated table as the new tree.
  const definitions = store.definitions;
  const removedNames = spliceSubtree(definitions, name);

  if (removedNames === undefined) {
    return undefined;
  }

  assertRemovalKeepsForwards(store, name, removedNames, isActive);

  // Between the splice and the two commits below: the store still holds the old
  // tree AND the config the payload reads, which is the only moment either is
  // available together with the set (#1757). Empty — not `undefined` — when
  // nobody is listening, so `undefined` means one thing only: not a route.
  const subtree = wantSubtree
    ? collectSubtree(store, removedNames)
    : EMPTY_SUBTREE;

  // The one step that can refuse the table that is left (#3381), so it runs
  // before anything is cleared.
  rebuildTreeInPlace(store, definitions);

  clearRouteConfigurations(
    removedNames,
    store.config,
    store.routeCustomFields,
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    store.lifecycleNamespace!,
  );

  adoptForwardState(store, refreshForwardMap(store.config));

  return subtree;
}

/**
 * Gets a route by name with all its configuration.
 */
function getRoute<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  store: RoutesStore<Dependencies>,
  name: string,
): Route<Dependencies> | undefined {
  const segments = store.matcher.getSegmentsByName(name);

  if (!segments) {
    return undefined;
  }

  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- segments is non-empty (checked above)
  const targetNode = segments.at(-1)! as RouteTree;
  const definition = nodeToDefinition(targetNode);
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  const factories = store.lifecycleNamespace!.getFactories();

  return enrichRoute(definition, name, store.config, factories);
}

// ============================================================================
// API factory
// ============================================================================

// Cache the assembled RoutesApi per router — mirrors getPluginApi()/getNavigator():
// avoids re-allocating the 9-closure bag on each call (adapters/plugins poll it
// from constructors) and gives spy/stub helpers a stable object identity. Closures
// capture `ctx`/`store`, both stable for the router's lifetime, so caching is safe.
// Single cast site: the value is stored as `unknown` (RoutesApi is invariant in
// Dependencies, so one typed map can't hold every instantiation) and cast on read.
const cache = perBuild("routesApis", new WeakMap<object, unknown>());

export function getRoutesApi<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(router: Router<Dependencies>): RoutesApi<Dependencies> {
  const cached = cache.get(router);

  if (cached) {
    return cached as RoutesApi<Dependencies>;
  }

  const ctx = getInternals(router);

  const store = ctx.routeGetStore();

  // Single cast site: `TreeChangedChannel` is typed with default Dependencies
  // (RouterEventMap is non-generic), but payloads are built with this api's
  // Dependencies. The runtime shape is identical.
  const emitChange = (event: TreeChangedEvent<Dependencies>): void => {
    store.treeChanged.emit(event as TreeChangedEvent);
  };

  const api: RoutesApi<Dependencies> = {
    add: (routes, options) => {
      throwIfDisposed(ctx.isDisposed);
      throwIfReentrantTreeMutation(
        store.treeChanged.isEmitting,
        () => store.revalidating,
      );

      const routeArray = Array.isArray(routes) ? routes : [routes];
      const parentName = options?.parent;

      // ⚑ Judged and snapshotted in ONE walk, so guards, validators and
      // registration all decide from this one object (#1899 / #1911 / #2139). A
      // `Proxy` reports an ordinary data descriptor while answering differently
      // per read, so the accessor ban does not reach that shape and only a
      // single read can — of each definition AND of the array holding them.
      // Per-key counts are the `registration · route.*` rows' business.
      const batch = guardRouteStructure(routeArray);

      runChecks(ctx.checks, POSITION["addRoute:batch"], batch, parentName);

      const forwardWarnings = addRoutes(
        store,
        batch,
        parentName,
        router.isActive(),
      );

      // ⚑ Again, between the write and the announcement (#1859). The batch
      // check, the guard checks and reports and the guard factories run
      // application code, and this stops the call reporting success on a
      // router that code disposed. It stays above the announcement: a change
      // listener may dispose too (INVARIANTS `subscribeChanges` #3), and the
      // call completes then.
      throwIfDisposed(ctx.isDisposed);

      // Built from the post-commit store (O-1), only when someone is listening.
      //
      // ⚑ From the SNAPSHOT, never from `routeArray` (#1931): the caller's array
      // is application code's, and everything between the snapshot and this line
      // — guard factories compiled inside `adoptRouteArtifacts` among them — can
      // change what a second read of it answers.
      if (store.treeChanged.listenerCount() > 0) {
        const added = collectAddedRoutes(batch, parentName, store);

        emitChange(
          parentName === undefined
            ? { op: "add", added }
            : { op: "add", added, parent: parentName },
        );
      }

      // ⚑ What the door itself reports comes last. The line goes to the
      // application (`logger.callback`) and to a console that a test set-up may
      // make throw, and either of them finds the call done.
      logForwardWarnings(forwardWarnings, ctx.logger);
    },

    remove: (name) => {
      throwIfDisposed(ctx.isDisposed);
      throwIfReentrantTreeMutation(
        store.treeChanged.isEmitting,
        () => store.revalidating,
      );

      runChecks(ctx.checks, POSITION["removeRoute:entry"], name);
      // Always-on parity backstop (#1047 / #238): a reserved "@@" name is
      // internal and cannot be removed, with or without the validation-plugin.
      assertNoInternalRouteName(name, "removeRoute");

      const canRemove = validateRemoveRoute(
        name,
        ctx.getStateName(),
        ctx.logger,
      );

      if (!canRemove) {
        return;
      }

      // Asked before the announcement: a change listener may start a navigation.
      const isMidNavigation = ctx.isTransitioning();
      const wantSubtree = store.treeChanged.listenerCount() > 0;
      // The payload is built INSIDE, between the splice and the commits — the
      // one moment the removed-name set, the old tree and the config coexist
      // (#1757). `undefined` means the name is not a route at all.
      const removedSubtree = removeRoute(
        store,
        name,
        wantSubtree,
        router.isActive(),
      );

      if (removedSubtree === undefined) {
        ctx.logger.warn(
          "router.removeRoute",
          `Route "${name}" not found. No changes made.`,
        );

        return;
      }

      if (wantSubtree) {
        emitChange({ op: "remove", name, removedSubtree });
      }

      // Last, as in `add`, and below the existence check on purpose (#1756):
      // everything this reports is a consequence of a route leaving the tree, so
      // it has no subject until one has.
      if (isMidNavigation) {
        warnRemovalDuringNavigation(name, ctx.logger);
      }
    },

    update: (name, updates) => {
      throwIfDisposed(ctx.isDisposed);
      throwIfReentrantTreeMutation(
        store.treeChanged.isEmitting,
        () => store.revalidating,
      );

      runChecks(ctx.checks, POSITION["updateRoute:entry"], name, updates);
      // Always-on parity backstop (#1047 / #238): a reserved "@@" name is
      // internal and cannot be updated, with or without the validation-plugin.
      assertNoInternalRouteName(name, "updateRoute");

      // #1205: bare-core existence backstop as a TRUE no-op — NOT a throw
      // (validation is opt-in). Without it, update() of a route that does not
      // exist seeds config.defaultParams + compiles/registers the guard
      // (commitRouteUpdate below) and emits a lying TREE_CHANGED "update" event
      // for a route get()/has() cannot see; a future add() of that name then
      // inherits the phantom config + a blocking guard. Skip the commit and the
      // emit entirely when the route is absent. (With the validation-plugin, validateUpdateRoute above
      // already threw a ReferenceError, so this is only reached in bare core.)
      if (!store.matcher.hasRoute(name)) {
        return;
      }

      // Field-patch commit core (NO_TREE_REBUILD) — co-located in routesStore.ts
      // beside the add/replace (adoptRouteArtifacts) and clear (resetStore)
      // cores. Returns the structural fields for the conditional emit below
      // (each user getter read once inside).
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- guaranteed set after wiring
      const lifecycle = store.lifecycleNamespace!;
      // Asked before the patch runs its guard factories, and before the
      // announcement: both are application code, which may start a navigation.
      const isMidNavigation = ctx.isTransitioning();
      const structural = commitRouteUpdate(
        store,
        lifecycle,
        name,
        updates,
        router.isActive(),
      );

      // ⚑ Again, between the write and the announcement: see `add`.
      throwIfDisposed(ctx.isDisposed);

      // Conditional emit: structural fields only. A guard-only or empty patch
      // produces no event (O-7 + empty-patch rule).
      if (store.treeChanged.listenerCount() > 0) {
        const patch = buildStructuralPatch<Dependencies>(structural);

        if (objectKeys(patch).length > 0) {
          emitChange({ op: "update", name, patch });
        }
      }

      // Last, as in `add`. It names an action, and neither `update("nope")` nor
      // an update core refuses performs one (#1756).
      if (isMidNavigation) {
        ctx.logger.error(
          "router.updateRoute",
          `Updating route "${name}" while navigation is in progress. This may cause unexpected behavior.`,
        );
      }
    },

    clear: () => {
      throwIfDisposed(ctx.isDisposed);
      throwIfReentrantTreeMutation(
        store.treeChanged.isEmitting,
        () => store.revalidating,
      );

      // `clear()` is a TEARDOWN primitive, and it may only run while there is
      // nothing to tear down out from under anyone (#1612). Dropping the
      // committed state to `undefined` silently leaves every `router.subscribe`
      // consumer rendering a route the router has discarded, and the router
      // `isActive() === true` with no state — a shape that otherwise lasts
      // only until the first page opens, which is why an always-on guard
      // misreads it (path-less `navigateToNotFound()` answers
      // ROUTER_NOT_STARTED on a started router).
      //
      // Announcing the reset instead was considered and rejected: it would make
      // CRUD emit a transition event as a RULE (`replace()` is deliberately "the
      // one structural mutation that emits" one) and it would not remove the
      // shape. Refusing removes the crossing entirely — `clear()` stops writing
      // into state it does not own. `replace(routes)` is the spelling for a
      // running router: atomic, notifies subscribers, and preserves external
      // guards. Design note `fsm-as-state-owner-2026-07-31.md` §11.A1, option
      // (c), owner decision 2026-08-01.
      //
      // A THROW rather than the `logger.error` + no-op below, because the two
      // preconditions are different classes: "a navigation is in flight"
      // clears by itself (wait and retry works), while this one never does —
      // the caller has to change the code. That is the same line
      // `REENTRANT_TREE_MUTATION` sits on (#1032).
      if (ctx.getStateName() !== undefined) {
        throw atClear.code(
          errorCodes.ROUTER_NOT_STOPPED,
        )`Cannot clear routes while a state is committed. Use replace(routes) to swap the tree on a running router, or stop() first.`;
      }

      if (ctx.isTransitioning()) {
        ctx.logger.error(
          "router.clear",
          "Cannot clear routes while navigation is in progress. Wait for navigation to complete.",
        );

        return;
      }

      // Snapshot the routes BEFORE the reset empties them. Emitted whenever
      // there is a listener — even for an empty clear (O-4).
      const removed =
        store.treeChanged.listenerCount() > 0
          ? freeze([...collectFlatRoutes(store, () => true).values()])
          : undefined;

      resetStore(store);
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- guaranteed set after wiring
      store.lifecycleNamespace!.clearAll();

      if (removed !== undefined) {
        emitChange({ op: "clear", removed });
      }
    },

    has: (name) => {
      runChecks(ctx.checks, POSITION["hasRoute:entry"], name);

      return store.matcher.hasRoute(name);
    },

    get: (name) => {
      runChecks(ctx.checks, POSITION["getRoute:entry"], name);

      return getRoute(store, name);
    },

    replace: (routes) => {
      throwIfDisposed(ctx.isDisposed);
      throwIfReentrantTreeMutation(
        store.treeChanged.isEmitting,
        () => store.revalidating,
      );

      const routeArray = Array.isArray(routes) ? routes : [routes];

      if (ctx.isTransitioning()) {
        ctx.logger.error(
          "router.replace",
          "Cannot replace routes while navigation is in progress. Wait for navigation to complete.",
        );

        return;
      }

      // Judged and snapshotted in one walk — same rule as `add`
      // (#1899 / #1911 / #2139).
      const batch = guardRouteStructure(routeArray);

      runChecks(ctx.checks, POSITION["replaceRoutes:batch"], batch);

      // The flat removed/added diff is O(N) — compute it only when someone is
      // listening (Decision 3.B). Snapshot the old tree BEFORE the swap.
      const before =
        store.treeChanged.listenerCount() > 0
          ? collectFlatRoutes(store, () => true)
          : undefined;

      replaceRoutes(
        store,
        batch,
        ctx,
        router.isActive(),
        () => router.getState(),
        before === undefined
          ? undefined
          : () => {
              const after = collectFlatRoutes(store, () => true);
              const { removed, added } = diffFlatRoutes(before, after);

              emitChange({ op: "replace", removed, added });
            },
      );
    },

    subscribeChanges: (handler) => {
      assertTreeChangeListener(handler);

      return store.treeChanged.subscribe(handler);
    },
  };

  // ⚑ FROZEN, and the freeze is what the cache above makes necessary (#1805).
  // One object per router is handed to EVERY consumer — first-party plugins and
  // application code alike — so a single `api.add = …` rewires the surface for
  // all of them, silently and with nothing for the next consumer to notice.
  // The consumer count is deliberately not restated: it grows with the tier
  // while the hazard is the sharing, which one consumer is enough to have.
  // `getPluginApi` and `getNavigator` next door are frozen for the same reason;
  // the two uncached factories (`getLifecycleApi`, `getDependenciesApi`) need
  // nothing, because a write to a per-call object cannot reach a second
  // consumer. `factory-surface-freeze-authority-1805.test.ts` derives which
  // side each factory falls on.
  const frozen = freeze(api);

  cache.set(router, frozen);

  return frozen;
}
