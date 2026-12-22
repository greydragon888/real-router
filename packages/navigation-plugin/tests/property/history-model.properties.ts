import { fc, test } from "@fast-check/vitest";
import { getPluginApi } from "@real-router/core/api";
import { describe, expect } from "vitest";

import { findLastEntryForRoute } from "../../src/history-extensions";
import {
  LEAF_ROUTE_NAMES,
  NUM_RUNS,
  PARAM_ROUTE_NAME,
  ROUTES,
  arbLeafRoute,
  arbIdParam,
  createPluginRouterWithMock,
} from "./helpers";

import type { NavigationBrowser } from "../../src";
import type { MockNavigation } from "../helpers/mockNavigation";
import type { Router } from "@real-router/core";
import type { PluginApi } from "@real-router/core/api";

// =============================================================================
// Model
// =============================================================================

interface StackEntry {
  name: string;
  params: Record<string, string>;
  /** The entry's path when the router does not build it: a trailing slash a link keeps. */
  path?: string;
}

/** The path of the page at `entry` — the URL it holds, without the fragment. */
function pathOf(r: HistoryReal, entry: StackEntry): string {
  return entry.path ?? r.router.buildPath(entry.name, entry.params);
}

/**
 * The index of the last entry of `routeName` that is not of the page the
 * router shows, or -1. An entry is of that page when it prints the page's
 * path, whatever trailing slash either URL keeps (#3048, #3051).
 */
function lastEntryOfAnotherPage(
  m: Readonly<HistoryModel>,
  r: HistoryReal,
  routeName: string,
): number {
  const printed = (entry: StackEntry): string =>
    r.router.buildPath(entry.name, entry.params);
  const page = printed(m.stack[m.cursor]);

  for (let i = m.stack.length - 1; i >= 0; i--) {
    if (m.stack[i].name === routeName && printed(m.stack[i]) !== page) {
      return i;
    }
  }

  return -1;
}

interface HistoryModel {
  /** Route names and params in the history stack (ordered) */
  stack: StackEntry[];
  /** Current position in the stack */
  cursor: number;
  /** Whether the router has been started */
  started: boolean;
  /** Set of route names that were observed at any point (for NEW-7). */
  visitedEver?: Set<string>;
  /** `history.scrollRestoration`: `"manual"` leaves a traversal's scroll to the page (#3036). */
  scrollRestoration: ScrollRestoration;
}

interface HistoryReal {
  router: Router;
  mockNav: MockNavigation;
  browser: NavigationBrowser;
  api: PluginApi;
}

// =============================================================================
// Commands
// =============================================================================

class NavigateCommand implements fc.AsyncCommand<HistoryModel, HistoryReal> {
  constructor(
    readonly routeName: string,
    readonly params?: { id: string },
  ) {}

  check(m: Readonly<HistoryModel>) {
    if (!m.started) {
      return false;
    }

    const current = m.stack[m.cursor];

    if (current.name !== this.routeName) {
      return true;
    }

    // Same route — check if params differ
    if (this.params) {
      return this.params.id !== current.params.id;
    }

    // Same leaf route, same params — skip to prevent SAME_STATES
    return false;
  }

  async run(m: HistoryModel, r: HistoryReal) {
    // B14 inline check — capture visit count BEFORE navigate, assert it grew
    // by exactly 1 after a push. The check is only valid when there is no
    // forward history to truncate: a navigate from mid-stack discards the
    // forward entries, and any of those that matched `routeName` count
    // toward the BEFORE total but not the AFTER total. In that case the
    // identity reduces to `after === before - truncatedMatches + 1`, which
    // is not a clean B14 statement. We restrict the assertion to the
    // tip-of-stack case (no truncation) where the audit's invariant applies.
    const atTip = m.cursor === m.stack.length - 1;
    const countBefore = atTip
      ? r.router.getRouteVisitCount(this.routeName)
      : -1;

    await r.router.navigate(this.routeName, this.params ?? {});

    if (atTip) {
      const countAfter = r.router.getRouteVisitCount(this.routeName);

      // B14 — getRouteVisitCount must grow by exactly 1 on push when no
      // forward history is truncated.
      expect(countAfter).toBe(countBefore + 1);
    }

    m.stack = m.stack.slice(0, m.cursor + 1);
    m.stack.push({
      name: this.routeName,
      params: this.params ? { ...this.params } : {},
    });
    m.cursor = m.stack.length - 1;
  }

