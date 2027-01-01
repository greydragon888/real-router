/**
 * API interfaces for modular router access.
 * These interfaces are implemented by standalone API functions in @real-router/core.
 */

import type {
  Params,
  ParamsSearch,
  SearchParams,
  State,
  SimpleState,
  Unsubscribe,
  UrlChannels,
} from "./base";
import type { EventMethodMap, EventName } from "./constants";
// Augment-target interfaces are declared lexically in the entry (#1540); the
// type-only cycle with the barrel is deliberate — see the note in ./index.
import type { NavigationOptions, StateContext } from "./index";
import type { LimitsConfig } from "./limits";
import type {
  AdoptedOrigins,
  DefaultDependencies,
  GuardFnFactory,
  Plugin,
  PluginFactory,
  Route,
  RouteConfigUpdate,
  RouterLogger,
  AnyOptions,
} from "./router";
import type { TreeChangedEvent } from "./tree-changed";

/**
 * Maps interceptable method names to their signatures.
 * Used by {@link PluginApi.addInterceptor} to provide type-safe interceptor registration.
 *
 * ⚠ **Position is the design question, not membership.** A seam BELOW the
 * route-default merge lets a plugin reach the printed URL and not
 * `state.search`, which is the divergence #1938 retired one for. Whatever is
 * added here has to sit above the merge, and `seam-coverage-authority-1938`
 * must be able to say which doors run it.
 *
 * To add one:
 * 1. Add its signature here — `SEAM` in `internals.ts` fails to compile until
 *    it carries the same key, in both directions
 * 2. Wrap it with `createInterceptable()` / `createTernaryInterceptable()` in
 *    the `registerInternals` block of the Router constructor
 *    (`packages/core/src/Router.ts`)
 */
export interface InterceptableMethodMap {
  start: (path?: string) => Promise<State>;
  forwardState: (
    routeName: string,
    routeParams: Params,
    routeSearch?: SearchParams,
  ) => SimpleState;
}

/**
 * The DIAGNOSTIC half of #2388 — what core reports rather than refuses.
 *
 * ⚑ **Internal keys, the shape `TREE_CHANGED` established.** They ride the same
 * `EventEmitter` — so this is the mechanism core already has, not a third one —
 * and are deliberately absent from the public `EventName` union, the `events.*`
 * registry and the `Plugin` interface. `PluginApi.subscribeDiagnostic` is the
 * only door.
 *
 * ⚠ **One key per diagnostic KIND, never one shared key.** `EventEmitter.emit`
 * coalesces a re-entrant emit of an in-flight event NAME and drops it silently
 * (#1033), and a listener here reaches the application's own
 * `LoggerConfig.callback`, from which another diagnostic is raisable. Under one
 * shared key that second diagnostic is lost.
 *
 * ⚠ **At most four arguments per kind.** `DIAGNOSTIC` in `internals.ts` fails to
 * compile on a longer tuple: the emitter passes four after the name, and the
 * generic spread that reaches it is not measured by the compiler.
 */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- must be `type`: `RouterEventMap` intersects it against a `Record<string, unknown[]>` constraint, which an interface does not satisfy
