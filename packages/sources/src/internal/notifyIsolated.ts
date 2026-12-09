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
export function notifyIsolated(listener: () => unknown): void {
  try {
    adoptThenable(listener())?.catch(rethrowLater);
  } catch (error) {
    rethrowLater(error);
  }
}
