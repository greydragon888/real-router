import { findMisChanneledKey, misChanneledKeyMessage } from "../../channels";
import {
  constants,
  DEFAULT_TRANSITION,
  EMPTY_PARAMS,
  EMPTY_SEARCH,
  errorCodes,
} from "../../constants";
import { adoptForeignBag, freezeStateShell } from "../../helpers";
import { RouterError, markThrownError, raiser } from "../../RouterError";
import { reportUnexpected } from "../../utils/reportUnhandled";
import {
  CACHED_NOT_STARTED_REJECTION,
  CACHED_PRE_BOOT_COMMIT_REJECTION,
  CACHED_SAME_STATES_REJECTION,
  isAsyncResult,
  PRE_SUPPRESSED,
} from "./constants";
import {
  failNavigation,
  isTransitionCancelled,
} from "./transition/errorHandling";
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
import type { UnresolvedAddress } from "../RoutesNamespace/readAddress";
import type { NavigationDependencies } from "./types";

const atNavigateToState = raiser("router", "navigateToState");
const atNavigateToDefault = raiser("router", "navigateToDefault");

/**
 * The refusal of a router that cannot navigate yet or any more.
 *
 * The boot WINDOW gets its own sentence (#1647): the bare code reads as "you
 * forgot to call start()" while the caller is inside start() — a start
 * interceptor navigating before `next()`. Selected here rather than refused on
 * the facade, because the machine has already refused, and the boot itself
 * never lands here.
 */
function refuseUnstarted(deps: NavigationDependencies): Promise<State> {
  return deps.isStarting()
    ? CACHED_PRE_BOOT_COMMIT_REJECTION
    : CACHED_NOT_STARTED_REJECTION;
}

