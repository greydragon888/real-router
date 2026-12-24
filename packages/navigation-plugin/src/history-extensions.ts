import { UNKNOWN_ROUTE } from "@real-router/core";

import { extractPathFromAbsoluteUrl } from "./browser-env";
import { LOGGER_CONTEXT } from "./constants";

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
 * Reads the URL of an entry. An entry whose reading a callback of its route
 * refuses is reported and answers `undefined`, so the lookup goes on without
 * it.
 */
function readEntryUrl(
  url: string,
  api: PluginApi,
  base: string,
): PathReading | undefined {
  const reading = api.readPath(extractPathFromAbsoluteUrl(url, base));

  if (reading.refused === undefined) {
    return reading;
  }

  api.logger.warn(
    LOGGER_CONTEXT,
    `The history entry "${url}" cannot be read, so it is skipped`,
    reading.refused,
  );

  return undefined;
}

/** The state of a route `reading` gives: the not-found page is no route's. */
function routeStateOf(reading: PathReading | undefined): State | undefined {
  const state = reading?.state;

  return state?.name === UNKNOWN_ROUTE ? undefined : state;
}

/**
 * Converts a NavigationHistoryEntry to a State via URL matching.
 * Uses URL matching (not entry.getState()) because:
 * - Entries before plugin init have no state
 * - Entries after getRoutesApi(router).replace(routes) may have stale state
 * - Entries from other SPAs on the same origin have foreign state
 *
 * `undefined` for an entry no route matches and for one that cannot be read.
 */
export function entryToState(
  entry: NavigationHistoryEntry | undefined,
  api: PluginApi,
  base: string,
): State | undefined {
  if (!entry?.url) {
    return undefined;
  }

  return routeStateOf(readEntryUrl(entry.url, api, base));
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
 * reading it chose the entry by, whose navigation the caller commits. An entry
 * that cannot be read is no candidate.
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

    const reading = readEntryUrl(url, api, base);
    const state = routeStateOf(reading);

    if (
      reading !== undefined &&
      state?.name === routeName &&
      printedPath(state, api) !== page
    ) {
      return { entry, url, reading };
    }
  }

  return undefined;
}

/**
 * The path the page at `shownPath` prints, read as an entry is. A page no route
 * matches, or one that cannot be read, keeps its own path: the router shows
 * that page already, so the entries are compared with the path it shows.
 */
function printedPagePath(shownPath: string, api: PluginApi): string {
  const shown = routeStateOf(api.readPath(shownPath));

  return shown === undefined ? shownPath : printedPath(shown, api);
}

/**
 * The path a state read off a URL prints. It carries no trailing slash
 * `trailingSlash: "preserve"` keeps from that URL. The reading resolved the
 * state and printed it once, so this neither forwards it again nor throws.
 */
function printedPath(state: State, api: PluginApi): string {
  return api.buildPathResolved(state.name, state.params, state.search);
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
