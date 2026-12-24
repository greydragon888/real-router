/* eslint-disable @typescript-eslint/method-signature-style -- method syntax required for declaration merging overload (property syntax causes TS2717) */

import type { Params, SearchParams, State } from "@real-router/core";

export { navigationPluginFactory } from "./factory";

export { PLUGIN_SYNC_INFO } from "./navigation-browser";

export type {
  NavigationPluginOptions,
  NavigationBrowser,
  NavigationMeta,
  NavigationDirection,
} from "./types";

declare module "@real-router/core/types" {
  interface StateContext {
    navigation?: import("./types").NavigationMeta;
    /**
     * URL fragment ("hash") layer state (#532). Populated by both URL plugins
     * (navigation-plugin, browser-plugin) — they are mutually exclusive at
     * runtime, so only one writes to this namespace.
     */
    url?: import("./browser-env").UrlContext;
  }

  interface NavigationOptions {
    /**
     * URL fragment override (decoded, no leading "#") (#532).
     * Tri-state: `undefined` → preserve current; `""` → clear; non-empty → set.
     */
    hash?: string;
    /**
     * @internal — set by URL plugins on hash-only browser-driven navigation.
     * Subscribers should branch on `state.context.url.hashChanged` instead.
     */
    hashChange?: boolean;
  }
}

declare module "@real-router/core" {
  interface Router {
    buildUrl(
      name: string,
      params?: Params,
      search?: SearchParams,
      options?: { hash?: string },
    ): string;
    matchUrl(url: string): State | undefined;

    /**
     * The router path of a URL `buildUrl` can print, and `undefined` for any
     * other: one of another origin or outside `base`. It
     * matches no route and calls no callback of one, so it never throws.
     * Added by navigation plugin.
     */
    urlToPath(url: string): string | undefined;

    /**
     * The router path of the address the browser shows: what `start()`
     * starts from when it is given no path. Added by navigation plugin.
     */
    getLocation(): string;

    /**
     * Holds the address bar (#3234): the router's next commit, and each
     * later commit of that same state, write no URL, until the returned
     * function runs or the router commits another state.
     * `hydrateRouter` holds it while the server's state is not the one the
     * address shows. Added by navigation plugin.
     */
    holdAddress(): () => void;
    replaceHistoryState(
      name: string,
      params?: Params,
      search?: SearchParams,
      options?: { hash?: string },
    ): void;
    peekBack(): State | undefined;
    peekForward(): State | undefined;
    hasVisited(routeName: string): boolean;
    getVisitedRoutes(): string[];
    getRouteVisitCount(routeName: string): number;
    traverseToLast(routeName: string): Promise<State>;
    canGoBack(): boolean;
    canGoForward(): boolean;
    canGoBackTo(routeName: string): boolean;
    start(path?: string): Promise<State>;
  }
}
