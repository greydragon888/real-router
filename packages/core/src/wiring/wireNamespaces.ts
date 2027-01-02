// packages/core/src/wiring/wireNamespaces.ts

import { assertShippedChannelCorrect } from "../channels";
import { readDependency } from "../dependenciesStore";
import {
  DIAGNOSTIC,
  getInternals,
  hasChecks,
  POSITION,
  runChecks,
} from "../internals";
import { COMMIT_PERMIT_TOKEN } from "../namespaces/NavigationNamespace";
import {
  resolveQueryParamsMode,
  resolveOption,
} from "../namespaces/OptionsNamespace";
import { buildURL, canonicalize, materialize } from "../pipeline";

import type { NavigationDependencies } from "../namespaces/NavigationNamespace";
import type { PluginsDependencies } from "../namespaces/PluginsNamespace";
import type { RouteLifecycleDependencies } from "../namespaces/RouteLifecycleNamespace";
import type { RouterLifecycleDependencies } from "../namespaces/RouterLifecycleNamespace";
import type { RoutesDependencies } from "../namespaces/RoutesNamespace";
import type { RouteResolver } from "../pipeline";
import type { Router } from "../Router";
import type { DefaultDependencies, DiagnosticEventMap, State } from "../types";
import type { NamespaceBag } from "./types";

/** Captured like the deciding seven, but this one BUILDS the guarantee (#2073). */
const freeze = Object.freeze;

/** The `getDependency` every factory and callback receives. */
type GetDependency<Dependencies extends DefaultDependencies> = <
  K extends keyof Dependencies,
>(
  name: K,
) => Dependencies[K];

/** A route's two codecs as the codec diagnostic receives them (#2905). */
type RouteCodec = DiagnosticEventMap["CODEC_ROUND_TRIP"][1];

/**
 * Compiles a guard/plugin factory against the router + a cached `getDependency`
 * accessor. One generic function serves both RouteLifecycle (`GuardFnFactory →
 * GuardFn`) and Plugins (`PluginFactory → Plugin`).
 */
type CompileFactory<Dependencies extends DefaultDependencies> = <T>(
  factory: (
    router: Router<Dependencies>,
    getDependency: GetDependency<Dependencies>,
  ) => T,
) => T;

/**
 * Wires the inter-namespace dependencies of a freshly-constructed router.
 *
 * Replaces the former `RouterWiringBuilder` class + `wireRouter` director
 * (#1334): a single call-site with a fixed sequence and nothing to build is a
 * pack of procedures over a shared bag, not a builder — plain functions over a
 * `NamespaceBag` drop the triple-repeated field list and the builder instance.
 *
 * Call order is arbitrary (#1331): no `wire*` function runs user code or
 * eagerly reads another namespace's deps. (`wireLimits` is the one eager
 * *write* — it hands the listener caps to the event bus; the rest only store
 * deps-closures.) Initial-route guard factories are flushed afterwards, from
 * the constructor's `flushPendingGuards()` call.
 */
export function wireNamespaces<Dependencies extends DefaultDependencies>(
  ns: NamespaceBag<Dependencies>,
): void {
  // ONE `getDependency` for every consumer below — `readDependency` owns why it
  // reads the store's slot per call.
  const getDependency = <K extends keyof Dependencies>(
    name: K,
  ): Dependencies[K] => readDependency(ns.dependenciesStore, name);

  // One shared factory for both guard and plugin compilation (#1334).
  const compileFactory = createCompileFactory(ns.router, getDependency);

  // One port per router instance — allocated at wiring time, not per call.
  // Hoisted OUT of `wireNavigation` (Phase 2, step 2-2): `navigate` is no longer
  // its only consumer — the entry points migrating onto the pipeline live in
  // RoutesNamespace, which is wired first. Creation order is safe because the
  // resolver only captures `ns.router`'s internals (registered before wiring,
  // #1331) and the routes store (assigned in the namespace's constructor); every
  // member reads through `ns.*` at CALL time, so no wiring order is baked in.
  const port = createRouteResolver(ns);

  wireLimits(ns);
  wireRouteLifecycle(ns, compileFactory);
  wireRoutes(ns, port, getDependency);
  wirePlugins(ns, compileFactory);
  wireNavigation(ns, port, getDependency);
  wireRouterLifecycle(ns);
  wireState(ns, port);
}

function createCompileFactory<Dependencies extends DefaultDependencies>(
  router: Router<Dependencies>,
  getDependency: GetDependency<Dependencies>,
): CompileFactory<Dependencies> {
  return <T>(
    factory: (
      router: Router<Dependencies>,
      getDependency: GetDependency<Dependencies>,
    ) => T,
  ): T => factory(router, getDependency);
}

