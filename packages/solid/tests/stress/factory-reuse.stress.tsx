import { cleanup, render } from "@solidjs/testing-library";
import { describe, it, expect } from "vitest";

import { RouterProvider, useRouteNode } from "@real-router/solid";

import {
  countAlive,
  createStressRouter,
  takeSettledHeapSnapshot,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";

// Scenario S4 from audit section 7.2: churn 100 router instances through
// the per-router caches (useRouteNode's node source, the provider's route
// source). Each router must be collectable once its tree is disposed and the
// test drops it: the caches key routers weakly.
describe("F1 — factory reuse (100 router instances)", () => {
  it("F1.1 — 100 router instances via factory — every router is released, heap within its throughput ceiling", async () => {
    const cycle = async (): Promise<WeakRef<Router>> => {
      const router = createStressRouter(5);

      await router.start("/route0");

      render(() => (
        <RouterProvider router={router}>
          <Consumer />
        </RouterProvider>
      ));

      await router.navigate("users.list");

      // `cleanup()` disposes the tree and drops Testing Library's hold on
      // the container.
      cleanup();
      router.stop();

      return new WeakRef(router);
    };

    // Warm-up: the path's one-off costs land before the first reading.
    for (let i = 0; i < 20; i++) {
      await cycle();
    }

    const heapBefore = await takeSettledHeapSnapshot();
    const refs: WeakRef<Router>[] = [];

    for (let i = 0; i < 100; i++) {
      refs.push(await cycle());
    }

    const heapAfter = await takeSettledHeapSnapshot();

    await expect(countAlive(refs)).resolves.toBe(0);

    // Throughput guard, not a leak detector: a fresh router per cycle leaves
    // the heap nothing to accumulate on, and the count above holds the
    // release. The ceiling is max(8–10× the healthy delta, 256 KB).
    expect(heapAfter - heapBefore).toBeLessThan(3 * MB);
  }, 120_000);
});

function Consumer() {
  useRouteNode("users");

  return <div />;
}
