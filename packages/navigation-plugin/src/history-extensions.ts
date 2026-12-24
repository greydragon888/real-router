import { UNKNOWN_ROUTE } from "@real-router/core";

import { extractPathFromAbsoluteUrl } from "./browser-env";

import type { NavigationBrowser } from "./types";
import type { PathReading, State } from "@real-router/core";
import type { PluginApi } from "@real-router/core/api";

/** An entry `findLastEntryForRoute` found, its URL and the router's reading of it. */
export interface RouteEntry {
  entry: NavigationHistoryEntry;
  url: string;
  reading: PathReading;
}

/**
 * Converts a NavigationHistoryEntry to a State via URL matching.
 * Uses URL matching (not entry.getState()) because:
 * - Entries before plugin init have no state
 * - Entries after getRoutesApi(router).replace(routes) may have stale state
 * - Entries from other SPAs on the same origin have foreign state
 *
 * A throw of `matchPath` — a route codec that refuses the URL — reaches the
 * caller.
 */
export function entryToState(
  entry: NavigationHistoryEntry | undefined,
  api: PluginApi,
  base: string,
): State | undefined {
  if (!entry?.url) {
    return undefined;
  }

  return (
    api.matchPath(extractPathFromAbsoluteUrl(entry.url, base)) ?? undefined
  );
}

function peekAt(
  browser: NavigationBrowser,
  api: PluginApi,
  base: string,
  offset: number,
): State | undefined {
  const idx = browser.currentEntry?.index;

  if (idx == null) {
    return undefined;
  }

  return entryToState(browser.entries()[idx + offset], api, base);
}

export function peekBack(
  browser: NavigationBrowser,
  api: PluginApi,
  base: string,
): State | undefined {
  return peekAt(browser, api, base, -1);
}

export function peekForward(
  browser: NavigationBrowser,
  api: PluginApi,
  base: string,
): State | undefined {
  return peekAt(browser, api, base, 1);
}

export function hasVisited(
  browser: NavigationBrowser,
  api: PluginApi,
  base: string,
  routeName: string,
): boolean {
  return browser.entries().some((entry) => {
    const state = entryToState(entry, api, base);

    return state?.name === routeName;
  });
}

export function getVisitedRoutes(
  browser: NavigationBrowser,
  api: PluginApi,
  base: string,
): string[] {
  const names = new Set<string>();

  for (const entry of browser.entries()) {
    const state = entryToState(entry, api, base);

    if (state) {
      names.add(state.name);
    }
  }

  return [...names];
}

export function getRouteVisitCount(
  browser: NavigationBrowser,
  api: PluginApi,
  base: string,
  routeName: string,
): number {
  let count = 0;

  for (const entry of browser.entries()) {
    if (entryToState(entry, api, base)?.name === routeName) {
      count++;
    }
  }

  return count;
}

/**
 * Finds the last NavigationHistoryEntry matching the given route name that is
 * not the page the router shows at `shownPath`: neither the current entry nor
 * an entry of that page (#3048). The page is matched as every entry is, and an
 * entry is of that page when its state prints the path the page's state prints
 * — whatever trailing slash either path keeps (#3051). It answers with the
 * reading it chose the entry by, whose navigation the caller commits, and
 * throws what refused an entry it meets on the way: that entry has no route to
 * compare.
 */
export function findLastEntryForRoute(
  entries: NavigationHistoryEntry[],
  routeName: string,
  api: PluginApi,
  base: string,
  currentKey: string | undefined,
  shownPath: string | undefined,
): RouteEntry | undefined {
  const page =
    shownPath === undefined ? undefined : printedPagePath(shownPath, api);

  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    const url = entry.url;

    if (entry.key === currentKey || !url) {
      continue;
    }

    const reading = api.readPath(extractPathFromAbsoluteUrl(url, base));

    if (reading.refused) {
      throw reading.refused;
    }

    const { state } = reading;

    // An entry on the not-found page is no route's, whatever name is asked.
    if (
      state !== undefined &&
      state.name !== UNKNOWN_ROUTE &&
      state.name === routeName &&
      printedPath(state, api) !== page
    ) {
      return { entry, url, reading };
    }
  }

  return undefined;
}

/**
 * The path the page at `shownPath` prints, read as an entry is: matched, then
 * printed. A page that cannot be read so keeps its own path — one no route
 * matches, or one whose reading throws, as a route codec that cannot print
 * what it read does: the router shows that page already, so the call compares
 * the entries with the path it shows rather than failing on it.
 */
function printedPagePath(shownPath: string, api: PluginApi): string {
  try {
    const shown = api.matchPath(shownPath);

    return shown ? printedPath(shown, api) : shownPath;
  } catch {
    return shownPath;
  }
}

/**
 * The path a navigation to `state` builds: `forwardState`, then
 * `buildPathResolved`. It carries no trailing slash `trailingSlash: "preserve"`
 * keeps from a URL.
 */
function printedPath(state: State, api: PluginApi): string {
  const forwarded = api.forwardState(state.name, state.params, state.search);

  return api.buildPathResolved(
    forwarded.name,
    forwarded.params,
    forwarded.search,
  );
}

export function canGoBack(browser: NavigationBrowser): boolean {
  const idx = browser.currentEntry?.index;

  return idx != null && idx > 0;
}

export function canGoForward(browser: NavigationBrowser): boolean {
  const idx = browser.currentEntry?.index;

  if (idx == null) {
    return false;
  }

  return idx < browser.entries().length - 1;
}

export function canGoBackTo(
  browser: NavigationBrowser,
  api: PluginApi,
  base: string,
  routeName: string,
): boolean {
  const idx = browser.currentEntry?.index;

  if (idx == null) {
    return false;
  }

  const entries = browser.entries();

  for (let i = idx - 1; i >= 0; i--) {
    const state = entryToState(entries[i], api, base);

    if (state?.name === routeName) {
      return true;
    }
  }

  return false;
}
