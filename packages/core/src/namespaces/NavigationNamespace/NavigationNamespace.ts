import { findMisChanneledKey, misChanneledKeyMessage } from "../../channels";
import {
  constants,
  DEFAULT_TRANSITION,
  EMPTY_PARAMS,
  EMPTY_SEARCH,
  errorCodes,
} from "../../constants";
import { adoptForeignBag, freezeStateShell } from "../../helpers";
import { RouterError, freezeThrownError, raiser } from "../../RouterError";
import {
  CACHED_NOT_STARTED_REJECTION,
  CACHED_PRE_BOOT_COMMIT_REJECTION,
  isAsyncResult,
  isExpectedRejection,
  PRE_SUPPRESSED,
} from "./constants";
import { executeNavigation } from "./transition/executeNavigation";
import {
  navigateToNotFound,
  revalidateToNotFound,
} from "./transition/navigateToNotFound";

import type {
  NavigationOptions,
  Params,
  SearchParams,
  State,
} from "../../types";
import type { NavigationDependencies } from "./types";

const atNavigateToState = raiser("router", "navigateToState");
const atNavigateToDefault = raiser("router", "navigateToDefault");

/**
 * The navigation entry points, their fire-and-forget checkpoint and the DI bag —
 * and NO per-navigation state: the controller is a field of the plan the machine
 * carries (#1684), the supersession token is the plan's identity (#1664).
 *
 * Performance: navigate() runs optimistically synchronously — guards run inline
 * until one returns a Promise — so the common case pays for no Promise and no
 * AbortController.
 */
export class NavigationNamespace {
  #deps!: NavigationDependencies;
  #onSuppressed!: (error: unknown) => void;

  // Depth of the PRE-START window — see `#prepare`. Interim form of what
  // becomes a machine state in the state-ownership plan (§10, phase 4).
  #preparingDepth = 0;

  // Depth of the 404 door — see `isCommittingNotFound`.
  #notFoundDepth = 0;

  // =========================================================================
  // Dependency injection
  // =========================================================================