export type DiagnosticEventMap = {
  PLUGIN_AFTER_START: [methodName: string];

  /**
   * `setDependency` is adding a key: the count the record holds before the
   * write, and the limit. Raised once per new key, after the
   * `setDependency:count` checks pass.
   */
  SET_DEPENDENCY_COUNT: [currentCount: number, maxDependencies: number];

  /**
   * The same report from `setDependencies`, once per key the batch adds; the
   * count grows as the walk writes.
   */
  SET_DEPENDENCIES_COUNT: [currentCount: number, maxDependencies: number];

  /**
   * `setDependency` is replacing a held value with a different one, before
   * the write — `NaN` over `NaN` is no change.
   */
  SET_DEPENDENCY_OVERWRITE: [name: string];

  /**
   * The keys `setDependencies` replaced, in walk order. Raised once, after the
   * walk, and only when there is one.
   */
  SET_DEPENDENCIES_OVERWRITE: [keys: readonly string[]];

  /**
   * `removeDependency` named a key the record does not hold. The name is the key
   * core asked about, so a symbol arrives as the symbol.
   */
  REMOVE_DEPENDENCY_MISSING: [name: string | symbol];

  /**
   * `usePlugin` is about to start a call's factories: the plugins the router
   * holds plus every factory the call carries, a repeated one counted each time
   * it appears. Raised once per call, before the first factory runs.
   */
  USE_PLUGIN_COUNT: [count: number];

  /**
   * A factory the call has already carried once. It is registered once, and
   * the kind is raised for each repetition, before the first factory runs.
   */
  USE_PLUGIN_DUPLICATE_IN_BATCH: [];

  /**
   * The object a factory returned holds a value that is not a function under
   * the hook `methodName`, so core skips that hook.
   */
  USE_PLUGIN_HOOK_NOT_FUNCTION: [methodName: string];

  /**
   * A `canActivate` guard is taking a new slot: the number of routes that hold
   * one once it registers, a definition and an external guard on one route
   * counted once. Raised after the `canActivate:count` checks pass.
   */
  CAN_ACTIVATE_COUNT: [count: number];

  /** The same report for a `canDeactivate` guard. */
  CAN_DEACTIVATE_COUNT: [count: number];

  /**
   * A `canActivate` guard is registering for a route that holds one already,
   * of either origin. Raised before the registration.
   */
  CAN_ACTIVATE_OVERWRITE: [name: string];

  /** The same report for a `canDeactivate` guard. */
  CAN_DEACTIVATE_OVERWRITE: [name: string];

  /**
   * The synchronous ask met a thenable from the guard of route `name`, and
   * answered `false` without waiting for it. `methodName` is the door that
   * asked.
   */
  SYNC_GUARD_THENABLE: [name: string, methodName: string];

  /**
   * The synchronous ask met an answer that is neither a boolean nor a thenable
   * (#2823), and read it as a refusal. `methodName` is the door that asked.
   */
  SYNC_GUARD_NON_BOOLEAN: [name: string, answer: unknown, methodName: string];

  /**
   * A transition met an answer, or the value a thenable settled on, that is not
   * a boolean (#2823), and refused it. Several calls start a transition, so no
   * door is named.
   */
  GUARD_NON_BOOLEAN: [name: string, answer: unknown];

  /**
   * A listener is registering for `eventName`: the number of listeners the event
   * holds once it does. `methodName` is the door — `subscribe`,
   * `addEventListener`, or `usePlugin` for a plugin's hooks. Raised before the
   * registration.
   */
  LISTENER_COUNT: [count: number, eventName: string, methodName: string];

  /**
   * A `navigateToDefault` call passed its `navigateToDefault:entry` checks and
   * is about to resolve the configured defaults. Raised once per such call.
   */
  NAVIGATE_TO_DEFAULT: [];

  /**
   * A `buildPath` call passed its `buildPath:entry` checks: the route name and
   * the `params` bag as the caller passed them, before core copies the bag.
   * Raised once per such call; core judges nothing about the bag.
   */
  BUILD_PATH: [routeName: string, params: Params | undefined];

  /** The same report from `isActiveRoute`, after `isActiveRoute:entry`. */
  IS_ACTIVE_ROUTE: [routeName: string, params: Params | undefined];

  /**
   * The mode gate dropped `key` from the query channel of route `routeName`
   * (#1575): the active `queryParamsMode` does not print a key the route does
   * not declare, so it stays out of `state.search`. A `defaultSearch` entry for
   * such a key is dropped the same way. Raised by the gate, once per dropped
   * key, and only for a route that exists.
   */
  DROPPED_QUERY_KEY: [routeName: string, key: string];

  /**
   * The params a committing producer — `navigate`, `navigateToDefault` or
   * `buildNavigationState` — hands route `routeName` hold `key`, which is
   * neither a path slot the route's URL prints, the root's included, nor a
   * query param the route declares (#1579). Core keeps the key in
   * `state.params`, and the URL does not print it. Raised once per such key,
   * before the route's defaults are merged in, and only for a route that
   * exists.
   */
  UNDECLARED_PARAM_KEY: [routeName: string, key: string];

  /**
   * A committing producer — `navigate`, `navigateToDefault` or
   * `buildNavigationState` — built `state` on a route with a codec (#2905),
   * and printed its URL. `codec` carries the functions the router calls the
   * route's two codecs through, one of them `undefined` when the route
   * declares only the other — not the functions `RoutesApi.get` reports
   * (#2348); `pathSlots` are the path slot names the route's URL prints, the
   * root's included. Not raised for a route with neither.
   */
  CODEC_ROUND_TRIP: [
    state: State,
    codec: {
      readonly encode: ((channels: ParamsSearch) => ParamsSearch) | undefined;
      readonly decode: ((channels: UrlChannels) => ParamsSearch) | undefined;
    },
    pathSlots: readonly string[],
  ];

  /**
   * The `decodeParams` of route `routeName` answered `noMatch()` for `path`, so
   * the path goes to a catch-all or matches no route (#3017). Raised by every
   * match, `PluginApi.matchPath` included, once per route that answered, in the
   * order the match asked them.
   */
  CODEC_DECLINED: [routeName: string, path: string];
};

/**
 * Every position at which core asks whether anyone OBJECTS, and the values it
 * hands the question (#2388).
 *
 * ⚑ **A position is not a seam, and the difference is the right it hands out.**
 * An interceptor receives `next` and may call it with other arguments, or not at
 * all — it REPLACES behaviour. A check receives values and may only throw: it
 * cannot alter what core does next, only stop it. Measured across the six
 * shipped `addInterceptor` sites outside core, not one of them refuses, and not
 * one of the validator's refusals replaces; the two rights are disjoint in
 * practice, so they are disjoint in the API.
 *
 * ⚠ **A throw is not a refusal when it stands AFTER `next(…)`** and judges what
 * that call returned — the operation it rejects has already happened, while
 * refusing means throwing INSTEAD of the call. Every throw reachable from those
 * sites is of that shape, which a grep for `throw` does not show.
 *
 * ⚑ **What refuses a position: a consultation standing at it.** A name lands
 * here when shipped code asks the question there, never because a door looks
 * like it might want one — an eligible-looking position with no consultation is
 * how a vocabulary grows by default rather than by decision (core/CLAUDE.md
 * › _Before adding an aggregating entity_).
 *
 * ⚠ The map's VALUE is the argument tuple, so a check registered at a position
 * is typed by what that position judges rather than by the door's signature.
 */
