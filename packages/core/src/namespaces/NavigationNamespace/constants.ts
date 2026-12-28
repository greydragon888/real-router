// packages/core/src/namespaces/NavigationNamespace/constants.ts

import { errorCodes } from "../../constants";
import {
  RouterError,
  lockSharedError,
  markThrownError,
  raiser,
} from "../../RouterError";
import { IntrinsicPromise } from "../../utils/thenable";

import type { State } from "../../types";

const atRouter = raiser("router");

// =============================================================================
// Cached Errors & Rejected Promises (Performance Optimization)
// =============================================================================
// Pre-created error instances and rejected promises for the sync error paths in
// navigate(), which eliminates a `new RouterError()` (object + stack capture,
// ~500ns-2μs), a `Promise.reject()` and a suppression `.catch()` per call.
//
// Trade-off: every consumer shares one instance, so one stack trace — captured
// here, unless a tool that writes into the error rewrites it for all of them
// (#2775). Acceptable because these are expected conditions rather than
// internal bugs, and code + message identify them.
// =============================================================================

export const CACHED_NOT_STARTED_ERROR = new RouterError(
  errorCodes.ROUTER_NOT_STARTED,
);

// Marked as one core built, which is what `failNavigation` records an end by.
// The not-started refusals above and below stay unmarked: the refused call is
// no navigation, so there is no end to record.
export const CACHED_SAME_STATES_ERROR = markThrownError(
  new RouterError(errorCodes.SAME_STATES),
);

/**
 * The boot window's sentence. Same code as `CACHED_NOT_STARTED_ERROR` — this IS
 * the not-started window — with a message that names it, because the bare code
 * reads as "you forgot to call start()" while the caller is INSIDE `start()`.
 *
 * The REFUSAL is the table's (`canNavigate()` is false in STARTING,
 * `SYSTEM_COMMIT` is undeclared there); only the message is chosen here, at the
 * refusal site, by `deps.isStarting()` — an ordinary never-started router keeps
 * the plain error (#1647).
 */
export const CACHED_PRE_BOOT_COMMIT_ERROR = new RouterError(
  errorCodes.ROUTER_NOT_STARTED,
  {
    message:
      atRouter.plain`cannot commit before the start navigation does — the boot would overwrite it; defer with queueMicrotask/await, or navigate after start() resolves`
        .message,
  },
);

// One instance per copy of core, handed to every router it builds and to every
// consumer of one (every `.catch()`, `onTransitionError`), so its own fields are
// locked: a write to one would reach them all, across routers and SSR requests
// (#1606).
// It stays extensible for the platform tools that write into an error they
// handle (#2775).
lockSharedError(CACHED_NOT_STARTED_ERROR);
lockSharedError(CACHED_SAME_STATES_ERROR);
lockSharedError(CACHED_PRE_BOOT_COMMIT_ERROR);

/**
 * A promise of `IntrinsicPromise` rejected with `error`. Through the
 * constructor rather than a static: `replaced-global-promise-3106.test.ts`
 * installs a class there that has none.
 */
function rejectedWith(error: RouterError): Promise<State> {
  return new IntrinsicPromise<State>((_resolve, reject) => {
    reject(error);
  });
}

// Pre-suppressed rejected promises — see `PRE_SUPPRESSED` at the bottom for
// what their identity buys the producer. `IntrinsicPromise`'s, not the global
// name's: a replacement installed before core loads keeps a promise's state in
// fields of the instance, as Bluebird does, which the freeze below would refuse
// (#2775). `#settle` hands a caller the class the global name holds at the
// call either way (#3106).
export const CACHED_NOT_STARTED_REJECTION: Promise<State> = rejectedWith(
  CACHED_NOT_STARTED_ERROR,
);

export const CACHED_SAME_STATES_REJECTION: Promise<State> = rejectedWith(
  CACHED_SAME_STATES_ERROR,
);

export const CACHED_PRE_BOOT_COMMIT_REJECTION: Promise<State> = rejectedWith(
  CACHED_PRE_BOOT_COMMIT_ERROR,
);

// Suppress once at module load — prevents unhandled rejection events.
// Subsequent .catch() / await by user code still works correctly:
// a rejected promise stays rejected forever, each .catch() creates
// its own derived promise and fires its handler.
CACHED_NOT_STARTED_REJECTION.catch(() => {}); // NOSONAR -- intentional suppression, not a promise chain
CACHED_SAME_STATES_REJECTION.catch(() => {}); // NOSONAR
CACHED_PRE_BOOT_COMMIT_REJECTION.catch(() => {}); // NOSONAR

