import { flushSync, tick } from "svelte";
import { describe, beforeEach, afterEach, it, expect } from "vitest";

import { createReactiveSource } from "../../src/createReactiveSource.svelte";
import ManyConsumers from "./components/ManyConsumers.svelte";
import {
  createStressRouter,
  forceGC,
  getHeapUsedBytes,
  MB,
  renderWithRouter,
  roundRobinRoutes,
} from "./helpers";

import type { Router as RouterType } from "@real-router/core";
import type { RouterSource } from "@real-router/sources";

async function safeNavigate(router: RouterType, name: string): Promise<void> {
  await router.navigate(name).catch(() => {});
  await tick();
}

describe("Stress: long-run leak detection", () => {
  let router: RouterType;

  beforeEach(async () => {
    router = createStressRouter(5);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("12.1 5000 navigations across 5 routes with 20 mounted consumers — heap stabilizes after warmup", async () => {
    const { unmount } = renderWithRouter(router, ManyConsumers, { count: 20 });

    flushSync();

    const routeNames = roundRobinRoutes(
      ["route0", "route1", "route2", "route3", "route4"],
      5000,
    );

    // Warmup batch — JIT settles, internal caches fill.
    for (const name of routeNames.slice(0, 500)) {
      await safeNavigate(router, name);
    }

    flushSync();

    forceGC();
    const afterWarmup = getHeapUsedBytes();

    // Main batch — heap delta after warmup is what we care about.
    for (const name of routeNames.slice(500)) {
      await safeNavigate(router, name);
    }

    flushSync();

    forceGC();
    const afterMain = getHeapUsedBytes();

    // Genuine-linear guard: the router and its consumers live through the
    // run, so a subscription left behind on each read accumulates on the live
    // sources. The threshold lies inside [max(3× the healthy maximum,
    // 256 KB); that leak / 3], both measured over the whole stress suite (root
    // CLAUDE.md).
    expect(afterMain - afterWarmup).toBeLessThan(0.375 * MB);

    unmount();
  });

  // Twice the run of 12.1, read at two checkpoints: the whole run and its
  // second half each hold their own bound, so growth that only starts late in
  // a long session is caught too.
  it("12.1-extended 10000 navigations with 5K/10K checkpoints — neither the run nor its second half grows the heap", async () => {
    const { unmount } = renderWithRouter(router, ManyConsumers, { count: 20 });

    flushSync();

    const routeNames = roundRobinRoutes(
      ["route0", "route1", "route2", "route3", "route4"],
      10_000,
    );

    // Warmup batch — JIT settles, caches fill, GC reaches steady state.
    for (const name of routeNames.slice(0, 500)) {
      await safeNavigate(router, name);
    }

    flushSync();
    forceGC();
    const afterWarmup = getHeapUsedBytes();

    // First measured slice: 4500 navs (warmup → 5K).
    for (const name of routeNames.slice(500, 5000)) {
      await safeNavigate(router, name);
    }

    flushSync();
    forceGC();
    const afterFive = getHeapUsedBytes();

    // Second measured slice: 5000 navs (5K → 10K). Same workload size as the
    // first slice so the deltas are directly comparable through console
    // logs (vitest stress reporter captures them on failure).
    for (const name of routeNames.slice(5000)) {
      await safeNavigate(router, name);
    }

    flushSync();
    forceGC();
    const afterTen = getHeapUsedBytes();

    // Genuine-linear guards, as in 12.1: a subscription left behind on each
    // read accumulates on the live sources. Each threshold lies inside
    // [max(3× the healthy maximum, 256 KB); that leak / 3] for its own
    // reading, both measured over the whole stress suite (root CLAUDE.md).
    expect(afterTen - afterWarmup).toBeLessThan(0.625 * MB);
    expect(afterTen - afterFive).toBeLessThan(0.375 * MB);

    unmount();
  });

  // createReactiveSource subscribes only from a reactive context: a read
  // outside one answers from the source and registers nothing, however many
  // reads there are.
  it("12.2 10000 reads of createReactiveSource outside a reactive context — no subscription", () => {
    let subscribes = 0;

    const baseSource: RouterSource<number> = {
      subscribe: () => {
        subscribes++;

        return () => {};
      },
      getSnapshot: () => 0,
      destroy: () => {},
    };

    for (let i = 0; i < 10_000; i++) {
      const reactive = createReactiveSource(baseSource);

      expect(reactive.current).toBe(0);
    }

    expect(subscribes).toBe(0);
  });
});
