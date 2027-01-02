/**
 * Router types and interfaces.
 *
 * Factory types (PluginFactory, GuardFnFactory) and
 * route config types (Route, RouteConfigUpdate) use self-referencing Router<D>
 * within this single file to resolve circular dependencies.
 */

import type {
  State,
  Params,
  NavigationTarget,
  ParamsSearch,
  SearchParams,
  RouterError,
  Unsubscribe,
  UrlChannels,
} from "./base";
// Augment-target interfaces are declared lexically in the entry (#1540); the
// type-only cycle with the barrel is deliberate — see the note in ./index.
import type { NavigationOptions } from "./index";
import type { LimitsConfig } from "./limits";
import type { QueryParamsMode, QueryParamsOptions } from "./route-node-types";

// Logger types — CANONICAL home: the single source of the logger contract,
// shared by core's `RouterLogger` (`src/utils/logger`), its config validation,
// and any plugin/consumer that reaches the router's logger.
export type LogLevel = "log" | "warn" | "error";

export type LogLevelConfig = "all" | "warn-error" | "error-only" | "none";

export type LogCallback = (
  level: LogLevel,
  context: string,
  message: string,
  ...args: unknown[]
) => unknown;

export interface LoggerConfig {
  level: LogLevelConfig;
  callback?: LogCallback | undefined;
  callbackIgnoresLevel?: boolean;
}

/**
 * Per-router logging surface — the contract core writes through and plugins
 * consume.
 *
 * Core stores a concrete instance on `RouterInternals.logger` (built from
 * `options.logger` in the `Router` constructor); a plugin reaches it through
 * `PluginApi.logger`, a frozen view that delegates every call to it. The
 * concrete `RouterLogger` class lives in core's `utils/logger` — this
 * interface is the shared contract, so nothing outside core needs to import the
 * class.
 */
export interface RouterLogger {
  log: (context: string, message: string, ...args: unknown[]) => void;
  warn: (context: string, message: string, ...args: unknown[]) => void;
  error: (context: string, message: string, ...args: unknown[]) => void;
}

/**
 * Callback function for dynamically resolving the default route.
 * Receives a dependency getter function to access router dependencies.
 */
export type DefaultRouteCallback<Dependencies = object> = (
  getDependency: <K extends keyof Dependencies>(name: K) => Dependencies[K],
) => string;

/**
 * Callback function for dynamically resolving the forward target route.
 * Receives a dependency getter function and current route parameters.
 */
export type ForwardToCallback<Dependencies = object> = (
  getDependency: <K extends keyof Dependencies>(name: K) => Dependencies[K],
  params: Params,
) => string;

/**
 * Callback function for dynamically resolving the default parameters.
 * Receives a dependency getter function to access router dependencies.
 */
export type DefaultParamsCallback<Dependencies = object> = (
  getDependency: <K extends keyof Dependencies>(name: K) => Dependencies[K],
) => Params;

/**
 * Callback function for dynamically resolving the default query params.
 * Receives a dependency getter function to access router dependencies.
 */
export type DefaultSearchCallback<Dependencies = object> = (
  getDependency: <K extends keyof Dependencies>(name: K) => Dependencies[K],
) => SearchParams;

/**
 * A weak note of where each adopted bag came from (#2148).
 *
 * Published because `PluginApi.getAdoptedOrigins` hands it out: a member of a
 * published surface carries a type a consumer can name.
 */
export interface AdoptedOrigins {
  readonly defaultParams?: WeakRef<object>;
  readonly defaultSearch?: WeakRef<object>;
}

/**
 * Router configuration options.
 *
 * Note: For input, use `Partial<Options>` as all fields have defaults.
 * After initialization, `getOptions()` returns resolved `Options` with all fields populated.
 *
 * Generic over the router's dependency map so the three resolver callbacks
 * (`defaultRoute` / `defaultParams` / `defaultSearch`) receive a TYPED
 * `getDependency`. Code that cannot know that map — anything plugin-facing,
 * and every consumer that reads configuration rather than resolving it —
 * takes {@link AnyOptions} instead of infecting itself with the parameter.
 */