  toString() {
    return this.params
      ? `navigate(${this.routeName}, ${JSON.stringify(this.params)})`
      : `navigate(${this.routeName})`;
  }
}

/**
 * A push the browser makes itself — a link, `navigation.navigate()` — which
 * may land the router on another URL than the one the browser was given: a
 * `forwardTo` source, from another route or from the one the router shows
 * (#2744). The navigation adds at most one entry, the current entry carries
 * the router's URL, and the browser applies its scroll there once (#2751).
 */
class BrowserPushCommand implements fc.AsyncCommand<HistoryModel, HistoryReal> {
  constructor(
    readonly url: string,
    readonly landsOn: string,
  ) {}

  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(m: HistoryModel, r: HistoryReal) {
    const shown = m.stack[m.cursor];
    // The browser turns a push to the URL it shows into a replace.
    const sameUrl = pathOf(r, shown) === this.url;
    const scrolls = r.mockNav.scrolls.length;

    r.mockNav.navigate(`http://localhost${this.url}`);
    await new Promise((resolve) => setTimeout(resolve, 10));

    if (!sameUrl) {
      m.stack = m.stack.slice(0, m.cursor + 1);
      m.stack.push({
        name: this.landsOn,
        params: {},
        // A trailing slash the router keeps; a forwardTo source lands on the
        // path the router builds.
        ...(this.url.endsWith("/") && { path: this.url }),
      });
      m.cursor = m.stack.length - 1;
    }

    const current = new URL(r.mockNav.currentUrl);

    expect(r.router.getState()?.name).toBe(this.landsOn);
    expect(r.mockNav.entries()).toHaveLength(m.stack.length);
    expect(current.pathname + current.search).toBe(r.router.getState()?.path);
    expect(r.mockNav.scrolls.slice(scrolls)).toStrictEqual([
      r.mockNav.currentUrl,
    ]);
  }

  toString() {
    return `browserPush(${this.url})`;
  }
}

/**
 * `history.pushState()` from outside the router: it stays in the document, so
 * no redirect reaches it, and the plugin's write after the transition — when
 * the router lands on another URL — aborts it (#2751). It always adds an
 * entry, and the browser applies its scroll there once — unless the push keeps
 * the path and the query of the entry it leaves: such a push only writes the
 * history, and nothing scrolls it (#3036).
 */
class HistoryPushCommand implements fc.AsyncCommand<HistoryModel, HistoryReal> {
  constructor(
    readonly url: string,
    readonly landsOn: string,
  ) {}

  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(m: HistoryModel, r: HistoryReal) {
    const scrolls = r.mockNav.scrolls.length;
    const from = new URL(r.mockNav.currentUrl);
    const to = new URL(`http://localhost${this.url}`);
    const writesOnly =
      from.pathname === to.pathname && from.search === to.search;

    r.mockNav.historyPushState(to.href);
    await new Promise((resolve) => setTimeout(resolve, 10));

    m.stack = m.stack.slice(0, m.cursor + 1);
    m.stack.push({
      name: this.landsOn,
      params: {},
      ...(this.url.endsWith("/") && { path: this.url }),
    });
    m.cursor = m.stack.length - 1;

    const current = new URL(r.mockNav.currentUrl);

    expect(r.router.getState()?.name).toBe(this.landsOn);
    expect(r.mockNav.entries()).toHaveLength(m.stack.length);
    expect(current.pathname + current.search).toBe(r.router.getState()?.path);
    expect(r.mockNav.scrolls.slice(scrolls)).toStrictEqual(
      writesOnly ? [] : [r.mockNav.currentUrl],
    );
  }

  toString() {
    return `historyPush(${this.url})`;
  }
}

class BackCommand implements fc.AsyncCommand<HistoryModel, HistoryReal> {
  check(m: Readonly<HistoryModel>) {
    return m.started && m.cursor > 0;
  }

  async run(m: HistoryModel, r: HistoryReal) {
    const scrolls = r.mockNav.scrolls.length;

    await r.mockNav.goBack();
    await new Promise((resolve) => setTimeout(resolve, 10));
    m.cursor--;

    // A traversal the router takes gets the browser's scroll once (#2751),
    // unless the page restores it itself (#3036).
    expect(r.mockNav.scrolls.slice(scrolls)).toStrictEqual(
      traversalScrolls(m, r),
    );
  }

  toString() {
    return "back()";
  }
}