export interface CheckPositionMap {
  /**
   * The bag core adopted from the caller's, and prints the path from (#2134).
   *
   * ⚑ The case an interceptor cannot express: at the call boundary this object
   * does not exist yet, so a seam could only judge the caller's bag — and a key
   * that answers differently per read is admitted on the one that SHIPS.
   *
   * ⚠ `undefined` when the caller passed no bag: `adoptChannel` is identity on
   * the type, so "no params" survives the copy rather than becoming an empty
   * object. A check here judges absence as well as content.
   */
  "buildPath:params": [ownParams: Params | undefined];

  /**
   * The same judgement for the printer a caller reaches having ALREADY resolved
   * the forward chain (`PluginApi.buildPathResolved`).
   *
   * ⚠ A separate position rather than a shared one, because the value a check
   * refuses names its own door in the message. The two printers are reached
   * independently — the href door runs the chain itself and comes here — so a
   * refusal naming the wrong one sends the reader to a call that did not happen.
   */
  "buildPathResolved:params": [ownParams: Params | undefined];

  /**
   * `canNavigateTo`'s arguments, as the caller spelled them.
   *
   * ⚠ This door is documented TOTAL in bare core (INVARIANTS `canNavigateTo`
   * #5), and a check here can throw. That divergence is the analyser's to own,
   * not this position's, and `predicate-totality-2245.test.ts` pins both arms.
   */
  "canNavigateTo:entry": [
    name: string,
    params: Params | undefined,
    search: SearchParams | undefined,
  ];

  /** The copy the predicate answers about, for the reason above `buildPath:params`. */
  "canNavigateTo:params": [ownParams: Params | undefined];

  /**
   * `navigate`'s arguments AFTER the two call shapes are unpacked, so a check
   * sees one spelling whether the caller passed a name or a target object.
   *
   * ⚠ `options` is never absent here: core substitutes its own `EMPTY_OPTS`
   * singleton when the caller passes none, so a check judges that object rather
   * than `undefined`.
   */
  "navigate:entry": [
    routeName: string,
    routeParams: Params | undefined,
    search: SearchParams | undefined,
    options: NavigationOptions,
  ];

  /**
   * The copy the whole navigation runs on (#2134).
   *
   * ⚠ Reached only when `adoptChannel` did not throw — a caller's accessor that
   * throws becomes a REJECTION one line above, because everything this door
   * answers with is a promise.
   */
  "navigate:params": [ownParams: Params | undefined];

  /**
   * The route batch `guardRouteStructure` snapshotted, plus the parent the
   * caller named.
   *
   * ⚑ `:batch` rather than `:entry`, because the array a check receives is
   * core's OWN — judged and snapshotted in one walk so guards, checks and
   * registration all decide from one object (#1899 / #1911 / #2139). The
   * caller's array is not what registers.
   */
  /* eslint-disable @typescript-eslint/no-explicit-any -- mirrors `guardRouteStructure`'s variance: the batch is `Route<Dependencies>[]` at every call site and this map is not generic */
  "addRoute:batch": [
    batch: readonly Route<any>[],
    parentName: string | undefined,
  ];

  /** The same snapshot for `replace`, which names no parent. */
  "replaceRoutes:batch": [batch: readonly Route<any>[]];

  /** `remove`'s argument, as the caller spelled it. */
  "removeRoute:entry": [name: string];

  /** `update`'s two arguments, as the caller spelled them. */
  "updateRoute:entry": [name: string, updates: RouteConfigUpdate<any>];
  /* eslint-enable @typescript-eslint/no-explicit-any */

  /** `has`'s argument. A read door, so a check here only refuses the NAME. */
  "hasRoute:entry": [name: string];

  /** `get`'s argument, for the reason above. */
  "getRoute:entry": [name: string];

  /**
   * `forwardState`'s arguments, as the caller spelled them.
   *
   * ⚠ This door is ALSO an interceptable seam, and the two rights do not
   * overlap: an interceptor here may rewrite the intent, a check may only
   * refuse it.
   */
  "forwardState:entry": [
    routeName: string,
    routeParams: Params,
    routeSearch: SearchParams | undefined,
  ];

  /**
   * The arguments the state builder will receive — `:state` rather than
   * `:entry` because `params` is already core's ADOPTED copy (#2134) while the
   * name and search are the caller's.
   */
  "buildNavigationState:state": [
    name: string,
    ownParams: Params,
    search: SearchParams,
  ];

  /** `addActivateGuard`'s two arguments. */
  "addActivateGuard:entry": [name: string, handler: unknown];

  /** `addDeactivateGuard`'s two arguments. */
  "addDeactivateGuard:entry": [name: string, handler: unknown];

  /** `removeActivateGuard`'s argument. */
  "removeActivateGuard:entry": [name: string];

  /** `removeDeactivateGuard`'s argument. */
  "removeDeactivateGuard:entry": [name: string];

  /** `getDependency`'s argument, as the caller spelled it. */
  "getDependency:entry": [name: PropertyKey];

  /**
   * The value `getDependency` read for the name, judged before it is returned —
   * the value, not the record it came from (#2382).
   */
  "getDependency:value": [name: PropertyKey, value: unknown];

  /** `setDependency`'s two arguments, as the caller spelled them. */
  "setDependency:entry": [name: string, value: unknown];

  /**
   * The key count `setDependency` judges before it adds a key — `Object.keys`
   * of the record — and the resolved limit.
   *
   * ⚠ Reached for a NEW key only: an overwrite leaves the count unchanged.
   */
  "setDependency:count": [currentCount: number, maxDependencies: number];

  /** `setDependencies`' bag, as the caller passed it, before core walks it. */
  "setDependencies:entry": [deps: DefaultDependencies];

