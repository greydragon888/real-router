// packages/core/src/namespaces/RoutesNamespace/RoutesNamespace.ts

import {
  assertChannelCorrect,
  assertShippedChannelCorrect,
} from "../../channels";
import { constants, EMPTY_PARAMS, EMPTY_SEARCH } from "../../constants";
import {
  adoptChannel,
  normalizeChannel,
  mergeDefined,
  recordsShallowEqual,
  withoutUnsafeKey,
} from "../../helpers";
import { POSITION, runChecks } from "../../internals";
import {
  buildURL,
  canonicalize,
  materialize,
  materializePending,
} from "../../pipeline";
import { raiser } from "../../RouterError";
import { getTransitionPath } from "../../transitionPath";
import { adoptThenable, ignoreRejection } from "../../utils/thenable";
import {
  resolveQueryParamsMode,
  resolveTrailingSlash,
} from "../OptionsNamespace";
import { DEFAULT_ROUTE_NAME } from "./constants";
import {
  describeRouteName,
  locationParamsMatch,
  matchSourceTrailingSlash,
  paramsMatch,
  queryParamsOf,
  urlParamsOf,
  printedQueryParamsFor,
} from "./helpers";
import {
  createRoutesStore,
  applyRootPath,
  resetStore,
  sealReference,
} from "./routesStore";

import type {
  CreateMatcherOptions,
  RouteParams,
  RouteTreeState,
} from "../../engine";
import type { RouteResolver } from "../../pipeline";
import type { RouteMetaLookup } from "../../transitionPath";
import type {
  DefaultDependencies,
  ForwardToCallback,
  AnyOptions,
  Params,
  ParamsSearch,
  RouterLogger,
  SearchParams,
  State,
  Route,
  UrlChannels,
} from "../../types";
import type { RouteLifecycleNamespace } from "../RouteLifecycleNamespace";
import type { RoutesStore, TreeChangedChannel } from "./routesStore";
import type { RoutesDependencies } from "./types";

/** One binding per door this module refuses behind (#2487). */
const atRouter = raiser("router");
const atShouldUpdateNode = raiser("router", "shouldUpdateNode");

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

/**
 * A `forwardTo` callback's answer, refused when it is a thenable (#3111). The
 * promise is consumed and its reason dropped, and the refusal leaves the door
 * that resolved the forward as the callback's own throw would. `route` is the
 * route whose callback answered.
 */
function refuseAsyncForward(answer: unknown, route: string): void {
  const pending = adoptThenable(answer);

  if (pending !== undefined) {
    pending.catch(ignoreRejection);

    throw atRouter.type`Async forwardTo callbacks are not supported: the forwardTo of route "${route}" returned a thenable. A forwardTo callback returns a route name synchronously.`;
  }
}

function createRouteState<P extends RouteParams = RouteParams>(
  matchResult: {
    readonly segments: readonly { fullName: string }[];
    readonly params: Readonly<Record<string, unknown>>;
    readonly search: Readonly<Record<string, unknown>>;
    readonly meta: Readonly<Record<string, Record<string, "url" | "query">>>;
  },
  name?: string,
): RouteTreeState<P> {
  // The matcher yields ≥1 segment for every successful match, each carrying the
  // cumulative route name as `fullName`, so the last element is always present.
  // (Formerly `buildNameFromSegments` with a `?? ""` fallback — that branch was
  // unreachable defensive cruft propped up by a white-box test; inlined here.)
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- matcher invariant: a successful match is never empty
  const resolvedName = name ?? matchResult.segments.at(-1)!.fullName;

  return {
    name: resolvedName,
    params: matchResult.params as P,
    search: matchResult.search,
    meta: matchResult.meta,
  };
}

interface CachedBuildPathOpts {
  readonly trailingSlash?: "always" | "never" | "strict" | undefined;
  readonly queryParamsMode?: "default" | "strict" | "loose" | undefined;
}

/**
 * The router's four `trailingSlash` values, narrowed to the three the matcher's
 * PER-CALL options take. `"preserve"` is the only one that becomes `undefined`:
 * `matchPath` re-reads the raw option and calls `matchSourceTrailingSlash`, so
 * the matcher never sees it.
 *
 * `"strict"` passes through and resolves PER ROUTE on the build side, from the
 * compiled `hasTrailingSlash` (#2017). It has to reach the build, because the
 * matcher already carries it as the construction flag `strictTrailingSlash`
 * (`Router.ts` projects it there) and therefore DEMANDS exact
 * trailing-slash-ness when matching — with nothing normalising the built path,
 * a route declared `/b/` committed `state.path` `"/b"`, which that same
 * router's `matchPath` refused.
 *
 * ⚠ The predicate is the COMPILED path, not the declaration: registration and
 * the matcher both compute `length > 1 && endsWith("/")`, so a bare `/` can
 * never disagree and the root route is clean — while a splat whose VALUE ends
 * in `/` disagreed with no trailing slash declared anywhere.
 *
 * ⚠ One home for the rule, two call sites for the BAG, and that split is
 * deliberate (#1980): `#getBuildPathOptions` caches its first input for the life
 * of the router, while `matchPath`'s options come from whoever calls
 * `RouterInternals.matchPath`. Sharing the cache between them lets one doctored
 * bag rewrite every later `buildPath`.
 */
function narrowTrailingSlash(
  ts: AnyOptions["trailingSlash"] | undefined,
): "never" | "always" | "strict" | undefined {
  // ⚑ RESOLVE, then narrow (#1831). The narrowing asks "is it `preserve`?" by
  // equality, so an unresolved unrecognised value answers "no" and travels on as
  // a real mode.
  //
  // ⚠ DEFENCE IN DEPTH here, not the load-bearing half, and saying so keeps the
  // next reader from trusting it: the matcher's `#applyTrailingSlash` branches
  // on `"always"` / `"never"` and falls through for everything else, so a bogus
  // string reaching it already behaves like `"preserve"`. Measured — a mutant
  // reverting this line alone is EQUIVALENT; what carries the behaviour is the
  // `resolveTrailingSlash(ts) === "preserve"` site below, whose mutant reds.
  const mode = resolveTrailingSlash(ts);

  return mode === "preserve" ? undefined : mode;
}

/**
 * Independent namespace for managing routes.
 *
 * Static methods handle validation (called by facade).
 * Instance methods handle storage and business logic.
 */
export class RoutesNamespace<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> {
  readonly #store: RoutesStore<Dependencies>;

  #cachedBuildPathOpts: CachedBuildPathOpts | undefined;
  // Source `options` reference captured on the first #getBuildPathOptions call;
  // used only by the dev-build immutability assertion below (#957).
  #cachedOptionsSource: AnyOptions | undefined;

