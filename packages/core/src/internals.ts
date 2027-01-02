import { assertChannelCorrect } from "./channels";
import { errorCodes } from "./constants";
import { BUILD, perBuild } from "./perBuild";
import { RouterError, markThrownError, raiser } from "./RouterError";
import { adoptThenable, ignoreRejection } from "./utils/thenable";

import type { DependenciesStore } from "./dependenciesStore";
import type { RouteTree } from "./engine";
import type { RoutesStore } from "./namespaces/RoutesNamespace";
import type { UnresolvedAddress } from "./namespaces/RoutesNamespace/readAddress";
import type { RouteResolver } from "./pipeline";
import type { Router as RouterClass } from "./Router";
import type {
  AdoptedOrigins,
  AnyOptions,
  ContextNamespaceClaim,
  DefaultDependencies,
  EventName,
  LoggerConfig,
  NavigationOptions,
  Options,
  Params,
  Plugin,
  Router as RouterInterface,
  RouterLogger,
  RouteTreeState,
  SearchParams,
  SimpleState,
  State,
  Unsubscribe,
  EventMethodMap,
  InterceptableMethodMap,
  CheckPositionMap,
  DiagnosticEventMap,
  PluginFactory,
} from "./types";
import type { Limits } from "./types/internal";

export interface RouterInternals<
  D extends DefaultDependencies = DefaultDependencies,