  /**
   * The same count for `setDependencies`, once per key the batch adds; it grows
   * as the walk writes.
   */
  "setDependencies:count": [currentCount: number, maxDependencies: number];

  /** `removeDependency`'s argument. */
  "removeDependency:entry": [name: PropertyKey];

  /** `hasDependency`'s argument. */
  "hasDependency:entry": [name: PropertyKey];

  /**
   * `cloneRouter`'s `dependencies` argument, as the caller passed it.
   * `opts.dependencyOverrides` reaches no check position: core's door alone
   * judges its shape.
   */
  "cloneRouter:entry": [dependencies: DefaultDependencies | undefined];

  /**
   * The count `usePlugin` judges before the call's first factory runs: the
   * plugins the router holds, the distinct factories the call carries — one the
   * call repeats takes one slot — and the resolved limit. Asked once per call,
   * so a batch is judged whole (#2413).
   */
  "usePlugin:count": [
    currentCount: number,
    newCount: number,
    maxPlugins: number,
  ];

  /**
   * Each factory the call carries, in the caller's order, and the factories the
   * router held when the call began. Asked after `usePlugin:count`, before the
   * first factory runs.
   */
  /* eslint-disable @typescript-eslint/no-explicit-any -- a factory is `PluginFactory<Dependencies>` at the call site and this map is not generic */
  "usePlugin:entry": [
    factory: PluginFactory<any>,
    registered: readonly PluginFactory<any>[],
  ];
  /* eslint-enable @typescript-eslint/no-explicit-any */

  /**
   * The object a factory returned, after core's own shape check and before core
   * freezes it and wires its hooks.
   */
  "usePlugin:plugin": [plugin: Plugin];

  /**
   * The number of routes holding a `canActivate` guard, judged before a guard
   * takes a new slot — a definition and an external guard on one route counted
   * once. An overwrite takes no slot and is not judged.
   *
   * ⚑ `add`, `update` and `replace` ask it before writing anything, with the
   * highest count their per-slot asks will receive, and then once per new slot
   * as each guard registers.
   */
  "canActivate:count": [currentCount: number];

  /** The same count for `canDeactivate` guards. */
  "canDeactivate:count": [currentCount: number];

  /**
   * `navigateToState`'s two arguments, as the caller passed them.
   *
   * ⚠ `options` is `undefined` when the caller passed none: this door does not
   * substitute core's empty options before the position.
   */
  "navigateToState:entry": [
    state: State,
    options: NavigationOptions | undefined,
  ];

  /** `setRootPath`'s argument. */
  "setRootPath:entry": [rootPath: string];

  /**
   * `navigateToDefault`'s argument, as the caller passed it — `undefined` when
   * there is none.
   */
  "navigateToDefault:entry": [options: NavigationOptions | undefined];

  /**
   * The route name a `defaultRoute` CALLBACK returned, once core has resolved
   * all three defaults and before it judges the name itself. A `defaultRoute`
   * given as a string is not asked here.
   */
  "navigateToDefault:route": [routeName: string];

  /**
   * `start`'s path, before the `start` interceptor chain runs — `undefined`
   * when the caller passed none, for an interceptor to supply.
   */
  "start:entry": [path: string | undefined];

  /**
   * `buildPath`'s three arguments, as the caller passed them. The bag is the
   * caller's, not core's copy: a check here judges its SHAPE, which the copy
   * would launder.
   */
  "buildPath:entry": [
    route: string,
    params: Params | undefined,
    search: SearchParams | undefined,
  ];

  /**
   * The two bags of `PluginApi.buildPathResolved`, as the caller passed them.
   * Asked after core copies the path bag, and handed the caller's.
   */
  "buildPathResolved:entry": [
    params: Params | undefined,
    search: SearchParams | undefined,
  ];

  /**
   * `isActiveRoute`'s five arguments, as the caller passed them.
   *
   * ⚠ This door is documented TOTAL in bare core (INVARIANTS `isActiveRoute`
   * #9), and a check here can throw — the divergence `canNavigateTo:entry`
   * describes, pinned by the same `predicate-totality-2245.test.ts`.
   */
  "isActiveRoute:entry": [
    name: string,
    params: Params | undefined,
    search: SearchParams | undefined,
    strictEquality: boolean | undefined,
    ignoreQueryParams: boolean | undefined,
  ];

  /**
   * `areStatesEqual`'s three arguments — `ignoreQueryParams` with its default
   * applied, so an omitted flag arrives as `true`.
   */
  "areStatesEqual:entry": [
    state1: State | undefined,
    state2: State | undefined,
    ignoreQueryParams: boolean,
  ];

  /**
   * `shouldUpdateNode`'s argument, asked when the predicate is built — not on
   * the calls of the predicate it returns.
   */
  "shouldUpdateNode:entry": [nodeName: string];

  /** `matchPath`'s path, as the caller passed it. */
  "matchPath:entry": [path: string];

  /**
   * The `params` a route's `decodeParams` returned, `undefined` when it
   * returned none — application code's output, which core builds the state
   * from (#1582). Asked only for a route with a decoder.
   */
  "matchPath:decoded": [routeName: string, decodedParams: Params | undefined];

  /**
   * The arguments `makeState`'s state builder receives — `:state` for the
   * reason `buildNavigationState:state` gives: `params` is core's ADOPTED copy
   * (#2134), while the name, search and path are the caller's.
   */
  "makeState:state": [
    name: string,
    ownParams: Params | undefined,
    search: SearchParams | undefined,
    path: string | undefined,
  ];

