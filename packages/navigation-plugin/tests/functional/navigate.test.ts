import {
  createRouter,
  errorCodes,
  events,
  UNKNOWN_ROUTE,
} from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";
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

describe("Navigation Plugin — Navigate", () => {
  beforeEach(() => {
    mockNav = new MockNavigation("http://localhost/");
    browser = createMockNavigationBrowser(mockNav);
    router = createRouter(routerConfig, {
      defaultRoute: "home",
      queryParamsMode: "default",
    });
  });

  afterEach(() => {
    router.stop();
    unsubscribe?.();
    vi.clearAllMocks();
  });

  describe("Navigate Event Handling", () => {
    beforeEach(async () => {
      unsubscribe = router.usePlugin(navigationPluginFactory({}, browser));
      await router.start();
    });

    it("routes browser navigate events to router", async () => {
      const { finished } = mockNav.navigate("http://localhost/users/list");

      await finished;

      expect(router.getState()?.name).toBe("users.list");
    });

    // A same-document navigation reaches the not-found arm; one that would load
    // a new document is the browser's (#2724).
    it("handles a same-document navigation to an unknown URL with allowNotFound", async () => {
      const { finished } = mockNav.historyPushState(
        "http://localhost/nonexistent-path",
      );

      await finished;

      expect(router.getState()).toMatchObject({
        name: UNKNOWN_ROUTE,
        path: "/nonexistent-path",
      });
    });

    it("a navigation to the not-found page the router shows commits nothing, and finishes (#1448)", async () => {
      await mockNav.historyPushState("http://localhost/nowhere").finished;

      const shown = router.getState();
      const commits: string[] = [];

      router.subscribe(({ route }) => {
        commits.push(route.path);
      });

      await expect(
        mockNav.historyPushState("http://localhost/nowhere").finished,
      ).resolves.toBeDefined();
      expect(router.getState()).toBe(shown);

      await mockNav.historyPushState("http://localhost/elsewhere").finished;

      expect(commits).toStrictEqual(["/elsewhere"]);
    });

    // #1643 gave `navigateToNotFound` a deactivation consult, and #1646 found
    // the plugin layer untested for it: the whole motivation of that fix is the
    // journey these handlers own — the browser hands back a URL that no longer
    // matches a route, and an editor with unsaved changes must still get its
    // confirm. `browser-plugin` and `hash-plugin` cover the popstate arm; this
    // is the Navigation API one, which goes through `intercept()` instead.
    it("asks canDeactivate before committing UNKNOWN_ROUTE, and holds the route when it refuses (#1643)", async () => {
      const guard = vi.fn(() => false);

      getLifecycleApi(router).addDeactivateGuard("index", () => guard);

      const { finished } = mockNav.historyPushState(
        "http://localhost/nonexistent-path",
      );

      await finished.catch(() => undefined);

      expect(guard).toHaveBeenCalledTimes(1);
      // The refusal holds the committed state — no UNKNOWN_ROUTE behind the
      // user's back.
      expect(router.getState()?.name).toBe("index");
    });

    it("commits UNKNOWN_ROUTE when the deactivation guard allows it (#1643 control)", async () => {
      const guard = vi.fn(() => true);

      getLifecycleApi(router).addDeactivateGuard("index", () => guard);

      const { finished } = mockNav.historyPushState(
        "http://localhost/nonexistent-path",
      );

      await finished;

      expect(guard).toHaveBeenCalledTimes(1);
      expect(router.getState()?.name).toBe(UNKNOWN_ROUTE);
    });

    it("emits $$error and rejects intercept on a same-document navigation to an unknown URL when allowNotFound is false (#483)", async () => {
      router.stop();
      unsubscribe?.();
      unsubscribe = undefined;

      const restrictedRouter = createRouter(routerConfig, {
        defaultRoute: "home",
        allowNotFound: false,
      });

      restrictedRouter.usePlugin(navigationPluginFactory({}, browser));
      await restrictedRouter.start();

      const previousState = restrictedRouter.getState()!;
      const errorHook = vi.fn();

      restrictedRouter.usePlugin(() => ({ onTransitionError: errorHook }));

      const navigateDefaultSpy = vi.spyOn(
        restrictedRouter,
        "navigateToDefault",
      );

      const { finished } = mockNav.historyPushState(
        "http://localhost/nonexistent-path",
      );

      let finishedRejection: unknown;

      await finished.catch((error: unknown) => {
        finishedRejection = error;
      });

      // finished must reject because the intercept handler throws for ROUTE_NOT_FOUND (#483)
      expect(finishedRejection).toBeDefined();

      // No silent fallback
      expect(navigateDefaultSpy).not.toHaveBeenCalled();

      // Error surfaces via onTransitionError, and `path` names the URL that
      // matched nothing (#2538).
      expect(errorHook).toHaveBeenCalledTimes(1);
      expect(errorHook.mock.calls[0][2]).toMatchObject({
        code: "ROUTE_NOT_FOUND",
        path: "/nonexistent-path",
      });

      // Open to a tool, like every error core throws (#2775): Node's `fetch`
      // and Bluebird's long stack traces write into an error they handle. It
      // is also the value `finished` rejects with.
      expect(Object.isExtensible(errorHook.mock.calls[0][2])).toBe(true);
      expect(finishedRejection).toBe(errorHook.mock.calls[0][2]);

      // Router state unchanged, and the browser back on its entry (#2740).
      expect(restrictedRouter.getState()).toStrictEqual(previousState);
      expect(new URL(mockNav.currentUrl).pathname).toBe(previousState.path);

      restrictedRouter.stop();
    });

    it("skips events with canIntercept: false", async () => {
      expect(router.getState()!.name).toBe("index");

      // Cross-origin navigate → canIntercept: false. The path has a route, so
      // only the `canIntercept` check stands between it and the router.
      mockNav.navigate("https://other-origin.com/users/list");
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(router.getState()!.name).toBe("index");
    });

    it("after stop() the browser performs a navigation it starts: nothing intercepts it", () => {
      router.stop();

      mockNav.navigate("http://localhost/users/list");

      // The stopped router's listener is gone, and the handler takes no
      // event for an inactive router: the browser loads the URL as a new
      // document.
      expect(mockNav.crossDocumentNavigations).toStrictEqual([
        "http://localhost/users/list",
      ]);
    });
  });

  describe("Bidirectional Sync", () => {
    beforeEach(async () => {
      unsubscribe = router.usePlugin(navigationPluginFactory({}, browser));
      await router.start();
    });

    it("router.navigate() → browser history updated", async () => {
      await router.navigate("users.list");

      const entry = mockNav.currentEntry;
      const state = entry?.getState() as {
        name: string;
        params: Record<string, unknown>;
        search: Record<string, unknown>;
        path: string;
      };

      expect(state).toStrictEqual({
        name: "users.list",
        params: {},
        search: {},
        path: "/users/list",
      });
      expect(mockNav.currentUrl).toBe("http://localhost/users/list");
    });

    it("browser back button → router state updated", async () => {
      await router.navigate("users.list");

      expect(router.getState()?.name).toBe("users.list");

      await mockNav.goBack();

      expect(router.getState()?.name).toBe("index");
    });

    it("browser forward button → router state updated", async () => {
      await router.navigate("users.list");
      await mockNav.goBack();

      expect(router.getState()?.name).toBe("index");

      await mockNav.goForward();

      expect(router.getState()?.name).toBe("users.list");
    });

    it("router.navigate() commits once: the navigate event of its own write starts no second transition", async () => {
      const subscribeSpy = vi.fn();

      router.subscribe(subscribeSpy);

      await router.navigate("users.list");

      expect(subscribeSpy).toHaveBeenCalledTimes(1);
      expect(router.getState()?.name).toBe("users.list");
    });
  });

  describe("Cross-document fallback prevention — #518", () => {
    // Verifies that plugin-initiated navigations (from onTransitionSuccess) never
    // leave a navigate event un-intercepted. An un-intercepted canIntercept
    // event triggers Chromium's cross-document fallback (full page reload) —
    // the root cause of the #518 infinite loop under vite preview + Playwright.
    beforeEach(async () => {
      mockNav.enableStrictIntercept();
      unsubscribe = router.usePlugin(navigationPluginFactory({}, browser));
      await router.start();
    });

    it("router.start() does not trigger cross-document reload", () => {
      expect(mockNav.crossDocumentNavigations).toStrictEqual([]);
    });

    it("router.navigate() does not trigger cross-document reload", async () => {
      await router.navigate("users.list");

      expect(mockNav.crossDocumentNavigations).toStrictEqual([]);
      expect(router.getState()?.name).toBe("users.list");
    });

    it("multiple consecutive router.navigate() calls stay loop-free", async () => {
      await router.navigate("users.list");
      await router.navigate("home");
      await router.navigate("users.view", { id: "42" });

      expect(mockNav.crossDocumentNavigations).toStrictEqual([]);
      expect(router.getState()?.name).toBe("users.view");
      expect(router.getState()?.params).toStrictEqual({ id: "42" });
      expect(mockNav.currentUrl).toBe("http://localhost/users/view/42");
    });

    it("browser-initiated navigate event does not trigger cross-document reload", async () => {
      const { finished } = mockNav.navigate("http://localhost/users/list");

      await finished;

      expect(mockNav.crossDocumentNavigations).toStrictEqual([]);
      expect(router.getState()?.name).toBe("users.list");
      expect(mockNav.currentUrl).toBe("http://localhost/users/list");
    });
  });

  describe("canDeactivate guard contract — #524", () => {
    // Regression for #524: canDeactivate guards must run on browser
    // back/forward by default (`forceDeactivate` flipped from true → false),
    // and a blocked guard must leave the router where it was; the browser
    // comes back to the entry the navigation started from (#2740).

    it("forceDeactivate default is false (respect guards)", async () => {
      // Indirect contract check: with default options, a blocking guard must
      // actually block. If forceDeactivate defaulted to true, the guard
      // would be bypassed and router.getState() would move to users.list.
      unsubscribe = router.usePlugin(navigationPluginFactory({}, browser));
      await router.start();

      getLifecycleApi(router).addDeactivateGuard("index", () => () => false);

      const { finished } = mockNav.navigate("http://localhost/users/list");

      await expect(finished).rejects.toMatchObject({
        code: "CANNOT_DEACTIVATE",
      });

      // Router state stays on "index" — guard blocked the transition.
      expect(router.getState()?.name).toBe("index");
    });

    it("browser-initiated navigate triggers canDeactivate guard by default", async () => {
      unsubscribe = router.usePlugin(navigationPluginFactory({}, browser));
      await router.start();

      const guardSpy = vi.fn(() => true);

      getLifecycleApi(router).addDeactivateGuard("index", () => guardSpy);

      const { finished } = mockNav.navigate("http://localhost/users/list");

      await finished;

      expect(guardSpy).toHaveBeenCalledTimes(1);
    });

    it("guard rejection returns the URL and leaves router state unchanged", async () => {
      unsubscribe = router.usePlugin(navigationPluginFactory({}, browser));
      await router.start();

      getLifecycleApi(router).addDeactivateGuard("index", () => () => false);

      const urlBefore = mockNav.currentUrl;
      const { finished } = mockNav.navigate("http://localhost/users/list");

      await expect(finished).rejects.toMatchObject({
        code: "CANNOT_DEACTIVATE",
      });

      // The plugin traverses back to the entry the navigation started from
      // (#2740), tagged with PLUGIN_SYNC_INFO. No desync.
      expect(mockNav.currentUrl).toBe(urlBefore);
      expect(router.getState()?.name).toBe("index");
    });

    it("a refused replace rewrites the URL with its query channel (#1586)", async () => {
      // A refused `replace` keeps its entry, and syncUrlToRouterState
      // rebuilds that entry's URL from the state that survived the rejection.
      // It used to rebuild it from `name` + `params` alone, so a blocked
      // navigation away from `?tab=a&sort=z` left the user on the bare path —
      // a URL the router itself does not believe in (`state.path` still
      // carries the query), and the one the address bar keeps if they copy it.
      router.stop();

      mockNav = new MockNavigation("http://localhost/");
      browser = createMockNavigationBrowser(mockNav);
      router = createRouter(queryRouterConfig, {
        defaultRoute: "home",
        queryParamsMode: "default",
      });
      unsubscribe = router.usePlugin(navigationPluginFactory({}, browser));

      await router.start();
      await router.navigate("users.list", {}, { tab: "a", sort: "z" });

      const urlBefore = mockNav.currentUrl;

      expect(urlBefore).toBe("http://localhost/users/list?tab=a&sort=z");

      getLifecycleApi(router).addDeactivateGuard(
        "users.list",
        () => () => false,
      );

      const { finished } = mockNav.navigate("http://localhost/home", {
        history: "replace",
      });

      await finished.catch(() => undefined);

      expect(router.getState()?.name).toBe("users.list");
      expect(mockNav.currentUrl).toBe(urlBefore);
      // The buffered entry state is the other half: `search` is part of the
      // documented shape (CLAUDE.md "State in NavigationHistoryEntry"), and a
      // reader restoring from it must not see a state the router never held.
      expect(mockNav.currentEntry?.getState()).toMatchObject({
        name: "users.list",
        search: { tab: "a", sort: "z" },
      });
    });

    it("explicit forceDeactivate: true still bypasses guards (opt-in escape hatch)", async () => {
      unsubscribe = router.usePlugin(
        navigationPluginFactory({ forceDeactivate: true }, browser),
      );
      await router.start();

      const guardSpy = vi.fn(() => false);

      getLifecycleApi(router).addDeactivateGuard("index", () => guardSpy);

      const { finished } = mockNav.navigate("http://localhost/users/list");

      await finished;

      // Guard was bypassed — navigation completed.
      expect(guardSpy).not.toHaveBeenCalled();
      expect(router.getState()?.name).toBe("users.list");
    });
  });

  describe("Navigate Event Properties", () => {
    beforeEach(async () => {
      unsubscribe = router.usePlugin(navigationPluginFactory({}, browser));
      await router.start();
    });

    it("passes signal from navigate event to router", async () => {
      // The browser aborts a navigation whose transition is running: a guard
      // holds it, and a download aborts the event without starting a
      // navigation the router takes (#2724). Only the event's signal links the
      // two — without it the guard answers and the router lands.
      getLifecycleApi(router).addActivateGuard(
        "users.list",
        () => () =>
          new Promise<boolean>((resolve) => {
            setTimeout(() => {
              resolve(true);
            }, 20);
          }),
      );

      const api = getPluginApi(router);
      const cancelled: string[] = [];
      // ⚠ The download waits for the transition to start: a navigation aborted
      // before then starts none, so there is no cancel to report.
      const started = new Promise<void>((resolve) => {
        api.addEventListener(events.TRANSITION_START, () => {
          resolve();
        });
      });

      api.addEventListener(events.TRANSITION_CANCEL, (toState) => {
        cancelled.push(toState.name);
      });

      const { finished } = mockNav.navigate("http://localhost/users/list");

      await started;
      mockNav.download("http://localhost/files/report.txt");
      await finished.catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(cancelled).toStrictEqual(["users.list"]);
      expect(router.getState()?.name).toBe("index");
    });

    it("handles navigate event with base path", async () => {
      router.stop();
      unsubscribe?.();
      unsubscribe = undefined;

      const baseMockNav = new MockNavigation("http://localhost/app/home");
      const baseBrowser = createMockNavigationBrowser(baseMockNav);
      const baseRouter = createRouter(routerConfig, {
        defaultRoute: "home",
      });

      baseRouter.usePlugin(
        navigationPluginFactory({ base: "/app" }, baseBrowser),
      );
      await baseRouter.start();

      const { finished } = baseMockNav.navigate(
        "http://localhost/app/users/list",
      );

      await finished;

      expect(baseRouter.getState()?.name).toBe("users.list");

      baseRouter.stop();
    });
  });

  describe("UNKNOWN_ROUTE Handling", () => {
    beforeEach(async () => {
      unsubscribe = router.usePlugin(navigationPluginFactory({}, browser));
      await router.start();
    });

    it("uses updateCurrentEntry for navigateToNotFound (not navigate)", async () => {
      const updateSpy = vi.spyOn(browser, "updateCurrentEntry");

      mockNav.historyPushState("http://localhost/nonexistent-path");
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(router.getState()?.name).toBe(UNKNOWN_ROUTE);
      expect(updateSpy).toHaveBeenCalledWith({
        state: expect.objectContaining({ name: UNKNOWN_ROUTE }),
      });
    });
  });
});