> {
  readonly makeState: <
    P extends Params = Params,
    S extends SearchParams = SearchParams,
  >(
    name: string,
    params?: P,
    search?: S,
    path?: string,
  ) => State<P, S>;

  /**
   * Per-segment param-source map for a route name (`{ segment: { param: "url" |
   * "query" } }`), read from the live matcher — the ownership channel for
   * `getTransitionPath` (RFC-4 M2 / #1548, replaced the removed per-State
   * `stateMetaStore` WeakMap). `undefined` when the name is not in the tree.
   */
  readonly getMetaForState: (
    name: string,
  ) => Record<string, Record<string, "url" | "query">> | undefined;

  /**
   * The route's DECLARED query-param names — the same registry the URL build
   * prints from (#1556), minus path slots. Feeds the always-on channel guard
   * (#1572); read here rather than re-derived, so classification cannot drift.
   */
  readonly getDeclaredQueryNames: (name: string) => readonly string[];

  readonly forwardState: <
    P extends Params = Params,
    S extends SearchParams = SearchParams,
  >(
    routeName: string,
    routeParams: P,
    routeSearch?: S,
  ) => SimpleState<P, S>;

  readonly buildStateResolved: (
    resolvedName: string,
    resolvedParams: Params,
  ) => RouteTreeState | undefined;

  /**
   * Print a path for an intent the caller has ALREADY resolved — the facade's
   * printer without the `forwardState` chain the facade runs above it (#2260).
   *
   * ⚑ **For a caller that ran the chain itself**, which is the href door:
   * `buildHref` resolves through `forwardState` (so the href is where the click
   * lands, #2250) and then prints, and until this member existed the printer it
   * reached ran the whole chain a second time (#2087). One href is one
   * operation, so a plugin's interceptor sees one pass.
   *
   * ⚠ **Not `port.buildPath`, which is also seam-free and is NOT the same
   * printer.** That one prints below the default merge; this terminal is
   * `canonicalize(…, { resolveForward: false })` + `buildURL`, the same form
   * `makeState` takes. Substituting it drops a route's `defaultParams` /
   * `defaultSearch` from every href, silently.
   */
  readonly buildPathResolved: (
    resolvedName: string,
    resolvedParams?: Params,
    resolvedSearch?: SearchParams,
  ) => string;

  readonly matchPath: <P extends Params = Params>(
    path: string,
    options?: AnyOptions,
  ) => State<P> | undefined;

  readonly getOptions: () => Options<D>;

  /**
   * Where the adopted option bags came from, weakly (#2148).
   *
   * ⚑ For the VALIDATION layer, and it is the only reason this door exists.
   * `@real-router/validation-plugin` derefs these at install, takes its own
   * snapshot, and reports once if the application mutates a bag afterwards —
   * because such a mutation reaches nothing and says nothing (#2171).
   *
   * ⚠ An entry may deref to `undefined`, and that is the correct answer rather
   * than a failure: the application dropped its bag, so there is no mutation left
   * to make and nothing to report.
   */
  readonly getAdoptedOrigins: () => AdoptedOrigins;

  readonly addEventListener: <E extends EventName>(
    eventName: E,
    cb: Plugin[EventMethodMap[E]],
  ) => Unsubscribe;

  /**
   * Subscribes to one internal DIAGNOSTIC kind (#2388). The wiring path for
   * `PluginApi.subscribeDiagnostic`; core itself never listens.
   */
  readonly subscribeDiagnostic: <K extends keyof DiagnosticEventMap>(
    key: K,
    handler: (...args: DiagnosticEventMap[K]) => unknown,
  ) => Unsubscribe;

  /**
   * The navigation pipeline's read-model, for entry points that live on this
   * plugin-facing surface rather than in a namespace. Resolved LAZILY: the port
   * is created during wiring, and `registerInternals` runs before that, so the
   * accessor is a closure rather than a value — the same shape the interceptable
   * methods above already use.
   */
  readonly port: () => RouteResolver;

  /**
   * Commits the not-found (`UNKNOWN_ROUTE`) state for `path` and emits
   * `TRANSITION_SUCCESS` — the `NavigationNamespace.navigateToNotFound`
   * primitive, behind the facade's ban: it refuses from every window
   * `router.navigateToNotFound()` refuses from (#2786).
   */
  readonly navigateToNotFound: (path: string) => State;

  /**
   * The `replace()` revalidation's twin of the above: commits `UNKNOWN_ROUTE`
   * WITHOUT consulting the departing route's `canDeactivate` (#1652, #1981).
   * A tree swap is not a departure the user chose. `replace()` calls it when a
   * structural replace drops the active route, so subscribers are notified
   * instead of the state silently clearing (#950).
   *
   * Outside that revalidation it refuses from every window of the reentrancy
   * ban, as `navigate()` does; inside it asks nothing (#2786).
   */
  readonly revalidateToNotFound: (path: string) => State;

  /** The facade's `start()`: its checks, then the `start` interceptor chain (#2786). */
  readonly start: (path: string) => Promise<State>;

  /**
   * Plugin-only navigation entry point — delegates to
   * `NavigationNamespace.navigateToState` (`getPluginApi(router).navigateToState`).
   * Hidden from `Router`/`Navigator` to keep the userland surface minimal;
   * see `types/api.ts` for usage docs. `PluginApi.readPath` hands it an address
   * that gave no route's state as well, which it hands on to
   * `NavigationNamespace.navigateToUnresolved`.
   */
  readonly navigateToState: (
    target: State | UnresolvedAddress,
    options?: NavigationOptions,
  ) => Promise<State>;

  /* eslint-disable @typescript-eslint/no-explicit-any -- heterogeneous map: stores different InterceptorFn<M> types under different keys */
  readonly interceptors: Map<
    string,
    ((next: (...args: any[]) => any, ...args: any[]) => any)[]
  >;
  /* eslint-enable @typescript-eslint/no-explicit-any */

  /**
   * Checks registered per position (#2388) — the channel's whole state.
   * `PluginApi.addCheck` and the remover it hands back replace the list of a
   * position and never change one in place: `runChecks` may be going over it.
   */
  /* eslint-disable @typescript-eslint/no-explicit-any -- heterogeneous map: stores different CheckFn<P> types under different keys, exactly as `interceptors` above does */
  readonly checks: Map<string, readonly ((...args: any[]) => void)[]>;
  /* eslint-enable @typescript-eslint/no-explicit-any */

  readonly setRootPath: (rootPath: string) => boolean;
  readonly getRootPath: () => string;

  readonly getTree: () => RouteTree;

  readonly isDisposed: () => boolean;

  // Per-router logger instance (built from `options.logger` in the Router
  // constructor), so a `configure()` reaches one router rather than the process
  // (#724). The facade reads it as `getInternals(this).logger` and namespaces
  // receive it via their deps at wiring. ⚠ A plugin does NOT read it here — it
  // has `PluginApi.logger`, which #2339 added; the member survives for core's
  // own readers.
  //
  // ⚠ Handed out with no guard and no recorded carve-out — the one member of
  // this surface in that position (#2303). Its radius is diagnostics: nothing
  // routing reads it, so overwriting it silences messages rather than steering
  // anything.
  readonly logger: RouterLogger;

  // Dependencies (issue #172)
  readonly dependenciesGetStore: () => DependenciesStore<D>;

  // Clone support (issue #173, consolidated #964). One accessor for the
  // source-side snapshot a clone carries over besides the route store, so a new
  // clone-relevant subsystem is wired in a single place instead of being spread
  // across separate methods.
  readonly getCloneState: () => {
    options: Options<D>;
    dependencies: Record<string, unknown>;
    pluginFactories: PluginFactory<D>[];
    // Resolved logger config of the base router, so a clone can build its OWN
    // logger inheriting the base's level/callback. Frozen `options` do NOT carry
    // `logger` (stripped in the constructor), so `options` above can't convey it;
    // cloneRouter merges a per-request override (traceId) over this snapshot.
    loggerConfig: LoggerConfig;
    // Resolved limits of the base router (#1880). Same reason as `loggerConfig`
    // one line up: `options.limits` is core's copy of the caller's bag, and the
    // copy holds the caller's VALUES, so a clone built from it would coerce a
    // `valueOf`-backed limit again and could end up with a different cap than
    // its base. The base already resolved them to numbers; the clone inherits
    // that rather than re-reading.
    limits: Limits;
    // The KEY SET the base was CONSTRUCTED with (#1961). `limits` above carries
    // the resolved VALUES, which is what #1880 needed; the clone also needs to
    // know which of them the caller actually passed, because substituting the
    // whole resolved bag materialises the unset defaults into the clone's
    // reported options and `validation-plugin` refuses one such pair at install.
    //
    // ⚠ A snapshot of core's copy, and redundant with it: `options.limits` is
    // the same frozen copy, so `Object.keys(options.limits)` at clone time
    // gives the same names, and a `delete` on the caller's bag after
    // construction changes neither (#3066). `cloneRouter`'s comment owns the
    // measurement.
    //
    // `undefined` — not `[]` — when the caller passed no bag at all, so the
    // clone can tell "nothing to substitute" from "an empty bag", which
    // `options.limits` itself still distinguishes (`undefined` vs `null` vs
    // `{}`) and which the clone must not flatten.
    //
    // ⚠ Handed out BY REFERENCE and therefore FROZEN at the source, exactly as
    // `limits` above is: `readonly string[]` is a compile-time claim.
    // `snapshotLimitKeys` owns the divergence a write would cause.
    limitKeys: readonly string[] | undefined;
  };

  // Consolidated route data store (issue #174 Phase 2)
  readonly routeGetStore: () => RoutesStore<D>;

  // Cross-namespace state (issue #174)
  readonly getStateName: () => string | undefined;
  readonly isTransitioning: () => boolean;
  /**
   * Commit a state that is NOT the product of a navigation — the 404 bypass and
   * `replace()`'s revalidation. Writes AND announces through the FSM
   * `SYSTEM_COMMIT` action, so neither half happens outside the table.
   *
   * THROWS when the machine has no edge to take. The throw is NOT redundant
   * with the table: a refusal there is silent (a `send` from a state without an
   * edge is a no-op), and the contract these callers already had promises an
   * error, not a quietly skipped commit (#1186).
   *
   * Two codes, and the split is #1644's: `ROUTER_DISPOSED` only for a router
   * that IS disposed, `ROUTER_NOT_STARTED` for every other refusal — stopped,
   * never started, still STARTING, or mid-transition — because `SYSTEM_COMMIT`
   * is declared on `READY` alone and therefore also refuses routers that are
   * very much alive. The phase rides the message rather than the code.
   *
   * Outside `replace()`'s revalidation it refuses from every window of the
   * reentrancy ban, as `navigate()` does; inside it asks nothing, because that
   * revalidation calls it (#2786).
   */
  readonly systemCommit: (
    toState: State,
    fromState: State | undefined,
    opts: NavigationOptions,
  ) => State;
  readonly routerExtensions: { keys: string[] }[];
  readonly contextClaimRecords: Map<string, ContextNamespaceClaim>;
}

