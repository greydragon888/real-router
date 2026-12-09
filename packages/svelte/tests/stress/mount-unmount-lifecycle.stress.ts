import { cleanup } from "@testing-library/svelte";
import { tick } from "svelte";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import ManyConsumers from "./components/ManyConsumers.svelte";
import StressConsumer from "./components/StressConsumer.svelte";
import {
  createStressRouter,
  expectedRenders,
  renderWithRouter,
  takeHeapSnapshot,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";

const CONSUMERS = 30;

describe("mount/unmount subscription lifecycle (Svelte)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(50);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("3.1: mount/unmount useRouteNode × 100 cycles — bounded heap", async () => {
    const cycle = async (): Promise<void> => {
      const { unmount } = renderWithRouter(router, StressConsumer, {
        nodeName: "route0",
      });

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
    for (let i = 0; i < 20; i++) {
      await cycle();
    }

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 100; i++) {
      await cycle();
    }

    const heapAfter = takeHeapSnapshot();

    // Throughput guard: what a forgotten release leaves on the router per
    // cycle is a single listener, too small for the reading to resolve at this
    // count. The release is held by the subscription count in
    // tests/functional/createReactiveSource.test.ts. The bound is max(8–10× the
    // healthy maximum, 256 KB) over the whole stress suite (root CLAUDE.md).
    expect(heapAfter - heapBefore).toBeLessThan(2 * MB);
  });

  it("3.3: 30 components mount → 10 navs → unmount → remount → 10 navs", async () => {
    const renders: number[] = Array.from({ length: CONSUMERS }, () => 0);
    const onRenders = renders.map((_, i) => () => {
      renders[i]++;
    });

    const { unmount } = renderWithRouter(router, ManyConsumers, {
      count: CONSUMERS,
      onRenders,
    });

    await tick();

    const firstTargets = Array.from({ length: 10 }, (_, i) => `route${i + 1}`);

    for (const target of firstTargets) {
      await router.navigate(target);
      await tick();
    }

    expect(renders).toStrictEqual(
      expectedRenders(CONSUMERS, "route0", firstTargets),
    );

    unmount();
    renders.fill(0);

    const { unmount: unmount2 } = renderWithRouter(router, ManyConsumers, {
      count: CONSUMERS,
      onRenders,
    });

    await tick();

    const secondTargets = Array.from({ length: 10 }, (_, i) => `route${i}`);

    for (const target of secondTargets) {
      await router.navigate(target);
      await tick();
    }

    expect(renders).toStrictEqual(
      expectedRenders(CONSUMERS, "route10", secondTargets),
    );

    unmount2();
  });
});
