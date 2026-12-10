import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

import { memoryPluginFactory } from "@real-router/memory-plugin";

import { noop, settle } from "./helpers";

describe("S10: back() targeting an entry whose route was removed mid-session", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("S10.1: the refused back() leaves the stack on the entry the router shows, so a push in the same tick lands after it", async () => {
    const router = createRouter(
      [
        { name: "a", path: "/a" },
        { name: "b", path: "/b" },
        { name: "c", path: "/c" },
        { name: "d", path: "/d" },
      ],
      { defaultRoute: "a" },
    );
    const unsubscribe = router.usePlugin(memoryPluginFactory());

    try {
      await router.start("/a");
      await router.navigate("b");
      await router.navigate("c"); // [a, b, c], the router shows c

      getRoutesApi(router).remove("b");

      // Refused with ROUTE_NOT_FOUND before its navigation starts.
      router.back();

      expect(router.canGoForward()).toBe(false);

      // Started in the same tick, before the refusal settles: a stack that
      // stood on b would truncate c away.
      await router.navigate("d");

      expect(router.getState()?.context.memory).toStrictEqual({
        direction: "navigate",
        historyIndex: 3,
      });

      router.back();
      await settle();

      expect(router.getState()?.name).toBe("c");
    } finally {
      router.stop();
      unsubscribe();
    }
  });
});
