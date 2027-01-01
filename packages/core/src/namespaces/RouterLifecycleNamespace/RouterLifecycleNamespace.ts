// packages/core/src/namespaces/RouterLifecycleNamespace/RouterLifecycleNamespace.ts

import { errorCodes } from "../../constants";
import { raiser, RouterError, markThrownError } from "../../RouterError";
import { readAddress, refusalOf } from "../RoutesNamespace/readAddress";

import type { NavigationOptions, State } from "../../types";
import type { RouterLifecycleDependencies, StartRun } from "./types";

/** One binding per door this module refuses behind (#2487). */
const atStart = raiser("router", "start");

const REPLACE_OPTS: NavigationOptions = Object.freeze({ replace: true });

/**
 * Was this failure "the route is not there"?
 *
 * The commit door fails the start navigation `ROUTE_NOT_FOUND` on either arc:
 * `handleNavigateError` restates a failure as `TRANSITION_CANCELLED` only for a
 * navigation the machine cancelled, and the door's failure cancels nothing.
 *
 * ⚠ Narrow on purpose: a `TRANSITION_CANCELLED` — a real supersede, a `stop()`
 * — is not a missing route and is rethrown.
 */
function isMissingRoute(error: unknown): boolean {
  return (
    error instanceof RouterError && error.code === errorCodes.ROUTE_NOT_FOUND
  );
}

/** An interceptor's `next()` moves nothing of the router for such a start. */
function hasEnded({ isOver, isStopped }: StartRun): boolean {
  return isOver || isStopped;
}

/** The rejection of a start that has lost its router. */
function startCancelled(): RouterError {
  return markThrownError(new RouterError(errorCodes.TRANSITION_CANCELLED));
}

/**
 * Independent namespace for the router's START lifecycle.
 *
 * `start()` is the whole surface, and there is deliberately no `stop()` beside
 * it: stopping is the facade sending `STOP`, whose edge `update`
 * (`clearCurrent`) shifts the committed pair — a namespace method would be a
 * second writer of state the table owns. Lifecycle state is the machine's for
 * the same reason: `isActive()` reads the FSM, and this namespace holds none.
 * What one `start()` knows of itself is its `StartRun`, made by the facade.
 */
export class RouterLifecycleNamespace {
  #deps!: RouterLifecycleDependencies;

  // =========================================================================
  // Dependency injection
  // =========================================================================

  /**
   * Sets dependencies for lifecycle operations.
   * Must be called before using lifecycle methods.
   */
  setDependencies(deps: RouterLifecycleDependencies): void {
    this.#deps = deps;
  }

  // =========================================================================
  // Instance methods
  // =========================================================================