export interface Options<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> {
  /**
   * The route `navigateToDefault()` opens; `start()` does not read it. An empty
   * string configures none.
   *
   * A string names a route of the table passed to `createRouter()` beside it,
   * and `createRouter()` throws when that table lacks the route. To name one the
   * table gets later, pass a callback: `navigateToDefault()` asks it on every
   * call.
   *
   * @default ""
   */
  defaultRoute: string | DefaultRouteCallback<Dependencies>;

  /**
   * Default **path** parameters for the default route.
   *
   * Query defaults belong in {@link defaultSearch} — the two are separate
   * channels (RFC-4 M2 / #1548), exactly as on a route's own config. A name the
   * default route declares with `?` written here is refused, not moved:
   * `navigateToDefault()` rejects with a `TypeError` from the `forwardState`
   * seam. This slot is for path params and arbitrary app-level data, nothing
   * else.
   *
   * @default {}
   */
  defaultParams: Params | DefaultParamsCallback<Dependencies>;

  /**
   * Default **query** parameters for the default route (RFC-4 M2 / #1548) —
   * the query-channel twin of {@link defaultParams}, and the router-level
   * counterpart of a route's own `defaultSearch`.
   *
   * Passed to `navigateToDefault()` in the query slot, so it is merged into
   * `state.search` and printed into the URL query string as a route's own
   * `defaultSearch` is. Like `defaultRoute` / `defaultParams`, it may be a
   * callback, re-evaluated on every `navigateToDefault()` — the default route
   * can itself be chosen dynamically, so its query defaults have to be able to
   * follow.
   * `Options` is generic over the dependency map, so the callback's
   * `getDependency` is typed against the router's OWN dependencies.
   *
   * @default {}
   */
  defaultSearch: SearchParams | DefaultSearchCallback<Dependencies>;

  /**
   * How to handle trailing slashes in URLs.
   * - "strict": both directions honour the route's own form — `buildPath`
   *   prints the trailing slash the compiled route declares (and only that),
   *   and matching demands exactly it
   * - "never": Always remove trailing slash
   * - "always": Always add trailing slash
   * - "preserve": Keep the source path's trailing-slash choice, even when
   *   `rewritePathOnMatch: true` rewrites the rest of the path.
   *
   * @default "preserve"
   */
  trailingSlash: "strict" | "never" | "always" | "preserve";

  /**
   * Whether route matching is case-sensitive.
   *
   * When `false`, a mixed-case URL matches a lower-case route (`/Team` matches a
   * `/team` route). Dynamic param **values** keep their original case — only
   * static literal segments are compared case-insensitively.
   *
   * Default `true` (spec-correct: RFC 3986 §6.2.2.1 treats URL paths as
   * case-sensitive). Case-insensitive is an explicit **opt-in** for a narrow
   * niche — server-less / hash / static-hosted / legacy routing where no server
   * or edge layer can normalize the URL's case before it reaches the router. For
   * public SSR/edge apps, prefer a canonical-lowercase redirect at the server
   * instead (SEO / dedup). Note the divergence from React Router v7 / TanStack /
   * vue-router, which default to case-**insensitive**.
   *
   * @default true
   */
  caseSensitive: boolean;

  /**
   * How to encode URL parameters.
   * - "default": Standard encoding
   * - "uri": URI encoding (encodeURI)
   * - "uriComponent": Component encoding (encodeURIComponent)
   * - "none": No encoding
   *
   * @default "default"
   */
  urlParamsEncoding: "default" | "uri" | "uriComponent" | "none";

  /**
   * How to handle query parameters.
   *
   * @default "loose"
   */
  queryParamsMode: QueryParamsMode;

  /**
   * Query parameter parsing options.
   *
   * ⚠ Omitting it does NOT leave the slot empty — `getOptions().queryParams`
   * reports the resolved bag the matcher is built with, which is what the tag
   * below names.
   *
   * @default { arrayFormat: "none", booleanFormat: "auto", nullFormat: "default", numberFormat: "auto" }
   */
  queryParams?: QueryParamsOptions;

  /**
   * What a URL no route matches commits. When true, `start()` on such a path
   * commits `UNKNOWN_ROUTE` at it, and so do the URL plugins for an unmatched
   * URL they handle. When false, `start()` rejects with `ROUTE_NOT_FOUND`, and
   * the URL plugins raise it as a transition error. A `navigate()` to a name
   * no route has rejects with `ROUTE_NOT_FOUND` either way.
   *
   * @default true
   */
  allowNotFound: boolean;

