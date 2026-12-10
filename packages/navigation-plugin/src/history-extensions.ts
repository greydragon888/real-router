import { extractPathFromAbsoluteUrl } from "./browser-env";

import type { NavigationBrowser } from "./types";
import type { State } from "@real-router/core";
import type { PluginApi } from "@real-router/core/api";

/**
 * Validates a candidate history entry for `traverseToLast(routeName)` and
 * returns both the entry (now known non-null) and the matched router state.
 * Extracted from `NavigationPlugin` so the three error branches (missing
 * entry, null url, unmatched url) can be tested directly without vi.spyOn
 * on module namespaces — the star-import spy pattern is fragile under ESM
 * and was working by accident in history-extensions.test.ts.
 *
 * Throws a descriptive Error on any failure; the caller (NavigationPlugin)
 * propagates it as the rejection of `traverseToLast`.
 */
export function resolveEntryToMatchedState(
  entry: NavigationHistoryEntry | undefined,
  routeName: string,
  api: PluginApi,
  base: string,
): { entry: NavigationHistoryEntry; entryUrl: string; matchedState: State } {
  if (!entry) {
    throw new Error(`No history entry for route "${routeName}"`);
  }

  const entryUrl = entry.url;

  if (!entryUrl) {
    throw new Error(`No matching route for entry URL "${entryUrl}"`);
  }

  const path = extractPathFromAbsoluteUrl(entryUrl, base);
  const matchedState = api.matchPath(path);

  if (!matchedState) {
    throw new Error(`No matching route for entry URL "${entryUrl}"`);
  }

  // entryUrl is returned alongside `entry` so callers can read the validated
  // URL without re-doing the null check — TypeScript cannot narrow a property
  // access through a control-flow guard on `entry.url`.
  return { entry, entryUrl, matchedState };
}

/**
 * Converts a NavigationHistoryEntry to a State via URL matching.
 * Uses URL matching (not entry.getState()) because:
 * - Entries before plugin init have no state
 * - Entries after getRoutesApi(router).replace(routes) may have stale state
 * - Entries from other SPAs on the same origin have foreign state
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
 * an entry of that page (#3048). The page is read as every entry is, through
 * `matchPath`, and an entry is of that page when its state prints the path the
 * page's state prints — whatever trailing slash either path keeps (#3051).
 */
export function findLastEntryForRoute(
  entries: NavigationHistoryEntry[],
  routeName: string,
  api: PluginApi,
  base: string,
  currentKey: string | undefined,
  shownPath: string | undefined,
): NavigationHistoryEntry | undefined {
  const page =
    shownPath === undefined ? undefined : printedPagePath(shownPath, api);

  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];

    if (entry.key === currentKey) {
      continue;
    }

    const state = entryToState(entry, api, base);

    if (state?.name === routeName && printedPath(state, api) !== page) {
      return entry;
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
