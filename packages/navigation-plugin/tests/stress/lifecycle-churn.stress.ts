import { createRouter } from "@real-router/core";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import {
  createCountingBrowser,
  createStressRouter,
  waitForTransitions,
  noop,
  routeConfig,
} from "./helpers";

import type { Router, Unsubscribe } from "@real-router/core";

describe("N5: Navigation plugin lifecycle churn", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("N5.2: 50 cycles: start → navigate×5 → stop — each start lands on the URL the cycle before left, each stop leaves the router's URL", async () => {
    const { router, mockNav, unsubscribe } = createStressRouter();

    for (let i = 0; i < 50; i++) {
      await router.start();

      // The browser stands where the cycle before stopped: on /home.
      expect(router.getState()?.path).toBe(i === 0 ? "/" : "/home");

      await router.navigate("users.list");
      await router.navigate("home");
      await router.navigate("users.list");
      await router.navigate("home");
      await router.navigate("users.view", { id: String(i) });
      await router.navigate("home");

      expect(router.getState()?.name).toBe("home");
      expect(new URL(mockNav.currentUrl).pathname).toBe("/home");

      router.stop();
    }

    expect(router.isActive()).toBe(false);

    unsubscribe();
  });

  it("N5.3: HMR simulation — 100 generations from a shared factory, each started before the previous one stops — one listener, on the newest router", async () => {
    const mockNav = new MockNavigation("http://localhost/");
    const { browser, liveNavigateListeners } = createCountingBrowser(mockNav);
    const factory = navigationPluginFactory(
      { forceDeactivate: true, base: "" },
      browser,
    );
    const createGeneration = (): {
      router: Router;
      unsubscribe: Unsubscribe;
    } => {
      const router = createRouter(routeConfig, {
        defaultRoute: "home",
        allowNotFound: true,
      });

      return { router, unsubscribe: router.usePlugin(factory) };
    };

    let previous = createGeneration();

    await previous.router.start();

    for (let i = 0; i < 100; i++) {
      const next = createGeneration();

      // A hot update starts the new module's router before it disposes of the
      // old one, whose stop() and teardown then run with its plugin in place.
      await next.router.start();
      previous.router.stop();
      previous.unsubscribe();

      expect(liveNavigateListeners()).toBe(1);

      const path = i % 2 === 0 ? "/users/list" : "/home";

      await mockNav.navigate(`http://localhost${path}`).finished;

      expect(next.router.getState()?.path).toBe(path);

      previous = next;
    }

    previous.router.stop();
    previous.unsubscribe();

    expect(liveNavigateListeners()).toBe(0);
  });

  it("N5.6: 100 routers from a shared factory, disposed by stop() or by teardown alone — no navigate listener outlives its router", async () => {
    const mockNav = new MockNavigation("http://localhost/");
    const { browser, liveNavigateListeners } = createCountingBrowser(mockNav);
    const factory = navigationPluginFactory(
      { forceDeactivate: true, base: "" },
      browser,
    );
    // Both release paths, in turn: stop() before the teardown, and the
    // teardown of a started router, which runs no onStop.
    const disposals = [
      (router: Router, unsubscribe: Unsubscribe): void => {
        router.stop();
        unsubscribe();
      },
      (router: Router, unsubscribe: Unsubscribe): void => {
        unsubscribe();
        router.stop();
      },
    ];

    for (let i = 0; i < 100; i++) {
      const router = createRouter(routeConfig, {
        defaultRoute: "home",
        allowNotFound: true,
      });
      const unsubscribe = router.usePlugin(factory);

      // Each router starts on the URL the one before it left.
      await router.start();
      await router.navigate(i % 2 === 0 ? "users.list" : "home");

      // Control arm: the count sees the router's listener while it is live.
      expect(liveNavigateListeners()).toBe(1);

      disposals[i % 2](router, unsubscribe);

      expect(liveNavigateListeners()).toBe(0);
    }

    // A router started after the 100 gets one listener, and an event commits
    // on it once.
    const fresh = createRouter(routeConfig, {
      defaultRoute: "home",
      allowNotFound: true,
    });
    const unsubscribe = fresh.usePlugin(factory);

    await fresh.start();

    expect(liveNavigateListeners()).toBe(1);

    const commits = vi.fn();

    fresh.subscribe(commits);

    await mockNav.navigate("http://localhost/users/list").finished;

    expect(commits).toHaveBeenCalledTimes(1);
    expect(fresh.getState()?.name).toBe("users.list");

    fresh.stop();
    unsubscribe();
  });

  it("N5.4: refused pushes → stop → start → clean navigate — no navigation record carries over", async () => {
    const { router, mockNav, unsubscribe } = createStressRouter();

    await router.start();
    await router.navigate("users.list");

    // History-backed modals: pushes of the URL the router shows. Core refuses
    // each with SAME_STATES before a transition starts, so the record its
    // handler staged reaches no transition — `#stage` puts the slot back, and
    // `onStart` drops a staged record besides.
    for (let i = 0; i < 10; i++) {
      mockNav.historyPushState("http://localhost/users/list");
    }

    await waitForTransitions();
    router.stop();

    await router.start();

    // The restart derives its own metadata: a start replaces the entry.
    expect(router.getState()?.context.navigation?.navigationType).toBe(
      "replace",
    );

    mockNav.navigate("http://localhost/home");
    await waitForTransitions();

    expect(router.getState()?.name).toBe("home");
    expect(router.getState()?.context.navigation?.navigationType).toBe("push");

    router.stop();
    unsubscribe();
  });

  it("N5.5: 50 cycles — create + plugin + start + navigate + dispose — each router lands on the route, at its URL", async () => {
    for (let i = 0; i < 50; i++) {
      const { router, mockNav, unsubscribe } = createStressRouter();

      await router.start();
      await router.navigate("users.list");

      expect(router.getState()?.name).toBe("users.list");
      expect(new URL(mockNav.currentUrl).pathname).toBe("/users/list");

      router.stop();
      unsubscribe();
    }
  });
});