const internals = perBuild(
  "routers",
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existential type: stores RouterInternals for all Dependencies types
  new WeakMap<object, RouterInternals<any>>(),
);

/**
 * "I am a router", and which build of core made me — readable from OUTSIDE this
 * module instance (#2294).
 *
 * ⚑ The registry above keys on object IDENTITY, so it misses for three
 * different things and the refusal has to say WHICH: an object that is not a
 * router, a PROXY over one (`reactive()` / Pinia — `packages/vue/CLAUDE.md`
 * documents the trap and its `markRaw` remedy), and a router of a copy of this
 * package that shares nothing with this one (`perBuild.ts`): another build, or
 * one with a global object of its own, an iframe's for one. The last is
 * reachable by ordinary resolution: one page can hold more than one release of
 * core.
 *
 * ⚑ `Symbol.for`, because nothing else answers across a module boundary, so the
 * two strings are a contract between versions. The adapters read the brand as
 * `=== true` (`shared/dom-utils/link-utils.ts`).
 *
 * ⚠ They pick a MESSAGE and gate NOTHING: the WeakMap decides who is served.
 */
const ROUTER_BRAND = Symbol.for("real-router.router");
const ROUTER_BUILD = Symbol.for("real-router.build");

/**
 * Why a door refuses `candidate`, which the registry does not hold.
 *
 * ⚑ Copies share the registry and the symbol together, so an object that
 * carries this copy's symbol and is not in its registry is a stand-in for a
 * router: a `Proxy` over one, or an object that inherits from one.
 */