function wireLimits<Dependencies extends DefaultDependencies>(
  ns: NamespaceBag<Dependencies>,
): void {
  ns.eventBus.setLimits({
    maxListeners: ns.limits.maxListeners,
    warnListeners: ns.limits.warnListeners,
  });
}

function wireRouteLifecycle<Dependencies extends DefaultDependencies>(
  ns: NamespaceBag<Dependencies>,
  compileFactory: CompileFactory<Dependencies>,
): void {
  const deps: RouteLifecycleDependencies<Dependencies> = {
    logger: getInternals(ns.router).logger,
    compileFactory,
    runChecks: (position, ...args) => {
      runChecks(getInternals(ns.router).checks, position, ...args);
    },
    hasChecks: (position) =>
      hasChecks(getInternals(ns.router).checks, position),
    emitDiagnostic: (key, ...args) => {
      ns.eventBus.emitDiagnostic(key, ...args);
    },
    diagnosticListenerCount: (key) => ns.eventBus.diagnosticListenerCount(key),
  };

  ns.routeLifecycle.setDependencies(deps);
}

function wireRoutes<Dependencies extends DefaultDependencies>(
  ns: NamespaceBag<Dependencies>,
  port: RouteResolver,
  getDependency: GetDependency<Dependencies>,
): void {
  const deps: RoutesDependencies<Dependencies> = {
    logger: getInternals(ns.router).logger,
    checks: getInternals(ns.router).checks,
    emitDiagnostic: (key, ...args) => {
      ns.eventBus.emitDiagnostic(key, ...args);
    },
    port,
    addActivateGuard: (name, handler, precompiledFn) => {
      ns.routeLifecycle.addCanActivate(name, handler, true, precompiledFn);
    },
    addDeactivateGuard: (name, handler, precompiledFn) => {
      ns.routeLifecycle.addCanDeactivate(name, handler, true, precompiledFn);
    },
    compileGuard: (handler, methodName) =>
      ns.routeLifecycle.compileGuardFactory(handler, methodName),
    getState: () => ns.state.get(),
    areStatesEqual: (state1, state2, ignoreQueryParams) =>
      ns.state.areStatesEqual(state1, state2, ignoreQueryParams),
    getDependency,
  };

  ns.routes.setDependencies(deps);
  ns.routes.setLifecycleNamespace(ns.routeLifecycle);
}

function wirePlugins<Dependencies extends DefaultDependencies>(
  ns: NamespaceBag<Dependencies>,
  compileFactory: CompileFactory<Dependencies>,
): void {
  const deps: PluginsDependencies<Dependencies> = {
    logger: getInternals(ns.router).logger,
    // A plugin's hooks register here, so the door is `usePlugin` (#2821).
    addEventListener: (eventName, cb) =>
      ns.eventBus.addEventListener(eventName, cb, "usePlugin"),
    canNavigate: () => ns.eventBus.canBeginTransition(),
    compileFactory,
    isDisposed: () => ns.eventBus.isDisposed(),
    runChecks: (position, ...args) => {
      runChecks(getInternals(ns.router).checks, position, ...args);
    },
    emitDiagnostic: (key, ...args) => {
      ns.eventBus.emitDiagnostic(key, ...args);
    },
  };

  ns.plugins.setDependencies(deps);
}

/**
 * The router's implementation of the pipeline's read-model (`RouteResolver`).
 *
 * ⚠ Both ends are wired to the INTERCEPTABLE primitives on purpose — see the
 * port's own docs. `resolveForward` is the `forwardState` seam (interceptors +
 * the centralized channel CHECK that replaced stage ②'s repair), so the seam
 * lives here, in the port implementation, and never inside the pipeline module.
 * `buildPath` is the namespace primitive, with nothing interceptable between it
 * and the engine: what a plugin injects belongs above the route-default merge,
 * and `forwardState` is the seam that sits there — on both doors (#2087).
 */
