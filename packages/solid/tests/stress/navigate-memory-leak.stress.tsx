import { cleanup, render } from "@solidjs/testing-library";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { RouterProvider, Link } from "@real-router/solid";

import { createStressRouter, takeHeapSnapshot, MB } from "./helpers";

import type { Router } from "@real-router/core";

// Scenario S3 from audit section 7.2: high-volume mount/unmount cycles of a
// slow-path Link probe its cached active-route source. The router outlives
// the loop, so a cycle that keeps a subscription keeps its bridge reachable.
describe("M1 — Link mount/unmount memory leak probe", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(10);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("M1 — 5000 mount/unmount slow-path Link cycles — bounded heap", () => {
    const customParams = { id: "probe" };
    const cycle = (): void => {
      render(() => (
        <RouterProvider router={router}>
          <Link routeName="users.view" routeParams={customParams} activeStrict>
            Probe
          </Link>
        </RouterProvider>
      ));
      cleanup();
    };

    // Warm-up: the path's one-off costs land before the first reading.
    // `cleanup()` disposes each cycle: Testing Library holds every container
    // until it runs.
    for (let i = 0; i < 1000; i++) {
      cycle();
    }

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 5000; i++) {
      cycle();
    }

    const heapAfter = takeHeapSnapshot();

    // Genuine heap guard: the threshold sits between max(3× the healthy
    // delta, 256 KB) and a third of the delta with the signal bridge's
    // unsubscribe removed. The cycle count stays below the router's
    // listener limit, so that leak reaches this reading instead of a throw.
    expect(heapAfter - heapBefore).toBeLessThan(2 * MB);
  }, 120_000);
});