  setDependencies(deps: NavigationDependencies): void {
    this.#deps = deps;
    // Built once here rather than per call: the closure needs THIS router's
    // logger, so it cannot be static, and `setDependencies` runs exactly once,
    // at wiring (#1331).
    this.#onSuppressed = (error: unknown): void => {
      if (isExpectedRejection(error)) {
        return;
      }

      // Bare `router`: `#settle` hands this one closure the promise of every
      // entry point that returns one, so it cannot name the call (#2821).
      deps.logger.error("router", "Unexpected navigation error", error);
    };
  }

  // =========================================================================
  // Instance methods
  // =========================================================================

  navigate(
    name: string,
    params: Params,
    search: SearchParams | undefined,
    opts: NavigationOptions,
  ): State | Promise<State> {
    return this.#settle(this.#navigate(name, params, search, opts));
  }

  /**
   * Navigate to a fully-built `State` directly, skipping `buildNavigateState`
   * (forwardState + buildPath + meta lookup). Used by URL plugins after they
   * have already produced a `State` from a browser-initiated event via
   * `api.matchPath(url)` — see issue #525.
   *
   * Semantics vs. `navigate(name, params, search, opts)`:
   * - `forwardState` is NOT re-applied. matchPath already runs it; reapplying
   *   is redundant in the idempotent case and can race in the dynamic case.
   * - The URL is NOT re-printed. The caller's `state.path` is used as-is — so
   *   `trailingSlash:"preserve"` matchedState paths flow through unchanged
   *   (closes #525 Q2); the URL the user navigated to is the source of truth
   *   for this code path.
   * - All other pipeline steps run unchanged: SAME_STATES check, FSM
   *   transition, guards, `subscribeLeave`, `completeTransition`,
   *   plugin lifecycle hooks.
   */
  navigateToState(
    state: State,
    opts: NavigationOptions,
  ): State | Promise<State> {
    return this.#settle(this.#navigateToState(state, opts));
  }

  navigateToDefault(opts: NavigationOptions): State | Promise<State> {
    return this.#settle(this.#navigateToDefault(opts));
  }

  /**
   * A rejection the facade raises before it reaches `navigate` — the caller's
   * params bag throwing as it is read — leaves through `navigate`'s own
   * checkpoint.
   */
  settleRejection(error: unknown): State | Promise<State> {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- preserve the original throw shape from the caller's own accessor
    return this.#settle(Promise.reject(error));
  }

  navigateToNotFound(path: string): State {
    this.#notFoundDepth++;

    try {
      return navigateToNotFound(this.#deps, path);
    } finally {
      this.#notFoundDepth--;
    }
  }

  /**
   * Is the 404 door on the stack? It asks the departing route's `canDeactivate`
   * between reading `fromState` and committing (#1643), with no emit on the
   * stack, so `Router.#assertNotReentrant` reads this to refuse a navigation a
   * consulted guard starts (#2786). The rest of the door's application code
   * runs in the logger's window or in the dispatch, which the ban asks first.
   */
  isCommittingNotFound(): boolean {
    return this.#notFoundDepth > 0;
  }

  revalidateToNotFound(path: string): State {
    return revalidateToNotFound(this.#deps, path);
  }

  /**
   * Is a navigation between its entry point and its announce — the PRE-START
   * window (#1610)?
   *
   * Exactly two stretches raise `#preparingDepth`, and both run application code
   * before `TRANSITION_START`: `buildNavigateState` (the `forwardState`
   * interceptor chain, a dynamic `forwardTo`, a route's `encodeParams` — but
   * NOT `decodeParams`, which serves the URL→state direction and prepares no
   * navigation) and `resolveDefault` (each of the
   * three default options may be a dependency-resolved callback). Other
   * application code runs before the announce too: `abortPreviousNavigation`'s
   * `CANCEL` action, whose abort and emit the dispatch depth counts (#2778),
   * the logger's callback, a window of its own (#2786), and — counted by no
   * window — accessor reads of the caller's `params`, `opts` and `signal`. The
   * dispatch depth is why the reentrancy ban missed this window: it keys off
   * the emitter, and there has been no emit yet.
   *
   * A DEPTH raised inline, not a boolean set by a wrapper: the wrapper allocated
   * a closure per navigation on the #307 hot path. Each site lowers it in a
   * `finally`; `INVARIANTS.md` "Reentrancy & dispatch" row 4 says why.
   *
   * Read by `Router.#assertNotReentrant` beside `EventBus.isProcessing()` and
   * the logger's window; between them they span the windows where application
   * code runs inside a navigation core has not finished setting up, except the
   * accessor reads above. A guard the pipeline runs is in none of them, for
   * the reason the same row gives.
   *
   * Interim form — pre-start becoming a STATE of the machine absorbs it, and a
   * nested navigation is then an ordinary supersede needing no marker.
   */
  isPreparing(): boolean {
    return this.#preparingDepth > 0;
  }

  /**
   * The producer's own fire-and-forget guarantee (#721): whatever leaves a
   * public method here is safe to drop on the floor.
   *
   * ONE checkpoint per public method, deliberately — not a `.catch()` at each of
   * its return sites. A forgotten site is invisible until it leaks; a
   * single choke point cannot be forgotten. And the
   * discriminator is the returned VALUE's identity, not a flag the facade reads
   * afterwards: `PRE_SUPPRESSED` promises already carry a module-load handler, so
   * re-suppressing them buys nothing and costs a derived promise.
   *
   * A synchronously-returned `State` passes through: there is no rejection to
   * suppress, and its caller builds the promise — `Router.#asPromise` with
   * `Promise.resolve`, `RouterLifecycleNamespace.start` with `await`.
   *
   * A promise leaves as the class the global name `Promise` holds at the call,
   * and the handler goes on what leaves (#3106): `Promise.resolve` hands core's
   * own promise back by identity when that is already its class, and the
   * replacement's adoption of it otherwise.
   */
  #settle(result: State | Promise<State>): State | Promise<State> {
    if (!isAsyncResult(result)) {
      return result;
    }

    const promise = Promise.resolve(result);

    if (!PRE_SUPPRESSED.has(promise)) {
      promise.catch(this.#onSuppressed);
    }

    return promise;
  }

  /**
   * `navigate`'s body, minus the fire-and-forget checkpoint.
   *
   * Split out because `navigateToDefault` delegates HERE, not to the public
   * method: routing it through `navigate` would run `#settle` twice per default
   * navigation and attach a second, pointless `.catch()` — an extra derived
   * promise on a path that has none today.
   */
  #navigate(
    name: string,
    params: Params,
    search: SearchParams | undefined,
    opts: NavigationOptions,
  ): State | Promise<State> {
    const deps = this.#deps;

    // Fast-path sync rejections: cached error + cached Promise.reject.
    // No allocations, no throw/catch overhead; `#settle` recognises the
    // singleton by identity and skips its `.catch()`.
    if (!deps.canNavigate()) {
      // The boot WINDOW gets its own sentence (#1647): the bare code reads as
      // "you forgot to call start()" while the caller is inside start() — a
      // start interceptor navigating before `next()`. Selected here rather than
      // refused on the facade, because the refusal is already decided one line
      // up and the boot itself never lands in this branch.
      return deps.isStarting()
        ? CACHED_PRE_BOOT_COMMIT_REJECTION
        : CACHED_NOT_STARTED_REJECTION;
    }

    let toState: State | undefined;

    // PRE-START window (#1610) — user code runs in here, before any emit. See
    // `isPreparing`. The `finally` is load-bearing: the early refusals exit
    // through it too.
    this.#preparingDepth++;

    try {
      toState = deps.buildNavigateState(name, params, search);
    } catch (error) {
      // Live region, covered: the always-on channel guard (#1572) throws from
      // core's own `buildNavigateState`, so this is not a validator-only path.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- preserve original throw shape from user-provided buildNavigateState
      return Promise.reject(error);
    } finally {
      this.#preparingDepth--;
    }

    if (!toState) {
      // ⚑ FRESH, not a shared singleton (#1785). The name is in hand here, and
      // `routeName` is the field a consumer branching on `ROUTE_NOT_FOUND` reads
      // in order to retry — a module-level frozen error is shared by every
      // caller and can therefore carry nobody's. The sibling door one screen up
      // already allocates for exactly this reason.
      //
      // ⚠ **This gives up #1184's zero-allocation fast path on THIS arc, and
      // that is deliberate rather than overlooked.** #1184 is a `[core][test]`
      // issue — it pinned the singletons because losing them silently was
      // possible, not because the arc must never allocate. The two it still
      // guards, `SAME_STATES` and `ROUTER_NOT_STARTED`, have no per-call name to
      // carry and stay shared; `SAME_STATES` is also the only one on a
      // user-rate path (re-clicking the active link), while arriving here means
      // the application named a route it never registered. No gated benchmark
      // covers this arc.
      //
      // ⚠ It also leaves `PRE_SUPPRESSED`, which is not a hole in #721: `#settle`
      // attaches the handler to exactly the promises that are NOT in that set,
      // so the guarantee is held by the checkpoint rather than by the constant's
      // identity. Pinned by the un-awaited cell in `navigate/error-context`.
      const notFound = freezeThrownError(
        new RouterError(errorCodes.ROUTE_NOT_FOUND, { routeName: name }),
      );

      deps.emitTransitionError(undefined, deps.getState(), notFound);

      return Promise.reject(notFound);
    }

    return executeNavigation(this.#deps, toState, opts);
  }

  /**
   * Commits a `State` the caller already holds, instead of building one.
   *
   * ⚑ **The handed pair is AUTHORITATIVE, and neither half is derived from the
   * other.** `state.path` may belong to a route other than `state.name`, which
   * is why the guards below ask about the NAME and about the CHANNEL, and why
   * nothing here asks whether the path is the name's own. INVARIANTS
   * "forwardState / Route Forwarding" row 9 owns that rule, the shapes core
   * itself commits and the measurements behind them;
   * `getRoutesApi/replaceRoutes.test.ts` owns the regression control.
   */
  #navigateToState(
    state: State,
    opts: NavigationOptions,
  ): State | Promise<State> {
    const deps = this.#deps;

    if (!deps.canNavigate()) {
      // Boot-window sentence, as in `#navigate` above (#1647).
      return deps.isStarting()
        ? CACHED_PRE_BOOT_COMMIT_REJECTION
        : CACHED_NOT_STARTED_REJECTION;
    }

    // ⚑ ONE read of the caller's name (#2085), taken above every consumer.
    // The State is a plugin's, so each read is a call into application code —
    // and three consumers below need the answer: the existence check, the P3
    // channel registry, and the copy that COMMITS. Asking them separately lets
    // the door commit a route it never checked.
    const name = state.name;

    // Reject states whose route no longer exists (e.g. the route tree was
    // mutated between matchPath and navigateToState). UNKNOWN_ROUTE is
    // structurally legal — it is the navigateToNotFound output shape.
    if (name !== constants.UNKNOWN_ROUTE && !deps.hasRoute(name)) {
      const err = freezeThrownError(
        new RouterError(errorCodes.ROUTE_NOT_FOUND, { routeName: name }),
      );

      deps.emitTransitionError(undefined, deps.getState(), err);

      // A FRESH reject (it carries `routeName`), so it is deliberately NOT in
      // `PRE_SUPPRESSED` and `#settle` will attach its `.catch()`. Adding it to
      // that set — the modern shape of the mistake that caused #721 — would skip
      // suppression on a promise nobody else handles and leak it.
      return Promise.reject(err);
    }

    // Channel guard, position P3 (#1572). `navigateToState` is the ONE producer
    // that takes a ready-made `State` instead of a `params` argument, so the
    // predicate reads `state.params ∩ queryNames(state.name)`. What it commits
    // becomes `getState()`, so a pre-M2 layout would be silent corruption: the
    // key sits in `state.params` and never reaches `state.path`.
    //
    // Costs nothing on healthy flows — a state produced by core (`matchPath`,
    // `makeState`) is channel-correct by construction, so the predicate is
    // empty on every popstate / memory-restore / SSR-hydration commit. `start()`
    // commits THROUGH here (`RouterLifecycleNamespace`), which is why the guard
    // lives in the namespace rather than on the plugin-API door.
    //
    // Rejects rather than throwing, mirroring the ROUTE_NOT_FOUND guard above:
    // this method returns `Promise<State>` and its URL-plugin callers invoke it
    // from popstate handlers, where a new synchronous throw would be a change
    // of failure shape rather than a new failure.
    const misChanneled = findMisChanneledKey(
      state.params,
      deps.getQueryParams(name),
    );

    if (misChanneled !== undefined) {
      const err = atNavigateToState.code(errorCodes.WRONG_CHANNEL, {
        routeName: name,
      })`${misChanneledKeyMessage(name, misChanneled, "`state.params`")}`;

      deps.emitTransitionError(undefined, deps.getState(), err);

      return Promise.reject(err);
    }

    // The pipeline gets core's own copy of the state a PLUGIN handed in: the
    // shape `materialize` produces, `transition` included (#1976), and a fresh
    // `context` that plugin claim writes go into. It is sealed before it leaves
    // (below); the commit builds a second state rather than writing into it.
    //
    // ⚑ Both channels are committed as core's OWN frozen copies (#1792). The
    // argument is a State a PLUGIN built, so its bags belong to the caller: the
    // shell carrying them by reference would leave the committed `state.search`
    // writable through a reference the plugin still holds, so any later mutation
    // lands in the committed state.
    //
    // ⚠ ONE idiom for both, deliberately. Running `params` through
    // `normalizeChannel` and `search` through a spread makes the two channels
    // disagree about symbol-keyed entries — dropped from one, kept in the other.
    // Same call, same answer.
    //
    // ⚠ This does NOT close the read-twice window at this door: the P3 channel
    // guard above reads `state.params` first, and the copy reads it again. A bag
    // that changes between those two reads is outside the guarantee by design —
    // INVARIANTS "Supported input shapes" states it. Saying so is the honest
    // form: "each channel read ONCE" is not true of this door.
    // ⚠ Wrapped, because the copies READ every value of both bags while this
    // method's contract is to REJECT, never to throw synchronously — the note
    // at the top of this method says a sync throw would change the failure
    // shape for URL-plugin callers invoking it from popstate handlers, and
    // `memory-plugin`'s `#go()` attaches only `.catch()`, so an unwrapped
    // throw escapes into `router.back()`. A bag whose accessor throws is
    // outside the `__proto__` guarantee by design; its failure SHAPE is still
    // this door's promise.
    let writableState: State;

    try {
      writableState = this.#copyChannels(state, name);
    } catch (error) {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the caller's own throw surfaces unchanged; wrapping it would move the origin of an existing failure, which is the rule the channel guard states beside its own read
      return Promise.reject(error);
    }

    return executeNavigation(this.#deps, writableState, opts);
  }

  /**
   * The three copies {@link NavigationNamespace.navigateToState} commits: both
   * channels, and `context` — which a spread would carry by reference.
   */
  #copyChannels(state: State, name: string): State {
    // ⚠ An annotated `const`, not a bare `return { … }`. The literal's type
    // would otherwise come from this method's return annotation, and
    // `state-freeze-authority`'s constructor census keys on the type AT the
    // literal — so the contextual form makes a State constructor invisible to
    // the scan that exists to count them. Measured: dropping the annotation
    // removes this file from the census with the suite otherwise green.
    const copy: State = {
      name,
      params: adoptForeignBag(state.params, EMPTY_PARAMS) as Params,
      // Carry the query channel through the copy (RFC-4 M2 / #1548) —
      // without this, start()'s navigateToState(matchPath(...)) would drop the
      // matched query from the committed state.
      search: adoptForeignBag(state.search, EMPTY_SEARCH) as SearchParams,
      path: state.path,
      context: { ...state.context },
      // Core's own frozen singleton, NOT `state.transition`: the caller's meta
      // is a plugin object this door must not carry by reference (#1792), and
      // the state the commit builds carries its own meta regardless. Attaching
      // it here is what lets this literal be annotated rather than cast
      // (#1976) — the shape is now identical to `materialize`'s, so the two
      // producers cannot drift apart.
      transition: DEFAULT_TRANSITION,
    };

    // Sealed before it leaves, like every other door that hands the pending
    // target to application code (#2144). `context` stays extensible — it is
    // the slot plugin claims write into, and only the SHELL is closed here.
    return freezeStateShell(copy);
  }

  #navigateToDefault(opts: NavigationOptions): State | Promise<State> {
    const deps = this.#deps;
    const options = deps.getOptions();

    if (!options.defaultRoute) {
      return Promise.reject(
        // ⚑ The reason goes in `message`, and `routeName` is ABSENT (#1785):
        // no route was named, so there is nothing to put in a field a consumer
        // reads in order to navigate. `message` defaulted to the code here, so
        // the sentence loses no information by moving into it.
        atNavigateToDefault.code(
          errorCodes.ROUTE_NOT_FOUND,
        )`no defaultRoute is configured — pass one to createRouter, or navigate to a route by name`,
      );
    }

    let route: string;
    let params: Params;
    let search: SearchParams;

    // PRE-START window too, and for the same reason (#1610): `defaultRoute` /
    // `defaultParams` / `defaultSearch` may each be a dependency-resolved
    // CALLBACK, so this runs user code before there is even a route name to
    // navigate to. Sequential with `#navigate`'s window below, never nested.
    this.#preparingDepth++;

    try {
      ({ route, params, search } = deps.resolveDefault());
    } catch (error) {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- preserve original throw shape from user-provided resolveDefault callback
      return Promise.reject(error);
    } finally {
      this.#preparingDepth--;
    }

    if (!route) {
      return Promise.reject(
        atNavigateToDefault.code(
          errorCodes.ROUTE_NOT_FOUND,
        )`defaultRoute resolved to an empty name`,
      );
    }

    // ⚑ A route NAME, or nothing (#1876). `defaultRoute` is declared
    // `string | DefaultRouteCallback`, and the callback's return IS type-checked
    // (a `() => 42` fails TS2322) — the hole is an `any`-typed callback, a
    // JavaScript consumer, or a config assembled at runtime. Refusing here keeps
    // four property-key coercions from running on the value, and a value that
    // answered differently between them was admitted as one route and indexed as
    // another. `packages/core/CLAUDE.md` owns the site inventory — it lives in
    // two other files and #1883 will change it.
    //
    // ⚠ REFUSE, not coerce: coercing turns a value that cannot name a route into
    // a successful navigation — measured, a forwarding name does exactly that
    // without this gate.
    if (typeof route !== "string") {
      return Promise.reject(
        atNavigateToDefault.code(
          errorCodes.ROUTE_NOT_FOUND,
        )`defaultRoute resolved to ${typeof route}, which cannot name a route`,
      );
    }

    // Both channels, never one bag (RFC-4 M2 / #1548): passing the query here is
    // what makes the default route's query defaults independent of the
    // `forwardState` seam, which separates nothing.
    return this.#navigate(route, params, search, opts);
  }
}