  /**
   * The name and path bag the navigation pipeline builds its target state from,
   * below the `navigate` facade: core's copy of the caller's bag, or the
   * defaults `navigateToDefault` resolved. A check here refuses as a rejection.
   */
  "navigate:state": [routeName: string, routeParams: Params];
}

/**
 * A check: it refuses by THROWING, and a value it returns is no answer.
 *
 * ⚠ `void` rather than `boolean` is deliberate — a boolean would make silence
 * ambiguous (did it pass, or did the check forget to return?) and would tempt a
 * caller to treat the channel as a predicate. Refusal has exactly one spelling.
 *
 * ⚠ A check that returns a thenable — an `async` check, for one — refuses its
 * door with a `TypeError` (#2836): its promise settles after the door has
 * answered, too late to refuse.
 */
export type CheckFn<P extends keyof CheckPositionMap> = (
  ...args: CheckPositionMap[P]
) => void;

/**
 * Type-safe interceptor callback.
 * Receives `next` (the next function in the chain) followed by the method's original parameters.
 */
export type InterceptorFn<M extends keyof InterceptableMethodMap> = (
  next: InterceptableMethodMap[M],
  ...args: Parameters<InterceptableMethodMap[M]>
) => ReturnType<InterceptableMethodMap[M]>;

/**
 * Writer object returned by {@link PluginApi.claimContextNamespace}. Holds
 * exclusive ownership of a single `state.context.<namespace>` key for the
 * lifetime of the owning plugin.
 *
 * @description
 * A plugin obtains a claim by calling `api.claimContextNamespace("ns")` at
 * registration, then publishes per-navigation data via {@link write} from a
 * lifecycle hook (typically `onTransitionSuccess`) or from an interceptor.
 * The plugin must call {@link release} in its `teardown()` so another plugin
 * can reclaim the same namespace.
 *
 * The core runtime enforces one invariant, from both sides. A namespace can be
 * held by at most one claim at a time — double-claiming throws
 * `CONTEXT_NAMESPACE_ALREADY_CLAIMED` — and a claim acts only while it is the
 * holder, so {@link write} and {@link release} are both no-ops once the claim
 * has been released.
 *
 * @example
 * ```typescript
 * const navigationPlugin: PluginFactory = (router) => {
 *   const api = getPluginApi(router);
 *   const claim = api.claimContextNamespace("navigation");
 *
 *   return {
 *     onTransitionSuccess(toState, fromState) {
 *       claim.write(toState, { direction: detectDirection(fromState, toState) });
 *     },
 *     teardown() {
 *       claim.release();
 *     },
 *   };
 * };
 * ```
 *
 * @see {@link PluginApi.claimContextNamespace}
 * @see {@link State.context}
 */
export interface ContextNamespaceClaim<T = unknown> {
  write: (state: State, value: T) => void;
  release: () => void;
}

/**
 * An address read once, by {@link PluginApi.readPath}, and the navigation it
 * leads to.
 *
 * | the address              | `state`            | `refused`  | `navigate()`               |
 * | ------------------------ | ------------------ | ---------- | -------------------------- |
 * | is a route's             | the matched state  | -          | commits `state`            |
 * | could not be read        | -                  | the error  | rejects with `refused`     |
 * | is no route's: tolerated | the not-found page | -          | commits the not-found page |
 * | is no route's: strict    | -                  | -          | rejects `ROUTE_NOT_FOUND`  |
 *
 * `allowNotFound` tells the last two apart. An address whose route's
 * `decodeParams` throws `noMatch()` is no route's, unless a catch-all route
 * takes it.
 */
export interface PathReading {
  /** ⚠ The not-found page is a state too: compare `name` with `UNKNOWN_ROUTE`. */
  readonly state: State | undefined;
  /**
   * What reading the address threw — the route's `decodeParams` or
   * `encodeParams`, its `forwardTo` or a `forwardState` interceptor, among
   * others: an `Error` as it is, any other value as the `cause` of one. On a
   * started router {@link navigate} rejects with this object, and
   * `onTransitionError` gets it, unless it is a cancellation. Reading alone
   * reports nothing.
   */
  readonly refused: Error | undefined;
  /**
   * Navigates to the address as it was read: no callback of the reading runs
   * again.
   *
   * The promise and what the call throws synchronously are those of
   * {@link PluginApi.navigateToState}, and a refusal is reported as a failure
   * of `router.navigate()` is: once to `onTransitionError`, and one line to the
   * logger when it is no expected outcome.
   *
   * ⚠ Without `options` the not-found page is committed as
   * `router.navigateToNotFound()` commits it: no transition starts, and the
   * current route's `canDeactivate` is asked. A not-found page the router shows
   * at this address already stays, and the call resolves with it. With
   * `options` the page is a transition's target like any other `state`.
   */
  navigate: (options?: NavigationOptions) => Promise<State>;
}

/**
 * Plugin API — for plugins and infrastructure packages.
 * Hides plugin-internal methods from public autocomplete.
 */
export interface PluginApi {
  makeState: <P extends Params = Params, S extends SearchParams = SearchParams>(
    name: string,
    params?: P,
    search?: S,
    path?: string,
  ) => State<P, S>;

  forwardState: <
    P extends Params = Params,
    S extends SearchParams = SearchParams,
  >(
    routeName: string,
    routeParams: P,
    routeSearch?: S,
  ) => SimpleState<P, S>;