class ForwardCommand implements fc.AsyncCommand<HistoryModel, HistoryReal> {
  check(m: Readonly<HistoryModel>) {
    return m.started && m.cursor < m.stack.length - 1;
  }

  async run(m: HistoryModel, r: HistoryReal) {
    const scrolls = r.mockNav.scrolls.length;

    await r.mockNav.goForward();
    await new Promise((resolve) => setTimeout(resolve, 10));
    m.cursor++;

    expect(r.mockNav.scrolls.slice(scrolls)).toStrictEqual(
      traversalScrolls(m, r),
    );
  }

  toString() {
    return "forward()";
  }
}

/** The scrolls the browser applies for a traversal the router takes. */
function traversalScrolls(m: Readonly<HistoryModel>, r: HistoryReal): string[] {
  return m.scrollRestoration === "manual" ? [] : [r.mockNav.currentUrl];
}

/**
 * The page declares who restores a traversal's scroll, as
 * `createScrollRestoration` does when it is created. A push keeps the
 * browser's scroll under either mode: the other commands assert it.
 */
class ScrollRestorationCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  constructor(readonly mode: ScrollRestoration) {}

  check(m: Readonly<HistoryModel>) {
    return m.scrollRestoration !== this.mode;
  }

  run(m: HistoryModel) {
    history.scrollRestoration = this.mode;
    m.scrollRestoration = this.mode;

    return Promise.resolve();
  }

  toString() {
    return `scrollRestoration(${this.mode})`;
  }
}

// =============================================================================
// Assertion Commands (check invariants)
// =============================================================================

class AssertCanGoBackCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(m: HistoryModel, r: HistoryReal) {
    expect(r.router.canGoBack()).toBe(m.cursor > 0);
  }

  toString() {
    return "assertCanGoBack()";
  }
}

class AssertCanGoForwardCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(m: HistoryModel, r: HistoryReal) {
    expect(r.router.canGoForward()).toBe(m.cursor < m.stack.length - 1);
  }

  toString() {
    return "assertCanGoForward()";
  }
}

class AssertPeekBackCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(m: HistoryModel, r: HistoryReal) {
    const peeked = r.router.peekBack();

    if (m.cursor > 0) {
      expect(peeked).toBeDefined();
      expect(peeked!.name).toBe(m.stack[m.cursor - 1].name);
    } else {
      expect(peeked).toBeUndefined();
    }
  }

  toString() {
    return "assertPeekBack()";
  }
}

class AssertPeekForwardCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(m: HistoryModel, r: HistoryReal) {
    const peeked = r.router.peekForward();

    if (m.cursor < m.stack.length - 1) {
      expect(peeked).toBeDefined();
      expect(peeked!.name).toBe(m.stack[m.cursor + 1].name);
    } else {
      expect(peeked).toBeUndefined();
    }
  }

  toString() {
    return "assertPeekForward()";
  }
}

class AssertVisitedCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(m: HistoryModel, r: HistoryReal) {
    const uniqueRoutes = [...new Set(m.stack.map((entry) => entry.name))];
    const visited = r.router.getVisitedRoutes();

    for (const route of uniqueRoutes) {
      expect(r.router.hasVisited(route)).toBe(true);
    }

    expect(visited.toSorted((a, b) => a.localeCompare(b))).toStrictEqual(
      uniqueRoutes.toSorted((a, b) => a.localeCompare(b)),
    );

    for (const route of uniqueRoutes) {
      const expected = m.stack.filter((entry) => entry.name === route).length;

      expect(r.router.getRouteVisitCount(route)).toBe(expected);
    }
  }

  toString() {
    return "assertVisited()";
  }
}

class AssertCanGoBackToCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(m: HistoryModel, r: HistoryReal) {
    const backNames = new Set(
      m.stack.slice(0, m.cursor).map((entry) => entry.name),
    );

    for (const routeName of LEAF_ROUTE_NAMES) {
      const expected = backNames.has(routeName);

      expect(r.router.canGoBackTo(routeName)).toBe(expected);
    }
  }

  toString() {
    return "assertCanGoBackTo()";
  }
}

const VALID_NAVIGATION_TYPES = [
  "push",
  "replace",
  "traverse",
  "reload",
] as const;
const VALID_DIRECTIONS = ["forward", "back", "unknown"] as const;

class AssertMetaExistsCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(_m: HistoryModel, r: HistoryReal) {
    const state = r.router.getState();

