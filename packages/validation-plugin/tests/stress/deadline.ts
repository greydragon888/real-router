import { runInNewContext } from "node:vm";

/**
 * Calls `fn` under the watchdog of `node:vm`, which interrupts it once it has
 * run `ms` milliseconds and throws `ERR_SCRIPT_EXECUTION_TIMEOUT`.
 *
 * ⚠ The guards that use it are synchronous, and vitest's `testTimeout` cannot
 * interrupt synchronous code: without the watchdog, a regression that never
 * returns holds the worker, and the suite never reports.
 */
export function withinDeadline<T>(fn: () => T, ms: number): T {
  // eslint-disable-next-line sonarjs/code-eval -- a constant script: its timeout is what interrupts synchronous code
  return runInNewContext("fn()", { fn }, { timeout: ms }) as T;
}
