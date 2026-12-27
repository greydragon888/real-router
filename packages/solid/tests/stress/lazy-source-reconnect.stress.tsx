import { createRouteNodeSource } from "@real-router/sources";
import {
  cleanup as cleanupMounted,
  renderHook,
} from "@solidjs/testing-library";
import { describe, it, expect } from "vitest";

import { RouterProvider, useRouteNode } from "@real-router/solid";

import {
  countLiveSubscriptions,
  createStressRouter,
  forceGC,
  MB,
  takeHeapSnapshot,
} from "./helpers";

import type { JSX } from "@solidjs/web";

/**
 * §7.2 audit scenario G1 — `createSignalFromSource` re-sync race when a
 * cached lazy source reconnects.
 *
 * Concern: cached `createRouteNodeSource(router, name)` is lazy — it
 * disconnects from the router when its last listener unsubscribes, and
 * catches its snapshot up on a read made with no listener and on the
 * next subscribe (#765, #2909). The Solid bridge `createSignalFromSource`
 * reads at creation, and the first subscribe notifies it of a snapshot the
 * catch-up changes.
 *
 * Race surface: rapid mount → unmount → mount-one-tick-later
 * (Activity-like remount). This stress covers 100+ such cycles to ensure
 * the new accessor reports the current snapshot every time.
 */

describe("LSR1 — createSignalFromSource lazy reconnect race (§7.2 G1)", () => {
  it("LSR1.1: 150 mount→unmount→remount cycles on cached lazy source — accessor always fresh, every unmount releases the subscription", async () => {
    const router = createStressRouter(10);

    await router.start("/route0");
    await router.navigate("users.list");

    const nodeListeners = countLiveSubscriptions(
      createRouteNodeSource(router, "users"),
    );
    const ITERATIONS = 150;
    const heapBefore = takeHeapSnapshot();
    const observed: (string | undefined)[] = [];

    for (let i = 0; i < ITERATIONS; i++) {
      // First mount — subscribes to the cached source.
      const { result, cleanup } = renderHook(() => useRouteNode("users"), {
        wrapper: (p: { children: JSX.Element }) => (
          <RouterProvider router={router}>{p.children}</RouterProvider>
        ),
      });

      observed.push(result().route?.name);

      expect(nodeListeners()).toBe(1);

      cleanup();

      expect(nodeListeners()).toBe(0);

      // Mid-cycle navigation — source's snapshot changes while NO
      // listener is subscribed (cached source goes lazy).
      const target = i % 2 === 0 ? "users.view" : "users.list";

      await router.navigate(target, i % 2 === 0 ? { id: String(i) } : {});

      // Remount — the new bridge instance reads the disconnected cached
      // source, which answers from the router.
      const { result: result2, cleanup: cleanup2 } = renderHook(
        () => useRouteNode("users"),
        {
          wrapper: (p: { children: JSX.Element }) => (
            <RouterProvider router={router}>{p.children}</RouterProvider>
          ),
        },
      );

      // The fresh accessor MUST observe the latest snapshot — the route
      // we just navigated to.
      expect(result2().route?.name).toBe(target);

      observed.push(result2().route?.name);

      cleanup2();
      // The hook's own cleanup disposes it; Testing Library still holds the
      // mount until its `cleanup()` runs.
      cleanupMounted();

      expect(nodeListeners()).toBe(0);
    }

    forceGC();
    const heapAfter = takeHeapSnapshot();

    // All observed values are defined (no stale undefined leak).
    expect(observed.every((name) => name !== undefined)).toBe(true);

    // Throughput guard, not a leak detector: the listener count above holds
    // the release. The ceiling is max(8–10× the healthy delta, 256 KB).
    expect(heapAfter - heapBefore).toBeLessThan(15 * MB);

    router.stop();
  }, 60_000);

  it("LSR1.2: cache eviction on full disconnect → fresh source after re-subscribe", async () => {
    const router = createStressRouter(5);

    await router.start("/route0");

    // Mount, observe, unmount → cached source's listener count drops
    // to 0 → source disconnects.
    const sourceBefore = createRouteNodeSource(router, "users");

    expect(sourceBefore.getSnapshot()).toBeDefined();

    const { result, cleanup } = renderHook(() => useRouteNode("users"), {
      wrapper: (p: { children: JSX.Element }) => (
        <RouterProvider router={router}>{p.children}</RouterProvider>
      ),
    });

    await router.navigate("users.list");

    expect(result().route?.name).toBe("users.list");

    cleanup();

    // Navigate while no listeners — source goes lazy.
    await router.navigate("users.view", { id: "42" });

    // Re-mount → bridge subscribes → cached source reconciles in
    // `onFirstSubscribe` → bridge picks up the navigation that happened
    // while disconnected.
    const { result: result2, cleanup: cleanup2 } = renderHook(
      () => useRouteNode("users"),
      {
        wrapper: (p: { children: JSX.Element }) => (
          <RouterProvider router={router}>{p.children}</RouterProvider>
        ),
      },
    );

    expect(result2().route?.name).toBe("users.view");
    expect(result2().route?.params).toStrictEqual({ id: "42" });

    cleanup2();
    router.stop();
  });
});
