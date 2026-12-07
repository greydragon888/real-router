/**
 * Thenables of the shapes a place of core adopts or refuses (class #3109), and
 * a watch over the process-level faults a thenable left without a handler
 * raises.
 */

/**
 * Two macrotask turns: a thenable of this module settles on a timer, and Node
 * reports a rejection left without a handler at the end of the turn it
 * settled in.
 */
export const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 20));

/**
 * Runs `action`, then lets it settle, with the process-level fault listeners
 * detached — vitest's among them — the way `captureUnhandledRejections` in
 * `./index.ts` does. Async, and it watches `uncaughtException` too: a thenable
 * calls the callbacks core hands it from a timer of its own.
 */
export async function watchProcess(
  action: () => Promise<void>,
): Promise<{ unhandled: unknown[]; uncaught: unknown[] }> {
  const seen = { unhandled: [] as unknown[], uncaught: [] as unknown[] };
  const previousUnhandled = process.listeners("unhandledRejection");
  const previousUncaught = process.listeners("uncaughtException");
  const onUnhandled = (reason: unknown): void => {
    seen.unhandled.push(reason);
  };
  const onUncaught = (error: unknown): void => {
    seen.uncaught.push(error);
  };

  process.removeAllListeners("unhandledRejection");
  process.removeAllListeners("uncaughtException");
  process.on("unhandledRejection", onUnhandled);
  process.on("uncaughtException", onUncaught);

  try {
    await action();
    await settle();
  } finally {
    process.off("unhandledRejection", onUnhandled);
    process.off("uncaughtException", onUncaught);

    for (const listener of previousUnhandled) {
      process.on("unhandledRejection", listener);
    }

    for (const listener of previousUncaught) {
      process.on("uncaughtException", listener);
    }
  }

  return seen;
}

/**
 * A rejected native promise whose `then` answers the intrinsic method on the
 * first read and `undefined` after it: a caller that reads `then` twice takes
 * it for a plain value on the second read.
 */
export function drifting(error: Error): Promise<never> {
  const promise = Promise.reject(error);
  let reads = 0;

  // eslint-disable-next-line unicorn/no-thenable -- the drifting `then` slot IS the subject under test
  void Object.defineProperty(promise, "then", {
    get() {
      reads += 1;

      return reads === 1 ? Promise.prototype.then : undefined;
    },
  });

  return promise;
}

type Then = (
  onFulfilled: unknown,
  onRejected: (error: unknown) => void,
) => void;

/** A thenable outside Promises/A+: it rejects from a timer of its own. */
export function lateRejecting(error: Error): { then: Then } {
  return {
    // eslint-disable-next-line unicorn/no-thenable -- a value carrying `then` is the shape under test
    then(_onFulfilled, onRejected) {
      setTimeout(() => {
        onRejected(error);
      }, 5);
    },
  };
}

/** Its `then` carries a `call` of its own, which `then.call(…)` would run. */
export function ownCall(error: Error): { then: Then } {
  const thenable = lateRejecting(error);

  Object.defineProperty(thenable.then, "call", { value: () => undefined });

  return thenable;
}

/** Its `then` has a null prototype, so it has no `call` at all. */
export function nullProto(error: Error): { then: Then } {
  const thenable = lateRejecting(error);

  Object.setPrototypeOf(thenable.then, null);

  return thenable;
}

/** A thenable whose `then` throws when it is called. */
export const throwingThen = (error: Error): { then: () => never } => ({
  // eslint-disable-next-line unicorn/no-thenable -- a value carrying `then` is the shape under test
  then: () => {
    throw error;
  },
});

/** A value whose read of `then` throws. */
export const unreadable = (error: Error): object =>
  // eslint-disable-next-line unicorn/no-thenable -- the throwing `then` slot is the subject
  Object.defineProperty({}, "then", {
    get() {
      throw error;
    },
  });
