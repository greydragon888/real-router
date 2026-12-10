import { createRouter } from "@real-router/core";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

import { memoryPluginFactory } from "@real-router/memory-plugin";

import { createStressRouter, noop, settle } from "./helpers";

import type { Router } from "@real-router/core";

const MB = 1024 * 1024;
const WARMUP_CYCLES = 20;
const CYCLES = 2000;

function gc(): void {
  (globalThis as { gc?: () => void }).gc?.();
}

/**
 * One router's whole life: a start and five pushes, then a teardown
 * (`stop()` + `unsubscribe()`) or a plain drop.
 */
async function liveOnce(cycle: number, tearDown: boolean): Promise<void> {
  const { router, unsubscribe } = createStressRouter({ maxHistoryLength: 50 });

  await router.start("/");
  await router.navigate("users");
  await router.navigate("user", { id: String(cycle) });
  await router.navigate("settings");
  await router.navigate("profile");
  await router.navigate("home");

  if (tearDown) {
    router.stop();
    unsubscribe();
  }
}

/** The context the router shows after a `back()`, held weakly. */
function restoreOnce(router: Router): WeakRef<object> {
  router.back();

  return new WeakRef(router.getState()!.context);
}

describe("S13: what outlives a router or a navigation", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  /**
   * Guards module-level retention: a structure that outlives the routers —
   * the plugin's registry of the routers it is on, or any list like it — and
   * keeps each router past its cycle. The registry lets a router go by two
   * paths, teardown deletes it and its weakness frees a router dropped
   * without one, so the cycles take the two paths in turn.
   *
   * A leak inside one router is collected with it here; the functional tier
   * holds those.
   *
   * Heap genuine-linear: the limit lies between max(3× the healthy delta,
   * 256 KB) and a third of the delta with the registry made strong, both
   * measured on the whole suite under `vitest.config.stress.mts`.
   */
  it("S13.1: 2000 routers, torn down and dropped in turn, leave nothing module-level behind", async () => {
    for (let cycle = 0; cycle < WARMUP_CYCLES; cycle++) {
      await liveOnce(cycle, cycle % 2 === 0);
    }

    await settle();
    gc();

    const baselineHeap = process.memoryUsage().heapUsed;

    for (let cycle = 0; cycle < CYCLES; cycle++) {
      await liveOnce(cycle, cycle % 2 === 0);
    }

    await settle();
    gc();

    const finalHeap = process.memoryUsage().heapUsed;

    expect(finalHeap - baselineHeap).toBeLessThan(5 * MB);
  });

  /**
   * The plugin files each restore's record under the context of the
   * navigation it starts, and marks every refused or cancelled navigation by
   * its context. Neither may keep a context once the router has moved past
   * it: on a long-lived router both happen on every back() and every refusal.
   * Collected in a new task, so the job that created the targets is over.
   */
  it("S13.2: a long-lived router frees the states of its restores and of its refused navigations", async () => {
    let refused: WeakRef<object> | undefined;
    const router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "users", path: "/users" },
        { name: "settings", path: "/settings" },
        {
          name: "closed",
          path: "/closed",
          canActivate: () => (toState) => {
            refused ??= new WeakRef(toState.context);

            return false;
          },
        },
      ],
      { defaultRoute: "home" },
    );
    const unsubscribe = router.usePlugin(memoryPluginFactory());

    try {
      await router.start("/");
      await router.navigate("users");
      await router.navigate("settings");

      const restored = restoreOnce(router);

      await settle();
      gc();

      // Control: the router still shows the restored state.
      expect(restored.deref()).toBeDefined();

      await router.navigate("home");
      await router.navigate("settings");

      // Refused twice: the plugin keeps the context of the last navigation it
      // saw end, so the first refusal is the one to free.
      await expect(router.navigate("closed")).rejects.toThrow();
      await expect(router.navigate("closed")).rejects.toThrow();

      await router.navigate("users");

      expect(refused).toBeDefined();

      await settle();
      gc();

      expect(restored.deref()).toBeUndefined();
      expect(refused!.deref()).toBeUndefined();
    } finally {
      router.stop();
      unsubscribe();
    }
  });
});
