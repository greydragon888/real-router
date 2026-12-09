import { createRouter } from "@real-router/core";
import { render, cleanup } from "@testing-library/svelte";
import { tick } from "svelte";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import MemoryTestErrorApp from "./components/MemoryTestErrorApp.svelte";
import MemoryTestNodes from "./components/MemoryTestNodes.svelte";
import MemoryTestTransition from "./components/MemoryTestTransition.svelte";
import {
  createStressRouter,
  forceGC,
  getHeapUsedBytes,
  renderWithRouter,
} from "./helpers";

import type { Router, Route } from "@real-router/core";

const originalWrite = process.stdout.write.bind(process.stdout);

function logBaseline(
  pattern: string,
  iterations: number,
  deltaBytes: number,
  notes = "",
): void {
  const deltaKb = (deltaBytes / 1024).toFixed(1);
  const perIter = iterations > 0 ? (deltaBytes / iterations).toFixed(0) : "n/a";
  const line = `[memory-baseline] svelte/${pattern} iters=${iterations} delta=${deltaKb}KB per-iter=${perIter}B ${notes}\n`;

  originalWrite(line);
}

function stabilizeHeap(): number {
  forceGC();
  forceGC();

  return getHeapUsedBytes();
}

describe("memory-mount-unmount baseline", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(10);
    await router.start("/route0");
  });

  afterEach(() => {
    cleanup();
    router.stop();
  });

  it("Pattern A: useRouterTransition × 1000 mount/unmount", async () => {
    const cycle = async (): Promise<void> => {
      const h = renderWithRouter(router, MemoryTestTransition, {});

      h.unmount();
      // The testing library holds every container until cleanup(), and the
      // reading would hold them too.
      cleanup();
      // Svelte schedules a microtask per unmount, and each one holds that
      // cycle's update batch until the queue drains.
      await Promise.resolve();
    };

    // The first cycles pay the path's one-off costs, which no later cycle
    // repeats.
    for (let i = 0; i < 50; i++) {
      await cycle();
    }

    const before = stabilizeHeap();

    const iterations = 1000;

    for (let i = 0; i < iterations; i++) {
      await cycle();
    }

    const after = stabilizeHeap();
    const delta = after - before;

    logBaseline("transition-1000", iterations, delta);

    // A throughput ceiling on the mount/unmount cycle, max(8–10× the healthy
    // maximum, 256 KB) over the whole stress suite (root CLAUDE.md).
    expect(delta).toBeLessThan(5200 * iterations);
  });

  it("Pattern B: useRouteNode × 100 + 50 navigations", async () => {
    const mountTree = (): ReturnType<typeof renderWithRouter> =>
      renderWithRouter(router, MemoryTestNodes, { count: 100 });

    const routes = ["users.list", "route1", "users.view", "route2"];

    {
      const w = mountTree();

      w.unmount();
    }

    const before = stabilizeHeap();

    const trees: ReturnType<typeof renderWithRouter>[] = [];

    for (let i = 0; i < 10; i++) {
      trees.push(mountTree());
    }

    for (let i = 0; i < 50; i++) {
      await router.navigate(routes[i % routes.length], { id: String(i) });
      await tick();
    }

    for (const t of trees) {
      t.unmount();
    }

    const after = stabilizeHeap();
    const delta = after - before;

    logBaseline(
      "routenode-100x10-nav-50",
      10 * 100,
      delta,
      "(10 trees × 100 consumers)",
    );

    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md). It cannot see a source built per
    // consumer: that source unsubscribes at unmount and is collected before
    // the reading. The router subscription count in
    // tests/functional/useRouteNode.test.ts holds the sharing.
    expect(delta).toBeLessThan(4800 * 10 * 100);
  });

  it("Pattern C: 500 RouterErrorBoundary with fresh routers", async () => {
    const makeRoutes = (): Route[] => [
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
    ];

    const iterations = 500;

    const before = stabilizeHeap();

    for (let i = 0; i < iterations; i++) {
      const r = createRouter(makeRoutes(), { defaultRoute: "home" });

      await r.start("/");

      render(MemoryTestErrorApp, { props: { router: r } });
      // cleanup(), not unmount(): the testing library holds every container it
      // rendered until cleanup, and the reading would hold them too.
      cleanup();
    }

    const after = stabilizeHeap();
    const delta = after - before;

    logBaseline("errorboundary-500-fresh-routers", iterations, delta);

    // Catches a router kept after its tree unmounts and it stops, as a cache
    // that holds its router key strongly does. The line sits between max(3×
    // the healthy maximum, 256 KB) and a third of the delta with every router
    // kept, both over the whole stress suite (root CLAUDE.md).
    expect(delta).toBeLessThan(8500 * iterations);
  });
});
