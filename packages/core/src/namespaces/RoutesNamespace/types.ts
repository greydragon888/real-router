// packages/core/src/namespaces/RoutesNamespace/types.ts

import type { RouterInternals } from "../../internals";
import type { RouteResolver } from "../../pipeline";
import type {
  DefaultDependencies,
  DiagnosticEventMap,
  ForwardToCallback,
  GuardFn,
  Params,
  ParamsSearch,
  RouterLogger,
  SearchParams,
  State,
  GuardFnFactory,
  UrlChannels,
} from "../../types";

/**
 * Dependencies injected into RoutesNamespace.
 *
 * These are function references from the Router facade,
 * avoiding the need to pass the entire Router object.
 */
export interface RoutesDependencies<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> {
  /** Per-router logger instance (from `getInternals(router).logger`) */
  logger: RouterLogger;

  /**
   * The router's checks (#2388). This namespace asks one position,
   * `matchPath:decoded`, at the one boundary on it where USER code hands back
   * a value core then builds a state from (a route's `decodeParams`).
   */
  checks: RouterInternals["checks"];

  /** Raises a diagnostic kind (#2388): a codec's `noMatch()`, by `matchPath`. */
  emitDiagnostic: <K extends keyof DiagnosticEventMap>(
    key: K,
    ...args: DiagnosticEventMap[K]
  ) => void;

  /**
   * The pipeline's read-model (`RouteResolver`), shared with NavigationNamespace
   * — one instance per router, created in `wireNamespaces`. Entry points on this
   * namespace compose their target state through `canonicalize` / `buildURL` /
   * `materialize` and reach the router's stage ① seam and route config through
   * this port rather than through the namespace's own dependency closures, so
   * every producer reads ONE read-model (nav-pipeline Phase 2).
   */
  port: RouteResolver;

  /**
   * Register a canActivate handler for a route. `precompiledFn` installs an
   * already-compiled `GuardFn` (from {@link compileGuard}) without re-invoking
   * the factory — used by the #956 prepare-then-commit path so guards compile
   * once, before the store swap.
   */
  addActivateGuard: (
    name: string,
    handler: GuardFnFactory<Dependencies>,
    precompiledFn?: GuardFn,
  ) => void;

  /** Register a canDeactivate handler for a route (see {@link addActivateGuard}). */
  addDeactivateGuard: (
    name: string,
    handler: GuardFnFactory<Dependencies>,
    precompiledFn?: GuardFn,
  ) => void;

  /**
   * Compile a guard factory to its `GuardFn` WITHOUT registering it — surfaces a
   * throwing / non-function factory eagerly so the add/replace commit can
   * validate every guard before swapping the store (#956).
   */
  compileGuard: (
    handler: GuardFnFactory<Dependencies>,
    methodName: string,
  ) => GuardFn;

  // No `makeState` closure: `matchPath` and `isActiveRoute` are on the pipeline
  // (Phase 2, steps 2-2 and 2-5) and materialise their state from a `Canonical`.

  /** Get current router state */
  getState: () => State | undefined;

  /** Compare two states for equality */
  areStatesEqual: (
    state1: State | undefined,
    state2: State | undefined,
    ignoreQueryParams?: boolean,
  ) => boolean;

  /** Get a dependency by name */
  getDependency: <K extends keyof Dependencies>(name: K) => Dependencies[K];

  // No `forwardState` / `reportDroppedQueryKey` closures either: `matchPath`,
  // their only consumer, is on the pipeline (step 2-2), which reaches the SAME
  // seam through `port.resolveForward` and the same drop reporter through
  // `port.reportDroppedQueryKey`. ⚠ The matcher's own output is router-produced
  // and asks no check; a route's `decodeParams` is application code, and what
  // it returns is asked about at `matchPath:decoded` against the `checks`
  // above (#1582).
}

/**
 * Configuration storage for routes.
 * Stores decoders, encoders, default params, and forward mappings.
 */
export interface RouteConfig {
  /** Custom param decoders per route */
  decoders: Record<string, (channels: UrlChannels) => ParamsSearch>;

  /** Custom param encoders per route */
  encoders: Record<string, (channels: ParamsSearch) => ParamsSearch>;

  /** Default params per route */
  defaultParams: Record<string, Params>;

  /** Default search (query) params per route (RFC-4 M2 / #1548) */
  defaultSearch: Record<string, SearchParams>;

  /** Forward mappings (source -> target) */
  forwardMap: Record<string, string>;

  /** Dynamic forward callbacks (source -> callback) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  forwardFnMap: Record<string, ForwardToCallback<any>>;
}
