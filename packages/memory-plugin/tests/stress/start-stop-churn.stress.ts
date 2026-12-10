import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

import { createStressRouter, noop } from "./helpers";

describe("S2: rapid start/stop churn", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("S2.1: 1000 start → navigate → stop cycles each leave an empty stack and start a fresh one", async () => {
    const { router, unsubscribe } = createStressRouter();

    for (let i = 0; i < 1000; i++) {
      await router.start("/");

      expect(router.getState()?.context.memory).toStrictEqual({
        direction: "navigate",
        historyIndex: 0,
      });

      await router.navigate("users");

      // Control: the cycle leaves history for stop() to clear.
      expect(router.canGoBack()).toBe(true);

      router.stop();

      expect(router.canGoBack()).toBe(false);
      expect(router.canGoForward()).toBe(false);
    }

    unsubscribe();
  });
});
