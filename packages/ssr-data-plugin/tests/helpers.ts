import { vi } from "vitest";

import type { LogCallback, LoggerConfig } from "@real-router/core";
import type { Mock } from "vitest";

/** The context of the messages the plugin logs. */
export const PLUGIN_CONTEXT = "ssr-data-plugin";

/**
 * What each reason a hydration payload goes unused reads as in the warning
 * (#2911) — the suite's own copy of the text, so a cell compares the plugin's
 * words against these rather than against themselves.
 */
export const MISS = {
  params: "its params differ from the ones its path commits",
  search: "its search differs from the one its path commits",
  context: "it carries no context",
  data: 'its context carries no "data"',
  noRoute: "it names no route",
  route: (name: string): string => `it names route "${name}"`,
} as const;

/** The warning the plugin logs for a payload `route` does not use. */
export function missWarning(route: string, misses: readonly string[]): string {
  return `hydrateRouter: the payload is not used for route "${route}" — ${misses.join("; ")}. The loader runs, and start() waits for it.`;
}

/**
 * A router `logger` option that records every message, with the console off.
 * The plugin reports an unused hydration payload on the router's logger, so a
 * cell reads it from `callback`.
 */
export function recordingLogger(): {
  readonly logger: Partial<LoggerConfig>;
  readonly callback: Mock<LogCallback>;
  /** The warnings the plugin logged, in the order it logged them. */
  readonly warnings: () => string[];
} {
  const callback = vi.fn<LogCallback>();

  return {
    logger: { level: "none", callbackIgnoresLevel: true, callback },
    callback,
    warnings: () =>
      callback.mock.calls
        .filter(
          ([level, context]) => level === "warn" && context === PLUGIN_CONTEXT,
        )
        .map((call) => call[2]),
  };
}
