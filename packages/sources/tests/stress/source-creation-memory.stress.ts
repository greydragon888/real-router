import { describe, it, expect, beforeEach, afterEach } from "vitest";

import {
  createRouteSource,
  createRouteNodeSource,
  createActiveRouteSource,
  createTransitionSource,
  createErrorSource,
} from "@real-router/sources";

import {
  createStressRouter,
  takeHeapSnapshot,
  createManySources,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";
import type { RouterSource } from "@real-router/sources";

const ROUTES = ["users.list", "about", "admin.dashboard", "home"];
const ROUNDS = 4;
const PER_ROUND = 500;

// One round creates its sources, subscribes each, keeps them through
// `navigations` navigations and destroys them. The sources go out of scope when
// the round returns, so at the reading only a hold the router kept after
// destroy() can still reach one.
async function round(
  router: Router,
  create: () => RouterSource<unknown>,
  navigations: number,
): Promise<void> {
  const sources = createManySources(create, PER_ROUND);

  for (const source of sources) {
    source.subscribe(() => {});
  }

  for (let i = 0; i < navigations; i++) {
    await router.navigate(ROUTES[i % ROUTES.length]);
  }

  for (const source of sources) {
    source.destroy();
  }
}

describe("S2: Source creation storm + memory", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("S2.1: 4 rounds of 500 RouteSources subscribed, then destroyed — the router keeps none of them", async () => {
    // The first round pays one-time costs (JIT, lazy caches), so it runs
    // before the baseline.
    await round(router, () => createRouteSource(router), 0);

    const baseline = takeHeapSnapshot();

    for (let i = 0; i < ROUNDS; i++) {
      await round(router, () => createRouteSource(router), 0);
    }

    const after = takeHeapSnapshot();

    // Leak guard: a source the router still holds after destroy() stays
    // reachable, and the reading grows by every source of every round. The
    // threshold sits in [max(3× healthy, 256 KB); leak / 3] — the heap-guard
    // rule of the root CLAUDE.md.
    expect(after - baseline).toBeLessThan(MB / 2);
  });

  it("S2.3: 4 rounds of 500 ErrorSources kept through 12 navigations, then destroyed — the router keeps none of them", async () => {
    // The first round pays one-time costs (JIT, lazy caches), so it runs
    // before the baseline.
    await round(router, () => createErrorSource(router), 12);

    const baseline = takeHeapSnapshot();

    for (let i = 0; i < ROUNDS; i++) {
      await round(router, () => createErrorSource(router), 12);
    }

    const after = takeHeapSnapshot();

    // Leak guard: an eager source whose destroy() left its listeners on the
    // router stays reachable through them. Threshold rule as in S2.1.
    expect(after - baseline).toBeLessThan((3 * MB) / 8);
  });

  it("S2.4: 4 rounds of 500 TransitionSources kept through 12 navigations, then destroyed — the router keeps none of them", async () => {
    // The first round pays one-time costs (JIT, lazy caches), so it runs
    // before the baseline.
    await round(router, () => createTransitionSource(router), 12);

    const baseline = takeHeapSnapshot();

    for (let i = 0; i < ROUNDS; i++) {
      await round(router, () => createTransitionSource(router), 12);
    }

    const after = takeHeapSnapshot();

    // Leak guard: as in S2.3, through the five transition listeners.
    expect(after - baseline).toBeLessThan(MB / 2);
  });

  it("S2.5: 1000 cycles of create 10 sources → navigate → release show no monotonic heap growth", async () => {
    const snapshots: number[] = [];

    const cycleOnce = async (cycle: number): Promise<void> => {
      const routeSources = createManySources(
        () => createRouteSource(router),
        2,
      );

      routeSources.forEach((s) => s.subscribe(() => {}));

      const nodeSources = createManySources(
        () => createRouteNodeSource(router, "users"),
        3,
      );

      const nodeUnsubscribes = nodeSources.map((s) => s.subscribe(() => {}));

      const activeSources = createManySources(
        () => createActiveRouteSource(router, "home"),
        3,
      );

      const transitionSources = createManySources(
        () => createTransitionSource(router),
        2,
      );

      await router.navigate(ROUTES[cycle % ROUTES.length]);

      // The node source is cached and shared, so its listeners leave by
      // unsubscribing; destroy() is what releases a non-cached source.
      nodeUnsubscribes.forEach((unsubscribe) => {
        unsubscribe();
      });

      const allSources = [
        ...routeSources,
        ...nodeSources,
        ...activeSources,
        ...transitionSources,
      ];

      allSources.forEach((s) => {
        s.destroy();
      });
    };

    // The first cycles pay one-time costs (JIT, lazy caches), so they run
    // before the first reading.
    for (let cycle = 0; cycle < 1000; cycle++) {
      await cycleOnce(cycle);
    }

    for (let cycle = 0; cycle < 1000; cycle++) {
      await cycleOnce(cycle);

      if ((cycle + 1) % 250 === 0) {
        snapshots.push(takeHeapSnapshot());
      }
    }

    expect(snapshots).toHaveLength(4);

    const maxHeap = Math.max(...snapshots);
    const minHeap = Math.min(...snapshots);

    // Leak guard: each cycle's sources go out of scope with it, so whatever a
    // release leaves on the router adds up from one reading to the next.
    // Threshold rule as in S2.1.
    expect(maxHeap - minHeap).toBeLessThan(MB / 4);
  });
});
