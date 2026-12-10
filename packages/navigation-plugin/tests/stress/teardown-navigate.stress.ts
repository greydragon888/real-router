import { getLifecycleApi } from "@real-router/core/api";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

import { createStressRouter, noop } from "./helpers";

describe("N9: Navigate event during teardown", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("N9.2: 50 cycles of stop() while a navigate event's transition is in flight — the browser keeps the navigation, the plugin writes nothing", async () => {
    const { router, mockNav, browser, unsubscribe, liveNavigateListeners } =
      createStressRouter();
    const slowGuard = () => () =>
      new Promise<boolean>((resolve) => {
        setTimeout(() => {
          resolve(true);
        }, 5);
      });
    let started: () => void = noop;

    getLifecycleApi(router).addActivateGuard("users.list", slowGuard);
    getLifecycleApi(router).addActivateGuard("home", slowGuard);
    router.usePlugin(() => ({
      onTransitionStart: () => {
        started();
      },
    }));

    const writes = [
      vi.spyOn(browser, "navigate"),
      vi.spyOn(browser, "traverseTo"),
      vi.spyOn(browser, "updateCurrentEntry"),
    ];

    for (let i = 0; i < 50; i++) {
      await router.start();

      const path = i % 2 === 0 ? "/users/list" : "/home";
      const inFlight = new Promise<void>((resolve) => {
        started = resolve;
      });
      const { finished } = mockNav.navigate(`http://localhost${path}`);

      // The event's transition has started and waits on the guard.
      await inFlight;

      for (const write of writes) {
        write.mockClear();
      }

      router.stop();
      await finished.catch(noop);

      expect(liveNavigateListeners()).toBe(0);
      // The stopped router never commits the navigation, and the browser
      // keeps the entry it committed: nothing takes it back.
      expect(new URL(mockNav.currentUrl).pathname).toBe(path);

      for (const write of writes) {
        expect(write).not.toHaveBeenCalled();
      }
    }

    unsubscribe();
  });
});
