// packages/core/src/utils/reportUnhandled.ts

/**
 * A promise that records whether anything subscribed to it.
 *
 * Every subscription reaches it through `then`: `.catch`, `.finally` and the
 * `Promise` combinators call it, and so does `await`, which skips `then` only
 * for a promise whose constructor is `Promise` itself.
 */
class WatchedPromise<T> extends Promise<T> {
  #subscribed = false;

  // eslint-disable-next-line unicorn/no-thenable -- the subscription is what this class records
  override then<R1 = T, R2 = never>(
    onFulfilled?: ((value: T) => R1 | PromiseLike<R1>) | null,
    onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): Promise<R1 | R2> {
    this.#subscribed = true;

    return super.then(onFulfilled, onRejected);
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
 */
export function reportUnhandled<T>(
  source: Promise<T>,
  report: (error: unknown) => void,
): Promise<T> {
  const watched = new WatchedPromise<T>((resolve, reject) => {
    source.then(resolve, reject);
  });

  watched.reportUnsubscribed(report);

  return watched;
}