  /**
   * Rewrite `state.path` on successful match to the canonical path built
   * from the matched route's pattern. Applies `forwardTo` aliases, encoders,
   * `defaultParams`, and `trailingSlash` normalization (`"never"` / `"always"`).
   * When `trailingSlash: "preserve"`, the source path's trailing-slash choice
   * is kept on the rewritten path.
   *
   * The option decides only which path the state carries: a match prints the
   * state at either value, and refuses a URL whose state does not print (#3017).
   *
   * @default true
   */
  rewritePathOnMatch: boolean;

  /**
   * Logger configuration.
   *
   * @default undefined
   */
  logger?: Partial<LoggerConfig>;

  /**
   * Router resource limits configuration.
   * Controls maximum allowed values for various router operations.
   *
   * @default DEFAULT_LIMITS (from LimitsNamespace)
   */
  limits?: Partial<LimitsConfig>;
}

/**
 * `Options` as seen by code that cannot know the router's dependency map —
 * `PluginApi.getOptions()`, the matcher, the URL builders.
 *
 * `Options<never>` rather than `Options<object>`, and the difference is the
 * whole point: `keyof never` is `PropertyKey`, so the erased `getDependency`
 * accepts ANY key and returns `never` — a wider parameter and a narrower
 * return, which is exactly what contravariance needs for `Options<D>` to flow
 * in for every `D`. `Options<object>` erases `keyof` to `never` instead and
 * therefore accepts NOTHING but itself (verified: the assignment fails).
 *
 * Every field stays visible; only the callbacks become uncallable, which is
 * honest — a plugin has no dependency map to resolve them against.
 */
export type AnyOptions = Options<never>;

/**
 * A guard run by a navigation gets that navigation's `signal`, and a promise
 * it returns is awaited. `canNavigateTo()`, the leave check of
 * `navigateToNotFound()` and `replace()`'s revalidation of a path that now
 * matches another route ask synchronously: they call the guard without a
 * `signal` and cannot wait, so a promise refuses there, whatever it settles to.
 */
export type GuardFn = (
  toState: State,
  fromState: State | undefined,
  signal?: AbortSignal,
) => boolean | Promise<boolean>;

export type DefaultDependencies = object;

export interface Plugin {
  onStart?: () => unknown;
  onStop?: () => unknown;
  onTransitionStart?: (toState: State, fromState?: State) => unknown;
  onTransitionLeaveApprove?: (toState: State, fromState?: State) => unknown;
  onTransitionCancel?: (toState: State, fromState?: State) => unknown;
  /**
   * Also called for a failure that starts no transition — a refusal
   * (`SAME_STATES`, for one), a `forwardTo` callback that throws, an address a
   * URL plugin could not read, a `navigateToNotFound()` that does not leave —
   * and that may happen while another transition is in flight. A transition's
   * own error carries a `toState` with the `context` its `onTransitionStart`
   * received; the `toState` of such a failure is `undefined` or a state with a
   * `context` of its own (#2779).
   *
   * `err` is the object the caller's promise rejects with (#3088): a
   * `RouterError` when the router decided — a guard answering `false`, no
   * route, the same state — and otherwise what was thrown: by application or
   * plugin code, a guard's throw included, or by the router itself on input it
   * cannot use — a missing path param, a `forwardTo` callback that names no
   * route. A value that is not an `Error`, or cannot be read, arrives as an
   * `Error` whose `cause` it is.
   */
  onTransitionError?: (
    toState: State | undefined,
    fromState: State | undefined,
    err: RouterError | Error,
  ) => unknown;
  onTransitionSuccess?: (
    toState: State,
    fromState: State | undefined,
    opts: NavigationOptions,
  ) => unknown;
  /**
   * Runs when the plugin is removed. Nothing waits for a promise it returns,
   * and a throw, or a rejection of that promise, is logged (#2836).
   */
  teardown?: () => unknown;
}

export interface SubscribeState {
  route: State;
  previousRoute?: State | undefined;
}

export type SubscribeFn = (state: SubscribeState) => unknown;

export interface LeaveState {
  route: State;
  nextRoute: State;
  signal: AbortSignal;
}

export type LeaveFn = (state: LeaveState) => void | Promise<void>;