/**
 * The navigation entry points, their fire-and-forget checkpoint and the DI bag —
 * and NO per-navigation state: the controller is a field of the plan the machine
 * carries (#1684), the supersession token is the plan's identity (#1664). What it
 * holds for a `start()`, `#bootAnswers`, belongs to the start, not to a navigation.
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

  // What the navigation of `start()` and each one made since answered, in order:
  // a page, or the promise of one — see `#settleBoot`. `undefined` while no
  // start asks for it: a list left open would keep the answer of every
  // navigation.
  #bootAnswers: (State | Promise<State>)[] | undefined;

  // =========================================================================
  // Dependency injection
  // =========================================================================

  setDependencies(deps: NavigationDependencies): void {
    this.#deps = deps;
    // Built once here rather than per call: the closure needs THIS router's
    // logger, so it cannot be static, and `setDependencies` runs exactly once,
    // at wiring (#1331).
    this.#onSuppressed = (error: unknown): void => {
      // Bare `router`: `#settle` hands this one closure the promise of every
      // entry point that returns one, so it cannot name the call (#2821).
      reportUnexpected(
        error,
        deps.logger,
        "router",
        "Unexpected navigation error",
      );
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
    let result: State | Promise<State>;

    // The whole body is under the checkpoint, as `navigateToState`'s is: a
    // throw anywhere in it rejects rather than leaving synchronously (#3244).
    try {
      result = this.#navigate(name, params, search, opts);
    } catch (error: unknown) {
      return this.settleRejection(error);
    }

    return this.#handOut(result);
  }

  /**
   * Navigate to a fully-built `State` directly, skipping `buildNavigateState`
   * (forwardState + buildPath + meta lookup), for a `State` made before the
   * call: a history entry a plugin recorded, or an address `PluginApi.readPath`
   * read (#525).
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
    let result: State | Promise<State>;

    // ⚠ The whole body is under the checkpoint (#3199). The State is a
    // plugin's, so each read of it is application code, and a throw out of one
    // rejects: URL plugins call this from their event handlers, and
    // `memory-plugin`'s `#go()` attaches only `.catch()`, so a synchronous
    // throw would escape into `router.back()`.
    try {
      result = this.#navigateToState(state, opts);
    } catch (error: unknown) {
      return this.settleRejection(error);
    }

    return this.#handOut(result);
  }

  navigateToDefault(opts: NavigationOptions): State | Promise<State> {
    let result: State | Promise<State>;

    // The whole body is under the checkpoint, as `navigate`'s is (#3244).
    try {
      result = this.#navigateToDefault(opts);
    } catch (error: unknown) {
      return this.settleRejection(error);
    }

    return this.#handOut(result);
  }

  /**
   * A throw leaves through the exit and the checkpoint as a rejection: one the
   * facade meets before it reaches `navigate` — the caller's descriptor or
   * params bag throwing as it is read — and one out of the body of `navigate`,
   * `navigateToState` or `navigateToDefault`, their refusals included.
   */
  settleRejection(error: unknown): State | Promise<State> {
    // Not through `#handOut`: a navigation that ends here has cancelled none,
    // so a `start()` under way does not follow it.
    return this.#settle(
      // eslint-disable-next-line sonarjs/prefer-promise-shorthand -- the executor turns a throw out of the report into the rejection as well (#3244)
      new Promise<State>((_resolve, reject) => {
        reject(this.reportFailure(error));
      }),
    );
  }

  /**
   * A failure outside the band through the exit, which never moves the
   * machine: a door's own throw, and an address `PluginApi.readPath` could not
   * read.
   */
  reportFailure(error: unknown): Error {
    const deps = this.#deps;

    return failNavigation(deps, error, undefined, deps.getState(), undefined);
  }

  /**
   * `navigateToState` past the checkpoint, for `start()`'s boot navigation:
   * `start()`'s own net reports what it rejects with (#2868), and the
   * checkpoint would log that failure a second time, an awaited one included.
   *
   * A boot navigation another one superseded settles as that one does (#3294).
   */
  bootToState(state: State, opts: NavigationOptions): State | Promise<State> {
    return this.#boot(() => this.#navigateToState(state, opts));
  }

  /**
   * A start whose address shows no page has no navigation, and `refusal`
   * rejects in its place: with the refusal, or with a cancellation when a
   * navigation superseded the start before anyone was told.
   */
  bootToRefusal(refusal: Promise<never>): State | Promise<State> {
    return this.#boot(() => refusal);
  }

  /** A newer `start()` takes the router, and the last one follows nothing of it. */
  endBoot(): void {
    this.#bootAnswers = undefined;
  }

  /**
   * The navigation to an address that gave no route's state: a refused one
   * fails through the exit and the checkpoint, and one no route matches commits
   * the not-found page, unless the router already shows it at that path
   * (#1448). What the 404 door throws rejects, through the checkpoint alone:
   * the door hands its own refusal to the exit.
   */
  navigateToUnresolved({
    path,
    refusal,
  }: UnresolvedAddress): State | Promise<State> {
    const deps = this.#deps;

    if (!deps.canNavigate()) {
      return this.#settle(refuseUnstarted(deps));
    }

    if (refusal !== undefined) {
      return this.settleRejection(refusal.error);
    }

    const current = deps.getState();

    if (current?.name === constants.UNKNOWN_ROUTE && current.path === path) {
      return this.#settle(current);
    }

    try {
      return this.#settle(this.#leaveForNotFound(path));
    } catch (error: unknown) {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- what the 404 door threw, handed on unchanged
      return this.#settle(Promise.reject<State>(error));
    }
  }

  /**
   * The not-found page `start()` commits. What it throws rejects the start,
   * whose own net writes the line.
   */
  bootToNotFound(path: string): State {
    return this.#leaveForNotFound(path);
  }

  navigateToNotFound(path: string): State {
    try {
      return this.#leaveForNotFound(path);
    } catch (error: unknown) {
      // The line the checkpoint writes, written here because this door throws.
      // An application that calls it from a browser event and recovers from
      // the throw would leave a guard's bug no trace.
      reportUnexpected(
        error,
        this.#deps.logger,
        "router.navigateToNotFound",
        "Unexpected navigation error",
      );

      throw error;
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

  /** `begin` starts what `start()` waits for: its navigation, or its refusal. */
  #boot(begin: () => State | Promise<State>): State | Promise<State> {
    // Open when an interceptor called `next()` again before its first one ended.
    const earlier = this.#bootAnswers;
    const answers: (State | Promise<State>)[] = [];

    this.#bootAnswers = answers;

    let result = begin();

    if (isAsyncResult(result)) {
      // First, though a redirect inside a guard has answered before it.
      answers.unshift(result);
      result = this.#settleBoot(answers);
    } else {
      this.#bootAnswers = undefined;
    }

    earlier?.push(result);

    return result;
  }

  /**
   * The outcome of `start()`: of its own navigation, or, once that one is
   * cancelled, of the one that took its place — a guard's redirect, a link the
   * user clicked while a guard waited (#3294).
   *
   * The first of `answers` that is not cancelled itself decides, with its page
   * or with its failure. With none, it is a page opened before an interceptor
   * called `next()` again. With no page either, nothing took the place, and the
   * start's own cancellation stands.
   */
  async #settleBoot(
    answers: readonly (State | Promise<State>)[],
  ): Promise<State> {
    let cancelled: unknown;

    try {
      // The list grows while it is walked: a navigation it holds may be
      // superseded in its turn.
      for (const answer of answers) {
        try {
          return await answer;
        } catch (error: unknown) {
          if (!isTransitionCancelled(error)) {
            throw error;
          }

          cancelled ??= error;
        }
      }

      // The page of a newer start, or of another `next()`, is not this one's.
      const page =
        this.#bootAnswers === answers ? this.#deps.getState() : undefined;

      if (page === undefined) {
        throw cancelled;
      }

      return page;
    } finally {
      if (this.#bootAnswers === answers) {
        this.#bootAnswers = undefined;
      }
    }
  }

  #leaveForNotFound(path: string): State {
    this.#notFoundDepth++;

    try {
      const page = navigateToNotFound(this.#deps, path);

      this.#bootAnswers?.push(page);

      return page;
    } finally {
      this.#notFoundDepth--;
    }
  }

  /**
   * The result of a navigation that got as far as the pipeline, on its way out:
   * it may have taken the place of `start()`'s, which then settles as it does
   * (`#settleBoot`). A cached refusal took no place.
   */
  #handOut(result: State | Promise<State>): State | Promise<State> {
    if (this.#bootAnswers !== undefined && !PRE_SUPPRESSED.has(result)) {
      this.#bootAnswers.push(result);
    }

    return this.#settle(result);
  }

  /**
   * The producer's own fire-and-forget guarantee (#721): whatever leaves
   * `navigate`, `navigateToState` or `navigateToDefault` is safe to drop on the
   * floor. `#onSuppressed` logs once each rejection `isExpectedRejection` does
   * not accept, whether or not the caller catches it, through
   * `reportUnexpected`, the report `start()`'s net makes. `bootToState` goes past
   * this checkpoint: `start()`'s net covers what it returns.
   *
   * ONE checkpoint per method, deliberately — not a `.catch()` at each of
   * its return sites. A forgotten site is invisible until it leaks; a
   * single choke point cannot be forgotten. And the
   * discriminator is the returned VALUE's identity, not a flag the facade reads
   * afterwards: `PRE_SUPPRESSED` promises already carry a module-load handler, so
   * re-suppressing them buys nothing and costs a derived promise.
   *
   * A synchronously-returned `State` passes through: there is no rejection to
   * suppress, and its caller builds the promise, `Router.#asPromise` with
   * `Promise.resolve`.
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
      return refuseUnstarted(deps);
    }

    let toState: State | undefined;

    // PRE-START window (#1610) — user code runs in here, before any emit. See
    // `isPreparing`. The `finally` is load-bearing: the early refusals exit
    // through it too.
    this.#preparingDepth++;

    try {
      toState = deps.buildNavigateState(name, params, search);
    } finally {
      this.#preparingDepth--;
    }

    if (!toState) {
      // ⚑ FRESH, not a shared singleton (#1785). The name is in hand here, and
      // `routeName` is the field a consumer branching on `ROUTE_NOT_FOUND` reads
      // in order to retry — a module-level error is shared by every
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
      throw markThrownError(
        new RouterError(errorCodes.ROUTE_NOT_FOUND, { routeName: name }),
      );
    }

    const result = executeNavigation(deps, toState, opts);

    // The application asks for the page shown, so the navigation that leaves it
    // ends (#3513). `navigateToState` ends none: a URL plugin also hands that door
    // the steps that a script or the visitor takes inside the page.
    if (result === CACHED_SAME_STATES_REJECTION) {
      deps.cancelIfLeaving();
    }

    return result;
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
      return refuseUnstarted(deps);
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
      // A FRESH error (it carries `routeName`), so its rejection is
      // deliberately NOT in `PRE_SUPPRESSED` and `#settle` attaches its
      // `.catch()`. Adding it to that set — the modern shape of the mistake
      // that caused #721 — would skip suppression on a promise nobody else
      // handles and leak it.
      throw markThrownError(
        new RouterError(errorCodes.ROUTE_NOT_FOUND, { routeName: name }),
      );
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
    // The throw leaves `navigateToState` as a rejection, like the
    // ROUTE_NOT_FOUND one above: its URL-plugin callers invoke it from popstate
    // handlers, where a synchronous throw would be a second failure shape.
    const misChanneled = findMisChanneledKey(
      state.params,
      deps.getQueryParams(name),
    );

    if (misChanneled !== undefined) {
      throw atNavigateToState.code(errorCodes.WRONG_CHANNEL, {
        routeName: name,
      })`${misChanneledKeyMessage(name, misChanneled, "`state.params`")}`;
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
    return executeNavigation(this.#deps, this.#copyChannels(state, name), opts);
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
      // ⚑ The reason goes in `message`, and `routeName` is ABSENT (#1785):
      // no route was named, so there is nothing to put in a field a consumer
      // reads in order to navigate. `message` defaulted to the code here, so
      // the sentence loses no information by moving into it.
      throw atNavigateToDefault.code(
        errorCodes.ROUTE_NOT_FOUND,
      )`no defaultRoute is configured — pass one to createRouter, or navigate to a route by name`;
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
    } finally {
      this.#preparingDepth--;
    }

    if (!route) {
      throw atNavigateToDefault.code(
        errorCodes.ROUTE_NOT_FOUND,
      )`defaultRoute resolved to an empty name`;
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
      throw atNavigateToDefault.code(
        errorCodes.ROUTE_NOT_FOUND,
      )`defaultRoute resolved to ${typeof route}, which cannot name a route`;
    }

    // Both channels, never one bag (RFC-4 M2 / #1548): passing the query here is
    // what makes the default route's query defaults independent of the
    // `forwardState` seam, which separates nothing.
    return this.#navigate(route, params, search, opts);
  }
}