// Frozen for the reason the errors' fields are locked: under the platform
// `Promise` every router returns these same three promises, so a property
// written onto one is read off all of them (#2837). ⚠ AFTER the suppression
// above, not before: zone.js, where it reaches `IntrinsicPromise`, keeps a
// promise's state in own properties and rewrites them when the first handler
// attaches.
Object.freeze(CACHED_NOT_STARTED_REJECTION);
Object.freeze(CACHED_SAME_STATES_REJECTION);
Object.freeze(CACHED_PRE_BOOT_COMMIT_REJECTION);

// =============================================================================
// Fire-and-forget suppression policy (#721) — shared, not per-caller
// =============================================================================

/**
 * Rejection codes that are EXPECTED, caller-owned outcomes, not internal bugs.
 * The fire-and-forget safety net stays silent for them and lets an awaiting
 * caller see the rejection. `CANNOT_ACTIVATE` / `CANNOT_DEACTIVATE` belong here:
 * a guard blocking (or a plugin's guard-blocked `back()`/`forward()`) is a
 * normal result, so a call without `await` must not emit a spurious "Unexpected
 * navigation error".
 *
 * Most of them are navigation outcomes, but not all — `ROUTER_ALREADY_STARTED`
 * is a LIFECYCLE precondition (#1605), and it is the same kind of thing:
 * `start()` called twice says "already done", exactly as `SAME_STATES` does for
 * `navigate()`. Silence is the symmetric answer; logging it would report a
 * caller's own no-op as an internal fault. `navigate()` rejects with that code
 * only when application code it runs raises it — a guard or a leave listener
 * waiting on a `start()` its router refuses, say.
 *
 * Read by `isExpectedRejection` alone: the function, not the set, is what
 * core's nets share and `@real-router/core/utils` publishes (#3196).
 * `expected-rejection-layout-authority-3196.test.ts` holds that layout.
 */
const SUPPRESSED_ERROR_CODES: ReadonlySet<string> = new Set([
  errorCodes.SAME_STATES,
  errorCodes.TRANSITION_CANCELLED,
  errorCodes.ROUTER_NOT_STARTED,
  errorCodes.ROUTE_NOT_FOUND,
  errorCodes.CANNOT_ACTIVATE,
  errorCodes.CANNOT_DEACTIVATE,
  errorCodes.ROUTER_ALREADY_STARTED,
]);

/**
 * Whether core treats `error` as an expected, caller-owned outcome rather than
 * a fault: a `RouterError` of this build of core whose code is one of them — a
 * cancelled navigation, a guard's refusal, the state already current, and
 * others. Core's nets do not log such a rejection; a package that classifies a
 * rejection of its own asks this function rather than comparing codes.
 *
 * ⚠ A `RouterError` of another build of core answers `false`, and so does an
 * object that only carries a matching `code`.
 */
export function isExpectedRejection(error: unknown): boolean {
  return error instanceof RouterError && SUPPRESSED_ERROR_CODES.has(error.code);
}

/**
 * The three cached rejections ABOVE, by identity.
 *
 * They carry a `.catch()` from module load already, so a second one prevents
 * nothing and only allocates a derived promise (measured: ~40 ns, ~12.5% of a
 * SAME_STATES `navigate()`); this set lets the producer skip it.
 *
 * Identity, not a flag, because the two fail in OPPOSITE directions: a missed
 * identity costs 40 ns, while a flag left stale-true skips suppression on a
 * LATER navigation and leaks the rejection — #721 exactly. Fail-safe by
 * construction: anything not recognised here gets suppressed.
 */
export const PRE_SUPPRESSED: ReadonlySet<unknown> = new Set([
  CACHED_NOT_STARTED_REJECTION,
  CACHED_SAME_STATES_REJECTION,
  CACHED_PRE_BOOT_COMMIT_REJECTION,
]);

/**
 * Whether a navigation method's result is the promise rather than the `State`.
 *
 * Asked of `then`, not of `instanceof Promise`: the global name holds whatever
 * an application installed, and core's promise may be the engine's or one the
 * global built (#3106). A `State` is an object core built, with no `then`.
 */
export function isAsyncResult(
  result: State | Promise<State>,
): result is Promise<State> {
  return typeof (result as Partial<Promise<State>>).then === "function";
}
