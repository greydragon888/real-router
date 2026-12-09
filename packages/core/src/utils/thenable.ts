// packages/core/src/utils/thenable.ts

/**
 * The constructor an `async` function's result names: the platform's
 * `Promise`, which a global `Promise` replaced before core loads, or after,
 * does not reach. A polyfill that makes a native promise's `constructor`
 * resolve to its own class, or a build that compiles `async` away, does;
 * adoption still settles on its promise.
 */
export const IntrinsicPromise = (async () => {})()
  .constructor as PromiseConstructor;

type Then = (
  resolve: (value: unknown) => void,
  reject: (reason: unknown) => void,
) => unknown;

/**
 * Adopts what application code returned: a thenable becomes a promise core
 * holds, settled as the thenable settles, and any other value answers
 * `undefined`. A caller attaches its rejection to the promise returned and
 * reports it where its own place reports the callback's synchronous throw
 * (#3109).
 *
 * A THENABLE, not `Promise.prototype` (#2251): a promise from another realm, or
 * any object or function with a callable `then`, is adopted the same way. A
 * primitive is never one, as in the platform's own promise resolution, so a
 * `then` on `Number.prototype` is not read.
 *
 * `then` is read ONCE, and the function read is the function called (#2136). A
 * read that throws — a getter, a `Proxy` trap — throws out of this call. The
 * function runs before this call returns, through `Reflect.apply`, so a `call`
 * of its own is never read; a throw from it rejects the promise unless it has
 * called `resolve` or `reject` first.
 *
 * A reaction attached to the promise returned runs on a later microtask, never
 * inside the caller's `try`.
 */
export function adoptThenable(value: unknown): Promise<unknown> | undefined {
  if (
    (typeof value !== "object" || value === null) &&
    typeof value !== "function"
  ) {
    return undefined;
  }

  const then: unknown = (value as { then?: unknown }).then;

  if (typeof then !== "function") {
    return undefined;
  }

  return settleThrough(then as Then, value);
}

/**
 * Settles a promise of `IntrinsicPromise` through `then`. A function of its
 * own: an executor written inside `adoptThenable` closes over `then` and
 * `value`, and the engine allocates that context on every call, optimized or
 * not, a non-thenable's included.
 */
function settleThrough(then: Then, value: unknown): Promise<unknown> {
  return new IntrinsicPromise<unknown>((resolve, reject) => {
    Reflect.apply(then, value, [resolve, reject]);
  });
}

/** The reaction to a rejection the caller has already reported another way. */
export const ignoreRejection = (): undefined => undefined;