function createRouteResolver<Dependencies extends DefaultDependencies>(
  ns: NamespaceBag<Dependencies>,
): RouteResolver {
  // Hoisted once per router, NOT per call: `navigate` is the hot path, and
  // `getInternals` is a WeakMap lookup. Safe because both references are stable
  // for the router's lifetime — internals are registered before wiring (#1331)
  // and the object is mutated in place, never swapped; `store` is `readonly` on
  // RoutesNamespace, assigned once in its constructor. ⚠ Only `store` itself is
  // stable: `add`/`replace`/`clear` DO swap `store.config`'s sub-maps wholesale
  // (`Object.assign(store.config, artifacts.config)`), so the accessors below
  // must keep re-reading `store.config.defaultParams` per call — hoisting the
  // sub-map would freeze the pre-mutation defaults. The interceptable methods
  // are stable closures that read the live interceptor map on every call, so
  // hoisting them keeps plugin registration fully dynamic.
  const ctx = getInternals(ns.router);
  const store = ns.routes.getStore();

  const reportUndeclaredParamKey = (routeName: string, key: string): void => {
    ns.eventBus.emitDiagnostic(DIAGNOSTIC.UNDECLARED_PARAM_KEY, routeName, key);
  };

  const reportDroppedQueryKey = (routeName: string, key: string): void => {
    ns.eventBus.emitDiagnostic(DIAGNOSTIC.DROPPED_QUERY_KEY, routeName, key);
  };

  // The path slots a route's URL prints, the root's among them, as the matcher
  // builds it: `setRootPath("/app/:tenant")` prints `tenant` into every URL, and
  // `getUrlParams` leaves the root's slots out (#2895).
  const printedPathSlots = (name: string): readonly string[] | undefined => {
    const slots = store.matcher.getBuildParams(name);

    return slots && freeze([...slots]);
  };

  const reportCodecRoundTrip = (state: State): void => {
    const { name } = state;
    // `config.*` maps are null-prototype, so a route with no codec reads
    // `undefined` here, which the maps' declared type does not say.
    const codec: RouteCodec = {
      encode: store.config.encoders[name],
      decode: store.config.decoders[name],
    };

    // A route with no codec has nothing to round-trip, and most routes have
    // none, so the kind is not raised for them.
    if (codec.encode === undefined && codec.decode === undefined) {
      return;
    }

    ns.eventBus.emitDiagnostic(
      DIAGNOSTIC.CODEC_ROUND_TRIP,
      state,
      codec,
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- a codec is a route's
      printedPathSlots(name)!,
    );
  };

  return {
    resolveForward: (name, params, search) =>
      ctx.forwardState(name, params, search),
    // `config.*` maps are null-prototype, so a missing entry reads as
    // `undefined` (never a proto value). O(1) lookup, no ancestor walk.
    defaultParams: (name) => store.config.defaultParams[name],
    defaultSearch: (name) => store.config.defaultSearch[name],
    // ⑤a prints through the namespace primitive directly. There is no
    // interceptable between the port and the engine: the door above this one
    // runs the `forwardState` seam (#2087), so a plugin injecting there is seen
    // by BOTH `navigate` and `router.buildPath`, above the route-default merge
    // rather than below it.
    buildPath: (name, params, search) =>
      ns.routes.buildPath(name, params, search, ns.options.get()),
    queryNames: (name) => ns.routes.getQueryParams(name),
    // The gate's registry, and the one the BUILD reads (#1932). Wired as a
    // sibling rather than folded into `queryNames` because the other consumers
    // of that member classify, and classification is what the subtraction is
    // for.
    printedQueryNames: (name) => ns.routes.getPrintedQueryParams(name),
    // `undefined` for a route that does not exist (#1584): `getUrlParams`
    // answers `[]` for that case and for a real route with no path slots alike,
    // and the diagnostic downstream cannot tell those apart.
    pathNames: printedPathSlots,
    // A closure because the port TYPES this member as `() => boolean`, not
    // because anything can change the answer: `queryParamsMode` sits on the
    // options bag itself, which `ns.options.get()` returns frozen and nothing
    // replaces after construction (#63), and `tsc` refuses a captured boolean
    // here outright.
    admitsUndeclaredQuery: () =>
      resolveQueryParamsMode(ns.options.get().queryParamsMode) === "loose",
    // A GETTER for the same reason as its sibling below: a plain closure is
    // always truthy, so the pipeline's `?.` would read it as present, and a
    // router where nothing listens to the kind would pay #1584's `pathNames`
    // existence lookup once per dropped key.
    get reportDroppedQueryKey() {
      return ns.eventBus.diagnosticListenerCount(DIAGNOSTIC.DROPPED_QUERY_KEY) >
        0
        ? reportDroppedQueryKey
        : undefined;
    },
    // A GETTER, not a closure — the absence is the gate (#1579). The pipeline
    // reads `port.reportUndeclaredParamKey` and skips the whole caller-bag walk
    // when it is `undefined`, which it is while nothing listens to the kind; a
    // plain closure is always truthy, so the walk would run on every commit. A
    // listener subscribes AFTER wiring, so this cannot be decided once at
    // construction — it is resolved per ACCESS. `admitsUndeclaredQuery` above
    // is a closure for an unrelated reason (the port's type), so it is not the
    // precedent this stands on.
    get reportUndeclaredParamKey() {
      return ns.eventBus.diagnosticListenerCount(
        DIAGNOSTIC.UNDECLARED_PARAM_KEY,
      ) > 0
        ? reportUndeclaredParamKey
        : undefined;
    },
    // A GETTER for the reason its two siblings give: while nothing listens to
    // the kind, the producers read `undefined` and never look up the route's
    // codecs.
    get reportCodecRoundTrip() {
      return ns.eventBus.diagnosticListenerCount(DIAGNOSTIC.CODEC_ROUND_TRIP) >
        0
        ? reportCodecRoundTrip
        : undefined;
    },
  };
}