describe("a navigation the application starts while the router stops", () => {
  // The router is stopped before the plugin's `onStop` removes its listener:
  // a plugin registered before it, or a stop listener, still runs with the
  // listener in place.
  it("is the browser's: the plugin neither takes it nor returns from it", async () => {
    const mock = new MockNavigation("http://localhost/");
    const stopping = createRouter(routerConfig, { defaultRoute: "home" });

    stopping.usePlugin(() => ({
      onStop: () => {
        mock.historyPushState("http://localhost/users/list");
      },
    }));
    stopping.usePlugin(
      navigationPluginFactory({}, createMockNavigationBrowser(mock)),
    );
    await stopping.start("/");

    stopping.stop();
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });

    expect(mock.entries().map((entry) => entry.url)).toStrictEqual([
      "http://localhost/",
      "http://localhost/users/list",
    ]);
    expect(mock.currentEntry?.index).toBe(1);
  });
});

describe("Late navigate-event delivery (#580)", () => {
  // Safari 26.2 WKWebView delivers navigate events on a later task, after
  // `nav.navigate(...)` has returned. The handler tells the plugin's own
  // writes by `event.info === PLUGIN_SYNC_INFO`, which travels with the
  // event: a flag raised around the write would be lowered by the time the
  // event arrives, and the handler would take the write for a navigation
  // the browser started.

  let router: Router;
  let mockNav: MockNavigation;
  let browser: NavigationBrowser;
  let unsub: Unsubscribe | undefined;

  const nextTask = (): Promise<void> =>
    new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

  beforeEach(() => {
    mockNav = new MockNavigation("http://localhost/");
    mockNav.enableAsyncDispatch();
    browser = createMockNavigationBrowser(mockNav);
    router = createRouter(routerConfig, {
      defaultRoute: "home",
      queryParamsMode: "default",
    });
    unsub = router.usePlugin(navigationPluginFactory({}, browser));
  });

  afterEach(() => {
    router.stop();
    unsub?.();
    vi.clearAllMocks();
  });

  it("a navigation the browser starts reaches the router when its event arrives late", async () => {
    await router.start();

    mockNav.navigate("http://localhost/users/list");

    expect(router.getState()?.name).toBe("index");

    await nextTask();

    expect(router.getState()?.name).toBe("users.list");
  });

  it("the late events of the plugin's own writes start no transition: two navigations commit twice", async () => {
    await router.start();

    const commits: string[] = [];

    router.subscribe(({ route }) => {
      commits.push(route.path);
    });

    // Both commit before the event of the first write arrives.
    await router.navigate("users.list");
    await router.navigate("home");

    // A late event taken for a navigation the browser started would send the
    // router back to its URL, and the event of that write forward again.
    await nextTask();
    await nextTask();
    await nextTask();

    expect(commits).toStrictEqual(["/users/list", "/home"]);
    expect(new URL(mockNav.currentUrl).pathname).toBe("/home");
  });
});