function refusal(candidate: unknown): TypeError {
  let brand: unknown;
  let build: unknown;

  try {
    const marks = candidate as Record<symbol, unknown>;

    build = marks[ROUTER_BUILD];
    brand = marks[ROUTER_BRAND];
  } catch {
    // The caller's object may be a `Proxy` whose `get` trap throws, and a
    // diagnostic that throws would change where the error comes FROM (#1572).
    // It cannot be told, so the generic message is the answer.
  }

  if (brand !== true) {
    return new TypeError(
      "[real-router] Invalid router instance — not found in internals registry",
    );
  }

  if (build === BUILD) {
    return new TypeError(
      "[real-router] This is not the router itself but a stand-in, such as a Proxy over it (Vue `reactive()` / Pinia). Core knows a router by object identity — store the router with `markRaw`.",
    );
  }

  return new TypeError(
    `[real-router] This router belongs to another copy of @real-router/core: ${typeof build === "symbol" ? build.description : "an older version"} built it, and this copy is ${BUILD.description}. Copies share routers when they are of one build and on one global object — dedupe @real-router/core to one version.`,
  );
}

export function getInternals<D extends DefaultDependencies>(
  router: RouterInterface<D>,
): RouterInternals<D> {
  const ctx = internals.get(router);

  if (!ctx) {
    throw refusal(router);
  }

  return ctx as RouterInternals<D>;
}

/**
 * Channel guard, position P1 (#1572) — the caller's RAW `params` argument, at
 * the API boundary and BEFORE any interceptor runs, so what it reports is what
 * the CALLER wrote (a plugin's later injection is P2's population, not this one).
 *
 * THROWS. The warn-first step (#1572) announced the contract so every call site
 * could identify itself in the logs; this is the promotion it announced.
 *
 * A `TypeError`, synchronous, rather than a `RouterError` on a rejected promise:
 * this is an ARGUMENT-shape defect at the API boundary, caught before any
 * interceptor or transition exists — the same class as the `subscribe` /
 * `navigateToNotFound` / `start` guards beside it. Rejecting instead would let a
 * `.catch()` written for navigation failures swallow a programming error.
 *
 * P3 (`navigateToState`) keeps REJECTING — deliberately asymmetric, because it
 * takes a ready-made `State` from a popstate handler, where a new synchronous
 * throw would change an existing method's failure shape.
 *
 * The predicates (`buildPath` / `isActiveRoute` / `canNavigateTo`) are still NOT
 * instrumented: they run on every `<Link>` render, an answer there is read
 * immediately and corrupts nothing, and throwing inside a render in six adapters
 * is not a trade this guard is worth.
 *
 * ⚠ Not instrumented ≠ blind. `canNavigateTo` answers whether `navigate` WOULD
 * work, so it consults {@link findMisChanneledKey} directly and returns `false`
 * for a shape this function would have thrown on (#1576) — an answer, not a
 * throw, so the render-path trade above is untouched. `buildPath` /
 * `isActiveRoute` ask a different question and are unchanged.
 *
 * @internal
 */
export function throwOnMisChanneledKey<D extends DefaultDependencies>(
  ctx: RouterInternals<D>,
  method: string,
  routeName: string,
  params: Params | undefined,
): void {
  assertChannelCorrect(
    method,
    routeName,
    params,
    ctx.getDeclaredQueryNames(routeName),
  );
}

