import { createRouter } from "@real-router/core";

import { hashPluginFactory } from "@real-router/hash-plugin";

import type { Browser } from "@real-router/hash-plugin";

export type OnStateChangeFn = (state: unknown) => void;

/**
 * The address as the plugin's own browser reads it under `hashPrefix`: a
 * router that is never started lends its `getLocation`, so the tests and the
 * production reader run one function.
 */
export function createLocationReader(hashPrefix = ""): () => string {
  const reader = createRouter([]);

  reader.usePlugin(hashPluginFactory({ hashPrefix }));

  return () => reader.getLocation();
}

/**
 * A `Browser` over jsdom's History API that reports every state it writes to
 * `onStateChange`.
 */
export function createMockedBrowser(
  onStateChange: OnStateChangeFn = () => {},
  hashPrefix = "",
): Browser {
  return {
    pushState: (state, url) => {
      onStateChange(state);
      globalThis.history.pushState(state, "", url);
    },
    replaceState: (state, url) => {
      onStateChange(state);
      globalThis.history.replaceState(state, "", url);
    },
    addPopstateListener: (fn) => {
      globalThis.addEventListener("popstate", fn);

      return () => {
        globalThis.removeEventListener("popstate", fn);
      };
    },
    addHashChangeListener: (fn) => {
      globalThis.addEventListener("hashchange", fn);

      return () => {
        globalThis.removeEventListener("hashchange", fn);
      };
    },
    getLocation: createLocationReader(hashPrefix),
    getHash: () => globalThis.location.hash,
    getState: () => globalThis.history.state as unknown,
    go: (delta) => {
      globalThis.history.go(delta);
    },
    replaceEntryState: (state) => {
      globalThis.history.replaceState(state, "");
    },
  };
}
