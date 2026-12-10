import { createRouter } from "@real-router/core";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import {
  createCountingBrowser,
  createStressRouter,
  noop,
  routeConfig,
  waitForTransitions,
} from "./helpers";

describe("N12: Listener leak detection", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("N12.1: 10000 navigate cycles — only 1 active navigate listener", async () => {
    const { router, unsubscribe, liveNavigateListeners } = createStressRouter();

    await router.start();

    // Control arm: the count sees the listener `onStart` registers.
    expect(liveNavigateListeners()).toBe(1);

    for (let i = 0; i < 10_000; i++) {
      await (i % 2 === 0
        ? router.navigate("users.list")
        : router.navigate("home"));
    }

    expect(liveNavigateListeners()).toBe(1);

    router.stop();
    unsubscribe();
  });

  it("N12.2: 100 start/stop cycles — no listener accumulation", async () => {
    const { router, unsubscribe, liveNavigateListeners } = createStressRouter();

    for (let i = 0; i < 100; i++) {
      await router.start();

      // Control arm: the count sees the plugin's listener while it is live.
      expect(liveNavigateListeners()).toBe(1);

      router.stop();

      expect(liveNavigateListeners()).toBe(0);
    }

    unsubscribe();
  });

  /**
   * N12.3 — Factory pool: concurrently-live routers (last-wins navigate) — #758,
   * and a stop or a teardown of a router that no longer owns the listener (#1213).
   *
   * `NavigationSharedState` is allocated once per `navigationPluginFactory(...)`
   * call and shared across every router that consumes that factory. Each
   * `onStart` removes the previous instance's navigate listener before
   * installing its own (a single global `window.navigation`), so when two
   * routers from the same factory are live at the same time only the
   * LAST-started one receives `navigate` events; the earlier one silently
   * desyncs (invariant E4). The earlier router's `stop()` leaves the later
   * one's listener in place, and the later router's teardown removes its own.
   */
  it("N12.3: factory pool — only the last concurrently-live router receives navigate events", async () => {
    const mockNav = new MockNavigation("http://localhost/");
    const { browser, liveNavigateListeners } = createCountingBrowser(mockNav);
    const factory = navigationPluginFactory({}, browser);

    const r1 = createRouter(routeConfig, {
      defaultRoute: "home",
      allowNotFound: true,
    });
    const r2 = createRouter(routeConfig, {
      defaultRoute: "home",
      allowNotFound: true,
    });
    const unsub1 = r1.usePlugin(factory);
    const unsub2 = r2.usePlugin(factory);

    await r1.start();
    // r2.start() removes r1's navigate listener and installs its own (last-wins).
    await r2.start();

    expect(liveNavigateListeners()).toBe(1);

    const r1Before = r1.getState()?.name;

    // A user-initiated navigate (untagged — not PLUGIN_SYNC_INFO).
    mockNav.navigate("http://localhost/users/view/5");
    await waitForTransitions();

    // Only the last-started router reacts; the earlier one silently desyncs.
    expect(r2.getState()?.name).toBe("users.view");
    expect(r2.getState()?.params).toMatchObject({ id: "5" });
    expect(r1.getState()?.name).toBe(r1Before);

    // r1's stop runs with its plugin still registered, and r2 owns the slot.
    r1.stop();

    expect(liveNavigateListeners()).toBe(1);

    mockNav.navigate("http://localhost/users/list");
    await waitForTransitions();

    expect(r2.getState()?.name).toBe("users.list");

    unsub1();
    // r2 is started and owns the slot: its teardown removes the listener.
    unsub2();

    expect(liveNavigateListeners()).toBe(0);

    r2.stop();
  });

  it("N12.4: 200 same-URL navigate events the router refuses — no router listener outlives its navigation", async () => {
    const leakWarnings: string[] = [];
    const mockNav = new MockNavigation("http://localhost/");
    const { browser } = createCountingBrowser(mockNav);
    const router = createRouter(routeConfig, {
      defaultRoute: "home",
      allowNotFound: true,
      // Below the storm's length: one listener left behind per event crosses
      // it, and the router's own listeners stay under it.
      limits: { warnListeners: 100 },
      logger: {
        level: "warn-error",
        callback: (level, _context, message) => {
          if (level === "warn" && message.includes("possible memory leak")) {
            leakWarnings.push(message);
          }
        },
      },
    });
    const unsubscribe = router.usePlugin(
      navigationPluginFactory({ forceDeactivate: true, base: "" }, browser),
    );

    await router.start();
    await router.navigate("users.list");

    // The handler watches four router events while each navigation it takes
    // runs. Core refuses a same-URL navigation with SAME_STATES before a
    // transition starts, so the handler's own stop() is what ends that watch;
    // a watch left behind per event reaches the listener warning.
    for (let i = 0; i < 200; i++) {
      await mockNav.navigate("http://localhost/users/list").finished;
    }

    expect(leakWarnings).toStrictEqual([]);
    expect(router.getState()?.name).toBe("users.list");

    router.stop();
    unsubscribe();
  });
});
