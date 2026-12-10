import { createRouter } from "@real-router/core";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import { createMockNavigationBrowser } from "../helpers/testUtils";

import type { NavigationBrowser } from "../../src/types";
import type { Route, Router, Unsubscribe } from "@real-router/core";

export const noop = (): void => undefined;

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
  browser: NavigationBrowser;
  /** Navigate listeners registered through `browser` and not yet removed. */
  liveNavigateListeners: () => number;
}

/**
 * The test `NavigationBrowser` over `mockNav`, counting the navigate listeners
 * registered through it. The plugin registers its listener through the
 * browser it is given, so the count is the plugin's own; a remover counts
 * once, however often it is called.
 */
export function createCountingBrowser(
  mockNav: MockNavigation,
): CountingBrowser {
  const browser = createMockNavigationBrowser(mockNav);
  const register = browser.addNavigateListener;
  let live = 0;

  browser.addNavigateListener = (fn) => {
    const remove = register(fn);
    let removed = false;

    live++;

    return () => {
      if (!removed) {
        removed = true;
        live--;
      }

      remove();
    };
  };

  return { browser, liveNavigateListeners: () => live };
}

export interface StressRouterResult {
  router: Router;
  mockNav: MockNavigation;
  browser: NavigationBrowser;
  unsubscribe: Unsubscribe;
  liveNavigateListeners: () => number;
}

export function createStressRouter(options?: {
  forceDeactivate?: boolean;
  base?: string;
  allowNotFound?: boolean;
  defaultRoute?: string;
  routes?: Route[];
}): StressRouterResult {
  const mockNav = new MockNavigation("http://localhost/");
  const { browser, liveNavigateListeners } = createCountingBrowser(mockNav);

  const router = createRouter(options?.routes ?? routeConfig, {
    defaultRoute: options?.defaultRoute ?? "home",
    allowNotFound: options?.allowNotFound ?? true,
  });

  const unsubscribe = router.usePlugin(
    navigationPluginFactory(
      {
        forceDeactivate: options?.forceDeactivate ?? true,
        base: options?.base ?? "",
      },
      browser,
    ),
  );

  return { router, mockNav, browser, unsubscribe, liveNavigateListeners };
}

export async function waitForTransitions(ms = 50): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
