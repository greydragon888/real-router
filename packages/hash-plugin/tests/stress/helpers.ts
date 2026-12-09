import { createRouter } from "@real-router/core";

import { hashPluginFactory } from "@real-router/hash-plugin";

import { createSafeBrowser } from "../../src/browser-env";
import { buildHashLocation, createHashPrefixRegex } from "../../src/hash-utils";

import type { Browser } from "../../src/browser-env";
import type { Router, Unsubscribe } from "@real-router/core";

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

export interface LiveListeners {
  popstate: number;
  hashchange: number;
}

export interface CountingBrowser {
  browser: Browser;
  /** Listeners registered through `browser` and not yet removed. */
  liveListeners: () => LiveListeners;
}

/**
 * The window's History API behind a `Browser` that counts the popstate and
 * hashchange listeners registered through it. The plugin registers both of
 * its listeners through the `Browser` it is given, so the counts are its own.
 */
export function createCountingBrowser(
  hashPrefix = "",
  context = "hash-plugin",
): CountingBrowser {
  const prefixRegex = createHashPrefixRegex(hashPrefix);
  const safeBrowser = createSafeBrowser(
    () =>
      buildHashLocation(
        globalThis.location.hash,
        globalThis.location.search,
        prefixRegex,
      ),
    context,
  );
  const live: LiveListeners = { popstate: 0, hashchange: 0 };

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

      live.popstate++;

      return () => {
        live.popstate--;
        remove();
      };
    },
    addHashChangeListener: (fn) => {
      const remove = safeBrowser.addHashChangeListener(fn);

      live.hashchange++;

      return () => {
        live.hashchange--;
        remove();
      };
    },
  };

  return { browser, liveListeners: () => ({ ...live }) };
}

export interface StressRouterResult {
  router: Router;
  browser: Browser;
  dispatchPopstate: (state: Record<string, unknown> | null) => void;
  unsubscribe: Unsubscribe;
  liveListeners: () => LiveListeners;
}

export function createStressRouter(options?: {
  forceDeactivate?: boolean;
  base?: string;
  allowNotFound?: boolean;
  defaultRoute?: string;
  hashPrefix?: string;
}): StressRouterResult {
  const hashPrefix = options?.hashPrefix ?? "";
  const { browser, liveListeners } = createCountingBrowser(hashPrefix);

  const router = createRouter(routeConfig, {
    defaultRoute: options?.defaultRoute ?? "home",
    allowNotFound: options?.allowNotFound ?? true,
  });

  const unsubscribe = router.usePlugin(
    hashPluginFactory(
      {
        forceDeactivate: options?.forceDeactivate ?? true,
        base: options?.base ?? "",
        hashPrefix,
      },
      browser,
    ),
  );

  const dispatchPopstate = (state: Record<string, unknown> | null): void => {
    globalThis.dispatchEvent(new PopStateEvent("popstate", { state }));
  };

  return { router, browser, dispatchPopstate, unsubscribe, liveListeners };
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
