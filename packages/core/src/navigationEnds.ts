// packages/core/src/navigationEnds.ts

import { perBuild } from "./perBuild";

import type { RouterError } from "./RouterError";

/**
 * The values core has handed out as the END of a navigation: what its signal
 * was aborted with, and what `failNavigation` or a failed `start()` rejected it
 * with, a navigation refused before it started included.
 *
 * A guard or a `subscribeLeave` listener receives one of them only by waiting
 * on that navigation's work — a request bound to its signal and deduplicated
 * across navigations, or its promise — so `handleGuardError` and
 * `leaveFailure` ask this to tell such a value from a quiet cancel the
 * application raised (#933, #2786), which is a value it made.
 *
 * ⚑ Only a value core BUILT is recorded, and `markThrownError` marks it so.
 * An end the application handed in — the reason of a caller's `opts.signal`
 * (#943), a quiet cancel a guard or a listener threw — is one it holds apart
 * from any navigation, and may raise again as its own quiet cancel: one
 * `RouterError` thrown from every guard, or the one it aborted a signal it
 * passed to an earlier navigation with. `abort-dispatch-authority-2778.test.ts`
 * holds that every `TRANSITION_CANCELLED` core builds passes through
 * `markThrownError`.
 *
 * ⚑ An abort site records what the signal holds once aborted — what a request
 * bound to it rejects with. Every raw abort of a navigation's controller
 * records it — `abort-dispatch-authority-2778.test.ts` holds that.
 */
const built = perBuild("builtErrors", new WeakSet<object>());
const ends = perBuild("navigationEnds", new WeakSet<object>());

export function recordConstruction(error: object): void {
  built.add(error);
}

export function recordNavigationEnd(value: unknown): void {
  // A primitive is never built, so it is never recorded either.
  if (built.has(value as object)) {
    ends.add(value as object);
  }
}

/** An end is a `RouterError`: only `markThrownError` records a construction. */
export function isNavigationEnd(value: unknown): value is RouterError {
  return ends.has(value as object);
}