/**
 * Navigator interface - a minimal, safe subset of Router methods.
 *
 * Provides only the essential navigation and state inspection methods.
 * Excludes lifecycle methods (start, stop), plugin management, and internal APIs.
 * Use this when you need to pass a limited router interface to components.
 *
 * For full router access, use the Router interface directly or the useRouter() hook.
 */
export interface Navigator {
  // Two forms (RFC-4 M2 / #1548): descriptor `navigate(target, opts)` and
  // positional `navigate(name, params, search, opts)`.
  navigate: {
    (target: NavigationTarget, options?: NavigationOptions): Promise<State>;
    (
      routeName: string,
      routeParams?: Params,
      routeSearch?: SearchParams,
      options?: NavigationOptions,
    ): Promise<State>;
  };
  getState: () => State | undefined;
  isActiveRoute: (
    name: string,
    params?: Params,
    search?: SearchParams,
    strictEquality?: boolean,
    ignoreQueryParams?: boolean,
  ) => boolean;
  canNavigateTo: (
    name: string,
    params?: Params,
    search?: SearchParams,
  ) => boolean;
  subscribe: (listener: SubscribeFn) => Unsubscribe;
  subscribeLeave: (listener: LeaveFn) => Unsubscribe;
  isLeaveApproved: () => boolean;
}

/**
 * Router interface — full public API for route navigation and lifecycle management.
 *
 * Generic parameter D constrains dependency injection types.
 * Factory types (PluginFactory, GuardFnFactory) self-reference this interface
 * within the same file to avoid circular dependencies.
 */
export interface Router<D extends DefaultDependencies = DefaultDependencies> {
  // Plugins add properties at runtime (e.g. browser-plugin adds buildUrl, matchUrl).
  // Index signature allows property access when module augmentation isn't in scope.
  [key: string]: unknown;

  isActiveRoute: (
    name: string,
    params?: Params,
    search?: SearchParams,
    strictEquality?: boolean,
    ignoreQueryParams?: boolean,
  ) => boolean;

  buildPath: (route: string, params?: Params, search?: SearchParams) => string;

  getState: <P extends Params = Params>() => State<P> | undefined;

  getPreviousState: () => State | undefined;

  areStatesEqual: (
    state1: State | undefined,
    state2: State | undefined,
    ignoreQueryParams?: boolean,
  ) => boolean;

  shouldUpdateNode: (
    nodeName: string,
  ) => (toState: State, fromState?: State) => boolean;

  isActive: () => boolean;

  start: (startPath: string) => Promise<State>;

  stop: () => this;

  dispose: () => void;

  canNavigateTo: (
    name: string,
    params?: Params,
    search?: SearchParams,
  ) => boolean;

  usePlugin: (
    ...plugins: (PluginFactory<D> | false | null | undefined)[]
  ) => Unsubscribe;

  subscribe: (listener: SubscribeFn) => Unsubscribe;

  subscribeLeave: (listener: LeaveFn) => Unsubscribe;

  isLeaveApproved: () => boolean;

  // Two forms (RFC-4 M2 / #1548): descriptor `navigate(target, opts)` and
  // positional `navigate(name, params, search, opts)`.
  navigate: {
    (target: NavigationTarget, options?: NavigationOptions): Promise<State>;
    (
      routeName: string,
      routeParams?: Params,
      routeSearch?: SearchParams,
      options?: NavigationOptions,
    ): Promise<State>;
  };

  navigateToDefault: (options?: NavigationOptions) => Promise<State>;

  navigateToNotFound: (path?: string) => State;
}

// =============================================================================
// Factory Types (self-reference Router<D>)
// =============================================================================

/**
 * Factory function for creating plugins.
 * Receives the router instance and a dependency getter.
 */
export type PluginFactory<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> = (
  router: Router<Dependencies>,
  getDependency: <K extends keyof Dependencies>(key: K) => Dependencies[K],
) => Plugin;

/**
 * Factory function for creating guards.
 * Receives the router instance and a dependency getter.
 */
export type GuardFnFactory<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> = (
  router: Router<Dependencies>,
  getDependency: <K extends keyof Dependencies>(key: K) => Dependencies[K],
) => GuardFn;

// =============================================================================
// Route Configuration Types (use GuardFnFactory<D> + ForwardToCallback<D>)
// =============================================================================

/**
 * Route configuration.
 */