  /**
   * The state a path shows. What a route's callback throws leaves the call, a
   * `noMatch()` from `decodeParams` aside, so it suits a caller that hands the
   * throw on. One that navigates to the address, or answers without a throw,
   * reads it with {@link readPath}.
   */
  matchPath: <P extends Params = Params>(path: string) => State<P> | undefined;

  /**
   * Reads an address as `router.start()` reads its own, and moves nothing. What
   * a route's callback throws comes back in the answer's `refused`, so a caller
   * that only looks — a preload, a list of history entries — needs no `catch`.
   * One about to navigate there — a `popstate` location, the destination of a
   * `navigate` event — acts on the answer through its `navigate`.
   *
   * ```ts
   * const reading = api.readPath(browser.getLocation());
   *
   * await reading.navigate({ replace: true });
   * ```
   */
  readPath: (path: string) => PathReading;

  /**
   * Where each adopted default bag came from, weakly (#2148).
   *
   * ⚠ An ALIAS of the internals member rather than a call: nothing stubs it,
   * and a stub is the condition `plugin-api-stub-seam-authority-1805` attaches
   * to the call form.
   */
  getAdoptedOrigins: () => AdoptedOrigins;

  /**
   * Navigate to a fully-built `State`, skipping the redundant
   * `forwardState`/`buildPath` round-trip in `buildNavigateState`.
   *
   * Plugin-only entry point for a state the plugin holds: a history entry it
   * recorded, a stack of its own. An address goes through {@link readPath},
   * whose `navigate` commits the matched state this way.
   *
   * Semantics vs `router.navigate(name, params, search, opts)`:
   * - `forwardState` is NOT re-applied (matchPath already ran it).
   * - The URL is NOT re-printed; `state.path` is used verbatim, preserving
   *   `trailingSlash:"preserve"` source-URL output. ⚑ It may therefore belong
   *   to a route OTHER than `state.name`: the pair is authoritative as handed,
   *   and neither half is derived from the other. INVARIANTS "forwardState /
   *   Route Forwarding" row 9 owns the shapes core commits that way.
   * - `forwardState` interceptors do NOT run on this path; the URL the user
   *   navigated to is the source of truth.
   * - Pipeline: SAME_STATES check, FSM transition, guards, `subscribeLeave`,
   *   `completeTransition`, plugin lifecycle hooks — all unchanged.
   * - The STATE you pass is not the state that gets committed (#1792). Both
   *   channels are copied into the router's own FROZEN bags, so
   *   `getState().params !== yourBag`, writing into it throws, and
   *   `undefined`-valued and symbol-keyed entries are dropped. `context` is
   *   copied too but stays MUTABLE — it is the documented carve-out plugins
   *   write to, so nothing is dropped from it and writing into it does not
   *   throw; what changes is that it is the router's object, not yours. A later
   *   mutation of anything you handed in no longer reaches committed state.
   *   `state.path` is the exception above — used verbatim.
   *
   * Programmatic / userland navigation should keep using
   * `router.navigate(name, params, search, opts)` so interceptors apply.
   */
  navigateToState: (
    state: State,
    options?: NavigationOptions,
  ) => Promise<State>;

  /**
   * Sets the root path prefix. Returns whether it APPLIED — `false` when it was
   * refused because a navigation is in flight and the root's PATH half would
   * move (#1755). A `teardown()` cannot wait for the navigation to settle, so it
   * needs the answer; every other caller may ignore it.
   *
   * Throws, and changes nothing, when the routes cannot stand under the new
   * root. No two of them may share a URL there, a `~` path has to repeat every
   * `:param` the root binds, and a name the root declares with `?` may not arrive
   * in the path channel of a route whose path does not bind it, from its
   * `defaultParams` or through a static `forwardTo`.
   */
  setRootPath: (rootPath: string) => boolean;
  getRootPath: () => string;

  /**
   * A three-method VIEW of the router's logger, frozen and built once.
   *
   * ⚠ Not the logger instance. The class behind this interface also carries
   * `configure`, which would let any holder re-aim or silence this router's
   * logging for every consumer at once — and the instance is not frozen, so a
   * write to `warn` would land for all of them (#1805).
   */
  logger: RouterLogger;

  /**
   * The route's DECLARED query names minus its path slots — the registry that
   * decides which CHANNEL owns a key (#1556), with the `/items/:id?id` carve-out
   * falling out of the subtraction. Answers `[]` for a route the tree does not
   * hold; a name is not a claim that the route exists.
   *
   * ⚠ **The array is handed out BY REFERENCE and does not track the tree
   * (#2255).** Cache the handle and a later `replace()` leaves you holding a
   * frozen array that describes the old declaration — it does not throw, empty
   * or warn. Call the door again after a tree change, or do not hold it.
   *
   * ⚑ An unknown name costs nothing to ask: that arm answers the shared frozen
   * empty WITHOUT a cache write (#2347), so a caller-controlled name cannot
   * grow the registry.
   */
  getDeclaredQueryNames: (name: string) => readonly string[];

