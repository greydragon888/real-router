import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import {
  createMockNavigationBrowser,
  queryRouterConfig,
  routerConfig,
} from "../helpers/testUtils";

import type { Router, Unsubscribe } from "@real-router/core";
import type { NavigationBrowser } from "@real-router/navigation-plugin";

let router: Router;
let mockNav: MockNavigation;
let browser: NavigationBrowser;
let unsubscribe: Unsubscribe | undefined;

describe("Navigation Plugin — History Extensions", () => {
  beforeEach(() => {
    mockNav = new MockNavigation("http://localhost/");
    browser = createMockNavigationBrowser(mockNav);
    router = createRouter(routerConfig, { defaultRoute: "home" });
    unsubscribe = router.usePlugin(navigationPluginFactory({}, browser));
  });

  afterEach(() => {
    router.stop();
    unsubscribe?.();
  });

  describe("peekBack", () => {
    it("returns undefined when at start of history (no previous entry)", async () => {
      await router.start();

      expect(router.peekBack()).toBeUndefined();
    });

    it("returns State for previous entry after navigation", async () => {
      await router.start();
      await router.navigate("users.list");

      const prev = router.peekBack();

      expect(prev).toBeDefined();
      expect(prev!.name).toBe("index");
      expect(prev!.path).toBe("/");
    });

    it("returns undefined when currentEntry is null (SSR fallback)", () => {
      router.stop();
      unsubscribe?.();

      const nullEntryBrowser: NavigationBrowser = {
        ...browser,
        currentEntry: null,
        entries: () => [],
      };

      router = createRouter(routerConfig, { defaultRoute: "home" });
      unsubscribe = router.usePlugin(
        navigationPluginFactory({}, nullEntryBrowser),
      );

      expect(router.peekBack()).toBeUndefined();
    });

    it("G-2: URL matching wins over entry.getState() when they disagree", () => {
      router.stop();
      unsubscribe?.();

      // The stale state (say, the route was renamed since this entry was stored)
      // declares a completely different name/path than the URL would match.
      const staleState = {
        name: "deleted.route",
        params: {},
        path: "/deleted/route",
      };
      const currentEntry = {
        index: 1,
        key: "k1",
        url: "http://localhost/home",
        getState: () => staleState,
      };
      const backEntry = {
        index: 0,
        key: "k0",
        url: "http://localhost/users/list",
        getState: () => staleState,
      };

      const staleBrowser: NavigationBrowser = {
        ...browser,
        currentEntry: currentEntry as unknown as NavigationHistoryEntry,
        entries: () =>
          [backEntry, currentEntry] as unknown as NavigationHistoryEntry[],
      };

      router = createRouter(routerConfig, { defaultRoute: "home" });
      unsubscribe = router.usePlugin(navigationPluginFactory({}, staleBrowser));

      // If `entry.getState()` were trusted, peekBack would return deleted.route
      // (which no longer exists in the route tree). URL matching resolves to
      // users.list — that's the invariant: URL wins.
      const result = router.peekBack();

      expect(result?.name).toBe("users.list");
      expect(result?.name).not.toBe("deleted.route");
    });

    it("returns undefined when previous entry URL path does not match any route", () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router.stop();
      unsubscribe?.();

      // eslint-disable-next-line sonarjs/no-clear-text-protocols -- test payload: plugin must tolerate arbitrary schemes (Electron/Tauri ship custom protocols)
      const currentEntry = { index: 1, key: "k1", url: "http://x/home" };
      // Arbitrary scheme with a path that doesn't match any route in the fixture.
      // eslint-disable-next-line sonarjs/no-clear-text-protocols -- test payload: scheme is irrelevant; only the path matters for routing
      const unknownPathEntry = { index: 0, key: "k0", url: "ftp://x/bad" };

      const unknownPathBrowser: NavigationBrowser = {
        ...browser,
        currentEntry: currentEntry as unknown as NavigationHistoryEntry,
        entries: () =>
          [
            unknownPathEntry,
            currentEntry,
          ] as unknown as NavigationHistoryEntry[],
      };

      router = createRouter(routerConfig, { defaultRoute: "home" });
      unsubscribe = router.usePlugin(
        navigationPluginFactory({}, unknownPathBrowser),
      );

      expect(router.peekBack()).toBeUndefined();

      warnSpy.mockRestore();
    });
  });

  describe("peekForward", () => {
    it("returns undefined when at end of history (no forward entry)", async () => {
      await router.start();
      await router.navigate("users.list");

      expect(router.peekForward()).toBeUndefined();
    });

    it("returns State for forward entry after goBack", async () => {
      await router.start();
      await router.navigate("users.list");
      await mockNav.goBack();

      const next = router.peekForward();

      expect(next).toBeDefined();
      expect(next!.name).toBe("users.list");
      expect(next!.path).toBe("/users/list");
    });

    it("returns undefined when currentEntry is null (SSR fallback)", () => {
      router.stop();
      unsubscribe?.();

      const nullEntryBrowser: NavigationBrowser = {
        ...browser,
        currentEntry: null,
        entries: () => [],
      };

      router = createRouter(routerConfig, { defaultRoute: "home" });
      unsubscribe = router.usePlugin(
        navigationPluginFactory({}, nullEntryBrowser),
      );

      expect(router.peekForward()).toBeUndefined();
    });
  });

  describe("hasVisited", () => {
    it("returns false for unvisited route", async () => {
      await router.start();

      expect(router.hasVisited("users.list")).toBe(false);
    });

    it("returns true for visited route", async () => {
      await router.start();
      await router.navigate("users.list");

      expect(router.hasVisited("users.list")).toBe(true);
    });

    it("returns true for route visited before plugin init (entry exists with matching URL)", async () => {
      mockNav.navigate("http://localhost/home");

      await router.start();

      expect(router.hasVisited("home")).toBe(true);
    });
  });

  describe("getVisitedRoutes", () => {
    it("skips entries with non-matching URLs", async () => {
      mockNav.navigate("http://localhost/unknown-page");

      await router.start();

      const visited = router.getVisitedRoutes();

      expect(visited).toContain("index");
      expect(visited).not.toContain("unknown-page");
    });

    it("returns array with single route for initial entry", async () => {
      await router.start();

      const visited = router.getVisitedRoutes();

      expect(visited).toStrictEqual(["index"]);
    });

    it("returns array of unique route names after multiple navigations", async () => {
      await router.start();
      await router.navigate("users.list");
      await router.navigate("home");

      const visited = router.getVisitedRoutes();

      expect(visited).toContain("index");
      expect(visited).toContain("users.list");
      expect(visited).toContain("home");
      expect(visited).toHaveLength(3);
    });

    it("does not duplicate routes visited multiple times", async () => {
      await router.start();
      await router.navigate("users.list");
      await router.navigate("home");
      await router.navigate("users.list");

      const visited = router.getVisitedRoutes();
      const listCount = visited.filter((name) => name === "users.list").length;

      expect(listCount).toBe(1);
    });
  });

  describe("getRouteVisitCount", () => {
    it("returns 0 for unvisited route", async () => {
      await router.start();

      expect(router.getRouteVisitCount("users.list")).toBe(0);
    });

    it("returns 1 for route visited once", async () => {
      await router.start();
      await router.navigate("users.list");

      expect(router.getRouteVisitCount("users.list")).toBe(1);
    });

    it("returns correct count for route visited multiple times", async () => {
      await router.start();
      await router.navigate("users.list");
      await router.navigate("home");
      await router.navigate("users.list");

      expect(router.getRouteVisitCount("users.list")).toBe(2);
    });
  });

  describe("traverseToLast", () => {
    it("traverses to the last entry matching route name", async () => {
      await router.start();
      await router.navigate("users.list");
      await router.navigate("home");

      const state = await router.traverseToLast("users.list");

      expect(state.name).toBe("users.list");
    });

    it("excludes current entry (navigating to same route with different params)", async () => {
      await router.start();
      await router.navigate("users.view", { id: "1" });
      await router.navigate("home");
      await router.navigate("users.view", { id: "2" });

      const state = await router.traverseToLast("users.view");

      expect(state.name).toBe("users.view");
      expect(state.params).toStrictEqual({ id: "1" });
    });

    it("rejects when no entry matches the route name", async () => {
      await router.start();

      await expect(router.traverseToLast("users.view")).rejects.toThrow(
        'No history entry for route "users.view"',
      );
    });

    it("rejects for the not-found page's name: an entry at an address of no route is no route's", async () => {
      await router.start();
      await mockNav.historyPushState("http://localhost/nowhere").finished;

      expect(router.getState()?.name).toBe(UNKNOWN_ROUTE);

      // Back, which leaves the entry in place: a push from the page replaces it.
      await mockNav.goBack();

      expect(router.canGoForward()).toBe(true);
      await expect(router.traverseToLast(UNKNOWN_ROUTE)).rejects.toThrow(
        `No history entry for route "${UNKNOWN_ROUTE}"`,
      );
    });

    it("rejects when only matching entry is current entry", async () => {
      await router.start();
      await router.navigate("users.list");

      await expect(router.traverseToLast("users.list")).rejects.toThrow(
        'No history entry for route "users.list"',
      );
    });

    it("stages the entry's key — onTransitionSuccess uses browser.traverseTo", async () => {
      await router.start();
      await router.navigate("users.list");
      await router.navigate("home");

      const usersListEntry = browser
        .entries()
        .find((entry) => entry.url?.endsWith("/users/list") ?? false);

      expect(usersListEntry).toBeDefined();

      const traverseToSpy = vi.spyOn(browser, "traverseTo");

      await router.traverseToLast("users.list");

      // Assert the EXACT key the traverse staged — a regression
      // that passes an arbitrary or stale key (e.g., current entry's key)
      // would be caught here, not by `expect.any(String)`.
      expect(traverseToSpy).toHaveBeenCalledWith(usersListEntry!.key);
    });

    it("populates state.context.url for traverse to a hash-less entry (hash === '')", async () => {
      // Pins the contract added together with B1 fix: programmatic traverse-
      // ToLast must mirror what navigate-handler does for browser-initiated
      // traverse — write urlClaim with the destination entry's hash. Without
      // the urlClaim.write inside the `if (traverseKey)` branch in
      // onTransitionSuccess, this assertion regresses to `url === undefined`.
      await router.start();
      await router.navigate("users.list");
      await router.navigate("home");

      const state = await router.traverseToLast("users.list");
      const url = (
        state.context as { url?: { hash: string; hashChanged: boolean } }
      ).url;

      expect(url).toStrictEqual({ hash: "", hashChanged: false });
      expect(Object.isFrozen(url)).toBe(true);
    });

    it("reports hashChanged for a traverse onto a fragment the previous state did not publish", async () => {
      mockNav.reset("http://localhost/");
      await router.start();
      await router.navigate("users.list", {}, undefined, { hash: "anchor" });
      await router.navigate("home", {}, undefined, { hash: "" });

      const state = await router.traverseToLast("users.list");

      expect(state.context.url).toStrictEqual({
        hash: "anchor",
        hashChanged: true,
      });
    });

    it("navigates by the lookup's reading: the route's codec reads the entry once", async () => {
      let decoded = 0;

      getRoutesApi(router).add({
        name: "counted",
        path: "/counted/:id",
        decodeParams: (channels) => {
          decoded++;

          return channels;
        },
      });
      mockNav.reset("http://localhost/");
      await router.start();
      await router.navigate("counted", { id: "1" });
      await router.navigate("home");
      decoded = 0;

      const state = await router.traverseToLast("counted");

      expect(state.path).toBe("/counted/1");
      expect(decoded).toBe(1);
    });

    it("preserves the destination entry's hash on traverseToLast (B1, #532 parity)", async () => {
      // Build a history where the target entry carries a fragment. The
      // destination entry's url ends in #anchor — after traverseToLast, the
      // resolved state.context.url must report hash="anchor" (decoded form),
      // not "" (stripped) and not undefined (urlClaim skipped).
      mockNav.reset("http://localhost/");
      await router.start();
      await router.navigate("users.list", {}, undefined, { hash: "anchor" });
      await router.navigate("home");

      const state = await router.traverseToLast("users.list");
      const url = (
        state.context as { url?: { hash: string; hashChanged: boolean } }
      ).url;

      expect(url).toBeDefined();
      expect(url!.hash).toBe("anchor");
    });

    it("rejects with the invariant error when browser.currentEntry becomes null mid-call", async () => {
      // Invariant violation scenario: entries() returns valid history but
      // currentEntry is null. The plugin previously silently defaulted
      // currentIndex to -1 (picking direction "forward"); after the #524 /
      // #435 cleanup it throws so the bug cannot hide.
      await router.start();
      await router.navigate("users.list");
      await router.navigate("home");

      const snapshotEntries = browser.entries();

      router.stop();
      unsubscribe?.();

      // Craft a browser whose currentEntry is null but entries() still has
      // the captured history. findLastEntryForRoute will find "users.list"
      // (its URL still matches the route config), and then the direction
      // calculation blows up.
      const nullCurrentBrowser: NavigationBrowser = {
        ...browser,
        currentEntry: null,
        entries: () => snapshotEntries,
      };

      router = createRouter(routerConfig, { defaultRoute: "home" });
      unsubscribe = router.usePlugin(
        navigationPluginFactory({}, nullCurrentBrowser),
      );

      await expect(router.traverseToLast("users.list")).rejects.toThrow(
        /currentEntry is null/,
      );
    });

    it("rejects when entry URL no longer matches routes (stale route with strict queryParamsMode)", async () => {
      router.stop();
      unsubscribe?.();

      mockNav = new MockNavigation("http://localhost/");
      mockNav.navigate("http://localhost/users/list?undeclared=1");
      mockNav.navigate("http://localhost/home");

      browser = createMockNavigationBrowser(mockNav);
      router = createRouter(routerConfig, {
        defaultRoute: "home",
        queryParamsMode: "strict",
      });
      unsubscribe = router.usePlugin(navigationPluginFactory({}, browser));
      await router.start();

      // With query string preserved in entryToState (#449), strict mode
      // rejects ?undeclared=1 during entry matching — no entry is found
      await expect(router.traverseToLast("users.list")).rejects.toThrow(
        "No history entry",
      );
    });

    it("commits the destination entry's query, not just its path (#1586)", async () => {
      // The output arm of the journey #449 fixed on the input side: since that
      // fix `findLastEntryForRoute` hands back a matched state carrying
      // `search`, and traverseToLast used to throw that half away by calling
      // `navigate(name, params)` with nothing in the query slot.
      //
      // Asserting the COMMITTED state is what makes this discriminating — the
      // resolved `matchedState` has been correct since #449, so an assertion
      // stopping there passes on the bug. The browser meanwhile traverses to
      // the entry, whose URL still carries the query, so a lost channel leaves
      // URL and state disagreeing.
      router.stop();
      unsubscribe?.();

      mockNav = new MockNavigation("http://localhost/");
      browser = createMockNavigationBrowser(mockNav);
      router = createRouter(queryRouterConfig, { defaultRoute: "home" });
      unsubscribe = router.usePlugin(navigationPluginFactory({}, browser));

      await router.start();
      await router.navigate("users.list", {}, { tab: "a", sort: "z" });
      await router.navigate("home");

      const state = await router.traverseToLast("users.list");

      expect(state.search).toStrictEqual({ tab: "a", sort: "z" });
      expect(state.path).toBe("/users/list?tab=a&sort=z");
      // The entry the browser landed on — the two must not disagree, or a
      // second back/forward round trip shows something else again.
      expect(browser.currentEntry?.url).toBe(
        "http://localhost/users/list?tab=a&sort=z",
      );
    });
  });

  describe("traverseToLast — an entry without a URL", () => {
    it("is skipped, and the lookup goes on to an earlier entry of the route", async () => {
      await router.start();
      await router.navigate("users.list");
      await router.navigate("home");
      await router.navigate("users.view", { id: "42" });

      const entries = browser.entries();
      const entryWithoutUrl = Object.assign(
        Object.create(Object.getPrototypeOf(entries[2])),
        entries[2],
        { url: null },
      ) as NavigationHistoryEntry;

      vi.spyOn(browser, "entries").mockReturnValue([
        entries[0],
        entries[1],
        entryWithoutUrl,
        entries[3],
      ]);

      const state = await router.traverseToLast("users.list");

      expect(state.name).toBe("users.list");
      expect(mockNav.currentEntry?.key).toBe(entries[1].key);
    });
  });

  describe("canGoBack", () => {
    it("returns false when at start of history (index 0)", async () => {
      await router.start();

      expect(router.canGoBack()).toBe(false);
    });

    it("returns true when not at start of history", async () => {
      await router.start();
      await router.navigate("users.list");

      expect(router.canGoBack()).toBe(true);
    });

    it("returns false when currentEntry is null (SSR fallback)", () => {
      router.stop();
      unsubscribe?.();

      const nullEntryBrowser: NavigationBrowser = {
        ...browser,
        currentEntry: null,
        entries: () => [],
      };

      router = createRouter(routerConfig, { defaultRoute: "home" });
      unsubscribe = router.usePlugin(
        navigationPluginFactory({}, nullEntryBrowser),
      );

      expect(router.canGoBack()).toBe(false);
    });
  });

  describe("canGoForward", () => {
    it("returns false when at end of history", async () => {
      await router.start();
      await router.navigate("users.list");

      expect(router.canGoForward()).toBe(false);
    });

    it("returns true when forward entries exist", async () => {
      await router.start();
      await router.navigate("users.list");
      await mockNav.goBack();

      expect(router.canGoForward()).toBe(true);
    });

    it("returns false when currentEntry is null (SSR fallback)", () => {
      router.stop();
      unsubscribe?.();

      const nullEntryBrowser: NavigationBrowser = {
        ...browser,
        currentEntry: null,
        entries: () => [],
      };

      router = createRouter(routerConfig, { defaultRoute: "home" });
      unsubscribe = router.usePlugin(
        navigationPluginFactory({}, nullEntryBrowser),
      );

      expect(router.canGoForward()).toBe(false);
    });
  });

  describe("canGoBackTo", () => {
    it("returns false when route not in back history", async () => {
      await router.start();
      await router.navigate("users.list");

      expect(router.canGoBackTo("users.view")).toBe(false);
    });

    it("returns true when route exists in back history", async () => {
      await router.start();
      await router.navigate("users.list");
      await router.navigate("home");

      expect(router.canGoBackTo("users.list")).toBe(true);
    });

    it("returns false when route is current (not in back history)", async () => {
      await router.start();
      await router.navigate("users.list");

      expect(router.canGoBackTo("users.list")).toBe(false);
    });

    it("returns false when at start of history", async () => {
      await router.start();

      expect(router.canGoBackTo("home")).toBe(false);
    });

    it("returns true for route visited multiple times (finds any back entry)", async () => {
      await router.start();
      await router.navigate("users.list");
      await router.navigate("home");
      await router.navigate("users.list");
      await router.navigate("home");

      expect(router.canGoBackTo("users.list")).toBe(true);
    });

    it("returns false when currentEntry is null (SSR fallback)", () => {
      router.stop();
      unsubscribe?.();

      const nullEntryBrowser: NavigationBrowser = {
        ...browser,
        currentEntry: null,
        entries: () => [],
      };

      router = createRouter(routerConfig, { defaultRoute: "home" });
      unsubscribe = router.usePlugin(
        navigationPluginFactory({}, nullEntryBrowser),
      );

      expect(router.canGoBackTo("home")).toBe(false);
    });

    it("skips entries with non-matching URLs", async () => {
      mockNav.navigate("http://localhost/");
      mockNav.navigate("http://localhost/unknown-page");
      mockNav.navigate("http://localhost/users/list");

      await router.start();

      expect(router.canGoBackTo("index")).toBe(true);
      expect(router.canGoBackTo("unknown-page")).toBe(false);
    });

    it("returns true when route exists in back history (multiple navigations)", async () => {
      await router.start();
      await router.navigate("users.list");
      await router.navigate("users.view", { id: "1" });
      await router.navigate("home");

      expect(router.canGoBackTo("users.list")).toBe(true);
      expect(router.canGoBackTo("users.view")).toBe(true);
    });

    it("skips entries with null URL and finds matching route", async () => {
      await router.start();
      await router.navigate("users.list");
      await router.navigate("home");

      const entries = browser.entries();
      const entryWithoutUrl = Object.assign(
        Object.create(Object.getPrototypeOf(entries[0])),
        entries[0],
        { url: null },
      );
      const entriesWithNull = [
        entryWithoutUrl as NavigationHistoryEntry,
        ...entries.slice(1),
      ];

      vi.spyOn(browser, "entries").mockReturnValue(entriesWithNull);

      expect(router.canGoBackTo("users.list")).toBe(true);
    });
  });

  describe("entryToState — query string preservation (#449)", () => {
    it("hasVisited recognizes entries with query params", async () => {
      mockNav.navigate("http://localhost/users/list?tab=active");

      await router.start();

      expect(router.hasVisited("users.list")).toBe(true);
    });

    it("getVisitedRoutes includes routes reached via URLs with query params", async () => {
      mockNav.navigate("http://localhost/users/list?tab=active");

      await router.start();

      const visited = router.getVisitedRoutes();

      expect(visited).toContain("users.list");
    });

    it("getRouteVisitCount counts entries with query params", async () => {
      mockNav.navigate("http://localhost/users/list?tab=active");
      mockNav.navigate("http://localhost/users/list?tab=inactive");

      await router.start();

      expect(router.getRouteVisitCount("users.list")).toBe(2);
    });

    it("canGoBackTo finds routes in back entries with query params", async () => {
      mockNav.navigate("http://localhost/users/list?tab=active");
      mockNav.navigate("http://localhost/home");

      await router.start();

      expect(router.canGoBackTo("users.list")).toBe(true);
    });

    it("peekBack returns state for entry with query params in URL", async () => {
      mockNav.navigate("http://localhost/users/list?tab=active");
      mockNav.navigate("http://localhost/home");

      await router.start();

      const prev = router.peekBack();

      expect(prev).toBeDefined();
      expect(prev!.name).toBe("users.list");
    });
  });
});
