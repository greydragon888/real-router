// viewTransitions under volume. A mid-transition `router.stop()` leaves a
// pending `document.startViewTransition` callback in real browsers; here the
// stub keeps every transition pending until the test resolves it. What must
// hold: one view transition per navigation while the provider is mounted, a
// pending one skipped when the provider unmounts, and none from a provider
// that is gone.

import { cleanup, render } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import RouterProviderViewTransitionsTest from "../helpers/RouterProviderViewTransitionsTest.svelte";
import { MB, createStressRouter, forceGC, getHeapUsedBytes } from "./helpers";

import type { Router } from "@real-router/core";

interface PendingTransition {
  resolve: () => void;
  skips: () => number;
}

// Installs `document.startViewTransition` and records every transition it
// starts. Plain functions, not vi.fn(): a mock keeps every call's arguments,
// and the readings would hold them.
function stubStartViewTransition(): PendingTransition[] {
  const pending: PendingTransition[] = [];
  const start = (cb: () => void | Promise<void>): object => {
    let resolveFinish!: () => void;
    const finished = new Promise<void>((resolve) => {
      resolveFinish = resolve;
    });
    let skips = 0;

    pending.push({ resolve: resolveFinish, skips: () => skips });
    // Call the inner callback immediately (DOM update phase); `finished` stays
    // pending, as while the browser animates.
    void cb();

    return {
      finished,
      ready: Promise.resolve(),
      updateCallbackDone: Promise.resolve(),
      skipTransition: () => {
        skips++;
      },
    };
  };

  (
    document as Document & { startViewTransition?: unknown }
  ).startViewTransition = start as unknown as Document["startViewTransition"];

  return pending;
}

describe("Stress: viewTransitions + mid-transition router.stop()", () => {
  let router: Router;
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });
    router = createStressRouter(2);
    await router.start("/route0");
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    try {
      router.stop();
    } catch {
      // Already stopped in test — ignore.
    }
    Reflect.deleteProperty(document, "startViewTransition");
    vi.unstubAllGlobals();
    consoleError.mockRestore();
  });

  it("100 cycles of (navigate → stop mid-transition) — bounded heap, one view transition per navigation", async () => {
    const cycle = async (): Promise<void> => {
      const pending = stubStartViewTransition();
      const { unmount } = render(RouterProviderViewTransitionsTest, {
        props: { router, viewTransitions: true },
      });

      flushSync();

      await router.navigate("route1").catch(() => undefined);
      flushSync();

      expect(pending).toHaveLength(1);

      // Stop the router mid-transition, then let the transition finish, as the
      // browser would after its animation.
      router.stop();
      pending.forEach((p) => {
        p.resolve();
      });

      unmount();
      // The testing library holds every container until cleanup(), and the
      // reading would hold them too.
      cleanup();

      router = createStressRouter(2);
      await router.start("/route0");

      Reflect.deleteProperty(document, "startViewTransition");
      // The utility finishes each transition from a zero-delay timer, which
      // holds that cycle's router until a task runs.
      await new Promise((resolve) => setTimeout(resolve, 0));
    };

    // The first cycles pay the path's one-off costs, which no later cycle
    // repeats.
    for (let i = 0; i < 10; i++) {
      await cycle();
    }

    forceGC();
    const baseline = getHeapUsedBytes();

    for (let i = 0; i < 100; i++) {
      await cycle();
    }

    forceGC();
    const finalHeap = getHeapUsedBytes();

    // Throughput guard (GC-masked): every cycle drops its router, and with it
    // whatever a provider left subscribed to that router. The release is held
    // by the last test of this file and by
    // tests/functional/RouterProvider.viewTransitions.test.ts. The bound is
    // max(8–10× the healthy maximum, 256 KB) over the whole stress suite (root
    // CLAUDE.md).
    expect(finalHeap - baseline).toBeLessThan(7 * MB);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("teardown of RouterProvider while VT is pending — skips it, and no later navigation starts one", async () => {
    const pending = stubStartViewTransition();

    const { unmount } = render(RouterProviderViewTransitionsTest, {
      props: { router, viewTransitions: true },
    });

    flushSync();

    await router.navigate("route1").catch(() => undefined);
    flushSync();

    expect(pending).toHaveLength(1);

    // Unmount the provider BEFORE the pending transition resolves: its
    // teardown skips the transition it left open.
    unmount();

    expect(pending[0].skips()).toBe(1);

    pending[0].resolve();

    await new Promise((resolve) => setTimeout(resolve, 16));

    await router.navigate("route0").catch(() => undefined);

    expect(router.getState()?.name).toBe("route0");
    expect(pending).toHaveLength(1);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("rapid mount/unmount with VT enabled — 100 cycles, bounded heap, nothing left subscribed", async () => {
    const pending = stubStartViewTransition();
    const cycle = async (): Promise<void> => {
      const { unmount } = render(RouterProviderViewTransitionsTest, {
        props: { router, viewTransitions: true },
      });

      flushSync();
      unmount();
      // The testing library holds every container until cleanup(), and the
      // reading would hold them too.
      cleanup();
      // Svelte schedules a microtask per unmount, and each one holds that
      // cycle's update batch until the queue drains.
      await Promise.resolve();
    };

    // The first cycles pay the path's one-off costs, which no later cycle
    // repeats.
    for (let i = 0; i < 10; i++) {
      await cycle();
    }

    forceGC();
    const baseline = getHeapUsedBytes();

    for (let i = 0; i < 100; i++) {
      await cycle();
    }

    forceGC();
    const finalHeap = getHeapUsedBytes();

    // Throughput guard: the router lives across the loop, but a provider that
    // keeps its view-transition subscriptions leaves closures too small for the
    // reading to resolve at this count. The counts below hold the release. The
    // bound is max(8–10× the healthy maximum, 256 KB) over the whole stress
    // suite (root CLAUDE.md).
    expect(finalHeap - baseline).toBeLessThan(0.5 * MB);

    // No provider is mounted, so a navigation starts no view transition: one
    // left subscribed by any of the 110 unmounted providers would start one.
    await router.navigate("route1").catch(() => undefined);

    expect(router.getState()?.name).toBe("route1");
    expect(pending).toHaveLength(0);

    // The control: a mounted provider starts exactly one.
    const { unmount } = render(RouterProviderViewTransitionsTest, {
      props: { router, viewTransitions: true },
    });

    flushSync();
    await router.navigate("route0").catch(() => undefined);

    expect(pending).toHaveLength(1);

    unmount();
  });
});