  get #deps(): RoutesDependencies<Dependencies> {
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return this.#store.depsStore!;
  }

  constructor(
    // No `= []` default: the sole caller (Router's ctor) always passes its own
    // already-defaulted `routes` — a namespace-level default would be dead code
    // and a default-before-required-params smell (S1788).
    routes: Route<Dependencies>[],
    matcherOptions: CreateMatcherOptions | undefined,
    logger: RouterLogger,
    treeChanged: TreeChangedChannel,
  ) {
    this.#store = createRoutesStore(
      routes,
      matcherOptions,
      logger,
      treeChanged,
    );
  }

  /**
   * Creates a predicate function to check if a route node should be updated.
   * Note: Argument validation is done by facade (Router.ts) via validateShouldUpdateNodeArgs.
   */

  static shouldUpdateNode(
    nodeName: string,
    getMeta: RouteMetaLookup,
  ): (toState: State, fromState?: State) => boolean {
    return (toState: State, fromState?: State): boolean => {
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (!(toState && typeof toState === "object" && "name" in toState)) {
        throw atShouldUpdateNode.type`toState must be valid State object`;
      }

      // ⚑ `?.` on a field the type declares REQUIRED, and the honest form here
      // (#1976): the predicate judges the State its caller hands it, and a
      // State built by hand can arrive without the field — measured, this
      // predicate threw on exactly that state.
      //
      // Tolerate rather than throw, because absent and `DEFAULT_TRANSITION`
      // give the SAME answer: `reload` is `undefined` in both, so the node
      // falls through to the ordinary comparison below.
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- see above: a State built by hand can lack the required field
      if (toState.transition?.reload) {
        return true;
      }

      // Root node (DEFAULT_ROUTE_NAME === "") has no route-level identity — it
      // represents "any route". It must update on every transition so that
      // consumers subscribed via useRouteNode("") (including RouteView at
      // the top of the tree) see every change. This matches the documented
      // contract in adapter docs: `useRouteNode("")` — Root — ALL route
      // changes. See #519 for the missed transitions it was suffering from
      // (users → users.user had intersection="users", leaving the root node
      // un-updated under a flat <Match segment="users.user" exact> pattern).
      if (nodeName === DEFAULT_ROUTE_NAME) {
        return true;
      }

      const { intersection, toActivate, toDeactivate } = getTransitionPath(
        toState,
        fromState,
        getMeta,
      );

      if (nodeName === intersection) {
        return true;
      }

      if (toActivate.includes(nodeName)) {
        return true;
      }

      return toDeactivate.includes(nodeName);
    };
  }

  // =========================================================================
  // Dependency injection
  // =========================================================================

  /**
   * Is `replace()`'s revalidation window open (#1758 / #1759)?
   *
   * Read by `Router.#assertNotReentrant` beside `EventBus.isProcessing()` and
   * `Navigation.isPreparing()`, and by the route-CRUD ban. The window's own
   * writer is `replaceRoutes`, which raises it in a `try` and lowers it in the
   * matching `finally` — left raised, it would deadlock the router against its
   * own next call, the same failure the preparing flag names.
   */
  isRevalidating(): boolean {
    return this.#store.revalidating;
  }

  /**
   * Installs the dependencies and seals the slot (#2952). Nothing else runs
   * here (#1331).
   *
   * The pending canActivate/canDeactivate factories from initial routes are
   * flushed separately by {@link flushPendingGuards}, called once wiring is
   * complete, so the order of the wire-* calls is unconstrained.
   */
  setDependencies(deps: RoutesDependencies<Dependencies>): void {
    sealReference(this.#store, "depsStore", deps);
  }

  /**
   * Registers the pending guard factories collected from initial route
   * definitions. Deferred out of {@link setDependencies} (#1331) so it runs on
   * a fully-built, fully-bound router: a guard factory that calls any
   * `router.*` method sees a ready instance instead of a half-assembled one.
   *
   * Invoked as the last step of the Router constructor. Idempotent after the
   * first call (the pending maps are cleared). Runtime `add()`/`replace()`
   * compile guards in their own PREPARE phase and never populate these maps.
   */
  flushPendingGuards(): void {
    const deps = this.#deps;

    for (const [routeName, handler] of this.#store.pendingCanActivate) {
      deps.addActivateGuard(routeName, handler);
    }

    this.#store.pendingCanActivate.clear();

    for (const [routeName, handler] of this.#store.pendingCanDeactivate) {
      deps.addDeactivateGuard(routeName, handler);
    }

    this.#store.pendingCanDeactivate.clear();
  }

  /**
   * Installs the lifecycle namespace and seals the slot (#2952).
   */
  setLifecycleNamespace(
    namespace: RouteLifecycleNamespace<Dependencies> | undefined,
  ): void {
    sealReference(this.#store, "lifecycleNamespace", namespace);
  }

  // =========================================================================
  // Route tree operations
  // =========================================================================

  setRootPath(newRootPath: string): void {
    applyRootPath(this.#store, newRootPath);
  }

  hasRoute(name: string): boolean {
    return this.#store.matcher.hasRoute(name);
  }

  clearRoutes(): void {
    resetStore(this.#store);
  }

  // =========================================================================
  // Path operations
  // =========================================================================

  /**
   * Builds a URL path for a route.
   * Note: Argument validation is done by facade (Router.ts) via validateBuildPathArgs.
   *
   * @param route - Route name
   * @param params - Route parameters
   * @param search - Query-channel params. REQUIRED: the port is the only
   *   caller and hands over `canonical.query`, which `canonicalize` always
   *   defines, so a `?? EMPTY_SEARCH` here would be a branch nothing takes
   * @param options - Router options
   */
  buildPath(
    route: string,
    params: Params,
    search: SearchParams,
    options?: AnyOptions,
  ): string {
    if (route === constants.UNKNOWN_ROUTE) {
      return typeof params.path === "string" ? params.path : "";
    }

    // The route codec sees BOTH channels — `encodeParams({ params, search })` →
    // `{ params, search }` (§4) — so an encoder can shape the query as well as
    // the path.
    // ⚑ BOUND ONCE, and the two lines are the whole of #1889. `route` is the
    // caller's own argument, used here as a PROPERTY KEY, so `typeof …[route]`
    // and `…[route](…)` were two `ToPropertyKey` calls into application code
    // with a gap between them. Three failure modes, all measured on bare core:
    //
    //   • the route's `encodeParams` RAN before a refusal that was already
    //     guaranteed — the caller's own function, invoked for work whose result
    //     nobody can observe (5 coercions where a string caller has 0);
    //   • a DRIFTING name type-checked one route's encoder and invoked
    //     another's — reads `C,C,C,A` tested C and ran A;
    //   • a drift landing on a route with NO encoder threw the raw
    //     `this[#store].config.encoders[route] is not a function`, leaking a
    //     mangled private-field expression to the caller. The single bind closes
    //     that one too, without a line of its own.
    //
    // ⚠ One divergence of two survives and this does NOT claim otherwise: a
    // drift can still split the ENCODER read from the MATCHER read below, so
    // `C,C,C,A` runs C's encoder and builds for A. Closing that is the terminal
    // question #1883 owns.
    const encoder = this.#store.config.encoders[route];

    if (typeof encoder === "function") {
      // A channel the codec does not return — `undefined` or `null` — keeps the
      // value it was handed: the return type requires both, which binds a
      // TypeScript codec only, and the matcher would build an absent `search`
      // from the path bag. The decode side and the `matchPath` rebuild below
      // take the same fallback; `codec-channels.test.ts` pins each site.
      const encoded: Partial<ParamsSearch> = encoder({
        // BOTH channels spread, and the symmetry is the point. Only `search`
        // arrives frozen: `path` is frozen by `materialize` at the publication
        // boundary and is still live here (#1928, measured from inside the
        // interceptor). Without the copy, a codec that edits its argument in
        // place — legal before this entry point joined the pipeline — would be a
        // silent no-op (sloppy mode) or a `TypeError` (ESM) on ONE half of one
        // documented hook and work on the other. Copying both is what keeps the
        // two halves behaving alike.
        params: { ...params },
        search: { ...search },
      });

      return this.#store.matcher.buildPath(
        route,
        encoded.params ?? params,
        encoded.search ?? search,
        this.#getBuildPathOptions(options),
      );
    }

    return this.#store.matcher.buildPath(
      route,
      params,
      search,
      this.#getBuildPathOptions(options),
    );
  }

  /**
   * The INTENT form of ⑤a: canonicalise, then print.
   *
   * ⚠ The merge lives HERE and not inside `buildPath` above, and that is what
   * closes #1847. `buildPath` is the port's ⑤a printer, which builds the URL
   * from ALREADY-MERGED channels. Two callers reach it: this one, and
   * `buildURL` on the navigate path, which hands it a `Canonical`. A printer
   * that merged again would put
   * `canonicalize` on a navigation TWICE, each pass reading the route's own
   * `defaultSearch` / `defaultParams` independently — the object is held by
   * reference and read on every navigation by design, so an accessor-backed one
   * could answer differently between the two.
   *
   * Both faces of #1847 followed from that, and neither is within a pass:
   *
   * - `state.search` contradicting its own `state.path` — pass 1 built the
   *   channel, pass 2 printed the URL, and a default that turned defined
   *   between them printed a key the state does not carry;
   * - `buildPath` disagreeing with `navigate` on one intent — the INVARIANTS
   *   row "href equals destination" (#1578) — because the two doors shipped
   *   different reads of the same default.
   *
   * One merge per call is therefore the fix, not a smaller read count: a
   * per-pass snapshot leaves both faces standing, measured. Registration DOES
   * snapshot the config (#2172), so what a door reads is core's own frozen
   * copy — which closes the write hazard and leaves the two faces above
   * untouched, because they are about how many times a MERGE runs.
   *
   * The LITERAL form: `buildPath` does not follow `forwardTo` (A.5 —
   * `buildPath("src")` stays `/src`, a deliberate asymmetry with `navigate`), so
   * stage ① is skipped and the seam is never entered.
   *
   * ⚑ Interceptors run ABOVE this, exactly once: the facade puts the caller's
   * intent through the `forwardState` seam before canonicalising (#2087), and
   * nothing interceptable stands between the port and the engine (#1938). What
   * a plugin injects therefore lands on the same side of the merge as it does
   * for `navigate`.
   *
   * ⚑ It is a TRADE, and the halves point opposite ways. Measured against
   * `origin/master`, alternating processes, medians of 9 rounds × 150k ops, with
   * both floors taken (A/A ≤ 2 %, B/B up to 10 % — so the first row is at the
   * floor and its magnitude is not established, only its direction, which held
   * in both runs of each side):
   *
   *     buildPath, no defaults              156 vs 146 ns    +7 %
   *     buildPath, with defaultSearch       620 vs 567 ns    +9 %
   *     buildNavigationState, no defaults   397 vs 514 ns   −23 %
   *     buildNavigationState, defaultSearch 687 vs 1088 ns  −37 %
   *
   * This door pays one extra hop (through `buildURL` → `port.buildPath` → the
   * namespace primitive) plus the copy `withholdFilledSlots` now always
   * returns; the state-producing doors stop running `canonicalize` a second
   * time. Both are the same edit seen from two sides, and the side that got
   * cheaper is the one every navigation takes.
   */
  buildPathFromIntent(
    route: string,
    params: Params,
    search?: SearchParams,
  ): string {
    // ⚑ `params` is REQUIRED, and its net lives one layer up. The href door is
    // the only caller, and since #2087 it runs the `forwardState` seam first —
    // so the bag reaching here has already passed that seam's own
    // `?? EMPTY_PARAMS`. A second default here would be an unreachable branch.
    if (route === constants.UNKNOWN_ROUTE) {
      // Nothing to canonicalise — the URL is the payload, not an intent. The
      // executor owns that branch, and going through the port puts this arc on
      // the same printer every other route reaches.
      //
      // ⚠ Which is why the normalise is HERE, and the reason is the SHAPE ⑤a
      // reads rather than any seam. This is the one arc that skips
      // `canonicalize`, so nothing else copies the bag — the href door hands
      // this method the caller's own object (#2087). The printer's read on this
      // route is `params.path`, and a bare property access walks the prototype
      // chain: without this call an INHERITED `path` would print here and
      // nowhere else. `normalizeChannel` copies own enumerable keys and
      // collapses an empty bag onto the shared frozen singleton — the same two
      // things `canonicalize` does on every other arc.
      return this.#deps.port.buildPath(
        route,
        normalizeChannel(params, EMPTY_PARAMS),
        search ?? EMPTY_SEARCH,
      );
    }

    return buildURL(
      canonicalize(this.#deps.port, route, params, search, {
        resolveForward: false,
      }),
      this.#deps.port,
    );
  }

  /**
   * Matches a URL path to a route in the tree.
   * Note: Argument validation is done by facade (Router.ts) via validateMatchPathArgs.
   */
  matchPath<P extends Params = Params>(
    path: string,
    options?: AnyOptions,
  ): State<P> | undefined {
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- Router.ts always passes options
    const opts = options!;

    const matchResult = this.#store.matcher.match(path);

    if (!matchResult) {
      return undefined;
    }

    const routeState = createRouteState(matchResult);
    const { name } = routeState;

    // ⚑ `withoutUnsafeKey` BEFORE the decoder, not after it, and on BOTH
    // channels (#1904). Everything below this line — the route's own
    // `decodeParams`, and the `forwardState` seam `canonicalize` reaches — is
    // application code, while these bags are ones core BUILT by parsing the URL.
    // The published channels drop the key anyway, much further down; the door is
    // here, where core stops owning the container.
    //
    // ⚠ `params` is NOT redundant beside `search`. A route may declare a path
    // SLOT named `__proto__` (`/q/:__proto__` — registration accepts it), and
    // measured there, the decoder receives `params` with own keys `["__proto__"]`
    // while the committed state has `[]`. ⚠ A probe on a fixture with no such
    // slot shows `params` clean and clears nothing — it never builds the shape.
    const params = withoutUnsafeKey(routeState.params);
    // The matcher always carries a search bag (a frozen `{}` when empty) but types
    // its values as `unknown`; narrow it to the parser's value type once here so
    // the codec / forwardState / rebuild uses it without per-site casts.
    const search = withoutUnsafeKey(routeState.search as UrlChannels["search"]);

    // Two-channel decode (RFC-4 M2 / #1548, §4): the route codec sees BOTH the
    // path params AND the parsed query — `decodeParams({ params, search })` →
    // `{ params, search }` — restoring v1's reach (v1 ran the whole path+query bag
    // through the decoder). Runs here, inside match, BEFORE any search-schema
    // plugin validation (the v1 order: engine codec → plugin). With no decoder the
    // channels pass through untouched.
    const decoder = this.#store.config.decoders[name];
    let decoded: { params: Params; search: SearchParams };

    if (typeof decoder === "function") {
      decoded = decoder({ params, search });

      // ⚑ ONE read of each slot the decoder handed back (#2085 / #2254). A codec
      // is application code and may return a container backed by accessors, so
      // a second read is a second call into it: the value the checks below judge
      // would not be the value that ships. The encode direction already reads
      // once; this is its twin.
      //
      // ⚠ **The REASSIGNMENT is what carries it**, not the two locals at the
      // call sites below — mutation says so: substituting either call site back
      // survives, removing this line does not. Every consumer after this point
      // reads a plain object, so none of them can reach the accessor again.
      //
      // A channel the decoder does not return keeps the matched one, by
      // `buildPath`'s rule for the encoder. The shape check below judges what
      // the decoder returned, so the plugin still names a missing `params`.
      const returned: Partial<ParamsSearch> = decoded;
      const returnedParams = returned.params;
      const decodedParams = returnedParams ?? params;
      const decodedSearch = returned.search ?? search;

      decoded = { params: decodedParams, search: decodedSearch };

      // The ONE boundary on this path where a value core is about to build a
      // state from came out of USER code (#1582). The matcher's own output above
      // needs no check — it is router-produced and plain by construction — but a
      // decoder may hand back anything: an array becomes `params {"0":"a"}`, a
      // string becomes `{"0":"o","1":"o",…}`, a `Map` or a prototyped object
      // becomes `{}`, and every one of those commits silently. Opt-in, like every
      // DX check: bare core registers nothing at the position, and the
      // behaviour is unchanged either way. The position names THIS entry point,
      // so a refusal blames `matchPath` rather than a seam the value flows
      // through later.
      runChecks(
        this.#deps.checks,
        POSITION["matchPath:decoded"],
        name,
        returnedParams,
      );

      // The channel half of the same boundary — always on, unlike the shape
      // check above. A decoder that moves a declared `?key` into the params bag
      // is REFUSED rather than repaired by the seam and shipped as if it had
      // been written correctly. Checked HERE as well as at the seam so the
      // message names the decoder rather than the chain it later flows through —
      // same single assertion, applied where the fault was actually authored.
      assertChannelCorrect(
        "matchPath",
        name,
        decodedParams,
        this.getQueryParams(name),
        "the `params` returned by this route's `decodeParams`",
      );
    } else {
      decoded = { params, search };
    }

    // Stages ① + ③ + the mode gate, one pass through the pipeline (nav-pipeline
    // Phase 2, step 2-2). `canonicalize` reaches the `forwardState` seam
    // through `port.resolveForward`, which IS `ctx.forwardState` — so a
    // search-schema interceptor validates the query on the URL→State path here
    // (the `routeSearch` argument is defined, marking this as a re-parse, not a
    // navigate), and the seam checks the channels on the way through. The
    // route's own default split (#1549), the default merge and the mode gate
    // (#1575) all happen once,
    // inside `canonicalize`, from the same read-model `navigate` uses.
    // ⚠ There is no stage ② on this path: the seam REFUSES a mis-channelled bag
    // rather than repairing one. A `forwardState` interceptor injecting a
    // declared query key into `result.params` throws here exactly as it does on
    // `navigate`.
    const canonical = canonicalize(
      this.#deps.port,
      name,
      decoded.params,
      decoded.search,
    );
    const routeName = canonical.name;

    // The canonical channels, ready for BOTH halves of the state: `canonical.path`
    // is path-only (the seam REFUSED any declared `?key` a plugin injection or a
    // decoder left in the params bag, and stage ③ layered the route's own
    // defaults under it, each slot in its own channel — #1549),
    // `canonical.query` is the full canonical query with the mode gate already
    // applied (#1575). Both are read from ONE object, so the
    // rebuilt `state.path` and the committed `state.search` cannot derive from
    // differently-merged bags (INVARIANTS makeState #6).
    assertShippedChannelCorrect(
      "matchPath",
      canonical.name,
      canonical.path,
      this.getQueryParams(canonical.name),
    );

    const routeParams = canonical.path;
    const forwardedSearch = canonical.query;

    let builtPath = path;

    if (opts.rewritePathOnMatch) {
      // Two-channel encode for the URL rebuild (RFC-4 M2 / #1548, §4): path slots
      // from `routeParams` (canonical, path-only), the query string from
      // `forwardedSearch` (the full canonical query) — never the raw matched
      // query — so the rebuilt `state.path` stays in step with `state.search`.
      // ⚑ The TWIN of the bind above (#1889). `routeName` is `canonical.name`,
      // which a plugin's `forwardState` interceptor may hand back as a
      // non-string, and every use of it coerces again — the local holds the
      // OBJECT, not a name.
      //
      // ⚠ What this bind closes here is the `typeof`/invoke pair, and NOT the
      // divergence that matters most at this site. Measured by sweeping the read
      // index (flip the answer after read N, N = 0…7): before the bind, flips 4
      // and 5 published a State named for one route and BUILT WITH ANOTHER
      // ROUTE'S ENCODER; after it, flips 3 and 4 still do. The window moved by
      // one read and did not close, because the surviving split is between the
      // ENCODER read and the read that produces the published `state.name` —
      // a different pair, and the criterion's "an object whose own fields
      // disagree" rather than a refusal on the way out.
      //
      // That residue is the terminal question #1883 owns, at a second door: this
      // one publishes a State whose `name` IS the interceptor's object. Recorded
      // here so the next reader does not take the bind for a closure it is not.
      try {
        const encoder = this.#store.config.encoders[routeName];
        // `buildPath`'s rule on both counts: the encoder gets a shallow copy of
        // each channel, so writing a channel's keys cannot reach
        // `state.params`, and a channel it does not return keeps the
        // canonical one. A route with no encoder names both channels as own
        // keys, because on `{}` the `??` below would read an ambient
        // `Object.prototype.params` / `.search`.
        const encoded: Partial<ParamsSearch> =
          typeof encoder === "function"
            ? encoder({
                params: { ...routeParams },
                search: { ...forwardedSearch },
              })
            : { params: routeParams, search: forwardedSearch };
        const ts = opts.trailingSlash;

        // Explicit two-channel build (RFC-4 M2 / #1548): path slots from
        // `encoded.params`, the query string from `encoded.search`. The channels
        // stay separate, so a `/coll/:id?id` collision keeps its path slot and
        // query twin independent — no single-bag reunification, no
        // search-wins-for-declared-query fixup.
        // ⚑ The narrowing is {@link narrowTrailingSlash}'s, shared with
        // `#getBuildPathOptions` — the rule has ONE home. The BAG is built here
        // rather than taken from that cache, and the difference is not stylistic:
        // `#getBuildPathOptions` caches its first input forever, and `opts` here
        // is whatever the caller of `RouterInternals.matchPath` passed. Feeding
        // it to the cache lets one doctored bag rewrite what
        // `router.buildPath()` prints for the rest of the router's life, while
        // `getOptions()` keeps reporting the real value.
        builtPath = this.#store.matcher.buildPath(
          routeName,
          encoded.params ?? routeParams,
          encoded.search ?? forwardedSearch,
          {
            trailingSlash: narrowTrailingSlash(ts),
            queryParamsMode: resolveQueryParamsMode(opts.queryParamsMode),
          },
        );

        // The value the narrowing drops, and this arc's own business: the
        // matcher never sees it, so it is read from the RAW option.
        if (resolveTrailingSlash(ts) === "preserve") {
          builtPath = matchSourceTrailingSlash(path, builtPath);
        }
      } catch {
        // The match already succeeded (route found, params decoded); only the
        // post-match path rewrite threw. Keep the source path un-rewritten
        // rather than discard a valid match (#1157, #3016). Opposite of the
        // parse side (#737): there a throw means "URL not understood" →
        // unmatched; here the URL WAS matched and only re-canonicalisation
        // failed.
        builtPath = path;
      }
    }

    // Stage ⑤b. `materialize` over `makeState` because the intent is ALREADY
    // canonical: `makeState` would re-run the default merge (idempotent, but a
    // wasted pass) and would rebuild the path when none is handed to it, which is
    // exactly the work ⑤a above just did. The generic rides through
    // (`matchPath<P>` → `materialize<P>` → `State<P>`), so a consumer's typed
    // params survive the migration.
    return materialize<P>(canonical, builtPath);
  }

  /**
   * Applies `forwardTo` and returns the resolved name with the CHAIN's defaults
   * layered under the caller's channels.
   *
   * Order, per channel: every forwarding HOP's defaults (the earliest hop wins),
   * then the caller's value on top. The TARGET route's own defaults are
   * deliberately NOT part of it — the body says why, and this summary must not
   * list them as a step.
   */
  forwardState<
    P extends Params = Params,
    S extends SearchParams = SearchParams,
  >(
    name: string,
    params: P,
    search?: S,
  ): { name: string; params: P; search: S } {
    // TARGET-route defaults are NOT applied here for EITHER channel — they are
    // merged strictly BELOW the user channels at the pipeline's single terminal
    // (`canonicalize`, reached alike by `makeState`, `matchPath` and
    // `buildPath`). Folded into this result, a target default would reach every
    // `forwardState` interceptor as a caller value and outrank what one injects
    // — `persistent-params-plugin` lets the caller's value beat its stored one,
    // so a `defaultSearch{page:1}` would replace a persisted `page`. So both
    // channels pass through as the user gave them: `search` stays
    // `resolvedSearch`, `params` stays the raw bag.
    //
    // The ONE default forwardState still merges is the forwardTo CHAIN's own
    // defaults (`#layerChainDefaults` in the forward branches): when `a` forwards
    // to `b`, `a`'s `defaultParams` fill in before the redirect and flow to `b`.
    // This canNOT move to the terminal — `canonicalize` sees only the RESOLVED
    // target `b` and cannot reconstruct source `a`'s defaults. Each of a hop's
    // slots keeps its own channel (`defaultParams` the path, `defaultSearch` the
    // query) whatever the target declares; #1548 retired #1570's routing by
    // the target's declaration, and a hop default naming a key the TARGET
    // declares with `?` is refused at the seam instead. Frozen empty search
    // singleton when absent.
    const resolvedSearch = (search ?? EMPTY_SEARCH) as S;

    if (hasOwn(this.#store.config.forwardFnMap, name)) {
      const dynamicForward = this.#store.config.forwardFnMap[name];
      // ⚑ `ownParams` — the resolver's own read, not the caller's bag (#2143).
      // The callback decided from it, so the URL has to be built from it too.
      const {
        target,
        chain,
        params: ownParams,
      } = this.#resolveDynamicForward(name, dynamicForward, params);

      return this.#layerChainDefaults(
        target,
        chain,
        ownParams as P,
        resolvedSearch,
      );
    }

    const staticForward = this.#store.resolvedForwardMap[name] ?? name;

    if (
      staticForward !== name &&
      hasOwn(this.#store.config.forwardFnMap, staticForward)
    ) {
      const targetDynamicForward =
        this.#store.config.forwardFnMap[staticForward];
      const {
        target,
        chain,
        params: ownParams,
      } = this.#resolveDynamicForward(
        staticForward,
        targetDynamicForward,
        params,
      );

      // The static prefix stops AT `staticForward` (it has no static forward of
      // its own), and the dynamic walk starts THERE — so the two halves
      // concatenate without repeating a hop.
      return this.#layerChainDefaults(
        target,
        [...this.#collectStaticChain(name), ...chain],
        ownParams as P,
        resolvedSearch,
      );
    }

    if (staticForward !== name) {
      return this.#layerChainDefaults(
        staticForward,
        this.#collectStaticChain(name),
        params,
        resolvedSearch,
      );
    }

    return {
      name,
      params,
      search: resolvedSearch,
    };
  }

  /**
   * Builds a RouteTreeState from an already-resolved route name and params.
   *
   * ⚠ Its ONE caller — `getPluginApi().buildNavigationState` — uses it as an
   * EXISTENCE probe and discards the object (`if (!ctx.buildStateResolved(…))
   * return;`). Since Phase 2 that entry point materialises its state from the
   * `Canonical`, so what this returns is built and dropped; what the caller
   * needs is the `undefined` arm, placed BEFORE `buildURL` because the matcher
   * throws on an unknown route while that entry point must answer `undefined`.
   * Whether this should therefore collapse into a `hasRoute`-shaped predicate is
   * an open question, not a settled design — the same dead-surface shape
   * coverage surfaced for `makeState`'s `skipFreeze` arm in Phase 4.
   */
  buildStateResolved(
    resolvedName: string,
    resolvedParams: Params,
  ): RouteTreeState | undefined {
    const segments = this.#store.matcher.getSegmentsByName(resolvedName);

    if (!segments) {
      return undefined;
    }

    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const meta = this.#store.matcher.getMetaByName(resolvedName)!;

    return createRouteState(
      // `resolvedParams` is path-only by the PRODUCER's contract, not by a repair
      // upstream: the seam refuses a declared `?key` in the params bag rather
      // than moving one out (stage ② is gone — #1548). The `search: {}`
      // placeholder threads nowhere; the caller discards this object.
      { segments, params: resolvedParams, search: {}, meta },
      resolvedName,
    );
  }

  // =========================================================================
  // Query operations
  // =========================================================================

  /**
   * Checks if a route is currently active.
   *
   * Two arms, `literal || destination` (#1573). The literal arm is the whole
   * predicate below, unchanged. The destination arm repeats THAT SAME predicate
   * on the full output of stage ① — the resolved terminal name together with
   * the forwarding chain's defaults, each hop's slot in its own channel — so a
   * `<Link to="alias">` reads active on the page it actually navigates to.
   *
   * It is a FALLBACK, never a pre-resolution: resolving before comparing would
   * send a section link (`users` forwarding to `users.list`) to the leaf and
   * darken it while a sibling descendant (`users.profile`) is active.
   *
   * It repeats the predicate on ①'s OUTPUT rather than substituting the name,
   * because the chain's `defaultParams` live on the forwarding SOURCE and are
   * layered by `forwardState` (#1566/#1570) — never by the forward map — and a
   * dynamic `forwardTo` is not in that map at all. Name substitution therefore
   * fixes neither, and it also carries no `search`, which is the channel a hop's
   * own `defaultSearch` lands in.
   */
  isActiveRoute(
    name: string,
    // Singletons, not fresh literals (#1589). `= {}` minted TWO throwaway objects
    // on every call — i.e. on every `<Link>` on every re-render across six
    // adapters — and the `search` one was worse than an allocation: being a fresh
    // `{}` it is neither `undefined` nor `EMPTY_SEARCH`, so it defeated
    // `canonicalize`'s own empty-query fast path and this predicate ran the full
    // merge + mode-gate tail every time. Measured: the flame graph showed
    // `withholdFilledSlots` and the drop-sink getter live under a route with
    // nothing to withhold and nothing to drop.
    params: Params = EMPTY_PARAMS,
    searchArg: SearchParams = EMPTY_SEARCH,
    strictEquality = false,
    ignoreQueryParams = true,
  ): boolean {
    if (
      this.#matchesActiveState(
        name,
        params,
        searchArg,
        strictEquality,
        ignoreQueryParams,
      )
    ) {
      return true;
    }

    // O(1) gate: only a route that actually forwards can have a second arm.
    // Every `<Link>` in six adapters runs this predicate on every render, so a
    // non-forwarding route must not pay for the arm at all.
    //
    // TREE-WIDE first, per-route second (#1595). The two maps below are
    // `Object.create(null)` dictionaries — V8 keeps those in dictionary mode
    // whatever their size, empty ones included — and the pair of lookups measured
    // ~14 ns, i.e. 1.75x this predicate's pre-pipeline cost on the shape that
    // reaches here: an INACTIVE link, which is most links on a page. The cost is
    // not the `Object.hasOwn` form (replacing it with a plain property read
    // measured identical) but touching the dictionaries at all, so the fix is to
    // not touch them when no route in the tree forwards. `hasAnyForward` is
    // maintained beside `resolvedForwardMap`, never separately.
    if (!this.#store.hasAnyForward) {
      return false;
    }

    // ONE read of the name, and it is the read the two lookups below share
    // (#1946). `hasOwn(map, name)` runs `ToPropertyKey`, so asking twice asks
    // the same question twice of a value whose `toString` is application code:
    // it can answer one map and then the other, and it can throw — into the
    // render this predicate promises never to throw into. The gate sits OUTSIDE
    // both protected regions: after `#matchesActiveState` has returned, and
    // before the `forwardState` try below. Neither boundary reaches it.
    let forwardKey: string;

    try {
      forwardKey =
        typeof name === "string"
          ? name
          : // Reached only when the value is NOT a string; the rule reads the
            // declared type, which is exactly what this line distrusts.
            // eslint-disable-next-line unicorn/no-useless-coercion -- see above
            String(name);
    } catch {
      return false;
    }

    if (
      !hasOwn(this.#store.config.forwardMap, forwardKey) &&
      !hasOwn(this.#store.config.forwardFnMap, forwardKey)
    ) {
      return false;
    }

    let forwarded;

    try {
      // The NAMESPACE primitive, not the interceptable seam: a predicate on the
      // render path must not run the plugin interceptor chain once per `<Link>`.
      forwarded = this.forwardState(name, params, searchArg);
    } catch (error) {
      // A dynamic `forwardTo` is user code and may throw. A predicate answers,
      // it never throws from inside a render — same policy as `canNavigateTo`
      // on a throwing guard (#959): honest `false` plus an operational log.
      this.#deps.logger.warn(
        "router.isActiveRoute",
        `Dynamic forwardTo of route "${describeRouteName(name)}" threw while resolving the active-link destination; treating the link as inactive.`,
        error,
      );

      return false;
    }

    // No `forwarded.name === name` guard: the O(1) gate above already proved the
    // route forwards, and a self-returning dynamic callback throws on the cycle
    // check before `forwardState` can hand one back — so the terminal name is
    // always a different route (measured; the branch was unreachable).
    return this.#matchesActiveState(
      forwarded.name,
      forwarded.params,
      forwarded.search,
      strictEquality,
      ignoreQueryParams,
    );
  }

  getMetaForState(
    name: string,
  ): Record<string, Record<string, "url" | "query">> | undefined {
    return this.#store.matcher.hasRoute(name)
      ? this.#store.matcher.getMetaByName(name)
      : undefined;
  }

  getUrlParams(name: string): readonly string[] {
    return urlParamsOf(this.#store, name);
  }

  /**
   * Declared query param names of a route (`?a&b` across its segments,
   * ancestors included) that are NOT also path params — the query-channel twin
   * of {@link getUrlParams}. THE registry that classifies (#1556): the
   * always-on channel guard and the literal form's default withholding ask it
   * which channel owns a key. The URL build prints from the same declarations
   * unsubtracted, and the mode gate reads them that way too
   * ({@link getPrintedQueryParams}, #1932). The slot IS the channel (#1548), so
   * this registry classifies and nothing routes. A colliding name
   * (`/items/:id?id` — legal under M2, the channels coexist) is path-owned:
   * excluding it here keeps the guard from refusing the path slot's value in
   * `params`. Same cache lifecycle: cleared on every matcher rebuild.
   *
   * Reads the matcher's `declaredQueryParams` — the SAME registry the
   * query-string build uses — rather than walking `matchSegments` (#1556). The
   * segment walk missed the ROOT node's `?`-declarations (`setRootPath("?a&b")`,
   * how persistent-params declares its keys), because the root is captured
   * separately at `registerTree` and never appears in `matchSegments`. That
   * made a root-declared key print as query but classify as a path param: it
   * landed in `state.params`, vanished from `state.path` on the intent side,
   * and no `isActiveRoute` spelling matched a link to the active page. One
   * registration stands behind both questions, so neither can drift from what
   * the route declares.
   */
  getQueryParams(name: string): readonly string[] {
    return queryParamsOf(this.#store, name);
  }

  /**
   * The same declarations AS PRINTED — the collision left in (#1932). See
   * {@link printedQueryParamsFor} for why one registry cannot answer both
   * questions, and `pipeline/port.ts` for which consumer reads which.
   */
  getPrintedQueryParams(name: string): readonly string[] {
    return printedQueryParamsFor(this.#store.matcher, name);
  }

  getStore(): RoutesStore<Dependencies> {
    return this.#store;
  }

  /**
   * The pipeline's read-model, for entry points that live on the FACADE rather
   * than in a namespace (`canNavigateTo`). The port is created during wiring,
   * after `registerInternals` has already run, so the facade cannot hold it —
   * it reaches it through the namespace that does, exactly as the resolver
   * itself reaches the store through {@link getStore}.
   */
  getPort(): RouteResolver {
    return this.#deps.port;
  }

  /**
   * The literal arm of {@link isActiveRoute} — unchanged by #1573.
   *
   * Safe boundary (#1577): both branches below READ the caller's bags — since
   * nav-pipeline Phase 2 step 2-5 through `canonicalize` in its literal form,
   * which walks `params` key by key, and then again in the descendant branch's
   * channel-by-channel `paramsMatch` — so an accessor-backed key, a `Proxy` or a
   * framework's reactive object throws HERE, on the render path. The
   * predicate's
   * stated policy is that it answers and never throws from inside a render (see
   * the `forwardState` wrap below), and #1573 implemented that for the
   * destination arm only. One boundary around the whole walk rather than a
   * `try` per read —
   * the same shape `isParams` took for the same class of hostile input (#1052).
   */
  #matchesActiveState(
    name: string,
    params: Params,
    searchArg: SearchParams,
    strictEquality: boolean,
    ignoreQueryParams: boolean,
  ): boolean {
    try {
      return this.#matchesActiveStateUnsafe(
        name,
        params,
        searchArg,
        strictEquality,
        ignoreQueryParams,
      );
    } catch (error) {
      this.#deps.logger.warn(
        "router.isActiveRoute",
        `Reading the arguments for route "${describeRouteName(name)}" threw while resolving the active-link state; treating the link as inactive.`,
        error,
      );

      return false;
    }
  }

  #matchesActiveStateUnsafe(
    name: string,
    params: Params,
    searchArg: SearchParams,
    strictEquality: boolean,
    ignoreQueryParams: boolean,
  ): boolean {
    // Note: empty string check is handled by Router.ts facade
    const activeState = this.#deps.getState();

    if (!activeState) {
      return false;
    }

    const activeName = activeState.name;

    // Fast path: check if routes are related before expensive operations
    if (
      activeName !== name &&
      !activeName.startsWith(`${name}.`) &&
      !name.startsWith(`${activeName}.`)
    ) {
      return false;
    }

    // The comparison target, built by the SAME pipeline every producer uses
    // (nav-pipeline Phase 2, step 2-5) — in the LITERAL form: this predicate asks
    // about the route it was NAMED. `forwardTo` is resolved by the caller's
    // second arm (`isActiveRoute`), through the NON-interceptable namespace
    // primitive, and `{ resolveForward: false }` is what keeps it that way here:
    // the literal form never touches the port, so a plugin's interceptor chain
    // does not run once per `<Link>` per render.
    //
    // ⚠ No stage ② at this point either — the rule is stated at the
    // `canonicalize` call above. What it means HERE: a declared query key handed
    // in the `params` bag is not moved to the query channel before comparison:
    // the default arm ignores the query, and `ignoreQueryParams: false` judges
    // the location the bag prints, which lacks the key and any `defaultSearch`
    // value it withholds (the ⚠ below). Channel-correctness is the caller's
    // contract, exactly as for `navigate` (which throws on that shape) and
    // `buildPath` (which prints without it).
    const canonical = canonicalize(this.#deps.port, name, params, searchArg, {
      resolveForward: false,
    });

    // Exact match case. Path "" skips the URL build — `areStatesEqual` compares
    // channels and never reads the URL.
    if (strictEquality || activeName === name) {
      // Pending (#1589): the state exists for the length of one comparison.
      // `areStatesEqual` reads `.name` / `.params` / `.search` and nothing else,
      // so freezing it buys a guarantee no one can observe. The CHANNELS are
      // still frozen, and they are the part that matters (canonicalize invariant
      // #4): `query` leaves `canonicalize` frozen, and `params` is frozen by
      // `buildState`, the builder `materializePending` shares with
      // `materialize`. Measured at 926 µs, ~5 % of this benchmark.
      const pending = materializePending(canonical, "");

      // The PATH channel is asked with `ignoreQueryParams: true` WHATEVER the
      // caller passed: that polarity compares the route's DECLARED path params,
      // i.e. the location. The other answers state IDENTITY over the whole
      // `params` bag (#515 / #478) — a different question, and borrowing it made
      // this predicate contradict itself (#1978).
      //
      // What the flag reaches, and what the two arms share, is DERIVED —
      // `tests/functional/is-active-route-scope-authority-1978.test.ts`.
      //
      // ⚠ A DECLARED query name spelled into the params bag is not the inert
      // key this is about: it WITHHOLDS a `defaultSearch` for that slot, so the
      // href loses `?name=value` and the answer is `false`. Pinned by "honours
      // a query default the params-bag twin withholds".
      if (!this.#deps.areStatesEqual(pending, activeState, true)) {
        return false;
      }

      if (!locationParamsMatch(canonical.path, activeState.params)) {
        return false;
      }

      // By EQUALITY rather than the subset above: an ancestor link legitimately
      // says less than the state, a link to THIS route does not.
      return (
        ignoreQueryParams ||
        recordsShallowEqual(pending.search, activeState.search)
      );
    }

    // The fast path above lets through three relations: exact (handled in
    // the previous block), `activeName` descendant of `name`, and `name`
    // descendant of `activeName`. Only the first two count as "active" —
    // a link pointing DEEPER than the current state is a navigation option,
    // not an active state. Reject the descendant-of-active case explicitly.
    if (!activeName.startsWith(`${name}.`)) {
      return false;
    }

    // Hierarchical check: activeState is a descendant of target (name). Compared
    // CHANNEL BY CHANNEL (step 2-5) instead of over one recombined bag: the
    // canonical target already carries the route's defaults, each merged under
    // the caller's value in the channel its own SLOT names (#1549), so the
    // separate `paramsMatchExcluding` passes over `defaultParams` /
    // `defaultSearch` are not needed — a default that survived into
    // `canonical` is exactly a default the caller did not override.
    //
    // Restricted to the keys the COMMITTED STATE carries (#1978) — the same call
    // the exact arm above makes.
    if (!locationParamsMatch(canonical.path, activeState.params)) {
      return false;
    }

    // The query channel obeys `ignoreQueryParams`, the same flag the exact arm
    // hands to `areStatesEqual`. The recombined-bag form could not: it folded
    // query into the path bag before matching, so an ancestor link compared its
    // query even when the caller asked to ignore it — the two arms disagreed
    // about the flag.
    if (
      !ignoreQueryParams &&
      !paramsMatch(canonical.query, activeState.search)
    ) {
      return false;
    }

    return true;
  }

  /**
   * Every node on a `forwardTo` chain that FORWARDS, in walk order — the
   * terminal is excluded (its own defaults belong to the state builder, #1549).
   * `forwardMap` is proven acyclic at registration (`refreshForwardMap` runs
   * `resolveForwardChain`, which throws on a cycle), so the walk terminates.
   */
  #collectStaticChain(name: string): string[] {
    const chain: string[] = [];
    let current = name;

    while (hasOwn(this.#store.config.forwardMap, current)) {
      chain.push(current);
      current = this.#store.config.forwardMap[current];
    }

    return chain;
  }

  /**
   * Layers the defaults of every forwarding hop UNDER the caller's channels.
   * Folding in walk order makes an EARLIER hop win over a later one (each merge
   * puts the next hop's defaults below what is already accumulated), and the
   * caller wins over all of them. Only the entered route was consulted before,
   * so a default declared on an intermediate hop never reached the target and
   * a required slot was left empty (#1566).
   *
   * Each slot IS its channel: a hop's `defaultParams` is the path channel and
   * its `defaultSearch` the query channel, whatever the resolved target
   * declares. A hop's `defaultParams` naming a key the TARGET declares with `?`
   * is refused at the `forwardState` seam, where the target is finally known.
   *
   * (#1570 routed this fold by the target's declaration for one release;
   * #1548 retired that with the rest of stage ②. The body below records
   * why — it is not repeated here, and the retired rule is not restated in the
   * present tense above it.)
   */
  #layerChainDefaults<
    P extends Params = Params,
    S extends SearchParams = SearchParams,
  >(
    target: string,
    chain: readonly string[],
    params: P,
    search: S,
  ): { name: string; params: P; search: S } {
    let hopDefaults: Params | undefined;
    let hopSearchDefaults: SearchParams | undefined;

    for (const routeName of chain) {
      // `undefined` is absence on both sides (#1550 / #1551): a source default
      // carrying `undefined` must not ride out of `forwardState` as an own key.
      hopDefaults = mergeDefined(
        this.#store.config.defaultParams[routeName] as Params | undefined,
        hopDefaults,
      );
      // A hop's `defaultSearch` folds here beside `defaultParams` (#1549), and
      // the symmetry is the point: each slot has to mean the same thing on a
      // forwarding node and on a terminal, so neither can be live in one
      // position and silently inert in the other.
      hopSearchDefaults = mergeDefined(
        this.#store.config.defaultSearch[routeName] as SearchParams | undefined,
        hopSearchDefaults,
      );
    }

    // Each slot IS its channel — no split, here or anywhere else. A hop's
    // `defaultParams` is the path channel and its `defaultSearch` the query
    // channel, whatever the resolved target declares.
    //
    // Routing the fold by the TARGET's declaration instead, on the argument
    // that a hop "can only spell a default in `defaultParams`", is false on its
    // face — the fold reads `defaultSearch` two lines above — and does real
    // damage: a hop author cannot tell which channel their own config lands in
    // without reading a target that a `forwardTo` CALLBACK may not determine
    // until navigation time. Instead
    // they can: the slot they wrote is the channel they get.
    //
    // A hop whose `defaultParams` names a key the TARGET declares with `?` is
    // still caught — not here, but at the `forwardState` seam, where the target
    // is finally known and the check can name both routes. Registration cannot
    // see it (a dynamic `forwardTo` has no target yet), which is exactly why
    // that check lives at resolution rather than being guessed here.
    // No cross-channel withholding any more, and its removal is the point.
    // #1570 needed it because the split put a caller's params-twin and the
    // query half of the same default in DIFFERENT bags, where no merge ranks
    // them — so the default had to be withheld by hand or it won. Nothing is
    // split now: a key in the caller's `params` and a key in the chain's
    // `search` are different channels holding different names, because a caller
    // who puts a declared query name in `params` is refused outright. Each
    // channel merges against its own default and nothing has to look sideways.

    return {
      name: target,
      // ⚑ `normalizeChannel` on the way out, and it is what #1848 pinned. On a
      // hop carrying NO defaults the merge hands the caller's own bag straight
      // back, and this is what stops it reaching every `forwardState`
      // interceptor — a public seam `persistent-params-plugin` sits on. These
      // bags are accessor-backed in practice without anyone writing a getter
      // (Vue `reactive()`, Svelte `$props()`).
      //
      // ⚠ Measured by mutation: removing it reds both cells of
      // `hop-bag-read-once-1848`. A short-circuit around the merge on an absent
      // default buys nothing — that arm returns its argument.
      params: normalizeChannel(
        mergeDefined<P>(hopDefaults as P | undefined, params),
        EMPTY_PARAMS,
      ),
      // `mergeDefined`, not a spread: an explicit `undefined` from the caller is
      // ABSENCE (#1550 / #1551), so it must not delete the hop default.
      search: normalizeChannel(
        mergeDefined<S>(hopSearchDefaults as S | undefined, search),
        EMPTY_SEARCH,
      ),
    };
  }

  #getBuildPathOptions(options?: AnyOptions): CachedBuildPathOpts {
    // Stryker disable next-line BlockStatement: equivalent — cache short-circuit; emptying the early-return rebuilds the identical buildPath options (deterministic) and re-caches them. (ConditionalExpression stays live: `→false` always rebuilds but a real consumer test pins the cached identity.)
    if (this.#cachedBuildPathOpts) {
      /* v8 ignore next 5 -- @preserve: dev assertion guarding a future caller that passes per-call varying options; the sole caller (Router.buildPath, always via this.#options.get()) passes the same frozen per-instance options object, so this branch is unreachable through the public API by construction (#957) */
      if (options !== this.#cachedOptionsSource) {
        this.#deps.logger.warn(
          "router.buildPath",
          "`options` differs from the cached source reference; router options are immutable per router instance, so the first-cached buildPath options are reused (#957).",
        );
      }

      return this.#cachedBuildPathOpts;
    }

    this.#cachedOptionsSource = options;

    this.#cachedBuildPathOpts = freeze({
      trailingSlash: narrowTrailingSlash(options?.trailingSlash),
      queryParamsMode: resolveQueryParamsMode(options?.queryParamsMode),
    });

    return this.#cachedBuildPathOpts;
  }

  #resolveDynamicForward(
    startName: string,
    startFn: ForwardToCallback<Dependencies>,
    callerParams: Params,
  ): { target: string; chain: string[]; params: Params } {
    // ⚑ ONE read of the caller's bag, taken BEFORE the first callback is
    // consulted, and RETURNED so the hop defaults layer over the same object
    // (#2143). The callback picks the destination from what it reads here and
    // `#layerChainDefaults` prints the URL from what it reads there — two
    // questions of an application-owned bag, and a value that answered
    // differently between them chose one route and shipped another. Measured
    // through the plugin seam: the callback saw `id: "1"` and `{ id: "999" }`
    // came back; through `isActiveRoute`, a `<Link>` pointing exactly where the
    // user already stood reported itself inactive.
    //
    // ⚠ Here rather than in `forwardState`, so the copy is paid ONLY on the
    // branches that consult a callback. A route that does not forward reaches
    // no reader at all through that seam and keeps handing its container back
    // by identity — the #2134 measurement, pinned by
    // `handed-out-containers-1957`.
    const params = adoptChannel(callerParams);
    const visited = new Set<string>([startName]);
    // Every node that forwards, in walk order — `startName` does by definition.
    // The terminal is never pushed, so the caller can layer hop defaults without
    // pulling in the target's (#1566/#1549).
    const chain: string[] = [startName];

    let current = startFn(this.#deps.getDependency, params);
    let depth = 0;
    const MAX_DEPTH = 100;

    refuseAsyncForward(current, startName);

    if (typeof current !== "string") {
      throw atRouter.type`forwardTo callback must return a string, got ${typeof current}`;
    }

    while (depth < MAX_DEPTH) {
      if (this.#store.matcher.getSegmentsByName(current) === undefined) {
        throw atRouter.plain`Route "${current}" does not exist`;
      }

      if (visited.has(current)) {
        const cycle = [...visited, current].join(" → ");

        throw atRouter.plain`Circular forwardTo: ${cycle}`;
      }

      visited.add(current);

      if (hasOwn(this.#store.config.forwardFnMap, current)) {
        const fn = this.#store.config.forwardFnMap[
          current
        ] as ForwardToCallback<Dependencies>;

        chain.push(current);

        const answer = fn(this.#deps.getDependency, params);

        refuseAsyncForward(answer, current);
        current = answer;
        depth++;
        continue;
      }

      const staticForward = this.#store.config.forwardMap[current];

      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (staticForward !== undefined) {
        chain.push(current);
        current = staticForward;
        depth++;
        continue;
      }

      return { target: current, chain, params };
    }

    throw atRouter.plain`forwardTo exceeds maximum depth of ${MAX_DEPTH}`;
  }
}