export interface Route<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> {
  [key: string]: unknown;
  /**
   * The route's own name, without a dot: a nested route goes in `children` or
   * under `add(routes, { parent })`. A `subscribeChanges` payload carries the
   * full dotted name instead (`users.view`).
   */
  name: string;
  /**
   * URL path pattern for this route, relative to the parent's. A path that
   * starts with `~` is absolute: it leaves the whole path above it, the root
   * path included, and has to repeat every `:param` bound there. Registration
   * throws on one that leaves a param out, because the route's URL could not
   * carry the value, and on two routes at one URL, a route and its own index
   * child (`""`, `"?tab"`, `"/"`) aside.
   */
  path: string;
  /** Factory function that returns a guard for route activation. */
  canActivate?: GuardFnFactory<Dependencies>;
  /** Factory function that returns a guard for route deactivation. */
  canDeactivate?: GuardFnFactory<Dependencies>;
  /**
   * Redirects navigation to another route: its full dotted name, or a callback
   * that returns one. Registration throws on a name the route table does not
   * hold, and on a chain whose last route this one cannot fill: its URL needs a
   * param that neither this route's URL nor the `defaultParams` on the way give,
   * or it declares with `?` a param of this route's path. The navigation checks
   * what a callback answers and what a codec returns.
   *
   * IMPORTANT: forwardTo creates a URL alias, not a transition chain.
   * Guards (canActivate) on the source route are NOT executed.
   * Only guards on the final destination are executed.
   *
   * This matches Vue Router and Angular Router behavior.
   */
  forwardTo?: string | ForwardToCallback<Dependencies>;
  /** Nested child routes. */
  children?: Route<Dependencies>[];
  /**
   * Encodes the state channels to URL channels before path building (RFC-4 M2 /
   * #1548). Receives `{ params, search }` holding state values and returns
   * `{ params, search }` — transform whichever channel you own and pass the
   * other through. The path slots are built from the returned `params`, the
   * query string from the returned `search`.
   *
   * `matchPath` runs it too, on the state it makes of a URL, and a throw here
   * refuses that URL (#3017). So it must print what {@link decodeParams}
   * returns, a key it left out included, the URL's own values where the route
   * has no decoder, and what a route that forwards here brings.
   */
  encodeParams?: (channels: ParamsSearch) => ParamsSearch;
  /**
   * Decodes the matched URL channels to state channels (RFC-4 M2 / #1548).
   * Receives {@link UrlChannels} — path slots as strings, query values as the
   * parser typed them — and returns `{ params, search }` holding state values,
   * such as a `Date` (#2834). Runs inside `matchPath`, **before** any
   * search-schema plugin validation — the v1 transformation order (engine
   * codec → plugin).
   *
   * It answers a URL in one of three ways (#3017):
   *
   * - it returns the channels. A query value it cannot read, and the route can
   *   do without, it leaves out: the URL opens as one without the key;
   * - `throw noMatch()` — the URL is not this route's, as `2026-13-45` is no
   *   date. It then goes where a URL no route matches goes: to a catch-all
   *   (`/*rest`), or to no route;
   * - any other throw refuses the URL: the operation that read it fails.
   *
   * A child's URL, an index child's too, runs the child's decoder alone: a
   * child that carries a param this one checks needs a check of its own.
   *
   * Only the URL side runs it: `navigate`, `buildPath` and `makeState` take
   * params in the form it returns. So it must undo `encodeParams` and add no
   * key — a key only the decoder writes is in the state after a reload and
   * missing after a link (#2905). Derive such a value in a `forwardState`
   * interceptor instead: `navigate` and `matchPath` both run it.
   * `@real-router/validation-plugin` runs the pair on each state a navigation
   * commits and warns about a key that does not come back.
   */
  decodeParams?: (channels: UrlChannels) => ParamsSearch;
  /**
   * Default **path** parameters for this route (and arbitrary app-level
   * defaults). Merged into `state.params`; missing path params are filled from
   * here. Query defaults belong in {@link defaultSearch} (RFC-4 M2 / #1548).
   *
   * ⚠ **The slot IS the channel** (#1548). A name the route
   * declares with `?` written here is NOT re-routed to the query string: it is
   * REFUSED at registration, so `createRouter` / `add` / `replace` / `update` /
   * `setRootPath` throw, naming the key and telling you to move it to
   * {@link defaultSearch}. Without that check the router would build a state out
   * of config it had just accepted and its own always-on channel guard would
   * reject it on `start()`. On a route with a static {@link forwardTo}, a name
   * the last route of the chain declares with `?` is refused the same way.
   *
   * A key the route declares NOWHERE is legitimate here and stays in
   * `state.params` as app-level data — it never reaches the URL, which
   * `@real-router/validation-plugin` reports once per route+key (#1579).
   */
  defaultParams?: Params;
  /**
   * Default **query** (search) parameters for this route (RFC-4 M2 / #1548) —
   * the query-channel twin of {@link defaultParams}. Merged into `state.search`
   * and printed into the URL query string as a runtime `search` value is. A key
   * the route does not declare as a query param (`?name`) follows the same
   * `queryParamsMode` rules: default/strict drop it, and loose prints it, a key
   * named like a path slot included (#2892). A value the query format prints
   * as no key — `[]`, or `null` under
   * `nullFormat: "hidden"` — stays in `state.search` with nothing in the URL,
   * and a reload of that URL takes this default for the key.
   */
  defaultSearch?: SearchParams;
}

