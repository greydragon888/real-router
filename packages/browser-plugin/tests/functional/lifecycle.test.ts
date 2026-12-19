import { createRouter, errorCodes } from "@real-router/core";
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
  routerConfig,
  withoutMeta,
  noop,
} from "../helpers/testUtils";

import type { Browser } from "@real-router/browser-plugin";
import type { Router, State, Unsubscribe } from "@real-router/core";

let router: Router;
let currentHistoryState: State | undefined;
let mockedBrowser: Browser;
let unsubscribe: Unsubscribe | undefined;

describe("Browser Plugin — Lifecycle", () => {
  beforeAll(() => {
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  beforeEach(async () => {
    mockedBrowser = createMockedBrowser((state) => {
      currentHistoryState = state;
    });
    globalThis.history.replaceState({}, "", "/");
    router = createRouter(routerConfig, {
      defaultRoute: "home",
      queryParamsMode: "default",
    });
    currentHistoryState = undefined;
  });

  afterEach(() => {
    router.stop();
    unsubscribe?.();
    vi.clearAllMocks();
  });

  afterAll(() => {
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  describe("Router Lifecycle", () => {
    beforeEach(async () => {
      unsubscribe = router.usePlugin(browserPluginFactory({}, mockedBrowser));
    });

    it("updates history on start", async () => {
      vi.spyOn(mockedBrowser, "replaceState");

      await router.start();

      expect(mockedBrowser.replaceState).toHaveBeenCalledWith(
        expect.objectContaining({ name: "index", params: {}, path: "/" }),
        "/",
      );
    });

    it("updates history on navigation", async () => {
      await router.start();

      vi.spyOn(mockedBrowser, "pushState");

      await router.navigate("users.list");

      expect(mockedBrowser.pushState).toHaveBeenCalledWith(
        expect.objectContaining({ name: "users.list" }),
        "/users/list",
      );
    });

    it("uses replaceState with replace option", async () => {
      await router.start();

      vi.spyOn(mockedBrowser, "replaceState");

      await router.navigate("users.list", {}, undefined, { replace: true });

      expect(mockedBrowser.replaceState).toHaveBeenCalled();
    });
  });

  describe("onStart listener management", () => {
    it("removes existing popstate listener when onStart called twice (line 410)", async () => {
      const removeEventSpy = vi.spyOn(globalThis, "removeEventListener");

      unsubscribe = router.usePlugin(browserPluginFactory({}, mockedBrowser));

      // First start
      await router.start();

      // Stop - this should remove the listener
      router.stop();

      // Start again - this triggers onStart which checks if listener exists
      await router.start();

      // The listener should be properly managed
      expect(removeEventSpy).toHaveBeenCalledWith(
        "popstate",
        expect.any(Function),
      );

      removeEventSpy.mockRestore();
    });

    it("cleans up existing listener when same factory used with multiple routers (line 410)", async () => {
      // This test verifies that removePopStateListener is properly cleaned up
      // when the same factory is reused with a different router
      const removeEventSpy = vi.spyOn(globalThis, "removeEventListener");

      // Create a SINGLE factory instance
      const sharedFactory = browserPluginFactory({}, mockedBrowser);

      // Router 1 uses the factory
      const router1 = createRouter(routerConfig, { defaultRoute: "home" });
      const unsub1 = router1.usePlugin(sharedFactory);

      await router1.start();

      // removePopStateListener is now set in the factory closure
      // DON'T stop router1 - leave the listener active

      // Router 2 uses the SAME factory
      const router2 = createRouter(routerConfig, { defaultRoute: "home" });

      router2.usePlugin(sharedFactory);

      // When router2.start() is called, onStart checks if removePopStateListener exists
      // Since router1's listener is still in the closure, it should be removed first
      await router2.start();

      // The existing listener from router1 should have been cleaned up
      expect(removeEventSpy).toHaveBeenCalledWith(
        "popstate",
        expect.any(Function),
      );

      // Cleanup
      router1.stop();
      router2.stop();
      unsub1();

      removeEventSpy.mockRestore();
    });

    it("factory pool: r1.stop() does not remove the last-wins router's hashchange listener (#1213)", async () => {
      // Capture each router's hashchange remover so we can assert the live one
      // is left intact when the earlier router stops.
      const hashRemovers: ReturnType<typeof vi.fn>[] = [];

      vi.spyOn(mockedBrowser, "addHashChangeListener").mockImplementation(
        () => {
          const remove = vi.fn();

          hashRemovers.push(remove);

          return remove;
        },
      );

      const sharedFactory = browserPluginFactory({}, mockedBrowser);

      const router1 = createRouter(routerConfig, { defaultRoute: "home" });
      const unsub1 = router1.usePlugin(sharedFactory);

      await router1.start(); // hashRemovers[0] = r1's

      const router2 = createRouter(routerConfig, { defaultRoute: "home" });

      router2.usePlugin(sharedFactory);
      await router2.start(); // last-wins: removes r1's, hashRemovers[1] = r2's
      const r2Remover = hashRemovers[1];

      router1.stop(); // earlier router stops — must leave r2's listener intact

      expect(r2Remover).not.toHaveBeenCalled();

      router2.stop();
      unsub1();
    });

    it("factory pool: r1.stop() and r1's teardown leave the last-wins router's popstate listener (#1213)", async () => {
      const popstateRemovers: ReturnType<typeof vi.fn>[] = [];

      vi.spyOn(mockedBrowser, "addPopstateListener").mockImplementation(() => {
        const remove = vi.fn();

        popstateRemovers.push(remove);

        return remove;
      });

      const sharedFactory = browserPluginFactory({}, mockedBrowser);
      const router1 = createRouter(routerConfig, { defaultRoute: "home" });
      const unsub1 = router1.usePlugin(sharedFactory);

      await router1.start();

      const router2 = createRouter(routerConfig, { defaultRoute: "home" });

      router2.usePlugin(sharedFactory);
      await router2.start(); // last-wins: removes r1's listener
      const r2Remover = popstateRemovers[1];

      router1.stop();
      unsub1();

      expect(popstateRemovers).toHaveLength(2);
      expect(r2Remover).not.toHaveBeenCalled();

      router2.stop();

      expect(r2Remover).toHaveBeenCalledTimes(1);
    });
  });

  describe("Configuration Validation", () => {
    it("does not warn for valid history mode configuration", async () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(noop);

      router.usePlugin(browserPluginFactory({}));

      expect(consoleSpy).not.toHaveBeenCalledWith(
        expect.stringContaining("ignored"),
      );

      consoleSpy.mockRestore();
    });

    it("validates option types throw on invalid types", () => {
      expect(() => browserPluginFactory({ base: 123 as any })).toThrow();
      expect(() =>
        browserPluginFactory({ forceDeactivate: "true" as any }),
      ).toThrow();
    });

    it("does not warn for correct option types", async () => {
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(noop);

      router.usePlugin(
        browserPluginFactory({
          base: "/app",
          forceDeactivate: false,
        }),
      );

      expect(consoleSpy).not.toHaveBeenCalledWith(
        expect.stringContaining("Invalid type"),
      );

      consoleSpy.mockRestore();
    });

    it("throws Error with message for invalid base type", () => {
      expect(() => browserPluginFactory({ base: 123 as any })).toThrow(
        /base.*string.*number/,
      );
    });

    it("throws Error with message for invalid forceDeactivate type", () => {
      expect(() =>
        browserPluginFactory({ forceDeactivate: "true" as any }),
      ).toThrow(/forceDeactivate.*boolean.*string/);
    });
  });

  describe("Navigation Options", () => {
    beforeEach(async () => {
      router.usePlugin(browserPluginFactory({}, mockedBrowser));
      await router.start();
    });

    it("supports reload option to force same-state navigation", async () => {
      // Router already started on "home" (default route)
      vi.spyOn(mockedBrowser, "replaceState");

      await router.navigate("index", {}, undefined, { reload: true });

      expect(mockedBrowser.replaceState).toHaveBeenCalledWith(
        expect.objectContaining({ name: "index" }),
        "/",
      );
    });

    it("uses replaceState when fromState is null on first navigation", async () => {
      router.stop();
      unsubscribe?.();

      router = createRouter(routerConfig, { defaultRoute: "home" });
      router.usePlugin(browserPluginFactory({}, mockedBrowser));

      vi.spyOn(mockedBrowser, "replaceState");

      await router.start("/users/list");

      expect(mockedBrowser.replaceState).toHaveBeenCalledWith(
        expect.objectContaining({ name: "users.list" }),
        "/users/list",
      );
    });

    it("uses pushState when replace: false is explicit on first navigation (gotcha)", async () => {
      // Gotcha documented in CLAUDE.md: `navigate(..., { replace: false })` before
      // any successful navigation creates a push entry, not replace. The `??`
      // in shouldReplaceHistory keeps the explicit `false`.
      router.stop();
      unsubscribe?.();

      router = createRouter(routerConfig, { defaultRoute: "home" });
      router.usePlugin(browserPluginFactory({}, mockedBrowser));

      const pushSpy = vi.spyOn(mockedBrowser, "pushState");
      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      await router.start();

      // First "real" navigation with explicit replace: false — must push.
      pushSpy.mockClear();
      replaceSpy.mockClear();

      await router.navigate("users.list", {}, undefined, { replace: false });

      expect(pushSpy).toHaveBeenCalledTimes(1);
      expect(replaceSpy).not.toHaveBeenCalled();
    });

    it("uses pushState for subsequent navigations", async () => {
      // Router already started on "home" (default route)
      vi.spyOn(mockedBrowser, "pushState");

      await router.navigate("users.list");

      expect(mockedBrowser.pushState).toHaveBeenCalledWith(
        expect.objectContaining({ name: "users.list" }),
        "/users/list",
      );
    });

    it("navigates with params", async () => {
      vi.spyOn(mockedBrowser, "pushState");

      await router.navigate("users.view", { id: "42" });

      expect(mockedBrowser.pushState).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "users.view",
          params: { id: "42" },
        }),
        "/users/view/42",
      );
    });

    it("supports navigate callback", async () => {
      const state = await router.navigate("users.list", {}, undefined, {});

      expect(state.name).toBe("users.list");
    });

    it("supports navigate with params and callback", async () => {
      const state = await router.navigate("users.view", { id: "1" });

      expect(state.name).toBe("users.view");
      expect(router.getState()?.params.id).toBe("1");
    });

    it("a reload onto another path pushes", async () => {
      const pushSpy = vi.spyOn(mockedBrowser, "pushState");
      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      await router.navigate("users.list", {}, undefined, { reload: true });

      expect(pushSpy).toHaveBeenCalledTimes(1);
      expect(replaceSpy).not.toHaveBeenCalled();
    });

    it("a forced navigation onto the same path without reload pushes", async () => {
      // A new fragment on the page the router shows: an entry of its own, as
      // an in-page anchor makes.
      const pushSpy = vi.spyOn(mockedBrowser, "pushState");
      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      const here = router.getState()!;

      await router.navigate(here.name, here.params, undefined, {
        force: true,
        hash: "a",
      });

      expect(pushSpy).toHaveBeenCalledTimes(1);
      expect(pushSpy.mock.calls[0]?.[1]).toBe(`${here.path}#a`);
      expect(replaceSpy).not.toHaveBeenCalled();
    });
  });

  describe("Browser State Management", () => {
    beforeEach(async () => {
      unsubscribe = router.usePlugin(browserPluginFactory({}, mockedBrowser));
      await router.start();
    });

    it("writes the preserved hash into the pushState/replaceState URL on initial navigation", async () => {
      router.stop();
      unsubscribe?.();

      globalThis.location.hash = "#section";

      const pushSpy = vi.spyOn(mockedBrowser, "pushState");
      const replaceSpy = vi.spyOn(mockedBrowser, "replaceState");

      router.usePlugin(browserPluginFactory({}, mockedBrowser));
      await router.start();

      const calls = [...pushSpy.mock.calls, ...replaceSpy.mock.calls];

      expect(calls.length).toBeGreaterThan(0);

      const urls = calls.map(([, url]) => url);

      expect(urls.some((url) => url.includes("#section"))).toBe(true);
    });

    it("handles forceDeactivate: false", async () => {
      router.stop();
      unsubscribe?.();

      router = createRouter(routerConfig, {
        defaultRoute: "home",
        queryParamsMode: "default",
      });
      router.usePlugin(
        browserPluginFactory({ forceDeactivate: false }, mockedBrowser),
      );
      await router.start();

      getLifecycleApi(router).addDeactivateGuard("index", () => () => false);

      // Navigate should fail
      await expect(
        router.navigate("users.list", {}, undefined, {}),
      ).rejects.toMatchObject({
        code: errorCodes.CANNOT_DEACTIVATE,
      });

      expect(router.getState()?.name).toBe("index");
    });
  });

  describe("Plugin Lifecycle", () => {
    describe("Listener Management", () => {
      it("prevents repeated start", async () => {
        router.usePlugin(browserPluginFactory({}, mockedBrowser));

        await router.start();

        // Real Router throws error on repeated start
        await expect(router.start()).rejects.toMatchObject({
          code: errorCodes.ROUTER_ALREADY_STARTED,
        });
      });

      it("cleans up listeners on stop", async () => {
        const removeListenerSpy = vi.spyOn(globalThis, "removeEventListener");

        router.usePlugin(browserPluginFactory({}, mockedBrowser));
        await router.start();
        router.stop();

        expect(removeListenerSpy).toHaveBeenCalledWith(
          "popstate",
          expect.any(Function),
        );
      });

      it("cleans up listeners on unsubscribe", async () => {
        const removeListenerSpy = vi.spyOn(globalThis, "removeEventListener");

        unsubscribe = router.usePlugin(browserPluginFactory({}, mockedBrowser));
        await router.start();
        unsubscribe();

        expect(removeListenerSpy).toHaveBeenCalled();
      });

      it("does not remove listeners multiple times", async () => {
        const removeListenerSpy = vi.spyOn(globalThis, "removeEventListener");

        unsubscribe = router.usePlugin(browserPluginFactory({}, mockedBrowser));
        await router.start();

        unsubscribe();
        unsubscribe();

        // Two listeners now — popstate + the #532 cached-hash `hashchange`
        // listener — each removed exactly once (not twice) despite the double
        // unsubscribe.
        expect(removeListenerSpy).toHaveBeenCalledTimes(2);
      });
    });
  });

  describe("replaceHistoryState", () => {
    beforeEach(async () => {
      router.usePlugin(browserPluginFactory({}, mockedBrowser));
    });

    it("replaces history with correct state and URL", async () => {
      router.replaceHistoryState("users.view", { id: "123" });

      expect(currentHistoryState).toBeDefined();
      expect(withoutMeta(currentHistoryState!)).toStrictEqual({
        name: "users.view",
        params: { id: "123" },
        path: "/users/view/123",
      });
    });

    it("works without optional params and title", async () => {
      router.replaceHistoryState("home");

      expect(withoutMeta(currentHistoryState!)).toStrictEqual({
        name: "home",
        params: {},
        path: "/home",
      });
    });

    it("throws if the route cannot be resolved (buildNavigationState returns undefined)", async () => {
      expect(() => {
        router.replaceHistoryState("definitely.nonexistent.route");
      }).toThrow("[real-router] Cannot replace state");
    });
  });

  describe("Validation Edge Cases", () => {
    it("skips validation when opts is undefined (no throw)", () => {
      expect(() => browserPluginFactory()).not.toThrow();

      router.usePlugin(browserPluginFactory());
    });

    it("ignores unknown option keys (no throw on unknown key)", () => {
      expect(() =>
        browserPluginFactory({ unknownOption: "value" } as any, mockedBrowser),
      ).not.toThrow();

      router.usePlugin(
        browserPluginFactory({ unknownOption: "value" } as any, mockedBrowser),
      );
    });
  });

  describe("Default browser getLocation cache (#8.2 A7)", () => {
    it("returns the same path on repeated start when URL has not changed (cache hit)", async () => {
      globalThis.history.replaceState({}, "", "/users/list");

      router.usePlugin(browserPluginFactory());

      const first = await router.start();

      router.stop();

      const second = await router.start();

      expect(second.path).toBe(first.path);
    });

    it("recomputes when pathname changes between calls (cache miss)", async () => {
      globalThis.history.replaceState({}, "", "/users/list");

      router.usePlugin(browserPluginFactory());
      await router.start();

      router.stop();

      globalThis.history.replaceState({}, "", "/home");

      const second = await router.start();

      expect(second.name).toBe("home");
    });
  });

  describe("state.context.browser", () => {
    beforeEach(async () => {
      unsubscribe = router.usePlugin(browserPluginFactory({}, mockedBrowser));
    });

    it('source is "navigate" and direction is "forward" for programmatic navigation', async () => {
      await router.start();

      const state = await router.navigate("users.list");

      expect(state.context.browser).toStrictEqual({
        source: "navigate",
        direction: "forward",
      });
    });

    it('source is "navigate" and direction is "forward" for first start()', async () => {
      const state = await router.start();

      expect(state.context.browser?.source).toBe("navigate");
      expect(state.context.browser?.direction).toBe("forward");
    });

    it("context.browser is frozen", async () => {
      const state = await router.start();

      expect(Object.isFrozen(state.context.browser)).toBe(true);
    });

    it("is available in subscribe callback", async () => {
      await router.start();

      let contextBrowser: unknown;

      router.subscribe(({ route }) => {
        contextBrowser = route.context.browser;
      });

      await router.navigate("users.list");

      expect(contextBrowser).toStrictEqual({
        source: "navigate",
        direction: "forward",
      });
    });

    it('direction is "back" for popstate-driven navigation', async () => {
      await router.start();

      const captured: unknown[] = [];

      router.subscribe(({ route }) => {
        captured.push(route.context.browser);
      });

      await router.navigate("users.list");

      // Simulate browser back: dispatch popstate with the previous state in
      // history.state — popstate-handler reads history.state.path and
      // re-navigates through the router with source: POPSTATE_SOURCE.
      globalThis.dispatchEvent(
        new PopStateEvent("popstate", {
          state: { name: "home", params: {}, path: "/" },
        }),
      );

      // Wait for popstate-handler's async navigate.
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 50);
      });

      expect(captured).toContainEqual({
        source: "popstate",
        direction: "back",
      });
    });
  });

  describe("a navigation that commits while start() waits", () => {
    it.each([
      [undefined, 0],
      [false, 1],
    ] as const)("replace %s: %i entries pushed", async (replace, pushed) => {
      globalThis.history.replaceState(null, "", "/home");
      const r = createRouter(routerConfig, { defaultRoute: "home" });
      let release: ((allowed: boolean) => void) | undefined;

      getLifecycleApi(r).addActivateGuard(
        "home",
        () => () =>
          new Promise<boolean>((resolve) => {
            release = resolve;
          }),
      );
      r.usePlugin(browserPluginFactory({}));

      const length = globalThis.history.length;
      const started = r.start().catch(() => undefined);

      await r.navigate(
        "users.list",
        {},
        undefined,
        replace === undefined ? {} : { replace },
      );
      release?.(true);
      await started;

      expect({
        path: globalThis.location.pathname,
        pushed: globalThis.history.length - length,
      }).toStrictEqual({ path: "/users/list", pushed });

      r.stop();
    });
  });
});
