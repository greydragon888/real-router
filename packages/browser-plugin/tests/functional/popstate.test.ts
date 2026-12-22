import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import {
  describe,
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
  it,
  expect,
} from "vitest";

import { browserPluginFactory } from "@real-router/browser-plugin";

import {
  createMockedBrowser,
  queryRouterConfig,
  routerConfig,
  noop,
} from "../helpers/testUtils";

import type { Browser } from "@real-router/browser-plugin";
import type { Router, State, Unsubscribe } from "@real-router/core";

const STUB_TRANSITION = Object.freeze({
  phase: "activating",
  reason: "success",
  segments: Object.freeze({
    deactivated: Object.freeze([]),
    activated: Object.freeze([]),
    intersection: "",
  }),
}) as unknown as State["transition"];

// The traversal, the transition and the plugin's own return each take a task.
const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

let router: Router;
let mockedBrowser: Browser;
let unsubscribe: Unsubscribe | undefined;

describe("Browser Plugin — Popstate", () => {
  beforeAll(() => {
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  beforeEach(async () => {
    mockedBrowser = createMockedBrowser(noop);
    globalThis.history.replaceState({}, "", "/");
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

  afterAll(() => {
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  describe("Popstate Handling", () => {
    beforeEach(async () => {
      router.usePlugin(browserPluginFactory({}, mockedBrowser));
      await router.start();
    });

    it("handles popstate with valid state", async () => {
      const targetState = {
        name: "users.view",
        params: { id: "1" },
        path: "/users/view/1",
      };

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: targetState }),
      );

      // onPopState is async, wait for microtasks to settle
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(router.getState()?.name).toBe("users.view");
    });

    it("navigates to not found when allowNotFound is true and no route matches", async () => {
      globalThis.history.replaceState({}, "", "/nonexistent-path");
      const navigateSpy = vi.spyOn(router, "navigateToNotFound");

      globalThis.dispatchEvent(new PopStateEvent("popstate", { state: null }));

      expect(navigateSpy).toHaveBeenCalled();
    });

    it("emits $$error and rolls back URL when allowNotFound is false and no route matches (#483)", async () => {
      router.stop();

      const restrictedRouter = createRouter(routerConfig, {
        defaultRoute: "home",
        queryParamsMode: "default",
        allowNotFound: false,
      });

      restrictedRouter.usePlugin(browserPluginFactory({}, mockedBrowser));
      await restrictedRouter.start();

      const previousState = restrictedRouter.getState()!;
      const errorHook = vi.fn();

      restrictedRouter.usePlugin(() => ({ onTransitionError: errorHook }));

      const defaultSpy = vi.spyOn(restrictedRouter, "navigateToDefault");
      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      globalThis.history.replaceState({}, "", "/nonexistent-path");
      globalThis.dispatchEvent(new PopStateEvent("popstate", { state: null }));

      await new Promise((resolve) => setTimeout(resolve, 10));

      // No silent fallback
      expect(defaultSpy).not.toHaveBeenCalled();

      // Error surfaces via onTransitionError
      expect(errorHook).toHaveBeenCalledTimes(1);
      expect(errorHook.mock.calls[0][2]).toMatchObject({
        code: "ROUTE_NOT_FOUND",
      });

      // Open to a tool, like every error core throws (#2775): Node's `fetch`
      // and Bluebird's long stack traces write into an error they handle.
      expect(Object.isExtensible(errorHook.mock.calls[0][2])).toBe(true);

      // State unchanged, URL re-synced to previous state
      expect(restrictedRouter.getState()).toStrictEqual(previousState);
      // ⚠ The FOUR-CHANNEL projection, not the whole `State` (#1837). This
      // asserted `previousState` — six members, `context` and `transition`
      // among them — and so pinned the defect: `context` is a public plugin
      // slot this plugin does not control, and a real `replaceState` runs
      // StructuredSerializeForStorage, so a non-cloneable value there killed
      // the rollback silently.
      expect(replaceSpy).toHaveBeenCalledWith(
        {
          name: previousState.name,
          params: previousState.params,
          search: previousState.search,
          path: previousState.path,
          // The position of the entry it rewrites (#2740).
          position: { run: expect.any(String), index: expect.any(Number) },
        },
        expect.stringContaining(previousState.path),
      );

      restrictedRouter.stop();
    });

    it("skips transition for equal states", async () => {
      const subscribeSpy = vi.fn();
      const consoleSpy = vi.spyOn(console, "error");

      router.subscribe(subscribeSpy);

      const currentState = router.getState();

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: currentState }),
      );

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(subscribeSpy).not.toHaveBeenCalled();
      expect(consoleSpy).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    it("skips state restore on popstate with null state (isNewState = true)", async () => {
      await router.navigate("users.list");

      getLifecycleApi(router).addDeactivateGuard(
        "users.list",
        () => () => false,
      );

      vi.spyOn(mockedBrowser, "replaceState");

      // Popstate WITHOUT state (e.g., user typed a new URL) — isNewState = true.
      globalThis.dispatchEvent(new PopStateEvent("popstate", { state: null }));

      // Should NOT call replaceState because there's no previous history entry to restore to.
      expect(mockedBrowser.replaceState).not.toHaveBeenCalled();
    });

    it("rewrites the entry via replaceState when a deactivate guard blocks a back-navigation it cannot measure (CANNOT_DEACTIVATE recovery)", async () => {
      // Set up the disposable router with forceDeactivate: false so that
      // deactivate guards actually block popstate-triggered back navigations.
      router.stop();

      const guardedRouter = createRouter(routerConfig, {
        defaultRoute: "home",
        queryParamsMode: "default",
      });

      guardedRouter.usePlugin(
        browserPluginFactory({ forceDeactivate: false }, mockedBrowser),
      );
      await guardedRouter.start();
      await guardedRouter.navigate("users.view", { id: "42" });

      const previousState = guardedRouter.getState()!;

      expect(previousState.name).toBe("users.view");

      // Now block deactivation of users.view.
      getLifecycleApi(guardedRouter).addDeactivateGuard(
        "users.view",
        () => () => false,
      );

      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      // Simulate clicking "back" — browser already changed URL to /users/list
      // and dispatches popstate with the previous (users.list) history.state.
      globalThis.dispatchEvent(
        new PopStateEvent("popstate", {
          state: { name: "users.list", params: {}, path: "/users/list" },
        }),
      );

      // Wait for navigate() rejection to propagate through the popstate handler
      // and rollbackUrlToCurrentState to call replaceState.
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Router state must remain on users.view (deactivation was blocked).
      expect(guardedRouter.getState()).toStrictEqual(previousState);

      // The plugin must have called replaceState with the previous state
      // and a URL containing the previous path: a synthetic popstate moves
      // no entry, so no way back is measured and the entry is rewritten
      // (#2740).
      // ⚠ The FOUR-CHANNEL projection, not the whole `State` (#1837). This
      // asserted `previousState` — six members, `context` and `transition`
      // among them — and so pinned the defect: `context` is a public plugin
      // slot this plugin does not control, and a real `replaceState` runs
      // StructuredSerializeForStorage, so a non-cloneable value there killed
      // the rollback silently.
      expect(replaceSpy).toHaveBeenCalledWith(
        {
          name: previousState.name,
          params: previousState.params,
          search: previousState.search,
          path: previousState.path,
          // The position of the entry it rewrites (#2740).
          position: { run: expect.any(String), index: expect.any(Number) },
        },
        expect.stringContaining(previousState.path),
      );

      guardedRouter.stop();
    });

    it("rollback URL keeps both the query channel and the fragment (#1586)", async () => {
      // `rollbackUrlToCurrentState` rebuilds the visible URL from the state
      // that survived the rejection. Two channels used to go missing at once,
      // and for one reason: the deps type still described the pre-#1548
      // three-argument `buildUrl(name, params, options)`, while the injected
      // `createPluginBuildUrl` is `(name, params, search, options)`. So the
      // `{ hash }` object landed in the SEARCH slot — dropping the real query
      // AND leaving `options` undefined, which silently defeats the very hash
      // preservation the call site's own #532 comment promises. `{ hash }` is
      // structurally a `SearchParams`, so nothing complained.
      router.stop();

      const guardedRouter = createRouter(queryRouterConfig, {
        defaultRoute: "home",
        queryParamsMode: "default",
      });

      guardedRouter.usePlugin(
        browserPluginFactory({ forceDeactivate: false }, mockedBrowser),
      );
      await guardedRouter.start();
      await guardedRouter.navigate(
        "users.list",
        {},
        { tab: "a", sort: "z" },
        { hash: "anchor" },
      );

      const previousState = guardedRouter.getState()!;

      expect(previousState.path).toBe("/users/list?tab=a&sort=z");

      getLifecycleApi(guardedRouter).addDeactivateGuard(
        "users.list",
        () => () => false,
      );

      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", {
          state: { name: "home", params: {}, search: {}, path: "/home" },
        }),
      );

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(guardedRouter.getState()).toStrictEqual(previousState);
      // ⚠ The FOUR-CHANNEL projection, not the whole `State` (#1837). This
      // asserted `previousState` — six members, `context` and `transition`
      // among them — and so pinned the defect: `context` is a public plugin
      // slot this plugin does not control, and a real `replaceState` runs
      // StructuredSerializeForStorage, so a non-cloneable value there killed
      // the rollback silently.
      expect(replaceSpy).toHaveBeenCalledWith(
        {
          name: previousState.name,
          params: previousState.params,
          search: previousState.search,
          path: previousState.path,
          // The position of the entry it rewrites (#2740).
          position: { run: expect.any(String), index: expect.any(Number) },
        },
        "/users/list?tab=a&sort=z#anchor",
      );

      guardedRouter.stop();
    });
  });

  describe("Race Condition Protection", () => {
    beforeEach(async () => {
      router.usePlugin(browserPluginFactory({}, mockedBrowser));
      await router.start();
    });

    it("defers popstate during transition", async () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(noop);

      const slowGuard = () => () =>
        new Promise<boolean>((resolve) => {
          setTimeout(() => {
            resolve(true);
          }, 100);
        });

      getLifecycleApi(router).addActivateGuard("users.view", slowGuard);
      getLifecycleApi(router).addActivateGuard("users.list", slowGuard);

      const state1 = {
        name: "users.view",
        params: { id: "1" },
        path: "/users/view/1",
      };

      const state2 = {
        name: "users.view",
        params: { id: "2" },
        path: "/users/view/2",
      };

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: state1 }),
      );

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: state2 }),
      );

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Transition in progress"),
      );

      consoleSpy.mockRestore();
    });

    it("processes deferred popstate events after transition completes", async () => {
      type GuardResolver = (value: boolean) => void;
      let resolveGuard: GuardResolver | null = null;

      const transitionStates: {
        name: string;
        params: Record<string, string>;
      }[] = [];

      router.subscribe(({ route }) => {
        transitionStates.push({
          name: route.name,
          params: route.params as Record<string, string>,
        });
      });

      const controllableGuard = () => () =>
        new Promise<boolean>((resolve) => {
          resolveGuard = resolve;
        });

      getLifecycleApi(router).addActivateGuard("users.view", controllableGuard);
      getLifecycleApi(router).addActivateGuard("users.list", controllableGuard);

      const state1: State = {
        name: "users.view",
        params: { id: "1" },
        search: {},
        path: "/users/view/1",
        transition: STUB_TRANSITION,
        context: {},
      };

      const state2: State = {
        name: "users.view",
        params: { id: "2" },
        search: {},
        path: "/users/view/2",
        transition: STUB_TRANSITION,
        context: {},
      };

      const state3: State = {
        name: "users.list",
        params: {},
        search: {},
        path: "/users/list",
        transition: STUB_TRANSITION,
        context: {},
      };

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: state1 }),
      );
      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: state2 }),
      );
      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: state3 }),
      );

      expect(resolveGuard).not.toBeNull();

      // eslint-disable-next-line vitest/no-conditional-in-test, @typescript-eslint/no-unnecessary-condition
      if (resolveGuard !== null) {
        const firstResolver = resolveGuard as GuardResolver;

        resolveGuard = null;
        firstResolver(true);
      }

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(resolveGuard).not.toBeNull();

      // eslint-disable-next-line vitest/no-conditional-in-test, @typescript-eslint/no-unnecessary-condition
      if (resolveGuard !== null) {
        const secondResolver = resolveGuard as GuardResolver;

        resolveGuard = null;
        secondResolver(true);
      }

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(transitionStates).toHaveLength(2);
      expect(transitionStates[0]).toMatchObject({
        name: "users.view",
        params: { id: "1" },
      });
      expect(transitionStates[1]).toMatchObject({
        name: "users.list",
      });
    });

    it("resolves a deferred null-state event against the URL captured at defer time, not the in-flight nav's overwritten location (#757)", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(noop);

      // Gate the in-flight nav (users.view) until we release it; the deferred
      // target (users.list) is unguarded, so it settles in a single tick.
      let releaseGuard!: () => void;
      const guardGate = new Promise<boolean>((resolve) => {
        releaseGuard = () => {
          resolve(true);
        };
      });

      getLifecycleApi(router).addActivateGuard(
        "users.view",
        () => () => guardGate,
      );

      // Event #1: typed-URL back entry (null history.state) to /users/view/1.
      // Resolves via the matchPath fallback; nav goes in flight behind guard.
      globalThis.history.replaceState({}, "", "/users/view/1");
      globalThis.dispatchEvent(new PopStateEvent("popstate", { state: null }));

      // Event #2: another null-state entry to /users/list arrives mid-
      // transition → deferred. The browser now sits at /users/list.
      globalThis.history.replaceState({}, "", "/users/list");
      globalThis.dispatchEvent(new PopStateEvent("popstate", { state: null }));

      // The second event must have been deferred behind the in-flight nav.
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("Transition in progress"),
      );

      // Release the in-flight nav. Its onTransitionSuccess → replaceState
      // rewrites location back to /users/view/1 BEFORE the deferred event is
      // processed — the exact overwrite that desynced the fallback.
      releaseGuard();

      await new Promise((resolve) => setTimeout(resolve, 20));

      // The deferred event targeted /users/list — it must win, not the
      // /users/view/1 the completed in-flight nav left in location.
      expect(router.getState()?.name).toBe("users.list");
      expect(mockedBrowser.getLocation()).toBe("/users/list");

      warnSpy.mockRestore();
    });
  });

  describe("Error Recovery", () => {
    beforeEach(async () => {
      router.usePlugin(browserPluginFactory({}, mockedBrowser));
      await router.start();
    });

    it("recovers from critical error in onPopState", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(noop);

      // ⚑ A REAL failure, not a stubbed door: a leave listener that throws
      // makes the navigation reject with what it threw, and a non-`RouterError`
      // is what sends the handler down its critical-error arm.
      //
      // ⚠ The popstate must target a DIFFERENT state. A same-state one
      // short-circuits on `SAME_STATES` before any transition runs, so nothing
      // would throw — the stub this replaces could not show that, because it
      // intercepted the door above the check.
      router.subscribeLeave(() => {
        throw new TypeError("Critical error");
      });

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", {
          state: {
            name: "home",
            params: {},
            search: {},
            path: "/home",
            transition: STUB_TRANSITION,
            context: {},
          } satisfies State,
        }),
      );

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Critical error in onPopState"),
        expect.any(TypeError),
      );

      consoleSpy.mockRestore();
    });

    it("recovers by syncing browser state after critical error", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(noop);
      const replaceStateSpy = vi.spyOn(mockedBrowser, "replaceState");

      await router.navigate("users.list");

      router.subscribeLeave(() => {
        throw new TypeError("Critical navigate error");
      });

      const validState: State = {
        name: "home",
        params: {},
        search: {},
        path: "/home",
        transition: STUB_TRANSITION,
        context: {},
      };

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: validState }),
      );

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Critical error"),
        expect.any(TypeError),
      );

      expect(replaceStateSpy).toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    it("handles recovery failure gracefully", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(noop);

      await router.navigate("users.list");

      router.subscribeLeave(() => {
        throw new TypeError("Critical navigate error");
      });

      // ⚑ Breaking `router.buildPath` no longer reaches this path (#2250): the
      // rollback takes the committed state's own `path` and asks the plugin only
      // to prefix it, so the route table is out of the recovery entirely. What
      // is left that can throw is the history write itself — a non-cloneable
      // value in the public `context` slot is the shape that does it.
      vi.spyOn(mockedBrowser, "replaceState").mockImplementation(() => {
        throw new Error("Recovery error");
      });

      const validState: State = {
        name: "home",
        params: {},
        search: {},
        path: "/home",
        transition: STUB_TRANSITION,
        context: {},
      };

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: validState }),
      );

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Critical error"),
        expect.any(TypeError),
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Failed to recover"),
        expect.any(Error),
      );

      consoleSpy.mockRestore();
    });
  });

  describe("null state handling in onPopState (lines 346-350)", () => {
    it("handles null state from matchPath when no default route", async () => {
      // Create router without default route
      // Config has only "/home" — browser is at "/" (from outer beforeEach),
      // so matchPath("/") naturally returns undefined (no matching route)
      const noDefaultRouter = createRouter(
        [{ name: "home", path: "/home" }],
        {},
      );

      noDefaultRouter.usePlugin(browserPluginFactory({}, mockedBrowser));
      await noDefaultRouter.start("/home");

      const stateBefore = noDefaultRouter.getState();

      // Trigger popstate with no state (new URL, not from history)
      // Browser is at "/", which doesn't match any route → matchPath returns undefined
      globalThis.dispatchEvent(new PopStateEvent("popstate", { state: null }));

      await new Promise((resolve) => setTimeout(resolve, 10));

      // With allowNotFound: true (default) the plugin calls
      // navigateToNotFound(path) — but the router tree has no matching
      // route. The key invariant: the handler did not crash, and the
      // router settled on a defined state (either unchanged or the
      // UNKNOWN_ROUTE sentinel). No exception must leak to the caller.
      const stateAfter = noDefaultRouter.getState();

      expect(stateAfter).toBeDefined();
      expect(
        stateAfter?.name === stateBefore?.name ||
          stateAfter?.name.includes("UNKNOWN"),
      ).toBe(true);

      noDefaultRouter.stop();
    });
  });

  describe("Transition Error Recovery", () => {
    beforeEach(async () => {
      router.usePlugin(browserPluginFactory({}, mockedBrowser));
      await router.start();
    });

    it("recovers from transition error by restoring browser state", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(noop);

      await router.navigate("users.list");

      getLifecycleApi(router).addActivateGuard("home", () => () => {
        throw new Error("Transition failed");
      });

      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", {
          state: {
            name: "home",
            params: {},
            path: "/home",
          },
        }),
      );

      await new Promise((resolve) => setTimeout(resolve, 10));

      // The guard's own error reaches the popstate handler, which puts back the
      // address of the route the router stayed on.
      expect(router.getState()?.name).toBe("users.list");
      expect(replaceSpy).toHaveBeenCalledTimes(1);
      expect(replaceSpy).toHaveBeenCalledWith(expect.anything(), "/users/list");

      consoleSpy.mockRestore();
    });
  });

  describe("Popstate Edge Cases", () => {
    it("navigates to not found when popstate resolves to no matching route and allowNotFound is true", async () => {
      const noDefaultRouter = createRouter(
        [{ name: "home", path: "/home" }],
        {},
      );

      noDefaultRouter.usePlugin(browserPluginFactory({}, mockedBrowser));
      await noDefaultRouter.start("/home");

      globalThis.history.replaceState({}, "", "/nonexistent");

      globalThis.dispatchEvent(new PopStateEvent("popstate", { state: null }));

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(noDefaultRouter.getState()?.name).toBe("@@router/UNKNOWN_ROUTE");

      noDefaultRouter.stop();
    });
  });

  describe("Popstate Meta Params Edge Case", () => {
    it("handles popstate with meta missing params field (popstate-utils.ts line 40)", async () => {
      router.usePlugin(browserPluginFactory({}, mockedBrowser));
      await router.start();

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", {
          state: {
            name: "home",
            params: {},
            path: "/home",
            meta: { id: 5 },
          },
        }),
      );

      await new Promise((resolve) => setTimeout(resolve, 10));

      const currentState = router.getState();

      expect(currentState?.name).toBe("home");
      // Stray `meta` at the root level must not leak into routed state —
      // it takes only { name, params, search, path } from history.state.
      expect(currentState?.params).toStrictEqual({});
      expect(currentState?.path).toBe("/home");
    });
  });

  describe("Popstate history-write skip (#1353)", () => {
    beforeEach(async () => {
      router.usePlugin(browserPluginFactory({}, mockedBrowser));
      await router.start();
    });

    it("does NOT re-replaceState when the restored entry already equals the resolved target", async () => {
      await router.navigate("users.view", { id: "1" });

      // Real browsers set history.state + location for the restored entry,
      // THEN fire popstate. Emulate a back to the index entry ("/"), which the
      // plugin wrote and so stamped with its position (#2740).
      const restored = {
        name: "index",
        params: {},
        path: "/",
        position: { run: "r", index: 0 },
      };

      globalThis.history.replaceState(restored, "", "/");

      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: restored }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(router.getState()?.name).toBe("index");
      // The browser already restored the identical {name,params,search,path}
      // + URL, so the plugin's replaceState would be a value-level no-op
      // firing a redundant updateForSameDocumentNavigation Blink event
      // (#1353). Skip it.
      expect(replaceSpy).not.toHaveBeenCalled();
    });

    it("KEEPS replaceState when the recorded history.state has a valid shape but a stale path (external edit)", async () => {
      await router.navigate("users.view", { id: "1" });
      await router.navigate("users.list");

      // The recorded history.state was externally edited to a valid-shape but
      // stale path (path drift). getState() returns the stale entry, while the
      // event carries the canonical entry the browser navigated back to.
      const staleLive = {
        name: "users.view",
        params: { id: "1" },
        path: "/stale",
      };

      globalThis.history.replaceState(staleLive, "", "/users/view/1");

      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", {
          state: {
            name: "users.view",
            params: { id: "1" },
            path: "/users/view/1",
          },
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(router.getState()?.name).toBe("users.view");
      // Resolved path /users/view/1 ≠ recorded stale path → guard cannot prove
      // a no-op → write re-canonicalizes the recorded history.state.
      expect(replaceSpy).toHaveBeenCalled();
    });

    it("KEEPS replaceState when history.state is corrupted (invalid shape)", async () => {
      await router.navigate("users.view", { id: "1" });

      // External code corrupts history.state; the browser restores a /home
      // entry whose recorded state is garbage but whose URL still matches.
      globalThis.history.replaceState({ garbage: true }, "", "/home");

      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: { garbage: true } }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(router.getState()?.name).toBe("home");
      // Live history.state fails isState → guard cannot prove a no-op → the
      // write restores the canonical { name, params, search, path } shape.
      expect(replaceSpy).toHaveBeenCalled();
    });

    it("KEEPS replaceState when restored params differ from resolved (defaultParams injected, same path)", async () => {
      router.stop();
      const dpRouter = createRouter(
        [
          ...routerConfig,
          { name: "def", path: "/def", defaultParams: { tab: "home" } },
        ],
        { defaultRoute: "home", queryParamsMode: "default" },
      );

      dpRouter.usePlugin(browserPluginFactory({}, mockedBrowser));
      await dpRouter.start();
      await dpRouter.navigate("users.view", { id: "1" });

      // Restored entry lacks the default param (e.g. recorded before it
      // existed); the resolved target injects { tab: "home" }. Same path,
      // different params — path check passes but areStatesEqual fails.
      const restored = { name: "def", params: {}, path: "/def" };

      globalThis.history.replaceState(restored, "", "/def");

      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: restored }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(dpRouter.getState()?.name).toBe("def");
      expect(dpRouter.getState()?.params).toStrictEqual({ tab: "home" });
      // Params drifted from the restored entry → write re-canonicalizes.
      expect(replaceSpy).toHaveBeenCalled();

      dpRouter.stop();
    });

    it("KEEPS replaceState when the Browser exposes no getState (custom/legacy browser)", async () => {
      router.stop();
      const legacyBrowser = createMockedBrowser(noop);

      // Custom Browser predating getState — the opt-in reader is absent.
      delete (legacyBrowser as { getState?: unknown }).getState;

      const legacyRouter = createRouter(routerConfig, {
        defaultRoute: "home",
        queryParamsMode: "default",
      });

      legacyRouter.usePlugin(browserPluginFactory({}, legacyBrowser));
      await legacyRouter.start();
      await legacyRouter.navigate("users.view", { id: "1" });

      const restored = { name: "index", params: {}, path: "/" };

      globalThis.history.replaceState(restored, "", "/");

      const replaceSpy = vi.spyOn(legacyBrowser, "replaceState");

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: restored }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(legacyRouter.getState()?.name).toBe("index");
      // No state reader → guard cannot prove a no-op → legacy write preserved.
      expect(replaceSpy).toHaveBeenCalled();

      legacyRouter.stop();
    });

    it("KEEPS replaceState when the Browser exposes no getState, on an entry carrying a position", async () => {
      // A traversal drops its write only where the plugin MEASURES that the
      // browser has left the entry it reached; without a state reader it
      // cannot, so the write stays.
      router.stop();
      const legacyBrowser = createMockedBrowser(noop);

      delete (legacyBrowser as { getState?: unknown }).getState;

      const legacyRouter = createRouter(routerConfig, {
        defaultRoute: "home",
        queryParamsMode: "default",
      });

      legacyRouter.usePlugin(browserPluginFactory({}, legacyBrowser));
      await legacyRouter.start();
      await legacyRouter.navigate("users.view", { id: "1" });

      const restored = {
        name: "index",
        params: {},
        path: "/",
        position: { run: "positioned", index: 0 },
      };

      globalThis.history.replaceState(restored, "", "/");

      const replaceSpy = vi.spyOn(legacyBrowser, "replaceState");

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: restored }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(legacyRouter.getState()?.name).toBe("index");
      expect(replaceSpy).toHaveBeenCalled();

      legacyRouter.stop();
    });

    it("does not skip a forward navigation (pushState still fires)", async () => {
      const pushSpy = vi.spyOn(mockedBrowser, "pushState");

      await router.navigate("users.view", { id: "1" });

      // Forward navigation is a push, not a popstate replace — untouched by the
      // skip guard.
      expect(pushSpy).toHaveBeenCalledTimes(1);
    });

    it("replays a deferred popstate correctly even when the first write is skipped (#757 unaffected)", async () => {
      await router.navigate("users.view", { id: "1" });
      await router.navigate("users.list");

      // First back → users.view/1 (a skippable no-op write). Fire it, then
      // synchronously fire a second back → home while the first is in flight,
      // so the second is deferred and replayed from its own snapshot.
      const entryA = {
        name: "users.view",
        params: { id: "1" },
        path: "/users/view/1",
      };

      globalThis.history.replaceState(entryA, "", "/users/view/1");
      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: entryA }),
      );

      const entryB = { name: "home", params: {}, path: "/home" };

      globalThis.history.replaceState(entryB, "", "/home");
      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: entryB }),
      );

      await new Promise((resolve) => setTimeout(resolve, 30));

      // The deferred B replays from its snapshot regardless of A's skipped
      // write — final state is home, proving #757 is unaffected.
      expect(router.getState()?.name).toBe("home");
    });

    it("a Back onto an entry written before the query channel skips the write and still publishes its source", async () => {
      // A pre-M2 entry carries no `search`. Compared as it is, it would throw
      // inside `onTransitionSuccess`, after the URL claim and before the
      // plugin's own claim: the transition commits without `context.browser`.
      await router.navigate("users.view", { id: "1" });

      const restored = {
        name: "index",
        params: {},
        path: "/",
        position: { run: "r", index: 0 },
      };

      globalThis.history.replaceState(restored, "", "/");

      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: restored }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(router.getState()?.name).toBe("index");
      expect(router.getState()?.context.browser?.source).toBe("popstate");
      expect(replaceSpy).not.toHaveBeenCalled();
    });

    it("KEEPS replaceState for a positioned entry whose recorded path is stale", async () => {
      await router.navigate("users.view", { id: "1" });
      await router.navigate("users.list");

      // Name and params agree with the target; only the recorded path drifted.
      const staleLive = {
        name: "users.view",
        params: { id: "1" },
        search: {},
        path: "/stale",
        position: { run: "r", index: 1 },
      };

      globalThis.history.replaceState(staleLive, "", "/users/view/1");

      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      // The event carries the entry the browser navigated back to; the live
      // record was edited after it.
      globalThis.dispatchEvent(
        new PopStateEvent("popstate", {
          state: { ...staleLive, path: "/users/view/1" },
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(router.getState()?.name).toBe("users.view");
      expect(replaceSpy).toHaveBeenCalled();
      expect((globalThis.history.state as { path?: string } | null)?.path).toBe(
        "/users/view/1",
      );
    });

    it("KEEPS replaceState for a positioned entry whose params differ from the target's", async () => {
      router.stop();
      const dpRouter = createRouter(
        [
          ...routerConfig,
          { name: "def", path: "/def", defaultParams: { tab: "home" } },
        ],
        { defaultRoute: "home", queryParamsMode: "default" },
      );

      dpRouter.usePlugin(browserPluginFactory({}, mockedBrowser));
      await dpRouter.start();
      await dpRouter.navigate("users.view", { id: "1" });

      // Same path, different params: only the final comparison tells them
      // apart.
      const restored = {
        name: "def",
        params: {},
        search: {},
        path: "/def",
        position: { run: "r", index: 0 },
      };

      globalThis.history.replaceState(restored, "", "/def");

      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: restored }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(dpRouter.getState()?.params).toStrictEqual({ tab: "home" });
      expect(replaceSpy).toHaveBeenCalled();

      dpRouter.stop();
    });

    it("KEEPS replaceState for an equal entry that carries no position, and stamps one (#2740)", async () => {
      await router.navigate("users.view", { id: "1" });

      const restored = { name: "index", params: {}, search: {}, path: "/" };

      globalThis.history.replaceState(restored, "", "/");

      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: restored }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(router.getState()?.name).toBe("index");
      expect(replaceSpy).toHaveBeenCalled();
      expect(
        (globalThis.history.state as { position?: unknown } | null)?.position,
      ).toStrictEqual({ run: expect.any(String), index: expect.any(Number) });
    });
  });

  describe("a traversal between two fragments of one path (#532)", () => {
    it("is forced past SAME_STATES and lands on the fragment it reached", async () => {
      globalThis.history.replaceState({}, "", "/home");
      router.usePlugin(browserPluginFactory({}));
      await router.start();
      await router.navigate("home", {}, undefined, { hash: "a", force: true });
      await router.navigate("home", {}, undefined, { hash: "b", force: true });

      globalThis.history.back();
      await settle();

      expect({
        address: globalThis.location.pathname + globalThis.location.hash,
        url: router.getState()?.context.url,
        source: router.getState()?.context.browser?.source,
      }).toStrictEqual({
        address: "/home#a",
        url: { hash: "a", hashChanged: true },
        source: "popstate",
      });
    });

    it("reaches the plugins as a forced hash change; a Back to another path as neither", async () => {
      // Plugins read the traversal's options in their hooks: a hash-only
      // traversal is a hash change, one that changes the path is not.
      const seen: Record<string, unknown>[] = [];

      globalThis.history.replaceState({}, "", "/home");
      router.usePlugin(browserPluginFactory({}), () => ({
        onTransitionSuccess: (_toState, _fromState, opts) => {
          if (opts.source === "popstate") {
            seen.push({
              force: opts.force,
              hashChange: opts.hashChange,
              hash: opts.hash,
            });
          }
        },
      }));
      await router.start();
      await router.navigate("users.list", {}, undefined, { hash: "top" });
      await router.navigate("home", {}, undefined, { hash: "a" });
      await router.navigate("home", {}, undefined, { hash: "b", force: true });

      globalThis.history.back();
      await settle();
      globalThis.history.back();
      await settle();

      expect(seen).toStrictEqual([
        { force: true, hashChange: true, hash: "a" },
        { force: undefined, hashChange: undefined, hash: "top" },
      ]);
    });

    it("a Back from an entry the page pushed at the address the router shows starts no transition", async () => {
      // A history-backed modal on a page with a fragment: Back lands on the
      // router's own entry, path and fragment as published.
      let transitions = 0;

      globalThis.history.replaceState({}, "", "/home");
      router.usePlugin(browserPluginFactory({}));
      await router.start();
      await router.navigate("home", {}, undefined, { hash: "a", force: true });
      globalThis.history.pushState({ modal: true }, "", "/home#a");
      unsubscribe = router.subscribe(() => {
        transitions++;
      });

      globalThis.history.back();
      await settle();

      expect({
        transitions,
        address: globalThis.location.pathname + globalThis.location.hash,
        url: router.getState()?.context.url,
      }).toStrictEqual({
        transitions: 0,
        address: "/home#a",
        url: { hash: "a", hashChanged: true },
      });
    });

    it("a traversal to another path carries the fragment it reached", async () => {
      globalThis.history.replaceState({}, "", "/home");
      router.usePlugin(browserPluginFactory({}));
      await router.start();
      await router.navigate("users.list", {}, undefined, { hash: "top" });
      await router.navigate("home", {}, undefined, { hash: "" });

      globalThis.history.back();
      await settle();

      expect({
        route: router.getState()?.name,
        url: router.getState()?.context.url,
      }).toStrictEqual({
        route: "users.list",
        url: { hash: "top", hashChanged: true },
      });
    });
  });

  describe("a Back queued behind a guard resolves the entry it fired on (#757, #1210)", () => {
    // Entries other code wrote carry no position, so the first Back's write
    // lands on the entry the browser has moved on to, and overwrites its URL
    // before the queued Back is replayed.
    it("its path and its fragment are the ones read when it fired", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(noop);

      globalThis.history.replaceState(null, "", "/home");
      globalThis.history.pushState(null, "", "/users/view/2#target");
      globalThis.history.pushState(null, "", "/users/view/1");
      globalThis.history.pushState(null, "", "/users/list");

      router.usePlugin(browserPluginFactory({}));
      await router.start();

      let release: ((allowed: boolean) => void) | undefined;

      getLifecycleApi(router).addDeactivateGuard(
        "users.list",
        () => () =>
          new Promise<boolean>((resolve) => {
            release = resolve;
          }),
      );

      globalThis.history.back();
      await settle();
      globalThis.history.back();
      await settle();
      release?.(true);
      await settle();

      expect({
        route: router.getState()?.name,
        params: router.getState()?.params,
        hash: router.getState()?.context.url?.hash,
        address: globalThis.location.pathname + globalThis.location.hash,
      }).toStrictEqual({
        route: "users.view",
        params: { id: "2" },
        hash: "target",
        address: "/users/view/2#target",
      });

      warn.mockRestore();
    });
  });

  describe("the rewrite of a refused traversal's entry (#532, #2740)", () => {
    // A browser without `go` cannot travel back, so a refused traversal
    // rewrites the entry it reached with the router's own URL.
    const stayingBrowser = (): Browser => {
      const browser = createMockedBrowser(noop);

      delete (browser as { go?: unknown }).go;

      return browser;
    };

    it("keeps the router's fragment, encoded", async () => {
      const browser = stayingBrowser();

      router.usePlugin(browserPluginFactory({}, browser));
      await router.start();
      await router.navigate("users.view", { id: "1" }, undefined, {
        hash: "a b",
      });
      getLifecycleApi(router).addDeactivateGuard(
        "users.view",
        () => () => false,
      );

      const replaceSpy = vi.spyOn(browser, "replaceState");

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", {
          state: { name: "home", params: {}, path: "/home" },
        }),
      );
      await settle();

      expect(router.getState()?.name).toBe("users.view");
      expect(replaceSpy.mock.calls.at(-1)?.[1]).toBe("/users/view/1#a%20b");
    });

    it("keeps the router's query", async () => {
      const browser = stayingBrowser();

      router.stop();
      router = createRouter(queryRouterConfig, { defaultRoute: "home" });
      router.usePlugin(browserPluginFactory({}, browser));
      await router.start();
      await router.navigate("users.list", {}, { tab: "a" });
      getLifecycleApi(router).addDeactivateGuard(
        "users.list",
        () => () => false,
      );

      const replaceSpy = vi.spyOn(browser, "replaceState");

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", {
          state: { name: "home", params: {}, path: "/home" },
        }),
      );
      await settle();

      expect(replaceSpy.mock.calls.at(-1)?.[1]).toBe("/users/list?tab=a");
    });

    it("keeps the address of a not-found the router shows", async () => {
      // A not-found has no route to build a URL from: its own path is the
      // address.
      const browser = stayingBrowser();

      router.stop();
      router = createRouter(routerConfig, {
        defaultRoute: "home",
        allowNotFound: true,
      });
      router.usePlugin(browserPluginFactory({}, browser));
      await router.start();
      router.navigateToNotFound("/gone");
      getLifecycleApi(router).addActivateGuard("home", () => () => false);

      const replaceSpy = vi.spyOn(browser, "replaceState");

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", {
          state: { name: "home", params: {}, path: "/home" },
        }),
      );
      await settle();

      expect(router.getState()?.path).toBe("/gone");
      expect(replaceSpy.mock.calls.at(-1)?.[1]).toBe("/gone");
    });

    it("a rewrite the browser refuses is swallowed, and the next Back is taken", async () => {
      // Safari refuses a burst of history writes with a SecurityError.
      const browser = stayingBrowser();
      const rejections: unknown[] = [];
      const onRejection = (reason: unknown): void => {
        rejections.push(reason);
      };

      process.on("unhandledRejection", onRejection);
      router.usePlugin(browserPluginFactory({}, browser));
      await router.start();
      await router.navigate("users.view", { id: "1" });

      let refusing = true;

      getLifecycleApi(router).addDeactivateGuard(
        "users.view",
        () => () => !refusing,
      );
      browser.replaceState = () => {
        throw new DOMException("Too many calls", "SecurityError");
      };

      globalThis.dispatchEvent(
        new PopStateEvent("popstate", {
          state: { name: "home", params: {}, path: "/home" },
        }),
      );
      await settle();

      const refused = router.getState()?.name;

      refusing = false;
      globalThis.dispatchEvent(
        new PopStateEvent("popstate", {
          state: { name: "home", params: {}, path: "/home" },
        }),
      );
      await settle();
      process.off("unhandledRejection", onRejection);

      expect({
        refused,
        taken: router.getState()?.name,
        rejections,
      }).toStrictEqual({
        refused: "users.view",
        taken: "home",
        rejections: [],
      });
    });
  });

  describe("a traversal onto a not-found entry under allowNotFound (#1448)", () => {
    const commitsOf = (target: Router): string[] => {
      const commits: string[] = [];

      target.subscribe(({ route }) => {
        commits.push(route.path);
      });

      return commits;
    };

    const traverseTo = async (url: string): Promise<void> => {
      globalThis.history.replaceState(null, "", url);
      globalThis.dispatchEvent(new PopStateEvent("popstate", { state: null }));
      await settle();
    };

    beforeEach(async () => {
      router.stop();
      router = createRouter(routerConfig, {
        defaultRoute: "home",
        allowNotFound: true,
      });
      router.usePlugin(browserPluginFactory({}, mockedBrowser));
      await router.start();
    });

    it("the not-found the router already shows for that path commits nothing", async () => {
      await traverseTo("/gone");

      const commits = commitsOf(router);

      await traverseTo("/gone");

      expect(commits).toStrictEqual([]);
    });

    it("a not-found of another path commits", async () => {
      await traverseTo("/gone");

      const commits = commitsOf(router);

      await traverseTo("/elsewhere");

      expect(commits).toStrictEqual(["/elsewhere"]);
    });
  });
});
