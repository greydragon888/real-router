import { adoptThenable } from "@real-router/core/utils";

/**
 * @internal
 *
 * Re-throws `error` in a microtask: the host's error handlers see it, and the
 * synchronous fan-out that caught it goes on.
 */
export function rethrowLater(error: unknown): void {
  queueMicrotask(() => {
    throw error;
  });
}

/**
 * @internal
 *
 * Calls one listener of a fan-out. Its throw, and the rejection of a thenable
 * it returns, both reach {@link rethrowLater}, so the remaining listeners still
 * run (#767) and a listener's failure reaches the host through one channel
 * whether it throws or rejects (#3117).
 */
export function notifyIsolated(listener: () => void): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- a listener typed `() => void` can still return a thenable, and its rejection is the listener's failure
    adoptThenable(listener())?.catch(rethrowLater);
  } catch (error) {
    rethrowLater(error);
  }
}
