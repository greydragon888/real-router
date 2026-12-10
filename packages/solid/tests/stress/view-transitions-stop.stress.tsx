import { cleanup, render } from "@solidjs/testing-library";
import { describe, it, expect } from "vitest";

import { RouterProvider } from "@real-router/solid";

import {
  countLiveSubscriptions,
  createStressRouter,
  forceGC,
  takeHeapSnapshot,
  takeSettledHeapSnapshot,
  KB,
  MB,
} from "./helpers";

// Installs a `document.startViewTransition` that runs the consumer callback
// synchronously, so the DOM updates, and resolves no `ready`/`finished`
// promise; its no-op `skipTransition` handle lets the cleanup paths fire.
// Starts reach `onStart` rather than a spy, which would keep every callback it
// receives.
function installViewTransitionStub(onStart: () => void): void {
  const startViewTransition = (
    cb: () => void | Promise<void>,
  ): { skipTransition: () => void } => {
    onStart();
    void cb();

    return {
      skipTransition: () => undefined,
    };
  };

  (
    document as Document & { startViewTransition?: unknown }
  ).startViewTransition =
    startViewTransition as unknown as Document["startViewTransition"];
}

/**
 * §7.2 audit scenario #9 — `viewTransitions + mid-transition router.stop()`.
 *
 * Concern: when `router.stop()` is called WHILE a view transition is in
 * progress, the View Transition API promise resolved via the consumer's
 * `startViewTransition` callback can still be pending. If the integration
 * does not release `unsubscribe`-style handlers cleanly, repeated
 * mid-transition stop() calls under stress would leak transition state
 * and/or pending startViewTransition promises.
 *
 * Test approach: stub `document.startViewTransition` so the transition
 * callback (which `createViewTransitions` schedules via `router.subscribeLeave`)
 * is captured but NEVER resolves naturally. Then `router.stop()` mid-flight
 * and ensure cleanup runs without unhandled rejections and releases the
 * transition's leave and success listeners.
 */
describe("V1 — viewTransitions + mid-transition router.stop() (§7.2 #9)", () => {
  it("V1.1: 100 mount + nav + stop cycles with stubbed VT — every unmount releases the transition's listeners, no unhandled rejects", async () => {
    // Capture unhandled rejections to assert cleanly at the end. If
    // `subscribeLeave` listeners leak across `router.stop()`, the resolve
    // chain emits a rejection that this handler catches.
    const unhandled: unknown[] = [];
    const onUnhandled = (event: Event & { reason?: unknown }): void => {
      unhandled.push(event.reason);
      event.preventDefault();
    };

    process.on("unhandledRejection", onUnhandled);

    let started = 0;

    installViewTransitionStub(() => {
      started++;
    });

    const mounted: number[][] = [];
    const released: number[][] = [];
    const cycle = async (): Promise<void> => {
      const router = createStressRouter(3);

      await router.start("/route0");

      const leaveListeners = countLiveSubscriptions(router, "subscribeLeave");
      const routerSubscriptions = countLiveSubscriptions(router);

      render(() => (
        <RouterProvider router={router} viewTransitions>
          <div />
        </RouterProvider>
      ));

      mounted.push([leaveListeners(), routerSubscriptions()]);

      // Start a navigation that will trigger a view-transition wrapper.
      // We do NOT await — the promise is intentionally racing with stop().
      const navPromise = router.navigate("route1");

      // Stop the router mid-flight. createViewTransitions's subscribeLeave
      // listener should unsubscribe; pending VT callback resolves at
      // microtask boundary.
      router.stop();

      // The navigation was interrupted by stop() — surfacing the error is
      // expected; what we lock is "rejection is caught, not orphaned".
      await navPromise.catch(() => {});

      // `cleanup()` disposes the tree and drops Testing Library's hold on
      // the container.
      cleanup();

      released.push([leaveListeners(), routerSubscriptions()]);
    };

    // Warm-up: the path's one-off costs land before the first reading.
    for (let i = 0; i < 20; i++) {
      await cycle();
    }

    // Settled readings: the counters refer to each cycle's router by WeakRef.
    const heapBefore = await takeSettledHeapSnapshot();
    const ITERATIONS = 100;

    for (let i = 0; i < ITERATIONS; i++) {
      await cycle();
    }

    const heapAfter = await takeSettledHeapSnapshot();

    process.off("unhandledRejection", onUnhandled);

    // No unhandled rejections leaked out of the stop()/cleanup cycle.
    expect(unhandled).toStrictEqual([]);

    const cycles = 20 + ITERATIONS;

    // Control arm: every cycle started its view transition before the stop.
    expect(started).toBe(cycles);

    // Mounted: the transition's leave listener; the provider's three — the
    // shared active-name selector it holds from mount, its route source and
    // its delivery listener — and the transition's success listener.

    expect(mounted).toStrictEqual(Array.from({ length: cycles }, () => [1, 4]));
    expect(released).toStrictEqual(
      Array.from({ length: cycles }, () => [0, 0]),
    );

    // Throughput guard, not a leak detector: a fresh router per cycle leaves
    // the heap nothing to accumulate on, and the counts above hold the
    // release. The ceiling is max(8–10× the healthy delta, 256 KB).
    expect(heapAfter - heapBefore).toBeLessThan(5 * MB);

    (
      document as Document & { startViewTransition?: unknown }
    ).startViewTransition =
      undefined as unknown as Document["startViewTransition"];
  }, 60_000);

  // audit-2026-05-17 §7 P1 #3 — rapid VT burst. A consumer that
  // navigates 100 times in quick succession through `viewTransitions`
  // must NOT accumulate `subscribeLeave` handlers per navigation; the
  // helper installs exactly ONE handler at provider mount and reuses it
  // for every nav. Locks that contract under stress.
  it("V1.2 — 100 rapid VTs on a single provider — one subscribeLeave handler throughout, released on unmount", async () => {
    let started = 0;

    installViewTransitionStub(() => {
      started++;
    });

    const router = createStressRouter(20);

    await router.start("/route0");

    const leaveListeners = countLiveSubscriptions(router, "subscribeLeave");

    render(() => (
      <RouterProvider router={router} viewTransitions>
        <div />
      </RouterProvider>
    ));

    // The provider installs exactly one leave handler at mount.
    expect(leaveListeners()).toBe(1);

    const heapBefore = takeHeapSnapshot();
    const counts: number[] = [];

    for (let i = 0; i < 100; i++) {
      // Pick a different route from the current one — SAME_STATES would
      // reject otherwise and the iteration would not trigger a VT.
      const current = router.getState()?.name ?? "";
      const candidate = `route${i % 19}`;
      const target = candidate === current ? `route${(i + 1) % 19}` : candidate;

      await router.navigate(target);
      counts.push(leaveListeners());
    }

    forceGC();

    const heapAfter = takeHeapSnapshot();

    // The handler is not re-installed per navigation. A regression that
    // re-armed it after every nav would grow this count.
    expect(counts).toStrictEqual(Array.from({ length: 100 }, () => 1));

    // VT fired exactly once per navigation, no extras from leaked
    // listeners.
    expect(started).toBe(100);

    // Throughput guard, not a leak detector: the ceiling is
    // max(8–10× the healthy delta, 256 KB).
    expect(heapAfter - heapBefore).toBeLessThan(512 * KB);

    cleanup();

    expect(leaveListeners()).toBe(0);

    router.stop();

    (
      document as Document & { startViewTransition?: unknown }
    ).startViewTransition =
      undefined as unknown as Document["startViewTransition"];
  }, 60_000);
});