function wireNavigation<Dependencies extends DefaultDependencies>(
  ns: NamespaceBag<Dependencies>,
  port: RouteResolver,
  getDependency: GetDependency<Dependencies>,
): void {
  // The `default*` callbacks name a dependency by plain string.
  const getDependencyByName = (name: string): unknown =>
    getDependency(name as keyof Dependencies);

  const deps: NavigationDependencies = {
    logger: getInternals(ns.router).logger,
    getOptions: () => ns.options.get(),
    hasRoute: (name) => ns.routes.hasRoute(name),
    getQueryParams: (name) => ns.routes.getQueryParams(name),
    getMetaForState: (name) => ns.routes.getMetaForState(name),
    getState: () => ns.state.get(),
    buildNavigateState: (routeName, routeParams, routeSearch) => {
      runChecks(
        getInternals(ns.router).checks,
        POSITION["navigate:state"],
        routeName,
        routeParams,
      );

      // The pipeline (RFC nav-pipeline, milestone 1): `canonicalize` is the sole
      // producer of the canonical intent (① forwardTo resolution through the
      // interceptor zone + ③ route defaults under the caller's value), and both
      // `buildURL` and `materialize` physically accept nothing else — so the URL
      // and the State can never derive from differently-merged channels.
      //
      // Channels arrive correct at the seam (#1548/#1549): `routeSearch` (the
      // positional / descriptor form) and persistent params injected by a
      // plugin are the query channel inside `port.resolveForward`, and a
      // declared `?key` in the caller's `params` bag never gets this far — P1
      // throws on it at the facade. A colliding name (`/items/:id?id`) keeps
      // its path slot and query twin independent.
      const canonical = canonicalize(
        port,
        routeName,
        routeParams,
        routeSearch,
        {
          diagnoseUndeclared: true,
        },
      );
      const meta = ns.routes.getMetaForState(canonical.name);

      if (meta === undefined) {
        return;
      }

      // ⑤a then ⑤b: the URL is built from the merged channels (not the raw
      // args), so `state.path` stays in step with `state.search`. The state is
      // sealed before a guard sees it (#2144): `query` arrives frozen from the
      // merge, `params` is frozen inside the state builder (INVARIANTS
      // canonicalize #4), and `materialize` freezes the shell.
      assertShippedChannelCorrect(
        "navigate",
        canonical.name,
        canonical.path,
        port.queryNames(canonical.name),
      );

      const state = materialize(canonical, buildURL(canonical, port));

      // After ⑤, so the codec diagnostic judges the state this navigation
      // builds, and only an intent that printed a URL (#2905).
      port.reportCodecRoundTrip?.(state);

      return state;
    },
    resolveDefault: () => {
      const options = ns.options.get();
      const ctx = getInternals(ns.router);

      const route = resolveOption(options, "defaultRoute", getDependencyByName);
      const params = resolveOption(
        options,
        "defaultParams",
        getDependencyByName,
      );
      const search = resolveOption(
        options,
        "defaultSearch",
        getDependencyByName,
      );

      if (typeof options.defaultRoute === "function") {
        runChecks(ctx.checks, POSITION["navigateToDefault:route"], route);
      }

      return { route, params, search };
    },
    startTransition: (plan) => ns.eventBus.sendNavigate(plan),

    systemCommit: (toState, fromState, opts) =>
      ns.eventBus.systemCommit({ toState, fromState, opts }, toState.name),
    cancelNavigation: (reason) => {
      ns.eventBus.sendCancelIfPossible(ns.state.get(), reason);
    },
    cancelIfLeaving: () => {
      ns.eventBus.sendCancelIfLeaving();
    },
    cancelIfInFlight: (nav, reason) => {
      ns.eventBus.sendCancelIfInFlight(nav, ns.state.get(), reason);
    },
    dispatchAbort: (controller, reason) => {
      ns.eventBus.dispatchAbort(controller, reason);
    },
    // The bridge's LATE moment (#1690). The EARLY one needs no wire at all — it
    // is the `NAVIGATE` action, inside the same namespace (#1724).
    bridgeExternalSignal: (plan) => {
      ns.eventBus.bridgeExternalSignal(plan);
    },
    canCommitTransition: (payload) =>
      ns.eventBus.canCommitTransition(payload)
        ? COMMIT_PERMIT_TOKEN
        : undefined,
    sendTransitionDone: (payload) => {
      ns.eventBus.sendComplete(payload);
    },
    sendTransitionFail: (fromState, error, nav) => {
      ns.eventBus.sendFail(fromState, error, nav);
    },
    // Past the machine: the exit reports here a failure met without a plan — a
    // refusal or a throw before the announce, the 404 door's, an unread address.
    // There is no transition of its own to fail.
    emitTransitionError: (toState, fromState, error) => {
      ns.eventBus.emitTransitionError(toState, fromState, error);
    },
    sendLeaveApprove: (plan) => {
      ns.eventBus.sendLeaveApprove(plan);
    },
    canNavigate: () => ns.eventBus.canBeginTransition(),
    isStarting: () => ns.eventBus.isStarting(),
    getLifecycleFunctions: () => ns.routeLifecycle.getFunctions(),
    warnNonBooleanGuard: (name, answer) => {
      ns.eventBus.emitDiagnostic(DIAGNOSTIC.GUARD_NON_BOOLEAN, name, answer);
    },
    // Deactivation half only — the 404 has no route to activate (#1643).
    canDeactivateCurrent: (deactivated, toState, fromState) =>
      ns.routeLifecycle.canDeactivateCurrent(deactivated, toState, fromState),
    isTransitioning: () => ns.eventBus.isTransitioning(),
    // Post-leave auto-cleanup unregisters only the EXTERNAL (component-managed)
    // guard; a route-config (definition) guard survives for re-entry (#1171).
    // `_permit` is a compile-time obligation (#1649) — unread at runtime.
    clearCanDeactivate: (name: string, _permit) => {
      ns.routeLifecycle.clearCanDeactivate(name, "external");
    },
    hasLeaveListeners: () => ns.eventBus.hasLeaveListeners(),
    hasPreCommitListeners: () => ns.eventBus.hasPreCommitListeners(),
    awaitLeaveListeners: (toState, fromState, signal) =>
      ns.eventBus.awaitLeaveListeners(toState, fromState, signal),
  };

  ns.navigation.setDependencies(deps);
}

