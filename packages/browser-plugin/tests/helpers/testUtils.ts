import type { Browser } from "@real-router/browser-plugin";
import type { State } from "@real-router/core";

/**
 * A `Browser` over jsdom's History API, written as an application that hands
 * the plugin its own would write it. `getLocation` reads the path and the
 * query as they stand, with no base stripped.
 */
export const createJsdomBrowser = (): Browser => ({
  pushState: (state, path) => {
    globalThis.history.pushState(state, "", path);
  },
  replaceState: (state, path) => {
    globalThis.history.replaceState(state, "", path);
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
  getLocation: () => globalThis.location.pathname + globalThis.location.search,
  getHash: () => globalThis.location.hash,
  getState: () => globalThis.history.state as unknown,
  go: (delta) => {
    globalThis.history.go(delta);
  },
  replaceEntryState: (state) => {
    globalThis.history.replaceState(state, "");
  },
});

export const noop = (): void => undefined;

export const routerConfig = [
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

/**
 * `routerConfig` with a query channel declared on `users.list` (#1586).
 *
 * The popstate rollback lost the query for as long as it did because no
 * fixture in this package declared a `?` name — every rollback assertion
 * compared a bare path against a bare path and passed on the bug.
 */
export const queryRouterConfig = [
  {
    name: "users",
    path: "/users",
    children: [
      { name: "view", path: "/view/:id" },
      { name: "list", path: "/list?tab&sort" },
    ],
  },
  { name: "home", path: "/home" },
  { name: "index", path: "/" },
];

export const withoutMeta = (
  state: State,
): {
  name: string;
  params: Record<string, unknown>;
  path: string;
} => ({
  name: state.name,
  params: state.params,
  path: state.path,
});

export const createMockedBrowser = (
  onStateChange: (state: State | undefined) => void,
): Browser => {
  const jsdomBrowser = createJsdomBrowser();

  return {
    ...jsdomBrowser,
    pushState: (state, url) => {
      onStateChange(state as State | undefined);
      jsdomBrowser.pushState(state, url);
    },
    replaceState: (state, url) => {
      onStateChange(state as State | undefined);
      jsdomBrowser.replaceState(state, url);
    },
  };
};