  /**
   * Starts the router with the given path: completes the launch, then reads the
   * address and navigates to what it shows. The launch does not depend on the
   * first navigation, so a page that does not open — a guard's refusal, an
   * address no route matches, a codec that throws — leaves a router that runs
   * and shows no page (#3294).
   *
   * Whether a `start()` may begin at all — a concurrent one, a router that shows
   * a page — `Router.#runStart` decides before this method is called.
   */
  async start(startPath: string, run: StartRun): Promise<State> {
    const deps = this.#deps;

    // #1185: this method is the start-interceptor target, and an interceptor may
    // call `next()` long after the call — on a router stopped or started anew
    // since. Nothing of this start may move it then.
    this.#refuseEnded(run);

    const options = deps.getOptions();

    // Invariant guard (#939): core is platform-agnostic, so the caller must
    // provide a string path. Without a browser-plugin start interceptor to
    // inject a location, a non-string `startPath` (e.g. `start(undefined)`)
    // would otherwise reach matchPath() and throw a cryptic, code-less
    // `TypeError: …codePointAt` deep inside path-matcher. This guard runs AFTER
    // the interceptor chain (browser-plugin substitutes the location upstream),
    // so it only fires when nothing supplied a path — turning the cryptic crash
    // into an actionable error. Symmetric with the subscribe / navigateToNotFound
    // type guards; the validator deliberately permits `undefined` at the facade
    // for exactly the browser-plugin-override case.
    if (typeof startPath !== "string") {
      throw atStart.type`path must be a string, got ${typeof startPath}`;
    }

    deps.completeStart();

    // Asked again: an `onStart` hook may have stopped or disposed the router,
    // and the address is nobody's then — reading it would call the route's codec
    // for a start that is over.
    this.#refuseEnded(run);

    // ⚑ Here the root path is final for this start, so a forward the doors left
    // open to it is judged (#2572). Before the address is read: the table is
    // refused on every one, not on the first that meets the forward.
    deps.assertForwardsFollowable();

    // ⚑ Read AFTER the launch, so what an `onStart` hook does to the tree — a
    // route it adds or removes, a root it moves (#1750, #1752) — is what the
    // address is matched against. Read and decided as `PluginApi.readPath`
    // reads and decides, and a refusal leaves through the exit of every failed
    // navigation (#3088).
    const reading = readAddress(deps.matchPath, startPath);
    const refusal = refusalOf(reading, options.allowNotFound, startPath);

    if (refusal !== undefined) {
      return deps.bootToRefusal(this.#refuseAddress(refusal.error, run));
    }

    run.isPending = false;

    const matchedState = reading.state;

    if (matchedState) {
      // navigateToState commits matchedState's VALUES — same primitive URL
      // plugins use on popstate / navigate-event (#525). Keeps trailing-slash
      // and any other source-URL flavor that matchPath produced; skips the
      // redundant forwardState+buildPath round-trip in buildNavigateState.
      //
      // ⚑ The tree can still change under the boot navigation: an activation
      // guard that waits holds it open while the application removes the route,
      // and the commit then fails `ROUTE_NOT_FOUND`. The owner's decision for a
      // route that is gone is DEGRADE, not gate (#1750): the mutation applies,
      // and under `allowNotFound` the boot answers with the router's own
      // not-found state — the same answer a URL matching nothing gets, and the
      // same thing `replace()` does on a RUNNING router when it drops the route
      // the user is on (#950 / #1201).
      //
      // ⚑ The code alone does not say the route is gone: what a guard threw
      // arrives here as the exit hands it on (#3088), and it may be a
      // `RouterError` the application gave that code. So the tree is asked too,
      // and a guard's failure on a route that is still there reaches the caller.
      //
      // ⚠ Narrow deliberately, on every term. Without `allowNotFound` there is
      // no state to degrade into and the rejection is correct, so the option the
      // caller already chose decides. Only a route that is gone is caught: a
      // guard refusing the boot, a cancellation or a plugin throwing are other
      // failures and reach the caller. And only a router nobody else has moved
      // since the failure gets the page: a navigation from `onTransitionError`,
      // or a new start, has opened its own.
      // ⚠ `try`/`await`, not `.catch()`: the collaborator is declared
      // `State | Promise<State>` and the guard-free boot really does take the
      // synchronous arc (cut A, #1588), where a bare `State` comes back and
      // has no `.catch`. The CONTROL cell for an untouched boot is what caught
      // that — the defective form passed both windows and reds only there.
      try {
        return await deps.navigateToState(matchedState, REPLACE_OPTS);
      } catch (error) {
        if (
          !options.allowNotFound ||
          !isMissingRoute(error) ||
          deps.hasRoute(matchedState.name) ||
          !deps.isVacant() ||
          hasEnded(run)
        ) {
          throw error;
        }
      }
    }

    return deps.navigateToNotFound(startPath);
  }

  /**
   * Rejects a start whose address shows no page. A microtask later, so an
   * observer the application attaches on the line after `router.start()` hears
   * it, and a navigation that runs or has opened a page by then supersedes the
   * start as it does one whose guard waits.
   */
  async #refuseAddress(error: unknown, run: StartRun): Promise<never> {
    await Promise.resolve();
    this.#refuseEnded(run);
    run.isPending = false;

    if (!this.#deps.isVacant()) {
      throw startCancelled();
    }

    throw this.#deps.reportFailure(error);
  }

  /**
   * Refuses a start that has lost its router before its navigation: `CANCELLED`
   * after a `stop()` or a newer `start()` (#1185, #2976) and once its promise has
   * rejected, `ROUTER_DISPOSED` after a `dispose()`, whatever the address would
   * have shown (#1186).
   */
  #refuseEnded(run: StartRun): void {
    if (hasEnded(run)) {
      throw startCancelled();
    }

    if (this.#deps.isDisposed()) {
      throw atStart.code(
        errorCodes.ROUTER_DISPOSED,
      )`the router was disposed during the start — dispose() is terminal`;
    }
  }
}