/**
 * Refuses a call on a disposed router with a frozen `ROUTER_DISPOSED`.
 *
 * ⚑ Both door families make this refusal — the standalone doors in `api/` and
 * the `RouterInternals` adapters `Router.ts` registers — so it lives here,
 * below both. Nothing else in `src/` imports from `api/`: the
 * `import-x/no-restricted-paths` zone in `packages/core/eslint.config.mjs`
 * holds that.
 */
export function throwIfDisposed(isDisposed: () => boolean): void {
  if (isDisposed()) {
    throw markThrownError(
      new RouterError(errorCodes.ROUTER_DISPOSED, {
        message: "[router] this router is disposed — dispose() is terminal",
      }),
    );
  }
}

export function registerInternals<D extends DefaultDependencies>(
  router: RouterClass<D>,
  ctx: RouterInternals<D>,
): void {
  internals.set(router, ctx);

  // On the INSTANCE rather than the prototype: this module holds `Router` as a
  // type only, and importing the class to brand its prototype would close a
  // cycle. Non-enumerable by the defaults, so no surface census sees them.
  Object.defineProperties(router, {
    [ROUTER_BRAND]: { value: true },
    [ROUTER_BUILD]: { value: BUILD },
  });
}

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument -- internal chain and check execution: type safety enforced at the public API boundary (`PluginApi.addInterceptor` / `PluginApi.addCheck`) */
function executeInterceptorChain<T>(
  interceptors: ((next: (...args: any[]) => any, ...args: any[]) => any)[],
  original: (...args: any[]) => T,
  args: any[],
  sanitiseNext?: (result: T) => T,
): T {
  let chain = original as (...args: any[]) => any;

  for (const interceptor of interceptors) {
    const prev = chain;
    // ⚑ The `next` an interceptor RECEIVES is wrapped, not the value it returns
    // (#1986). This covers exactly the boundaries nothing else does — `original`
    // into the first interceptor, and each interceptor into the one outside it —
    // and leaves the outermost hop's result to the seam's own exit copy.
    //
    // ⚠ The alternative, wrapping the RETURN, was built and measured rather
    // than argued about. It puts two mechanisms on that last boundary, and one
    // cell stops discriminating: "an interceptor's OWN poison does not leave the
    // door either". It does NOT make the exit copy redundant — the
    // no-interceptor fast path skips this chain entirely, so two other cells
    // still red that copy's removal either way.
    const next =
      sanitiseNext === undefined
        ? prev
        : (...nextArgs: any[]) => sanitiseNext(prev(...nextArgs) as T);

    chain = (...chainArgs: any[]) => interceptor(next, ...chainArgs);
  }

  return chain(...args) as T;
}

/**
 * THE interceptable seams, and the object the wrappers are NAMED from.
 *
 * `addInterceptor` refuses a name that is not a key here (#2088), so this is the
 * runtime half of a set whose compile-time half is {@link InterceptableMethodMap}
 * — and `satisfies` ties the two in BOTH directions rather than leaving them a
 * pair someone maintains: a seam added to the map fails this object to compile,
 * a key here that the map does not declare fails too, and the mapped type makes
 * a value that drifts from its key an error rather than a silent alias.
 *
 * ⚑ The `create*Interceptable` call sites in `Router.ts` take their name
 * from THIS object rather than spelling a literal, which is what makes "the set
 * that decides is the set that acts" a check instead of a convention. A literal
 * at a call site could drift from the set; a property read cannot.
 */
export const SEAM = {
  start: "start",
  forwardState: "forwardState",
  setRootPath: "setRootPath",
} as const satisfies { [K in keyof InterceptableMethodMap]: K };

/**
 * The runtime half of the diagnostic channel (#2388) — the same
 * pair-with-the-type construction {@link SEAM} and {@link POSITION} use.
 *
 * ⚑ A key added to {@link DiagnosticEventMap} and not here fails this object to
 * compile, and a value drifting from its key is an error rather than a silent
 * alias.
 *
 * ⚠ So does a kind whose tuple can hold more than four arguments: five
 * elements, five optional ones, or a rest element. `EventEmitter.emit` passes
 * four after the name, and `EventBusNamespace.emitDiagnostic` reaches it through
 * a generic spread whose length the compiler does not check.
 */