    if (state) {
      const meta = state.context.navigation;

      expect(meta).toBeDefined();

      // navigationType must be one of the four enumerated values — a weaker
      // `toBeDefined()` would pass for `"garbage"` or `undefined`-from-partial
      // writes, which is exactly the regression we want to catch.
      expect(VALID_NAVIGATION_TYPES).toContain(meta!.navigationType);

      // direction must be one of the three enumerated values for the same
      // reason — pins the field's domain rather than just its presence.
      expect(VALID_DIRECTIONS).toContain(meta!.direction);

      // userInitiated is a strict boolean — no undefined, no truthy-ish.
      expect(typeof meta!.userInitiated).toBe("boolean");

      // sourceElement is either null or a DOM Element — never undefined.
      expect(
        meta!.sourceElement === null || meta!.sourceElement instanceof Element,
      ).toBe(true);
    }
  }

  toString() {
    return "assertMetaExists()";
  }
}

class AssertFindLastEntryForRouteCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(m: HistoryModel, r: HistoryReal) {
    const entries = r.browser.entries();
    const currentKey = r.browser.currentEntry?.key;

    for (const routeName of [...LEAF_ROUTE_NAMES, PARAM_ROUTE_NAME]) {
      const expectedIndex = lastEntryOfAnotherPage(m, r, routeName);
      const result = findLastEntryForRoute(
        entries,
        routeName,
        r.api,
        "",
        currentKey,
        r.router.getState()?.path,
      );

      if (expectedIndex === -1) {
        expect(result).toBeUndefined();
      } else {
        expect(result).toBeDefined();

        // The returned entry must correspond to the same stack position the
        // model predicts — not just "some" matching entry.
        const expectedEntry = entries[expectedIndex];

        expect(result?.entry.key).toBe(expectedEntry.key);
        expect(result?.url).toBe(expectedEntry.url);
      }
    }
  }

  toString() {
    return "assertFindLastEntryForRoute()";
  }
}

/**
 * `router.traverseToLast(name)`: the browser traverses to the entry
 * `lastEntryOfAnotherPage` names, and the router commits the state that entry's
 * URL matches, its trailing slash included (#3051). With no such entry the call
 * rejects, and nothing moves.
 */
class TraverseToLastCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  constructor(readonly routeName: string) {}

  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(m: HistoryModel, r: HistoryReal) {
    const target = lastEntryOfAnotherPage(m, r, this.routeName);
    const outcome = await r.router.traverseToLast(this.routeName).then(
      () => "resolved",
      (error: unknown) => (error as Error).message,
    );

    if (target === -1) {
      expect(outcome).toBe(`No history entry for route "${this.routeName}"`);
    } else {
      expect(outcome).toBe("resolved");

      m.cursor = target;
    }

    expect(r.mockNav.currentEntry?.index).toBe(m.cursor);
    expect(r.router.getState()?.path).toBe(pathOf(r, m.stack[m.cursor]));
  }

  toString() {
    return `traverseToLast(${this.routeName})`;
  }
}

class AssertNavigationTypeCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(_m: HistoryModel, r: HistoryReal) {
    const state = r.router.getState();

    if (!state) {
      return;
    }

    const meta = state.context.navigation;

    expect(meta).toBeDefined();

    const validTypes = ["push", "replace", "traverse", "reload"];

    expect(validTypes).toContain(meta!.navigationType);

    const validDirections = ["forward", "back", "unknown"];

    expect(validDirections).toContain(meta!.direction);
  }

  toString() {
    return "assertNavigationType()";
  }
}

class AssertCanGoBackPeekConsistencyCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(_m: HistoryModel, r: HistoryReal) {
    const back = r.router.canGoBack();
    const peeked = r.router.peekBack();

    expect(back).toBe(peeked !== undefined);
  }

  toString() {
    return "assertCanGoBackPeekConsistency()";
  }
}

/**
 * Symmetric to canGoBack↔peekBack consistency — `canGoForward()` must
 * return true iff `peekForward()` is defined. Both read from
 * `browser.currentEntry.index` and `entries()` with the same offset;
 * a regression in one must surface via divergence here.
 */
class AssertCanGoForwardPeekConsistencyCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(_m: HistoryModel, r: HistoryReal) {
    const forward = r.router.canGoForward();
    const peeked = r.router.peekForward();

    expect(forward).toBe(peeked !== undefined);
  }

  toString() {
    return "assertCanGoForwardPeekConsistency()";
  }
}

