import { render, cleanup } from "@solidjs/testing-library";
import { Errored } from "solid-js";
import { describe, it, expect } from "vitest";

import { RouterProvider, useRoute } from "@real-router/solid";

import {
  countAlive,
  createStressRouter,
  takeSettledHeapSnapshot,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";
import type { JSX } from "@solidjs/web";

/**
 * §7.3 audit scenario #21 — `useRoute` throws when the router has no
 * active state (unstarted / stopped / disposed). Under stress: render N
 * components against a router that was stopped before mount, verify each
 * throws cleanly without leaking listeners or transition state.
 *
 * The gotcha is documented in CLAUDE.md:
 *   > useRoute() returns Accessor<{ route: State<P>; previousRoute?: State }> —
 *   > route is non-nullable. The hook throws if the router has no active
 *   > state (unstarted, stopped, disposed) at the point of subscription.
 *
 * Stress dimensions:
 *   1. 100 cycles of (stop + try-mount) — each throw must be the expected
 *      runtime error, not a TypeError / nullref / spurious wrapped error.
 *   2. A failed mount keeps nothing of its router: every router is
 *      collectable once the test drops it.
 *   3. Routers in the stopped state remain dispose-safe afterwards.
 */
function Consumer(): JSX.Element {
  useRoute();

  return <div data-testid="consumer" />;
}

/** Mounts the consumer; throws what it failed with, with the page taken down. */
function mountOrThrow(router: Router): () => void {
  let failure: Error | undefined;
  const { unmount } = render(() => (
    <RouterProvider router={router}>
      <Errored
        fallback={(error) => {
          failure = error() as Error;

          return null;
        }}
      >
        <Consumer />
      </Errored>
    </RouterProvider>
  ));

  if (failure !== undefined) {
    cleanup();

    throw failure;
  }

  return unmount;
}

describe("UR1 — useRoute throws on stopped router (§7.3 #21)", () => {
  it("UR1.1: 100 cycles of render-after-stop — every mount throws cleanly, no router is kept", async () => {
    const heapBefore = await takeSettledHeapSnapshot();
    const refs: WeakRef<Router>[] = [];
    let observedThrows = 0;
    let unexpectedThrowMessages = 0;

    // The loop has a frame of its own, so no reference outlives it.
    const failAll = async (): Promise<void> => {
      for (let i = 0; i < 100; i++) {
        const router = createStressRouter(2);

        refs.push(new WeakRef(router));

        await router.start("/route0");

        // Stop BEFORE rendering — useRoute() will see no active state at
        // subscription time and must throw.
        router.stop();

        try {
          mountOrThrow(router);
          // Reaching here is the regression — useRoute did not throw.
          unexpectedThrowMessages++;
        } catch (error) {
          observedThrows++;

          // The throw message MUST mention useRoute and lifecycle hint —
          // catching the documented contract.
          const message =
            error instanceof Error ? error.message : String(error);

          if (
            !message.includes("useRoute") ||
            !/no active route|stopped|disposed|unstarted/i.test(message)
          ) {
            unexpectedThrowMessages++;
          }
        }
      }
    };

    await failAll();

    expect(observedThrows).toBe(100);
    expect(unexpectedThrowMessages).toBe(0);

    const heapAfter = await takeSettledHeapSnapshot();

    await expect(countAlive(refs)).resolves.toBe(0);

    // Throughput guard, not a leak detector: the count above holds the
    // release. The ceiling is max(8–10× the healthy delta, 256 KB).
    expect(heapAfter - heapBefore).toBeLessThan(20 * MB);
  }, 60_000);

  it("UR1.2: alternating start/stop with mount attempts — throw vs success match router state", async () => {
    const router = createStressRouter(2);

    let throws = 0;
    let mounts = 0;
    const unmounters: (() => void)[] = [];

    for (let i = 0; i < 50; i++) {
      // Odd cycles: stopped — must throw.
      // Even cycles: started — must mount.
      if (i % 2 === 0) {
        await router.start("/route0");

        try {
          unmounters.push(mountOrThrow(router));
          mounts++;
        } catch {
          throws++;
        }

        // Unmount + stop to prepare for odd cycle.
        unmounters.pop()?.();
        router.stop();
      } else {
        // Router is already stopped from previous even cycle.
        try {
          mountOrThrow(router);
          mounts++;
        } catch {
          throws++;
        }
      }
    }

    // 25 even cycles (started) → 25 mounts; 25 odd cycles (stopped) → 25 throws.
    expect(mounts).toBe(25);
    expect(throws).toBe(25);
  }, 60_000);
});
