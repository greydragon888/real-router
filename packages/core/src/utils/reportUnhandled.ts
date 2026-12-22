// packages/core/src/utils/reportUnhandled.ts

import { isExpectedRejection } from "../namespaces/NavigationNamespace/constants";
import { reportToHostConsole } from "./logger/RouterLogger";
import { IntrinsicPromise } from "./thenable";

import type { RouterLogger } from "../types";

/**
 * A promise that records whether anything subscribed to it.
 *
 * Its parent is `IntrinsicPromise`, not the global name, so a global `Promise`
 * an application replaced before core loads — Bluebird, which refuses to be
 * subclassed, for one — reaches it only where it reaches that constant, as the
 * constant's docblock names (#3106). Where such a parent refuses this class,
 * `reportUnhandled` does without it.
 *
 * With the engine's `Promise` as the parent, a subscription through its `then`
 * reaches it: `.catch`, `.finally` and the `Promise` combinators call it, and
 * so does `await`, which skips `then` only for a promise whose constructor is
 * the engine's `Promise` itself. `.finally` records on its own as well: a
 * parent's `finally` need not call `then`, and zone.js's does not.
 *
 * ⚠ The engine's own `then` called on it directly — under the native global,
 * `Promise.prototype.then.call(promise, …)` — passes this `then` by and records
 * nothing, so a rejection that caller handles is still reported.
 */
class WatchedPromise<T> extends IntrinsicPromise<T> {
  #subscribed = false;

  // eslint-disable-next-line unicorn/no-thenable -- the subscription is what this class records
  override then<R1 = T, R2 = never>(
    onFulfilled?: ((value: T) => R1 | PromiseLike<R1>) | null,
    onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): Promise<R1 | R2> {
    this.#subscribed = true;

    return super.then(onFulfilled, onRejected);
  }

  override finally(onFinally?: (() => void) | null): Promise<T> {
    this.#subscribed = true;

    return super.finally(onFinally);
  }

  /**
   * Hands the rejection to `report` unless something subscribed first. The
   * reaction goes through the parent's `then`, so it records no subscription,
   * and it keeps the rejection from reaching the platform as unhandled.
   */
  reportUnsubscribed(report: (error: unknown) => void): void {
    super.then(undefined, (error: unknown) => {
      if (!this.#subscribed) {
        report(error);
      }
    });
  }
}

/**
 * Settles as `source` does, and hands its rejection to `report` unless
 * something subscribed to the returned promise before the reaction that
 * reports runs (#2868). That reaction runs a microtask after the rejection, so
 * an `await` or a `.catch()` attached before the caller yields always counts.
 *
 * ⚠ A subscription made after the report does not take it back.
 *
 * ⚠ Where its parent refuses to be subclassed, `WatchedPromise` cannot be
 * built: this returns `source` itself and hands `report` every rejection, one
 * the caller handles included (#3106).
 */
function reportUnhandled<T>(
  source: Promise<T>,
  report: (error: unknown) => void,
): Promise<T> {
  let watched: WatchedPromise<T>;

  // eslint-disable-next-line sonarjs/no-try-promise -- what is caught is the constructor's synchronous throw, a parent that refuses to be subclassed
  try {
    watched = new WatchedPromise<T>((resolve, reject) => {
      source.then(resolve, reject);
    });
  } catch {
    source.then(undefined, report);

    return source;
  }

  watched.reportUnsubscribed(report);

  return watched;
}

/**
 * The report of both of core's nets, `reportUnawaited` and the `navigate`
 * family's `#settle`, and of `navigateToNotFound`, which throws its failure
 * (#3244): `logger.error(context, message, error)` for a failure
 * `isExpectedRejection` does not name, nothing for one it names. A report that
 * throws — the logger's `error`, or `isExpectedRejection` reading the failure —
 * goes to `console.error` with the failure and the throw.
 */
export function reportUnexpected(
  error: unknown,
  logger: Pick<RouterLogger, "error">,
  context: string,
  message: string,
): void {
  try {
    if (!isExpectedRejection(error)) {
      logger.error(context, message, error);
    }
  } catch (reportError: unknown) {
    reportToHostConsole(`[${context}] ${message}`, error, reportError);
  }
}

/**
 * `start()`'s net, for a promise a package hands the application. The promise
 * returned settles as `source` does and never reaches the platform as an
 * unhandled rejection. A rejection `isExpectedRejection` does not name goes to
 * `logger.error(context, message, error)` only when nothing subscribed to the
 * promise returned by then: an `await`, `.then()`, `.catch()` or `.finally()`
 * attached before the calling code yields always counts, and that caller owns
 * the rejection.
 *
 * Pass the logger `PluginApi.logger` hands you. A report that throws — the
 * logger's `error`, or `isExpectedRejection` reading the rejection — goes to
 * `console.error` with the rejection and the throw.
 *
 * ⚠ Not for a promise of core's `navigate` family, nor for one that rejects
 * with its rejection, as an `async` function awaiting it does: core logs that
 * rejection whether or not anything catches it, so a second net logs it twice.
 * Hand that promise out as it is.
 *
 * ⚠ Where `IntrinsicPromise` is a class that refuses to be subclassed — its
 * docblock names what can put one there (#3106) — the net logs every
 * rejection it does not expect, a handled one included.
 */
export function reportUnawaited<T>(
  source: Promise<T>,
  logger: Pick<RouterLogger, "error">,
  context: string,
  message: string,
): Promise<T> {
  return reportUnhandled(source, (error: unknown): void => {
    reportUnexpected(error, logger, context, message);
  });
}