/**
 * Every member read-only, at every depth, with functions left callable.
 *
 * The function arm is the load-bearing one: without it a route's
 * `canActivate` / `encodeParams` would be mapped into an object type and stop
 * being callable. Homomorphic, so optionality and array-ness survive.
 */
type ReadonlyDeep<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends object
    ? { readonly [Key in keyof T]: ReadonlyDeep<T[Key]> }
    : T;

/**
 * A route as a PAYLOAD hands it out — the read side of {@link Route} (#1963).
 *
 * `TREE_CHANGED` hands out a frozen route over core's frozen copies of its
 * bags, so a write to either throws; a value nested inside a bag is still the
 * caller's, and a write to it silently moves both the router's answer and the
 * caller's own literal (core copies one level, #2172). This type refuses a
 * write at every depth at compile time and changes no runtime.
 *
 * ⚑ DERIVED from `Route`, not mirrored, because `Route` is also the INPUT type
 * and gains fields: a hand-written twin would let the next one arrive writable
 * on the read side. Tightening `Route` itself is what this avoids — a caller
 * building a route literal must still be able to write to it.
 */
export type ReadonlyRoute<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> = ReadonlyDeep<Route<Dependencies>>;

/**
 * Configuration update options for `getRoutesApi(router).update()`.
 *
 * All properties are optional. For every field, `null` removes the
 * configuration, `undefined` (or omission) leaves it untouched, and any other
 * value sets it — values are shallow-merged into the route by patch key.
 *
 * Besides the structural and guard fields below, `update` also patches
 * **plugin-defined custom fields** (lifecycle hooks, `preload`, `searchSchema`,
 * …), symmetric with how `add`/`replace` register them. This interface is
 * **augmentable**: a plugin declares its updatable field via declaration
 * merging, mirroring its `Route` augmentation but with `| null` to allow removal:
 *
 * ```ts
 * declare module "@real-router/core" {
 *   interface RouteConfigUpdate<Dependencies extends DefaultDependencies> {
 *     onNavigate?: LifecycleHookFactory<Dependencies> | null;
 *   }
 * }
 * ```
 *
 * Note: `name` / `path` / `children` are route identity and are NOT patchable —
 * use `remove` + `add` to restructure. The interface stays closed (no index
 * signature) so typos in structural field names remain compile errors.
 */
export interface RouteConfigUpdate<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> {
  /** Set to null to remove forwardTo */
  forwardTo?: string | ForwardToCallback<Dependencies> | null;
  /** Set to null to remove defaultParams */
  defaultParams?: Params | null;
  /** Set to null to remove defaultSearch (RFC-4 M2 / #1548) */
  defaultSearch?: SearchParams | null;
  /** Set to null to remove decoder */
  decodeParams?: ((channels: UrlChannels) => ParamsSearch) | null;
  /** Set to null to remove encoder */
  encodeParams?: ((channels: ParamsSearch) => ParamsSearch) | null;
  /** Set to null to remove canActivate */
  canActivate?: GuardFnFactory<Dependencies> | null;
  /** Set to null to remove canDeactivate */
  canDeactivate?: GuardFnFactory<Dependencies> | null;
}
