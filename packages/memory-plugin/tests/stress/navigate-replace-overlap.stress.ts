import { createRouter } from "@real-router/core";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

import { memoryPluginFactory } from "@real-router/memory-plugin";

import { createStressRouter, noop, settle } from "./helpers";

import type { Route } from "@real-router/core";

describe("S15: navigate() in flight + replace navigate() overlap", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("S15.1: navigate(A-async-guard) then navigate(B, replace:true) — second supersedes first", async () => {
    // Async guard forces a real overlap — core's sync-optimistic fast path
    // would otherwise complete the first navigate before the second starts.
    const routes: Route[] = [
      { name: "home", path: "/" },
      {
        name: "slow",
        path: "/slow",
        canActivate: () => () =>
          new Promise<boolean>((r) => {
            setTimeout(() => {
              r(true);
            }, 50);
          }),
      },
      { name: "users", path: "/users" },
      { name: "settings", path: "/settings" },
    ];

    const router = createRouter(routes, { defaultRoute: "home" });
    const unsubscribe = router.usePlugin(memoryPluginFactory());

    try {
      await router.start("/");
      await router.navigate("users");

      // History: [home, users], index=1, state=users.
      const p1 = router.navigate("slow").catch((error: unknown) => {
        if ((error as { code?: string }).code !== "TRANSITION_CANCELLED") {
          throw error;
        }
      });

      // Kick p2 on next microtask so p1's guard is already running.
      await Promise.resolve();

      const p2 = router
        .navigate("settings", {}, undefined, { replace: true })
        .catch((error: unknown) => {
          if ((error as { code?: string }).code !== "TRANSITION_CANCELLED") {
            throw error;
          }
        });

      await Promise.allSettled([p1, p2]);
      await settle();

      // p1 was cancelled mid-guard. p2 replaced current entry.
      // History must be [home, settings], state=settings.
      expect(router.getState()?.name).toBe("settings");
      expect(router.canGoBack()).toBe(true);
      expect(router.canGoForward()).toBe(false);

      router.back();
      await settle();

      expect(router.getState()?.name).toBe("home");
      expect(router.canGoBack()).toBe(false);
    } finally {
      router.stop();
      unsubscribe();
    }
  });

  it("S15.2: 50 navigate and replace calls in turn — each replace overwrites the entry its push made", async () => {
    const { router, unsubscribe } = createStressRouter({ maxHistoryLength: 0 });

    try {
      await router.start("/");

      const promises: Promise<unknown>[] = [];

      for (let i = 0; i < 50; i++) {
        promises.push(
          i % 2 === 0
            ? router.navigate("user", { id: String(i) })
            : router.navigate("settings", {}, undefined, { replace: true }),
        );
      }

      await Promise.all(promises);
      await settle();

      // Start's entry and 25 pushes; the replaces add none.
      expect(router.getState()?.context.memory).toStrictEqual({
        direction: "navigate",
        historyIndex: 25,
      });
      expect(router.canGoBack()).toBe(true);
      expect(router.canGoForward()).toBe(false);
    } finally {
      router.stop();
      unsubscribe();
    }
  });
});
