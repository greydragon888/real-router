/**
 * What the two measured tools write into an error they handle (#2775): Node's
 * `fetch` captures a stack trace onto the reason of an aborted signal, and
 * Bluebird's long stack traces define `stack` and add `__stackCleaned__` on a
 * rejection value. Throws where either tool throws: on an object that is not
 * extensible, or whose `stack` cannot be redefined.
 */
export function writeLikeTools(value: unknown): void {
  const target = value as object;

  Error.captureStackTrace(target);
  Object.defineProperty(target, "stack", {
    value: "rewritten by a tool",
    writable: true,
    configurable: true,
    enumerable: false,
  });
  Object.defineProperty(target, "__stackCleaned__", {
    value: true,
    writable: true,
    configurable: true,
    enumerable: false,
  });
}
