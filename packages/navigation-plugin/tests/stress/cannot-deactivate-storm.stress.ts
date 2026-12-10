import { getLifecycleApi, getRoutesApi } from "@real-router/core/api";
import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";

import { createStressRouter, waitForTransitions, noop } from "./helpers";

import type { StressRouterResult } from "./helpers";
import type { Router } from "@real-router/core";

describe("N4 — Cannot Deactivate Storm", () => {
  let router: Router;
  let mockNav: StressRouterResult["mockNav"];
  let browser: StressRouterResult["browser"];
  let unsubscribe: StressRouterResult["unsubscribe"];

  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  beforeEach(async () => {
    const result = createStressRouter({ forceDeactivate: false });

    ({ router, mockNav, browser, unsubscribe } = result);
    await router.start();
    await router.navigate("users.list");
  });

  afterEach(() => {
    router.stop();
    unsubscribe();
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("4.1 — 50 navigate events blocked by canDeactivate=false: router state unchanged, the browser back on its entry", async () => {
    getLifecycleApi(router).addDeactivateGuard("users.list", () => () => false);

    for (let i = 0; i < 50; i++) {
      mockNav.navigate("http://localhost/home");
    }

    await waitForTransitions();

    expect(router.getState()?.name).toBe("users.list");
    // Each refused push inherits the origin of the one it cancelled, so the
    // browser returns to the entry the router stands on (#2740).
    expect(new URL(mockNav.currentUrl).pathname).toBe("/users/list");
  });

  it("4.2 — alternating allow/block guard × 50: each navigation ends where its guard decided", async () => {
    let counter = 0;

    // The route definition's guard: it survives the leave, where an external
    // one (`addDeactivateGuard`) is dropped after its first allowed departure.
    getRoutesApi(router).update("users.list", {
      canDeactivate: () => () => counter++ % 2 === 0,
    });

    // One event at a time, so each reaches the guard on its own instead of
    // being aborted by the next.
    for (let i = 0; i < 50; i++) {
      const path = i % 2 === 0 ? "/home" : "/users/list";

      await mockNav.navigate(`http://localhost${path}`).finished.catch(noop);

      // A refused departure returns the browser to the router's entry.
      expect(new URL(mockNav.currentUrl).pathname).toBe(
        router.getState()?.path,
      );
    }

    // Every 4 events: home (allowed) → users.list → home (blocked) →
    // users.list (same state); the guard runs on each departure from
    // users.list — 2 per 4 events, plus the allowed one of events 48–49.
    expect(counter).toBe(25);
    expect(router.getState()?.name).toBe("users.list");
  });

  it("4.3 — 50 navigate events with TypeError: error recovery takes the URL back", async () => {
    const traverseSpy = vi.spyOn(browser, "traverseTo");

    // ⚑ A REAL failure, not a stubbed door: a leave listener that throws makes
    // every navigation of the storm reject with what it threw, and a
    // non-`RouterError` is what sends the handler down its critical arm.
    router.subscribeLeave(() => {
      throw new TypeError("Guard throws");
    });

    for (let i = 0; i < 50; i++) {
      mockNav.navigate("http://localhost/home");
    }

    await waitForTransitions();

    expect(traverseSpy).toHaveBeenCalled();

    // Recovery takes the browser back to the entry the router stands on
    // (#2740). Every navigation of the storm rejects, so the router never
    // advances past users.list — the URL must be pulled back to parity.
    const finalState = router.getState();

    expect(finalState).toBeDefined();
    expect(finalState!.name).toBe("users.list");
    expect(new URL(mockNav.currentUrl).pathname).toBe(finalState!.path);
  });

  it("4.4 — double error recovery × 20: no unhandled exceptions", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(noop);

    // ⚑ A REAL failure, not a stubbed door: a leave listener that throws makes
    // every navigation of the storm reject with what it threw, and a
    // non-`RouterError` is what sends the handler down its critical arm.
    router.subscribeLeave(() => {
      throw new TypeError("Navigate throws");
    });
    vi.spyOn(browser, "navigate").mockImplementation(() => {
      throw new Error("Recovery write throws");
    });

    // Replaces keep the entry the router stands on, so recovery rewrites it
    // — the path through `browser.navigate`.
    for (let i = 0; i < 20; i++) {
      mockNav.navigate("http://localhost/home", { history: "replace" });
    }

    await waitForTransitions();

    // After #524 the recovery-path helper was renamed from
    // "Failed to recover from critical error" to
    // "Failed to sync URL to router state" (syncUrlToRouterState).
    // This stress test checks that under a double-failure storm (router.navigate
    // throws non-RouterError AND the sync-URL recovery itself throws),
    // the second-level error is logged through console.error without
    // any unhandled rejection.
    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining("Failed to sync URL to router state"),
      expect.any(Error),
    );

    // Even under the double-failure storm, the router state must not be
    // corrupted or stuck/undefined — it stays pinned to the pre-storm route
    // (navigateToState never resolves, so the router never advances).
    const finalState = router.getState();

    expect(finalState).toBeDefined();
    expect(finalState!.name).toBe("users.list");

    consoleSpy.mockRestore();
  });
});