export const DIAGNOSTIC = {
  PLUGIN_AFTER_START: "PLUGIN_AFTER_START",
  SET_DEPENDENCY_COUNT: "SET_DEPENDENCY_COUNT",
  SET_DEPENDENCIES_COUNT: "SET_DEPENDENCIES_COUNT",
  SET_DEPENDENCY_OVERWRITE: "SET_DEPENDENCY_OVERWRITE",
  SET_DEPENDENCIES_OVERWRITE: "SET_DEPENDENCIES_OVERWRITE",
  REMOVE_DEPENDENCY_MISSING: "REMOVE_DEPENDENCY_MISSING",
  USE_PLUGIN_COUNT: "USE_PLUGIN_COUNT",
  USE_PLUGIN_DUPLICATE_IN_BATCH: "USE_PLUGIN_DUPLICATE_IN_BATCH",
  USE_PLUGIN_HOOK_NOT_FUNCTION: "USE_PLUGIN_HOOK_NOT_FUNCTION",
  CAN_ACTIVATE_COUNT: "CAN_ACTIVATE_COUNT",
  CAN_DEACTIVATE_COUNT: "CAN_DEACTIVATE_COUNT",
  CAN_ACTIVATE_OVERWRITE: "CAN_ACTIVATE_OVERWRITE",
  CAN_DEACTIVATE_OVERWRITE: "CAN_DEACTIVATE_OVERWRITE",
  SYNC_GUARD_THENABLE: "SYNC_GUARD_THENABLE",
  SYNC_GUARD_NON_BOOLEAN: "SYNC_GUARD_NON_BOOLEAN",
  GUARD_NON_BOOLEAN: "GUARD_NON_BOOLEAN",
  LISTENER_COUNT: "LISTENER_COUNT",
  NAVIGATE_TO_DEFAULT: "NAVIGATE_TO_DEFAULT",
  BUILD_PATH: "BUILD_PATH",
  IS_ACTIVE_ROUTE: "IS_ACTIVE_ROUTE",
  DROPPED_QUERY_KEY: "DROPPED_QUERY_KEY",
  UNDECLARED_PARAM_KEY: "UNDECLARED_PARAM_KEY",
  CODEC_ROUND_TRIP: "CODEC_ROUND_TRIP",
  CODEC_DECLINED: "CODEC_DECLINED",
} as const satisfies {
  [K in keyof DiagnosticEventMap]: DiagnosticEventMap[K] extends readonly [
    unknown?,
    unknown?,
    unknown?,
    unknown?,
  ]
    ? K
    : never;
};

/**
 * The runtime half of the check channel (#2388) — the same pair-with-the-type
 * construction {@link SEAM} uses, for the same reason.
 *
 * ⚑ A position added to {@link CheckPositionMap} and not here fails this object
 * to compile; a key here the map does not declare fails too; and the mapped type
 * makes a value that drifts from its key an error rather than a silent alias.
 * The call sites below read a PROPERTY of this object rather than spelling a
 * literal, so the set that decides is the set that acts.
 */
