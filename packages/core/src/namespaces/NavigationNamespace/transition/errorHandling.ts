// packages/core/src/namespaces/NavigationNamespace/transition/errorHandling.ts

import { errorCodes } from "../../../constants";
import { isNavigationEnd, recordNavigationEnd } from "../../../navigationEnds";
import { RouterError, markThrownError, raiser } from "../../../RouterError";

import type { State } from "../../../types";
import type { NavigationDependencies } from "../types";

// No door in the head: every door of a navigation hands its failure here.
const atRouter = raiser("router");

// Answers for an `Error` of another realm — a test runner's sandbox, an
// iframe — which is no instance of this one's. Absent in an older engine, and
// in the `lib` of a package that compiles this file.
const { isError } = Error as {
  isError?: (value: unknown) => value is Error;
};

/**
 * The answer of a `check` that reads a value of application code, thrown or
 * given to `abort()`: `false` when the read itself throws (#3244) — a revoked
 * `Proxy`, a `code` getter.
 */
function safely(check: () => boolean): boolean {
  try {
    return check();
  } catch {
    return false;
  }
}

/**
 * Is this value already the router's quiet-cancel outcome?
 *
 * Asked by {@link asCancellation}, which must not re-wrap one, by
 * {@link routeTransitionError}, which sends one through `CANCEL` (#2787), by
 * {@link failNavigation}, which reports none outside the band, and by the boot
 * navigation, which follows the one that superseded it (#3294).
 */
export function isTransitionCancelled(error: unknown): error is RouterError {
  return safely(
    () =>
      error instanceof RouterError &&
      error.code === errorCodes.TRANSITION_CANCELLED,
  );
}

/**
 * Restate a failure as the cancellation it actually was (#1609).
 *
 * Both failure arcs call it for a navigation that has LOST liveness, and every
 * way to lose it is a cancellation the navigation already announced: its caller
 * gets `TRANSITION_CANCELLED`, not the guard's verdict. Liveness itself is asked
 * at the call sites, from different facts (`finishAsyncNavigation` off the
 * signal, `handleNavigateError` off the plan's `cancelReason`). The leave phase
 * hands it the reason its signal aborted with (#1197).
 *
 * A value already carrying the code is returned untouched, and cells pin both
 * outcomes: #1197's leave rejection keeps its `reason` (#943), and the resolve
 * path's cancellation is not wrapped twice.
 *
 * ⚠ The table does not make this redundant: it refuses a stale `FAIL`, and
 * which error `navigate()` rejects with is a contract, not an edge. Measured:
 * neutralising this reds the torn-down cells of
 * `superseded-guard-rejection-1609.test.ts`, the redirect cells of
 * `redirect-then-refuse-2788.test.ts` and the `dispose()` cell of
 * `commit-gate-1169.test.ts`, among others.
 */
export function asCancellation(error: unknown): RouterError {
  return isTransitionCancelled(error)
    ? error
    : markThrownError(
        new RouterError(errorCodes.TRANSITION_CANCELLED, { reason: error }),
      );
}

/**
 * Hand a failed navigation to the machine: `CANCEL` for a cancellation, `FAIL`
 * for anything else (#2787) — each only while the machine still carries it.
 *
 * ⚑ The `CANCEL` arm is how a cancel raised by APPLICATION code leaves the band —
 * a guard's quiet cancel, a leave listener throwing or rejecting with it — so the
 * navigation gets `TRANSITION_CANCEL`, as it does from a newer navigation,
 * `stop()` or its own signal. `cancelIfInFlight` asks the identity itself.
 * Another navigation's end is not such a cancel: {@link handleGuardError} and
 * {@link leaveFailure} re-code it before it reaches here.
 *
 * The `FAIL` arm asks nothing: only the band declares the edge, and it asks the
 * identity (`mayFail`). Outside the band the navigation has committed, and what
 * threw is the rest of the commit: a commit stands, and no `FAIL` follows it
 * (#1609).
 */
function routeTransitionError(
  deps: NavigationDependencies,
  error: Error,
  fromState: State | undefined,
  nav: object,
): void {
  if (isTransitionCancelled(error)) {
    deps.cancelIfInFlight(nav, error);
  } else {
    deps.sendTransitionFail(fromState, error, nav);
  }
}

/**
 * What a failed navigation hands its caller and every observer (#3088): an
 * `Error` as it is, whoever built it, and any other value as the `cause` of
 * one. A value is wrapped as well when reading its prototype throws, or, on a
 * `RouterError`, its `code` (#3244): core's nets and the URL plugins read both.
 *
 * ⚠ The first operand is there for the read of `code`, and selects nothing: an
 * `Error` is returned whatever value its `code` has. It is an operand, not a
 * statement, because a bundler may drop a property read nothing uses.
 */
export function asFailure(error: unknown): Error {
  try {
    if (
      (error instanceof RouterError && typeof error.code === "string") ||
      error instanceof Error ||
      isError?.(error) === true
    ) {
      return error;
    }
  } catch {
    // Wrapped below, as a value that is not an `Error` is.
  }

  return atRouter.plain({
    cause: error,
  })`a navigation failed with a value that is not an Error or cannot be read — see \`cause\``;
}