describe("Same-URL guard under a non-special scheme (#580, INVARIANTS K3d)", () => {
  // Tauri and Electron load the app from an authority-only custom URL. For a
  // non-special scheme the URL parser keeps the empty pathname, so the entry
  // reads `tauri://localhost` while the first transition targets `/`. The guard
  // has to see one document there: a `navigate` is the cross-document reload
  // Safari 26.2 WKWebView turns into a loop.

  let router: Router;
  let mockNav: MockNavigation;
  let browser: NavigationBrowser;
  let unsub: Unsubscribe | undefined;

  beforeEach(() => {
    mockNav = new MockNavigation("tauri://localhost");
    browser = createMockNavigationBrowser(mockNav);
    router = createRouter(routerConfig, {
      defaultRoute: "home",
      queryParamsMode: "default",
    });
    unsub = router.usePlugin(navigationPluginFactory({}, browser));
  });

  afterEach(() => {
    router.stop();
    unsub?.();
    vi.clearAllMocks();
  });

  it("writes the entry state instead of navigating on the first transition", async () => {
    const navigateSpy = vi.spyOn(browser, "navigate");
    const updateSpy = vi.spyOn(browser, "updateCurrentEntry");

    // The mock's `getLocation` skips `extractPath`, so the start path is passed
    // explicitly: `/` is what a real browser derives from `tauri://localhost`.
    await router.start("/");

    expect(router.getState()?.name).toBe("index");
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(mockNav.currentEntry?.url).toBe("tauri://localhost");
  });
});