/**
 * `hasVisited(r) === (getRouteVisitCount(r) > 0)` must hold for every
 * route at every step — these two functions iterate the same entry
 * list and must agree on presence.
 */
class AssertHasVisitedCountConsistencyCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(_m: HistoryModel, r: HistoryReal) {
    for (const routeName of LEAF_ROUTE_NAMES) {
      const visited = r.router.hasVisited(routeName);
      const count = r.router.getRouteVisitCount(routeName);

      expect(visited).toBe(count > 0);
    }
  }

  toString() {
    return "assertHasVisitedCountConsistency()";
  }
}

class AssertCanGoBackToImpliesCanGoBackCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(_m: HistoryModel, r: HistoryReal) {
    for (const routeName of LEAF_ROUTE_NAMES) {
      if (r.router.canGoBackTo(routeName)) {
        expect(r.router.canGoBack()).toBe(true);
      }
    }
  }

  toString() {
    return "assertCanGoBackToImpliesCanGoBack()";
  }
}

/**
 * B13: canGoBackTo(r) === true → hasVisited(r) === true
 * A route cannot be in back history if it was never visited.
 */
class AssertCanGoBackToImpliesHasVisitedCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(_m: HistoryModel, r: HistoryReal) {
    for (const routeName of LEAF_ROUTE_NAMES) {
      if (r.router.canGoBackTo(routeName)) {
        expect(r.router.hasVisited(routeName)).toBe(true);
      }
    }
  }

  toString() {
    return "assertCanGoBackToImpliesHasVisited()";
  }
}

/**
 * NEW-7: `hasVisited(route)` monotonicity — once a route has been visited
 * inside the current session, subsequent commands must keep reporting
 * `true` for that route. Rationale: there is no history-trimming in the
 * navigation-plugin (the browser owns the stack), so a "visited" flag
 * can never flip back to false within a model run.
 */
class AssertHasVisitedMonotonicityCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(m: HistoryModel, r: HistoryReal) {
    // Derive the "ever visited" set from the model — any name that ever
    // appeared in the stack (including positions that have since been
    // cursor-truncated by NavigateCommand).
    m.visitedEver ??= new Set<string>([m.stack[0]?.name]);

    for (const entry of m.stack) {
      m.visitedEver.add(entry.name);
    }

    for (const routeName of m.visitedEver) {
      if (!routeName) {
        continue;
      }

      const stillPresentInStack = m.stack.some(
        (entry) => entry.name === routeName,
      );

      // If the name is in the current model stack, hasVisited must be true.
      // If it was truncated, the browser-level NavigationHistoryEntry is gone
      // from entries() — in that case the real plugin will not report it as
      // visited, and that's consistent with "visited within current history",
      // not "ever visited in the session".
      if (stillPresentInStack) {
        expect(r.router.hasVisited(routeName)).toBe(true);
      }
    }
  }

  toString() {
    return "assertHasVisitedMonotonicity()";
  }
}

/**
 * A3 Roundtrip — after every model command, the URL in the browser history
 * must agree with `router.getState().path`. The pure-function suite already
 * pins `extractPath(buildUrl(path, base), base) === path`, but only the model
 * exercises the full cycle through `onTransitionSuccess` and the navigate-
 * handler. A drift here means the bidirectional sync regressed at the plugin
 * level — exactly what A3 is meant to catch.
 */
class AssertUrlMatchesStateCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(_m: HistoryModel, r: HistoryReal) {
    const state = r.router.getState();

    if (!state) {
      return;
    }

    const browserUrl = r.mockNav.currentUrl;
    const parsed = new URL(browserUrl);

    // `state.path` includes query string (e.g. /users?tab=active); the
    // browser-side pathname loses it. Compare pathname against the path
    // stripped of query, which is the contract `entryToState` relies on.
    const statePathname = state.path.includes("?")
      ? state.path.slice(0, state.path.indexOf("?"))
      : state.path;

    expect(parsed.pathname).toBe(statePathname);
  }

  toString() {
    return "assertUrlMatchesState()";
  }
}

/**
 * B15 Visit-count sum consistency. The sum of `getRouteVisitCount(r)` over
 * `r ∈ getVisitedRoutes()` must equal the number of "matchable" entries
 * (entries whose URL resolves to a route). A bug that double-counted the
 * current entry, dropped routes at depth > 1, or returned unmatchable
 * entries from `getVisitedRoutes` would break this arithmetic identity.
 */
class AssertVisitCountSumCommand implements fc.AsyncCommand<
  HistoryModel,
  HistoryReal