function wireRouterLifecycle<Dependencies extends DefaultDependencies>(
  ns: NamespaceBag<Dependencies>,
): void {
  const deps: RouterLifecycleDependencies = {
    getOptions: () => ns.options.get(),
    navigateToState: (state, opts) => ns.navigation.bootToState(state, opts),
    bootToRefusal: (refusal) => ns.navigation.bootToRefusal(refusal),
    // No opts: `start()` commits before anything is committed, so the
    // deactivation consult (#1643) short-circuits on an absent `fromState`.
    navigateToNotFound: (path) => ns.navigation.bootToNotFound(path),
    matchPath: (path) => ns.routes.matchPath(path, ns.options.get()),
    assertForwardsFollowable: () => {
      ns.routes.assertForwardsFollowable();
    },
    hasRoute: (name) => ns.routes.hasRoute(name),
    reportFailure: (error) => ns.navigation.reportFailure(error),
    completeStart: () => {
      ns.eventBus.sendStarted();
    },
    isDisposed: () => ns.eventBus.isDisposed(),
    isVacant: () => ns.eventBus.isReady() && ns.state.get() === undefined,
  };

  ns.lifecycle.setDependencies(deps);
}

function wireState<Dependencies extends DefaultDependencies>(
  ns: NamespaceBag<Dependencies>,
  port: RouteResolver,
): void {
  ns.state.setDependencies({
    // `makeState` is `canonicalize`'s literal form since Phase 4, so the port is
    // all it needs. Seven further members — both default maps, `getQueryParams`,
    // `hasRoute`, `admitsUndeclaredQuery`, `getDropReporter`, `buildPath` —
    // would exist only to feed a second copy of stage ③ and the mode gate.
    port: () => port,
    getUrlParams: (name) => ns.routes.getUrlParams(name),
  });
}