export const POSITION = {
  "buildPath:params": "buildPath:params",
  "buildPathResolved:params": "buildPathResolved:params",
  "canNavigateTo:entry": "canNavigateTo:entry",
  "canNavigateTo:params": "canNavigateTo:params",
  "navigate:entry": "navigate:entry",
  "navigate:params": "navigate:params",
  "addRoute:batch": "addRoute:batch",
  "replaceRoutes:batch": "replaceRoutes:batch",
  "removeRoute:entry": "removeRoute:entry",
  "updateRoute:entry": "updateRoute:entry",
  "hasRoute:entry": "hasRoute:entry",
  "getRoute:entry": "getRoute:entry",
  "forwardState:entry": "forwardState:entry",
  "buildNavigationState:state": "buildNavigationState:state",
  "addActivateGuard:entry": "addActivateGuard:entry",
  "addDeactivateGuard:entry": "addDeactivateGuard:entry",
  "removeActivateGuard:entry": "removeActivateGuard:entry",
  "removeDeactivateGuard:entry": "removeDeactivateGuard:entry",
  "getDependency:entry": "getDependency:entry",
  "getDependency:value": "getDependency:value",
  "setDependency:entry": "setDependency:entry",
  "setDependency:count": "setDependency:count",
  "setDependencies:entry": "setDependencies:entry",
  "setDependencies:count": "setDependencies:count",
  "removeDependency:entry": "removeDependency:entry",
  "hasDependency:entry": "hasDependency:entry",
  "cloneRouter:entry": "cloneRouter:entry",
  "usePlugin:count": "usePlugin:count",
  "usePlugin:entry": "usePlugin:entry",
  "usePlugin:plugin": "usePlugin:plugin",
  "canActivate:count": "canActivate:count",
  "canDeactivate:count": "canDeactivate:count",
  "navigateToState:entry": "navigateToState:entry",
  "setRootPath:entry": "setRootPath:entry",
  "navigateToDefault:entry": "navigateToDefault:entry",
  "navigateToDefault:route": "navigateToDefault:route",
  "start:entry": "start:entry",
  "buildPath:entry": "buildPath:entry",
  "buildPathResolved:entry": "buildPathResolved:entry",
  "isActiveRoute:entry": "isActiveRoute:entry",
  "areStatesEqual:entry": "areStatesEqual:entry",
  "shouldUpdateNode:entry": "shouldUpdateNode:entry",
  "matchPath:entry": "matchPath:entry",
  "matchPath:decoded": "matchPath:decoded",
  "makeState:state": "makeState:state",
  "navigate:state": "navigate:state",
} as const satisfies { [K in keyof CheckPositionMap]: K };

/** Several doors reach `runChecks`, so its refusal names no door (#2487). */
const atRunChecks = raiser("router");

/**
 * Runs every check registered at a position, in registration order.
 *
 * ⚠ **No `try`/`catch` and no collecting.** A check exists to refuse, so its
 * throw is the answer and the first one wins — wrapping would turn a refusal
 * into a log, and collecting would hand the caller a second opinion about a
 * value already refused.
 *
 * ⚑ **Re-entrancy is expected rather than guarded against.** A plugin's own
 * registration pass reaches core doors — `@real-router/validation-plugin` walks
 * the route table through `getRoutesApi` while installing — so a check can be
 * asked while the plugin that registered it is still starting.
 *
 * ⚠ **A run asks the checks that stood when it began.** A registration or a
 * removal replaces the list rather than changing it, so one made during a run
 * counts from the next, and a check that removes itself hides no other. Copying
 * the list here instead would allocate on `buildPath`, which is the render path.
 *
 * ⚠ **A check that returns a thenable refuses its door (#2836).** A promise
 * settles after the door has answered, so it cannot refuse; `runChecks` throws
 * a `TypeError` in its place, from where the check's own throw would come, and
 * the promise is consumed without a report — the refusal already reported the
 * call.
 */
export function runChecks<P extends keyof CheckPositionMap>(
  checks: ReadonlyMap<string, readonly ((...args: any[]) => void)[]>,
  position: P,
  ...args: CheckPositionMap[P]
): void {
  const registered = checks.get(position);

  if (registered === undefined) {
    return;
  }

  for (const check of registered) {
    // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- the void-typed check's runtime value is read to refuse a thenable (#2836)
    const pending = adoptThenable(check(...args));

    if (pending !== undefined) {
      pending.catch(ignoreRejection);

      throw atRunChecks.type`Async checks are not supported: the check at "${position}" returned a thenable. A check refuses by throwing synchronously.`;
    }
  }
}

/**
 * Does any check stand at `position`? A door asks before it computes what the
 * position judges, so bare core computes nothing (#2388).
 *
 * ⚠ Not `checks.has(position)`: removing the last check leaves an empty list
 * under the key, and `has` keeps answering `true`.
 */
export function hasChecks(
  checks: ReadonlyMap<string, readonly unknown[]>,
  position: keyof CheckPositionMap,
): boolean {
  return (checks.get(position)?.length ?? 0) > 0;
}

/**
 * Variadic interceptor wrapper — wraps a function of any arity, returning the
 * same callable type `T`. Use {@link createTernaryInterceptable} instead when
 * the wrapped method takes exactly three args and the caller needs the precise
 * `(a, b, c) => r` signature preserved (the variadic form widens args to
 * `any[]`).
 */
export function createInterceptable<T extends (...args: any[]) => any>(
  name: string,
  original: T,
  interceptors: Map<
    string,
    ((next: (...args: any[]) => any, ...args: any[]) => any)[]
  >,
): T {
  return ((...args: any[]) => {
    const chain = interceptors.get(name);

    if (!chain || chain.length === 0) {
      return original(...args);
    }

    return executeInterceptorChain(chain, original, args);
  }) as T;
}