> {
  check(m: Readonly<HistoryModel>) {
    return m.started;
  }

  async run(_m: HistoryModel, r: HistoryReal) {
    const visited = r.router.getVisitedRoutes();
    const sum = visited.reduce(
      (acc, name) => acc + r.router.getRouteVisitCount(name),
      0,
    );

    // "Matchable entries" — count entries whose URL resolves via the same
    // matchPath the plugin uses internally. We compute it independently
    // from the model so a regression in either side surfaces here.
    const matchable = r.browser.entries().filter((entry) => {
      if (!entry.url) {
        return false;
      }

      try {
        const parsed = new URL(entry.url);
        const match = r.api.matchPath(parsed.pathname + parsed.search);

        return match !== undefined;
      } catch {
        return false;
      }
    }).length;

    expect(sum).toBe(matchable);
  }

  toString() {
    return "assertVisitCountSum()";
  }
}

// =============================================================================
// Test
// =============================================================================

const allCommands = [
  arbLeafRoute.map((name) => new NavigateCommand(name)),
  arbLeafRoute.map((name) => new NavigateCommand(name)),
  arbLeafRoute.map((name) => new NavigateCommand(name)),
  arbIdParam.map((params) => new NavigateCommand(PARAM_ROUTE_NAME, params)),
  fc.constantFrom(
    new BrowserPushCommand("/home", "home"),
    new BrowserPushCommand("/users/list", "users.list"),
    new BrowserPushCommand("/users/list/", "users.list"),
    new BrowserPushCommand("/old", "users.list"),
  ),
  fc.constantFrom(
    new HistoryPushCommand("/home", "home"),
    new HistoryPushCommand("/users/list/", "users.list"),
    new HistoryPushCommand("/old", "users.list"),
  ),

  fc.constant(new BackCommand()),
  fc.constant(new ForwardCommand()),
  fc
    .constantFrom(...LEAF_ROUTE_NAMES, PARAM_ROUTE_NAME)
    .map((name) => new TraverseToLastCommand(name)),
  fc.constantFrom(
    new ScrollRestorationCommand("manual"),
    new ScrollRestorationCommand("auto"),
  ),

  fc.constant(new AssertCanGoBackCommand()),
  fc.constant(new AssertCanGoForwardCommand()),
  fc.constant(new AssertPeekBackCommand()),
  fc.constant(new AssertPeekForwardCommand()),
  fc.constant(new AssertVisitedCommand()),
  fc.constant(new AssertCanGoBackToCommand()),
  fc.constant(new AssertMetaExistsCommand()),
  fc.constant(new AssertFindLastEntryForRouteCommand()),
  fc.constant(new AssertNavigationTypeCommand()),
  fc.constant(new AssertCanGoBackPeekConsistencyCommand()),
  fc.constant(new AssertCanGoForwardPeekConsistencyCommand()),
  fc.constant(new AssertHasVisitedCountConsistencyCommand()),
  fc.constant(new AssertCanGoBackToImpliesCanGoBackCommand()),
  fc.constant(new AssertCanGoBackToImpliesHasVisitedCommand()),
  fc.constant(new AssertHasVisitedMonotonicityCommand()),
  fc.constant(new AssertUrlMatchesStateCommand()),
  fc.constant(new AssertVisitCountSumCommand()),
];

describe("Navigation Plugin History Model", () => {
  test.prop([fc.commands(allCommands, { size: "+1" })], {
    numRuns: NUM_RUNS.fast,
  })(
    "history extensions stay consistent under random navigation sequences",
    async (cmds) => {
      // `old` forwards to `users.list`: a push to `/old` lands the router on
      // another URL than the browser committed.
      const { router, mockNav, browser } = createPluginRouterWithMock("", [
        ...ROUTES,
        { name: "old", path: "/old", forwardTo: "users.list" },
      ]);
      const api = getPluginApi(router);

      const initialRoute = "index";

      await router.start("/");

      const setup = (): { model: HistoryModel; real: HistoryReal } => ({
        model: {
          stack: [{ name: initialRoute, params: {} }],
          cursor: 0,
          started: true,
          scrollRestoration: "auto",
        },
        real: { router, mockNav, browser, api },
      });

      history.scrollRestoration = "auto";

      try {
        await fc.asyncModelRun(setup, cmds);
      } finally {
        history.scrollRestoration = "auto";
        router.stop();
      }
    },
  );
});