  /**
   * The route's PATH slot names, ancestors included. Answers `[]` for a route
   * the tree does not hold; a name is not a claim that the route exists.
   *
   * ⚠ **Not the full set `buildPath` requires.** A root path carrying slots —
   * `setRootPath("/app/:tenant")` — prefixes every URL, so `buildPath` demands
   * `tenant` while this answers the route's own chain alone. Measured: a route
   * declaring `:id` under that root answers `["id"]` and builds only when
   * `tenant` is supplied too.
   *
   * ⚠ Handed out BY REFERENCE and frozen where it lives, with the same caveat as
   * {@link getDeclaredQueryNames}: a held array describes the tree as it was
   * when read, and a rebuild mints a new one (#2255).
   */
  getUrlParams: (name: string) => readonly string[];

  /**
   * The ONE-HOP forward map — each source route's STRING `forwardTo` target; a
   * callback `forwardTo` is not in it — as a fresh frozen copy per call.
   *
   * ⚠ **One hop, not resolved.** A consumer that checks a PENDING forward for
   * cycles overlays it onto this map and resolves the chain itself. A resolved
   * map collapses each chain to its last hop, so a cycle closing through a
   * source that ALREADY forwards is not constructible there, and the check
   * would miss it silently. `resolveForwardChain` takes exactly this shape.
   *
   * ⚑ A copy, so writing to it reaches nothing — and frozen, so the write does
   * not land either; strict-mode code (every ES module) gets a `TypeError`.
   */
  getForwardMap: () => Readonly<Record<string, string>>;

  /**
   * The resolved limits: the caller's `limits` over core's defaults, each
   * coerced to a number once at construction. The frozen object core's own
   * dependency-count check reads, handed out by reference.
   */
  getResolvedLimits: () => Readonly<LimitsConfig>;

  /**
   * The dependency names the router holds, as `Object.keys` lists them —
   * `"__proto__"` included, a symbol key not. A fresh frozen array per call.
   *
   * ⚠ Not `Object.keys(getDependenciesApi(router).getAll())`: that container
   * withholds `"__proto__"`, so a count taken from it comes out one short.
   */
  getDependencyKeys: () => readonly string[];

  /**
   * Route names carrying a guard added through `addActivateGuard` /
   * `addDeactivateGuard` — deactivate first, each name once, including names
   * the route tree does not hold. A fresh frozen array per call.
   *
   * ⚠ A guard declared on a route definition does not put its name here.
   */
  getExternalGuardNames: () => readonly string[];

  addEventListener: <E extends EventName>(
    eventName: E,
    cb: Plugin[EventMethodMap[E]],
  ) => Unsubscribe;

  /**
   * Builds the State `navigate` would commit, without committing it: resolves
   * `forwardTo`, checks existence (`undefined` = unknown route) and merges the
   * route defaults.
   *
   * `search` is the query channel (#1571), the slot `navigate` / `buildPath` /
   * `canNavigateTo` / `isActiveRoute` / `makeState` take too. A key the route
   * declares as a query param, handed in `params`, throws a `TypeError` here,
   * as it does at `navigate` and `makeState`.
   */
  buildNavigationState: (
    name: string,
    params?: Params,
    search?: SearchParams,
  ) => State | undefined;

  /**
   * Prints a path for an intent you have ALREADY resolved, without running the
   * `forwardState` chain again (#2260).
   *
   * Use it when you have just called `forwardState` yourself and want the URL
   * for what it returned — building an `href` is the case this exists for.
   * `router.buildPath` runs the chain one door lower (#2087), which is right
   * for a caller holding a RAW intent and a second pass for one holding a
   * resolved one; a plugin's interceptor should see one pass per operation.
   *
   * Identical to `router.buildPath` in every other respect: the route's
   * `defaultParams` / `defaultSearch` are merged, `forwardTo` is NOT resolved
   * (that is what you already did), and an unprintable intent throws the same
   * error from the same place.
   */
  buildPathResolved: (
    name: string,
    params?: Params,
    search?: SearchParams,
  ) => string;

  getOptions: () => AnyOptions;

  getTree: () => unknown;

  addInterceptor: <M extends keyof InterceptableMethodMap>(
    method: M,
    fn: InterceptorFn<M>,
  ) => Unsubscribe;

  /**
   * Subscribes to one internal DIAGNOSTIC kind (#2388) — what core REPORTS
   * rather than refuses.
   *
   * ⚑ The twin of {@link addCheck}, and the split is the same one: a check may
   * refuse and a diagnostic may not. These ride the router's own emitter, on
   * keys deliberately absent from the public `EventName` union — the shape
   * `TREE_CHANGED` established.
   *
   * ⚠ A handler here reaches application code if it logs, so core isolates the
   * call: a handler that throws, or returns a promise that rejects, cannot break
   * the operation that reported, and the failure is logged (#2836).
   */
  subscribeDiagnostic: <K extends keyof DiagnosticEventMap>(
    key: K,
    handler: (...args: DiagnosticEventMap[K]) => unknown,
  ) => Unsubscribe;

  /**
   * Registers a REFUSAL at a named position (#2388).
   *
   * The check runs where core chose, receives what that position judges, and may
   * throw. It cannot replace an argument, skip the call, or change an answer —
   * for those there is {@link addInterceptor}, and the two seams it carries are
   * the ones with shipped consumers that genuinely replace.
   *
   * ⚠ Checks at one position run in registration order, and the FIRST throw
   * wins: core does not collect refusals, because the caller gets one error and
   * a second check's opinion about a value already refused is not actionable.
   */
  addCheck: <P extends keyof CheckPositionMap>(
    position: P,
    check: CheckFn<P>,
  ) => Unsubscribe;

  extendRouter: (extensions: Record<string, unknown>) => Unsubscribe;

