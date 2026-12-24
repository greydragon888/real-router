import { cleanup } from "@testing-library/svelte";
import { tick } from "svelte";
import { describe, it, expect, afterEach } from "vitest";

import ManyConsumers from "./components/ManyConsumers.svelte";
import RouterCachesProbe from "./components/RouterCachesProbe.svelte";
import SameNodeConsumers from "./components/SameNodeConsumers.svelte";
import StressConsumer from "./components/StressConsumer.svelte";
import {
  createStressRouter,
  expectedRenders,
  renderWithRouter,
  forceGC,
  MB,
  takeHeapSnapshot,
} from "./helpers";

describe("SV6 — shouldUpdateCache growth (Svelte)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("6.1: 200 unique useRouteNode(name) — each re-runs only for the navigations that enter or leave it", async () => {
    const router = createStressRouter(200);

    await router.start("/route0");

    const renderCounts: number[] = Array.from({ length: 200 }, () => 0);
    const onRenders = renderCounts.map((_, i) => () => {
      renderCounts[i]++;
    });

    const { unmount } = renderWithRouter(router, ManyConsumers, {
      count: 200,
      prefix: "route",
      onRenders,
    });

    await tick();

    await router.navigate("route1");
    await tick();

    await router.navigate("route100");
    await tick();

    expect(router.getState()?.name).toBe("route100");
    expect(renderCounts).toStrictEqual(
      expectedRenders(200, "route0", ["route1", "route100"]),
    );

    unmount();
    router.stop();
  });

  it("6.2: same nodeName × 100 components — all show one consistent state", async () => {
    const router = createStressRouter(10);

    await router.start("/route0");

    const { container, unmount } = renderWithRouter(router, SameNodeConsumers, {
      count: 100,
      nodeName: "users",
    });

    await tick();

    await router.navigate("users.list");
    await tick();

    const divsAfterUsers = container.querySelectorAll("div");

    expect(divsAfterUsers).toHaveLength(100);

    for (const div of divsAfterUsers) {
      expect(div.textContent).toBe("users.list");
    }

    await router.navigate("route1");
    await tick();

    // The node is inactive on route1. That the 100 consumers share one router
    // subscription is held by tests/functional/useRouteNode.test.ts.
    for (const div of container.querySelectorAll("div")) {
      expect(div.textContent).toBe("none");
    }

    unmount();
    router.stop();
  });

  it("6.3: router stop + GC → new router works independently", async () => {
    const router = createStressRouter(50);

    await router.start("/route0");

    const { unmount } = renderWithRouter(router, ManyConsumers, {
      count: 50,
      prefix: "route",
    });

    await tick();

    unmount();
    router.stop();
    forceGC();

    const router2 = createStressRouter(50);

    await router2.start("/route0");

    let effectCount = 0;

    const { unmount: unmount2 } = renderWithRouter(router2, StressConsumer, {
      nodeName: "route0",
      onRender: () => {
        effectCount++;
      },
    });

    await tick();

    expect(effectCount).toBe(1);

    await router2.navigate("route1");
    await tick();

    // Leaving route0 is the one change the route0 node sees.
    expect(effectCount).toBe(2);

    unmount2();
    router2.stop();
  });

  it("6.4: 2 routers × 50 nodeNames — isolated caches, no cross-talk", async () => {
    const router1 = createStressRouter(50);
    const router2 = createStressRouter(50);

    await router1.start("/route0");
    await router2.start("/route0");

    let r1Renders = 0;
    let r2Renders = 0;

    const incrementR1 = () => {
      r1Renders++;
    };
    const incrementR2 = () => {
      r2Renders++;
    };
    const onRenders1 = Array.from({ length: 50 }, () => incrementR1);
    const onRenders2 = Array.from({ length: 50 }, () => incrementR2);

    const comp1 = renderWithRouter(router1, ManyConsumers, {
      count: 50,
      prefix: "route",
      onRenders: onRenders1,
    });
    const comp2 = renderWithRouter(router2, ManyConsumers, {
      count: 50,
      prefix: "route",
      onRenders: onRenders2,
    });

    await tick();

    const r1After = r1Renders;
    const r2After = r2Renders;

    await router1.navigate("route1");
    await tick();

    // route0 left and route1 entered: two consumers of router1 re-run.
    expect(r1Renders - r1After).toBe(2);
    expect(r2Renders - r2After).toBe(0);

    const r1Before2 = r1Renders;
    const r2Before2 = r2Renders;

    await router2.navigate("route1");
    await tick();

    expect(r2Renders - r2Before2).toBe(2);
    expect(r1Renders - r1Before2).toBe(0);

    comp1.unmount();
    comp2.unmount();
    router1.stop();
    router2.stop();
  });

  // @real-router/sources keys its node sources, active-name selector and
  // transition source on `WeakMap<Router, …>`, and the link action keeps the
  // router of a link in a `WeakMap` under its element: once a router is unmounted,
  // stopped and dropped, nothing of it may stay. RouterCachesProbe touches each of
  // them.
  it("6.5: 200 router instances mounted+unmounted in sequence — none of them stays reachable", async () => {
    const cycle = async (): Promise<void> => {
      const router = createStressRouter(5);

      await router.start("/route0");

      const { unmount } = renderWithRouter(router, RouterCachesProbe);

      await tick();

      // One real navigation, so every source has followed a transition.
      await router.navigate("route1");
      await tick();

      unmount();
      // The testing library holds every container until cleanup(), and the
      // reading would hold them too.
      cleanup();
      router.stop();
    };

    // The first cycles pay the path's one-off costs, which no later cycle
    // repeats.
    for (let i = 0; i < 30; i++) {
      await cycle();
    }

    forceGC();
    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 200; i++) {
      await cycle();
    }

    forceGC();
    const heapAfter = takeHeapSnapshot();

    // Genuine-linear guard: every cycle drops its router, so a per-router
    // cache keyed strongly — or a record of the link action that keeps its
    // elements — keeps one router per cycle reachable. The threshold lies
    // inside [max(3× the healthy maximum, 256 KB); that leak / 3], both
    // measured over the whole stress suite (root CLAUDE.md).
    expect(heapAfter - heapBefore).toBeLessThan(1.75 * MB);
  });
});
