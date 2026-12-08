// packages/validation-plugin/src/helpers.ts

import type { LimitsConfig } from "@real-router/core";

/**
 * Core's `DEFAULT_LIMITS`, mirrored — the plugin's ONE copy (#1879).
 *
 * ⚑ A copy on purpose: core keeps the table internal, and exporting it to remove
 * the duplication would make the numbers part of its published contract (owner
 * decision, #1879). What keeps the copy honest is
 * `limit-defaults-authority-1879.test.ts`, which reads what core actually
 * ENFORCES rather than what any source file says.
 *
 * ⚑ `Readonly<LimitsConfig>` is core's own interface, so a sixth limit added
 * there fails this object with TS2741 before a test runs — the same thing that
 * catches a limit `createLimits` forgets.
 */
export const CORE_LIMIT_DEFAULTS: Readonly<LimitsConfig> = Object.freeze({
  maxDependencies: 100,
  maxPlugins: 50,
  maxListeners: 10_000,
  warnListeners: 1000,
  maxLifecycleHandlers: 200,
});

/**
 * The async-shape checks read a function's source through this intrinsic:
 * called on the function, it skips the function's own `toString`, which is
 * application code, and captured at module load, it skips a replacement of
 * `Function.prototype.toString` made after (#3113) — as core's
 * `assertForwardToShape` reads a `forwardTo` (#3111).
 */
const functionToString = Function.prototype.toString;

/**
 * Whether a function is async: a native one, or one a compiler transpiled to
 * the `__awaiter` helper. The caller has checked that `fn` is a function.
 */
// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type -- needs constructor.name access
export function isAsyncFunction(fn: Function): boolean {
  return (
    (fn as { constructor: { name: string } }).constructor.name ===
      "AsyncFunction" || functionToString.call(fn).includes("__awaiter")
  );
}

export function computeThresholds(limit: number): {
  warn: number;
  error: number;
} {
  return {
    warn: Math.floor(limit * 0.2),
    error: Math.floor(limit * 0.5),
  };
}