  claimContextNamespace: {
    // eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents -- StateContext is an empty interface extended via module augmentation, so `keyof StateContext & string` is `never` at baseline and resolves to the augmented keys when plugins extend it
    <K extends keyof StateContext & string>(
      namespace: K,
    ): ContextNamespaceClaim<StateContext[K]>;
    (namespace: string): ContextNamespaceClaim;
  };

  /**
   * The route's custom-field record — the keys `Route` does not declare.
   *
   * ⚠ **The record is frozen** (#2172): a write to it throws in strict mode and
   * does nothing in sloppy mode. Its VALUES are the caller's objects, not
   * copies, so what they point at is shared with every other plugin and with
   * every `cloneRouter` clone, which hands out the same record. Keep a compiled
   * artefact in a `Map` of your own, as the shipped plugins do, rather than on
   * a value read here.
   *
   * ⚠ `update()` replaces the record, so a held reference goes stale: it keeps
   * the values it had. The replacement is one level deep: a nested value stays
   * shared.
   */
  getRouteConfig: (name: string) => Record<string, unknown> | undefined;
}

/**
 * Routes API — for dynamic route mutation.
 */
export interface RoutesApi<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> {
  add: (
    routes: Route<Dependencies>[] | Route<Dependencies>,
    options?: { parent?: string },
  ) => void;

  /**
   * Removes a route with its children, and the forwards to them. Throws, and
   * changes nothing, when that would end the `forwardTo` chain of another route
   * at one it cannot fill, or leave two other routes at one URL.
   */
  remove: (name: string) => void;

  /**
   * Patch an existing route's configuration in place (no tree rebuild).
   *
   * Applies the structural/guard fields and any plugin-defined custom fields
   * (lifecycle hooks, `preload`, `searchSchema`, …) from the patch. Fields are
   * shallow-merged by key; `null` removes a field, `undefined` is a no-op.
   * `name`/`path`/`children` are immutable — use `remove` + `add` to
   * restructure. See {@link RouteConfigUpdate} for the full semantics and the
   * plugin augmentation pattern.
   */
  update: (name: string, updates: RouteConfigUpdate<Dependencies>) => void;

  clear: () => void;

  replace: (routes: Route<Dependencies>[] | Route<Dependencies>) => void;

  has: (name: string) => boolean;

  /**
   * The route as registered, or `undefined`.
   *
   * ⚠ **A fresh shell over core's own snapshot.** The shell is rebuilt on every
   * call, so `route.path = …` is inert and `get(n) !== get(n)`. One level down
   * is core's snapshot taken at registration — not the object the caller passed
   * — and it is FROZEN, so a write throws rather than reaching the router
   * (#2172).
   *
   * ```ts
   * const route = routes.get("user");
   * route.defaultParams.locale = "de"; // TypeError; routing is unchanged
   * ```
   *
   * ⚑ The guard FACTORIES, a `forwardTo` callback and the codecs are the
   * exception and stay the caller's own functions — a function is not
   * snapshotted, so whatever it closes over is still the caller's. The router
   * calls a codec through a wrapper of its own, and `get()` reports the
   * function registered behind it (#2348).
   *
   * To change a default, go through `update()`: it replaces the SLOT, which is
   * also what de-aliases it from a `cloneRouter` clone (#1958).
   *
   * ⚠ Custom fields are not here at all — `get(n).myField` is `undefined` while
   * {@link PluginApi.getRouteConfig} returns it. The two doors are complementary
   * views of one route, not a subset and a superset.
   */
  get: (name: string) => Route<Dependencies> | undefined;

  /**
   * Subscribe to structural route-tree mutations (`add` / `remove` / `update`
   * with structural fields / `replace` / `clear`, and a root-path move through
   * `getPluginApi(router).setRootPath`). Fire-and-forget: the handler
   * cannot cancel the mutation, runs after the atomic commit, and sees the
   * post-mutation tree via `get()` / `has()`. A handler that throws, or returns
   * a promise that rejects, is logged and does not fail the mutation (#2836).
   *
   * Duplicate-registration semantics are **lenient** (mirrors
   * `router.subscribe`): each call registers an independent listener and
   * returns its own unsubscribe.
   *
   * @returns Unsubscribe function for this specific registration.
   */
  subscribeChanges: (
    handler: (event: TreeChangedEvent<Dependencies>) => unknown,
  ) => Unsubscribe;
}

/**
 * Dependencies API — CRUD for dependency injection.
 */
export interface DependenciesApi<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> {
  get: <K extends keyof Dependencies>(key: K) => Dependencies[K];
  getAll: () => Partial<Dependencies>;
  set: <K extends keyof Dependencies & string>(
    name: K,
    value: Dependencies[K],
  ) => void;
  setAll: (deps: Dependencies) => void;
  remove: (name: keyof Dependencies) => void;
  reset: () => void;
  has: (name: keyof Dependencies) => boolean;
}

/**
 * Lifecycle API — guard registration (addActivateGuard, addDeactivateGuard, etc.)
 */
export interface LifecycleApi<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> {
  addActivateGuard: (
    name: string,
    canActivateHandler: GuardFnFactory<Dependencies> | boolean,
  ) => void;
  addDeactivateGuard: (
    name: string,
    canDeactivateHandler: GuardFnFactory<Dependencies> | boolean,
  ) => void;
  removeActivateGuard: (name: string) => void;
  removeDeactivateGuard: (name: string) => void;
}
