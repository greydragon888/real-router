import { createRouter } from "@real-router/core";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

import { memoryPluginFactory } from "@real-router/memory-plugin";

import { ROUTES, noop } from "./helpers";

import type { Router } from "@real-router/core";

describe("S6: factory reuse across many routers", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("S6.1: 100 routers sharing one factory each keep independent history", async () => {
    const factory = memoryPluginFactory({ maxHistoryLength: 5 });
    const routers: { router: Router; unsubscribe: () => void }[] = [];

    try {
      for (let i = 0; i < 100; i++) {
        const router = createRouter(ROUTES, { defaultRoute: "home" });

        routers.push({ router, unsubscribe: router.usePlugin(factory) });
        await router.start(`/users/${i}`);
      }

      // Every router pushes once all have started, so a stack the routers
      // shared would hold the others' entries under each one's own.
      for (const { router } of routers) {
        await router.navigate("settings");
      }

      for (const [i, { router }] of routers.entries()) {
        router.back();

        expect(router.getState()?.params.id).toBe(String(i));
        expect(router.getState()?.context.memory).toStrictEqual({
          direction: "back",
          historyIndex: 0,
        });
        expect(router.canGoForward()).toBe(true);
      }
    } finally {
      for (const { router, unsubscribe } of routers) {
        router.stop();
        unsubscribe();
      }
    }
  });

  it("S6.2: teardown on one router does not affect another using the same factory", async () => {
    const factory = memoryPluginFactory();

    const a = createRouter(ROUTES, { defaultRoute: "home" });
    const b = createRouter(ROUTES, { defaultRoute: "home" });
    const unsubA = a.usePlugin(factory);
    const unsubB = b.usePlugin(factory);

    await a.start("/");
    await b.start("/");

    await a.navigate("users");
    await b.navigate("settings");

    unsubA();

    // A lost the extensions; B must still work.
    expect(typeof b.canGoBack).toBe("function");
    expect(b.canGoBack()).toBe(true);

    b.back();
    await new Promise<void>((r) => setTimeout(r, 0));

    expect(b.getState()?.name).toBe("home");

    a.stop();
    b.stop();
    unsubB();
  });
});
