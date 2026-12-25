// packages/logger-plugin/src/internal/formatting.ts

import type { RouterError, State } from "@real-router/core";

/**
 * Formats route name for logging output.
 * Handles undefined/null.
 */
export const formatRouteName = (state?: State): string => {
  return state?.name ?? "(none)";
};

/**
 * Formats execution time information.
 * Uses adaptive units:
 * - Microseconds (μs) for <0.1ms
 * - Milliseconds (ms) for ≥0.1ms
 *
 * @param startTime - Start time or null
 * @param now - Function to get current time
 * @returns String with time or empty string
 */
export const formatTiming = (
  startTime: number | null,
  now: () => number,
): string => {
  if (startTime === null) {
    return "";
  }

  const durationMs = now() - startTime;

  if (!Number.isFinite(durationMs) || durationMs < 0) {
    return " (?)";
  }

  if (durationMs < 0.1) {
    const durationMks = (durationMs * 1000).toFixed(2);

    return ` (${durationMks}μs)`;
  }

  const duration = durationMs.toFixed(2);

  return ` (${duration}ms)`;
};

/**
 * What names a failure in the error line: its own `code` when that is a string,
 * which a decision of the router always carries, else its name (#3088). The
 * error may be the application's, so its `code` is read under `try`.
 */
export const formatErrorLabel = (error: RouterError | Error): string => {
  try {
    if ("code" in error && typeof error.code === "string") {
      return error.code;
    }
  } catch {
    // Named below, as an error without a code is.
  }

  return error.name;
};

/**
 * Creates a label for Performance API from route names.
 */
export const createTransitionLabel = (
  fromRoute: string,
  toRoute: string,
): string => {
  return `${fromRoute}→${toRoute}`;
};
