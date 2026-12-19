import { vi } from "vitest";

import type { LogCallback, LoggerConfig } from "@real-router/core";
import type { Mock } from "vitest";

/** The context of the messages the plugin logs. */
export const PLUGIN_CONTEXT = "ssr-data-plugin";

/**
 * The page globals of the deferred transport, by the names the bootstrap
 * script of `@real-router/ssr-data-plugin/server` installs: the registry and
 * the two functions the streamed settle scripts call.
 */
const DEFER_GLOBALS = [
  "__rrDeferRegistry__",
  "__rrDefer__",
  "__rrDeferError__",
] as const;

/** What the page holds of the deferred transport. */
export interface DeferPage {
  __rrDeferRegistry__?: Map<string, { promise: Promise<unknown> }>;
  __rrDefer__?: (key: string, json: string) => void;
  __rrDeferError__?: (key: string, json: string) => void;
}

/** The deferred transport of the page this suite runs in. */
export const deferPage = globalThis as DeferPage;

/** Leaves the page without a deferred registry or settle functions, as a fresh page is. */
export function resetDeferPage(): void {
  for (const name of DEFER_GLOBALS) {
    delete (globalThis as Record<string, unknown>)[name];
  }
}

/**
 * Runs a script of the deferred transport in this realm, as a browser runs
 * the `<script>` it arrives in.
 */
export function runPageScript(code: string): void {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, sonarjs/code-eval -- a script `getDeferBootstrapScript` or `injectDeferredScripts` produced
  new Function(code)();
}

/** How a promise of the page stands. */
export type Settlement =
  { readonly resolved: unknown } | { readonly rejected: unknown } | "pending";

/**
 * What `promise` has settled with by the next timer tick. A settle script
 * settles its entry synchronously, so a promise of the page still pending then
 * is one no script that ran will settle, and the cell reads `"pending"`
 * instead of waiting out the test timeout.
 */
export function settledNow(promise: Promise<unknown>): Promise<Settlement> {
  return Promise.race([
    promise.then(
      (resolved) => ({ resolved }),
      (error: unknown) => ({ rejected: error }),
    ),
    new Promise<"pending">((resolve) => {
      setTimeout(() => {
        resolve("pending");
      }, 0);
    }),
  ]);
}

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