const atSyncSeam = raiser("router");

/**
 * What an interceptor of a synchronous seam answers, refused when it is a
 * thenable (#3111). The promise is consumed and its reason dropped, and the
 * refusal leaves the seam as the interceptor's own throw would. `answer` is the
 * message's word for it.
 */
function refuseAsyncInterceptor<R>(name: string, answer: string, result: R): R {
  const pending = adoptThenable(result);

  if (pending !== undefined) {
    pending.catch(ignoreRejection);

    throw atSyncSeam.type`Async ${name} interceptors are not supported: an interceptor returned a thenable. A ${name} interceptor returns its ${answer} synchronously.`;
  }

  return result;
}

/**
 * One-argument wrapper of a synchronous seam, `setRootPath` (#3165). An
 * interceptor's answer that is a thenable is refused at every hop and at the
 * exit, as {@link createTernaryInterceptable} refuses one.
 */
export function createUnaryInterceptable<A, R>(
  name: string,
  original: (arg: A) => R,
  interceptors: Map<
    string,
    ((next: (...args: any[]) => any, ...args: any[]) => any)[]
  >,
): (arg: A) => R {
  const accept = (result: R): R =>
    refuseAsyncInterceptor(name, "answer", result);

  return (arg: A) => {
    const chain = interceptors.get(name);

    if (!chain || chain.length === 0) {
      return original(arg);
    }

    return accept(executeInterceptorChain(chain, original, [arg], accept));
  };
}

/**
 * Three-argument interceptor wrapper — preserves the exact
 * `(a: A, b: B, c: C) => R` signature that the variadic
 * {@link createInterceptable} widens to `any[]`. Backs the search-aware
 * interceptable `forwardState(name, params, search)` (RFC-4 M2 / #1548). Every
 * first-party plugin registers the full three-argument form; a shorter-arity
 * interceptor from a third party remains type-valid (TS allows fewer params,
 * and `next(a, b)` leaves the third arg `undefined`).
 *
 * ⚑ `sanitiseNext` is applied to whatever `next` hands an interceptor, at every
 * hop (#1986). It exists because `forwardState` returns CONTAINERS a plugin is
 * documented to merge, so what one interceptor hands the next is a hand-out in
 * the #1957 sense. The seam that needs it owns the function — this module only
 * applies it.
 *
 * ⚠ It does NOT reach the chain's own return value. That one goes to the caller,
 * which is the seam's own business and already has an exit copy.
 *
 * An interceptor's answer that is a thenable is refused at every hop and at the
 * exit, before `sanitiseNext` or the exit copy reads it (#3111): the seam is
 * synchronous, so a promise there would be read as its result.
 *
 * ⚑ `prepareArgs` shapes what the FIRST interceptor is handed, and it runs only
 * on the non-empty branch below (#1849). That placement is the whole of its
 * affordability: with no interceptor registered the wrapper takes `original`
 * directly and pays nothing, so the cost falls on the configuration that
 * created the need. What the seam does with it is the seam's business, as with
 * `sanitiseNext`.
 *
 * ⚠ Both are REQUIRED. One seam is left and both of its wrappers supply both,
 * so an optional slot would be a branch nothing takes — the shape a coverage
 * threshold catches and a reader does not.
 */
export function createTernaryInterceptable<A, B, C, R>(
  name: string,
  original: (a: A, b: B, c: C) => R,
  interceptors: Map<
    string,
    ((next: (...args: any[]) => any, ...args: any[]) => any)[]
  >,
  sanitiseNext: (result: R) => R,
  prepareArgs: (a: A, b: B, c: C) => [A, B, C],
): (a: A, b: B, c: C) => R {
  const acceptNext = (result: R): R =>
    sanitiseNext(refuseAsyncInterceptor(name, "state", result));

  return (arg1: A, arg2: B, arg3: C) => {
    const chain = interceptors.get(name);

    if (!chain || chain.length === 0) {
      return original(arg1, arg2, arg3);
    }

    return refuseAsyncInterceptor(
      name,
      "state",
      executeInterceptorChain(
        chain,
        original,
        prepareArgs(arg1, arg2, arg3),
        acceptNext,
      ),
    );
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
