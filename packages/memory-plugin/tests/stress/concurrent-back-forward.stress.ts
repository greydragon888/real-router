import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

import { createStressRouter, noop, settle } from "./helpers";

import type { MemoryDirection } from "@real-router/memory-plugin";

/** Where a `go(delta)` leaves the stack: nothing past either end or for zero. */
function goModel(index: number, delta: number, length: number): number {
  const next = index + delta;

  return delta !== 0 && next >= 0 && next < length ? next : index;
}

describe("S4: back()/forward()/go() storms against both ends of the stack", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("S4.1: 100 back()/forward() calls that run into both ends land where the stack model says", async () => {
    const { router } = createStressRouter();
    const names = ["home", "users", "user", "settings", "profile"];

    await router.start("/");
    await router.navigate("users");
    await router.navigate("user", { id: "1" });
    await router.navigate("settings");
    await router.navigate("profile");

    let index = names.length - 1;
    let direction: MemoryDirection = "navigate";

    for (let i = 0; i < 100; i++) {
      // Forward-heavy first, into the newest entry; back-heavy then, into the oldest.
      const forward = i < 50 ? i % 3 !== 2 : i % 3 === 2;
      const delta = forward ? 1 : -1;
      const next = goModel(index, delta, names.length);

      if (forward) {
        router.forward();
      } else {
        router.back();
      }

      if (next !== index) {
        direction = forward ? "forward" : "back";
        index = next;
      }
    }

    await settle();

    expect(router.getState()?.name).toBe(names[index]);
    expect(router.getState()?.context.memory).toStrictEqual({
      direction,
      historyIndex: index,
    });
    expect(router.canGoBack()).toBe(index > 0);
    expect(router.canGoForward()).toBe(index < names.length - 1);

    router.stop();
  });

  it("S4.2: go(±N) past either end is a no-op — 202 calls land where the stack model says", async () => {
    const { router } = createStressRouter();
    const paths = ["/", ...Array.from({ length: 10 }, (_, i) => `/users/${i}`)];

    await router.start("/");

    for (let i = 0; i < 10; i++) {
      await router.navigate("user", { id: String(i) });
    }

    // One step past the newest entry, down to the oldest, then a storm whose
    // first steps reach below it.
    const deltas = [
      1,
      -(paths.length - 1),
      ...Array.from({ length: 200 }, (_, i) => (i % 7) - 3),
    ];
    let index = paths.length - 1;
    let direction: MemoryDirection = "navigate";

    for (const delta of deltas) {
      const next = goModel(index, delta, paths.length);

      router.go(delta);

      if (next !== index) {
        direction = next > index ? "forward" : "back";
        index = next;
      }
    }

    await settle();

    expect(router.getState()?.path).toBe(paths[index]);
    expect(router.getState()?.context.memory).toStrictEqual({
      direction,
      historyIndex: index,
    });

    router.stop();
  });
});