/**
 * THE exit of a failed navigation (#3088). Every door hands one here and
 * rejects with what comes back, so the caller and every observer —
 * `onTransitionError`, a `$$error` listener and what reads them — receive one
 * object, reported once: inside the band through the machine (`FAIL`, or
 * `CANCEL` for a cancellation), outside it straight to the observers, and a
 * cancellation outside it to nobody. `failure-report-authority-3088.test.ts`
 * holds the places that report a failure, `start()`'s own among them. A call
 * the router refuses before it has a navigation is reported to nobody: one
 * refused as `ROUTER_NOT_STARTED`, one made where `Router.#assertNotReentrant`
 * bans it, a `start()` refused with `ROUTER_ALREADY_STARTED`, and what the
 * facade refuses synchronously.
 *
 * ⚑ What it hands out, where core built it, is the navigation's END, recorded
 * whether or not the navigation started: a guard waiting on one refused as
 * `SAME_STATES` would otherwise refuse its own with that code, and a URL plugin
 * reads it as "the router stands where the browser went".
 *
 * `nav` is the plan the pipeline holds for the navigation, `undefined` for a
 * failure met without one: a failure before the announce, an announce that ended
 * its own navigation, the 404 door's, an address that could not be read.
 */
export function failNavigation(
  deps: NavigationDependencies,
  error: unknown,
  toState: State | undefined,
  fromState: State | undefined,
  nav: object | undefined,
): Error {
  const failure = asFailure(error);

  recordNavigationEnd(failure);

  if (nav !== undefined) {
    routeTransitionError(deps, failure, fromState, nav);
  } else if (!isTransitionCancelled(failure)) {
    deps.emitTransitionError(toState, fromState, failure);
  }

  return failure;
}

/**
 * What leaves the guard pipeline when a guard throws or rejects: the value, as
 * {@link asFailure} hands it on. On a navigation still running both failure
 * arcs abort its signal with that object, the caller's rejection. A guard
 * cancels quietly by throwing `RouterError(TRANSITION_CANCELLED)`, the one
 * spelling it has: the code routes it downstream (#933).
 *
 * ⚑ A navigation's END is the one value re-coded, on a copy: core built it for
 * a navigation, and passed on it would decide this one by its code. Another
 * navigation's end means the guard was waiting on that navigation or on work it
 * started; its own navigation's end means that navigation is cancelled, and
 * the failure arcs restate the failure as that cancellation.
 *
 * ⚑ An AbortError is no quiet cancel: the navigation's own cancellation is
 * decided by its liveness on the failure arcs, whatever the guard throws.
 */
export function handleGuardError(error: unknown, errorCode: string): never {
  const failure = asFailure(error);

  if (isNavigationEnd(failure)) {
    throw recodedCopy(failure, errorCode);
  }

  throw failure;
}

/**
 * What application code asked about LEAVING threw, as its navigation receives
 * it: a `subscribeLeave` listener, or a `canDeactivate` guard the 404 door
 * consults.
 *
 * ⚑ A navigation's END is never its quiet cancel, and it is re-coded
 * `CANNOT_DEACTIVATE` on a copy, as {@link handleGuardError} re-codes it
 * (#2786). Every other value is handed on as {@link asFailure} hands it, a
 * quiet cancel it raised included (#2787).
 */
export function leaveFailure(error: unknown): Error {
  const failure = asFailure(error);

  return isNavigationEnd(failure)
    ? recodedCopy(failure, errorCodes.CANNOT_DEACTIVATE)
    : failure;
}

/**
 * A marked copy of `error` carrying `errorCode` — never `error` itself, which
 * core does not own at this point (#1606): it is what another navigation's
 * caller, its observers and its signal hold.
 *
 * ⚠ The methods are read off the class. `error` can come from another copy of
 * core, and an instance of a class that extends `Error` has none of its own
 * once TypeScript has compiled the class to ES5.
 */
function recodedCopy(error: RouterError, errorCode: string): RouterError {
  const { toJSON, setCode } = RouterError.prototype;
  const { code, message, ...meta } = toJSON.call(error);

  const copy = new RouterError(code as string, {
    ...meta,
    message: message as string,
  });

  setCode.call(copy, errorCode);
  copy.stack = error.stack ?? "";

  return markThrownError(copy);
}

/**
 * Settle a guard's Promise into the pipeline's terms: anything but `true`
 * becomes the phase's `RouterError`, and a rejection leaves as
 * {@link handleGuardError} says. The rule is the synchronous step's (#2823), and
 * so is the report of a non-boolean value, `GUARD_NON_BOOLEAN`.
 *
 * Lives here rather than with the interpreter because that IS this module's
 * concern — turning a guard's refusal into the right error (#1607). The
 * interpreter only decides WHERE it stopped.
 */
export async function resolveAsyncGuard(
  promise: Promise<boolean>,
  errorCode: string,
  segment: string,
  warnNonBooleanGuard: (name: string, answer: unknown) => void,
): Promise<void> {
  let answer: unknown;

  try {
    answer = await promise;
  } catch (error: unknown) {
    handleGuardError(error, errorCode);

    return; // unreachable — handleGuardError returns never
  }

  if (answer === true) {
    return;
  }

  if (answer !== false) {
    warnNonBooleanGuard(segment, answer);
  }

  throw markThrownError(new RouterError(errorCode, { segment }));
}
