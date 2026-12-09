import { createRouter, errorCodes, RouterError } from "@real-router/core";

import { browserPluginFactory } from "@real-router/browser-plugin";

import { createSafeBrowser } from "../../src/browser-env";

import type { Browser } from "../../src/browser-env";
import type { Router, Unsubscribe } from "@real-router/core";

export const noop = (): void => undefined;

/**
 * Error codes that may be thrown during stress scenarios but are NOT bugs:
 * - SAME_STATES: navigate() to current state during rapid-fire
 * - CANCELLED: superseded by next navigate() (TRANSITION_CANCELLED)
 * - ROUTE_NOT_FOUND: corrupted popstate.state (intentional in some stress tests)
 * - NOT_STARTED: race with router.stop() during teardown (ROUTER_NOT_STARTED)
 *
 * Any other RouterError code OR any non-RouterError instance must surface
 * as a test failure — silent swallowing would hide real regressions.
 */
const EXPECTED_STRESS_ERROR_CODES = new Set<string>([
  errorCodes.SAME_STATES,
  errorCodes.TRANSITION_CANCELLED,
  errorCodes.ROUTE_NOT_FOUND,
  errorCodes.ROUTER_NOT_STARTED,
]);

/**
 * Catch handler for stress-test `navigate()` calls.
 *
 * Re-throws on:
 * - Unexpected RouterError codes (unknown failures hidden by `.catch(noop)`)
 * - Non-RouterError exceptions (programming errors, plugin bugs)
 *
 * Replaces `.catch(noop)` which silently swallowed ALL errors.
 */
export function expectedStressError(error: unknown): void {
  if (error instanceof RouterError) {
    if (!EXPECTED_STRESS_ERROR_CODES.has(error.code)) {
      throw error;
    }

    return;
  }

  throw error;
}

export const routeConfig = [
  {
    name: "users",
    path: "/users",
    children: [
      { name: "view", path: "/view/:id" },
      { name: "list", path: "/list" },
    ],
  },
  { name: "home", path: "/home" },
  { name: "index", path: "/" },
];

export interface CountingBrowser {
  browser: Browser;
  /** Popstate listeners registered through `browser` and not yet removed. */
  livePopstateListeners: () => number;
}

/**
 * The window's History API behind a `Browser` that counts the popstate
 * listeners registered through it. The plugin registers its listener through
 * the `Browser` it is given, so the count is the plugin's own.
 */
export function createCountingBrowser(
  context = "browser-plugin",
): CountingBrowser {
  const safeBrowser = createSafeBrowser(
    () => globalThis.location.pathname + globalThis.location.search,
    context,
  );
  let live = 0;

  const browser: Browser = {
    ...safeBrowser,
    pushState: (state: unknown, url: string) => {
      safeBrowser.pushState(state, url);
    },
    replaceState: (state: unknown, url: string) => {
      safeBrowser.replaceState(state, url);
    },
    addPopstateListener: (fn) => {
      const remove = safeBrowser.addPopstateListener(fn);

      live++;

      return () => {
        live--;
        remove();
      };
    },
  };

  return { browser, livePopstateListeners: () => live };
}

export interface StressRouterResult {
  router: Router;
  browser: Browser;
  dispatchPopstate: (state: Record<string, unknown> | null) => void;
  unsubscribe: Unsubscribe;
  livePopstateListeners: () => number;
}

export function createStressRouter(options?: {
  forceDeactivate?: boolean;
  base?: string;
  allowNotFound?: boolean;
  defaultRoute?: string;
}): StressRouterResult {
  const { browser, livePopstateListeners } = createCountingBrowser();

  const router = createRouter(routeConfig, {
    defaultRoute: options?.defaultRoute ?? "home",
    allowNotFound: options?.allowNotFound ?? true,
  });

  const unsubscribe = router.usePlugin(
    browserPluginFactory(
      {
        forceDeactivate: options?.forceDeactivate ?? true,
        base: options?.base ?? "",
      },
      browser,
    ),
  );

  const dispatchPopstate = (state: Record<string, unknown> | null): void => {
    globalThis.dispatchEvent(new PopStateEvent("popstate", { state }));
  };

  return {
    router,
    browser,
    dispatchPopstate,
    unsubscribe,
    livePopstateListeners,
  };
}

export function makePopstateState(
  name: string,
  params: Record<string, string>,
  path: string,
): Record<string, unknown> {
  return { name, params, path };
}

export async function waitForTransitions(ms = 50): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * `count` popstate states alternating `users.list` and `users.view`, each
 * `users.view` with its own `id`: for an even `count` the last state differs
 * from every other, so a replay of any event but the last shows in the result.
 */
export function stormStates(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, i) =>
    i % 2 === 0
      ? makePopstateState("users.list", {}, "/users/list")
      : makePopstateState("users.view", { id: String(i) }, `/users/view/${i}`),
  );
}