describe("Error Recovery", () => {
  let router: Router;
  let mockNav: MockNavigation;
  let browser: NavigationBrowser;
  let unsub: Unsubscribe | undefined;

  beforeEach(() => {
    mockNav = new MockNavigation("http://localhost/");
    browser = createMockNavigationBrowser(mockNav);
    router = createRouter(routerConfig, {
      defaultRoute: "home",
      queryParamsMode: "default",
    });
  });

  afterEach(() => {
    router.stop();
    unsub?.();
    vi.clearAllMocks();
  });

  it("recovers URL on non-RouterError in matched route handler", async () => {
    unsub = router.usePlugin(navigationPluginFactory({}, browser));
    await router.start();

    const crash = new TypeError("unexpected crash");

    router.subscribeLeave(() => {
      throw crash;
    });

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { finished } = mockNav.navigate("http://localhost/users/list");

    await expect(finished).rejects.toBe(crash);

    // Core reports what its navigation failed with; the handler adds nothing.
    expect(consoleSpy.mock.calls).toStrictEqual([
      ["[router] Unexpected navigation error", crash],
    ]);

    // Back on the entry the navigation started from, the refused one ahead
    // (#2740).
    expect(mockNav.entries().map((entry) => entry.url)).toStrictEqual([
      "http://localhost/",
      "http://localhost/users/list",
    ]);
    expect(mockNav.currentEntry?.index).toBe(0);

    consoleSpy.mockRestore();
  });

  it.each([
    ["a link", (url: string) => mockNav.navigate(url)],
    ["history.pushState()", (url: string) => mockNav.historyPushState(url)],
  ])(
    "%s to an address its route's decodeParams refuses stays the router's: one line of core's, and the entry it started from",
    async (_how, go) => {
      const refusal = new Error("decode refused");
      const errors: unknown[] = [];

      unsub = router.usePlugin(navigationPluginFactory({}, browser));
      router.usePlugin(() => ({
        onTransitionError: (_toState, _fromState, error) => {
          errors.push(error);
        },
      }));
      await router.start();
      getRoutesApi(router).add({
        name: "refusing",
        path: "/refusing/:id",
        decodeParams: () => {
          throw refusal;
        },
      });

      const before = router.getState();
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      await expect(go("http://localhost/refusing/1").finished).rejects.toBe(
        refusal,
      );

      expect(consoleSpy.mock.calls).toStrictEqual([
        ["[router] Unexpected navigation error", refusal],
      ]);
      expect(errors).toStrictEqual([refusal]);
      expect(router.getState()).toBe(before);
      expect(mockNav.currentUrl).toBe("http://localhost/");

      consoleSpy.mockRestore();
    },
  );

  it("a call refused before its navigation begins is the handler's line: core has nothing to report", async () => {
    const refused = new TypeError("not this state");

    unsub = router.usePlugin(navigationPluginFactory({}, browser));
    await router.start();
    getPluginApi(router).addCheck("navigateToState:entry", () => {
      throw refused;
    });

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      mockNav.navigate("http://localhost/users/list").finished,
    ).rejects.toBe(refused);

    expect(consoleSpy.mock.calls).toStrictEqual([
      ["[navigation-plugin] Critical error in navigate handler", refused],
    ]);
    expect(mockNav.currentUrl).toBe("http://localhost/");

    consoleSpy.mockRestore();
  });

  it("a pushState from a router notification to an address that could not be read: the handler's line carries what the codec threw", async () => {
    // Core refuses the call itself, REENTRANT_NAVIGATION, and hears nothing of
    // the address.
    const refusal = new Error("decode refused");

    unsub = router.usePlugin(navigationPluginFactory({}, browser));
    await router.start();
    getRoutesApi(router).add({
      name: "refusing",
      path: "/refusing/:id",
      decodeParams: () => {
        throw refusal;
      },
    });
    mockNav.runHandlersWithinCall();

    let pushed: Promise<unknown> | undefined;

    router.subscribe(() => {
      pushed ??= mockNav.historyPushState(
        "http://localhost/refusing/1",
      ).finished;
    });

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await router.navigate("users.list");

    await expect(pushed).rejects.toMatchObject({
      code: errorCodes.REENTRANT_NAVIGATION,
    });

    expect(consoleSpy.mock.calls).toStrictEqual([
      ["[navigation-plugin] Critical error in navigate handler", refusal],
    ]);
    expect(router.getState()?.name).toBe("users.list");
    expect(mockNav.currentUrl).toBe("http://localhost/users/list");

    consoleSpy.mockRestore();
  });

  it("RouterError returns to the entry the navigation started from, without critical-error logging (#524, #2740)", async () => {
    unsub = router.usePlugin(
      navigationPluginFactory({ forceDeactivate: false }, browser),
    );
    await router.start();

    getLifecycleApi(router).addDeactivateGuard("index", () => () => false);

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const traverseSpy = vi.spyOn(browser, "traverseTo");
    const originKey = mockNav.currentEntry?.key;

    const { finished } = mockNav.navigate("http://localhost/users/list");

    // #524: the refusal is recovered from, and the intercept rejects with it
    // (#2740).
    await expect(finished).rejects.toMatchObject({ code: "CANNOT_DEACTIVATE" });

    // A guard's refusal is an expected outcome: nobody writes a line.
    expect(consoleSpy).not.toHaveBeenCalled();

    // Positive: a regression that "handles RouterError silently" — no
    // recovery, the URL left on the refused destination (#524) — fails here.
    expect(traverseSpy).toHaveBeenCalledWith(originKey);
    expect(mockNav.currentUrl).toBe("http://localhost/");

    consoleSpy.mockRestore();
    traverseSpy.mockRestore();
  });

  it("strict-mode throws ROUTE_NOT_FOUND silently (no critical recovery) (#483)", async () => {
    router.stop();

    const restrictedRouter = createRouter(routerConfig, {
      defaultRoute: "home",
      allowNotFound: false,
    });

    unsub = restrictedRouter.usePlugin(navigationPluginFactory({}, browser));
    await restrictedRouter.start();

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const browserNavigateSpy = vi.spyOn(browser, "navigate");

    const { finished } = mockNav.historyPushState(
      "http://localhost/nonexistent",
    );

    await expect(finished).rejects.toMatchObject({ code: "ROUTE_NOT_FOUND" });

    // An expected outcome: nobody writes a line.
    expect(consoleSpy).not.toHaveBeenCalled();

    // Back on the entry the navigation started from, without a rewrite
    // (#2740).
    expect(mockNav.currentUrl).toBe("http://localhost/");
    expect(browserNavigateSpy).not.toHaveBeenCalled();

    consoleSpy.mockRestore();
    restrictedRouter.stop();
  });

  // The two below take a `replace`: it keeps the slot's key, so recovery
  // rewrites the slot with the router's URL rather than returning to it.
  it("recovery handles null state gracefully", async () => {
    unsub = router.usePlugin(navigationPluginFactory({}, browser));
    await router.start();

    router.subscribeLeave(() => {
      throw new TypeError("crash");
    });
    vi.spyOn(router, "getState").mockReturnValue(undefined);

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const browserNavigateSpy = vi.spyOn(browser, "navigate");

    const { finished } = mockNav.navigate("http://localhost/users/list", {
      history: "replace",
    });

    await expect(finished).rejects.toThrow("crash");

    // Core's line for the crash, and nothing to write or to fail on the way.
    expect(consoleSpy.mock.calls).toStrictEqual([
      ["[router] Unexpected navigation error", expect.any(TypeError)],
    ]);
    expect(browserNavigateSpy).not.toHaveBeenCalled();

    consoleSpy.mockRestore();
  });

  it("recovery itself fails gracefully (double error)", async () => {
    unsub = router.usePlugin(navigationPluginFactory({}, browser));
    await router.start();

    router.subscribeLeave(() => {
      throw new TypeError("crash");
    });
    // The recovery's own write fails too.
    vi.spyOn(browser, "navigate").mockImplementation(() => {
      throw new Error("navigate failed");
    });

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { finished } = mockNav.navigate("http://localhost/users/list", {
      history: "replace",
    });

    await expect(finished).rejects.toThrow("crash");

    expect(consoleSpy.mock.calls).toStrictEqual([
      ["[router] Unexpected navigation error", expect.any(TypeError)],
      [
        "[navigation-plugin] Failed to sync URL to router state",
        expect.objectContaining({ message: "navigate failed" }),
      ],
    ]);

    consoleSpy.mockRestore();
  });

  it("a return to the origin entry that fails is logged, and the entry is rewritten instead (#2740)", async () => {
    unsub = router.usePlugin(navigationPluginFactory({}, browser));
    await router.start();

    getLifecycleApi(router).addDeactivateGuard("index", () => () => false);
    vi.spyOn(browser, "traverseTo").mockImplementation(() => {
      throw new Error("traverseTo failed");
    });

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { finished } = mockNav.navigate("http://localhost/users/list");

    await expect(finished).rejects.toMatchObject({ code: "CANNOT_DEACTIVATE" });

    expect(consoleSpy).toHaveBeenCalledWith(
      "[navigation-plugin] Failed to return to the entry the navigation started from",
      expect.objectContaining({ message: "traverseTo failed" }),
    );
    // The URL agrees with the router again.
    expect(mockNav.currentUrl).toBe("http://localhost/");

    consoleSpy.mockRestore();
  });
});
