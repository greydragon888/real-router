import { describe, it, expect, beforeEach, afterEach } from "vitest";

import {
  createRouteSource,
  createRouteNodeSource,
  createActiveRouteSource,
  createTransitionSource,
} from "@real-router/sources";

import {
  countLiveSubscriptions,
  createStressRouter,
  takeHeapSnapshot,
  forceGC,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";

describe("S8: long-run leak detection (10k cycle navigations)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("S8.1: 10000 navigations through cached node source leave no per-navigation heap", async () => {
    const source = createRouteNodeSource(router, "users");
    const unsub = source.subscribe(() => {});
    const routes = ["users.list", "users.view", "about", "home"];
    const navigate = async (i: number): Promise<void> => {
      const route = routes[i % routes.length];

      await (route === "users.view"
        ? router.navigate(route, { id: String(i) }).catch(() => {})
        : router.navigate(route).catch(() => {}));
    };

    // The first navigations pay one-time costs (JIT, lazy caches), so they run
    // before the baseline.
    for (let i = 0; i < 1000; i++) {
      await navigate(i);
    }

    forceGC();
    forceGC();
    const baseline = takeHeapSnapshot();

    for (let i = 1000; i < 11_000; i++) {
      await navigate(i);
    }

    forceGC();
    forceGC();
    const after = takeHeapSnapshot();

    // Leak guard: the node source is cached and lives as long as the router,
    // so whatever it kept per navigation stays reachable. The threshold sits in
    // [max(3× healthy, 256 KB); leak / 3] — the heap-guard rule of the root
    // CLAUDE.md.
    expect(after - baseline).toBeLessThan((3 * MB) / 4);

    unsub();
  });

  it("S8.2: 10000 mount/unmount cycles on RouteSource, released by unsubscribe or by destroy() in turn — no leaked router subscriptions", async () => {
    forceGC();
    forceGC();
    const baseline = takeHeapSnapshot();

    for (let i = 0; i < 10_000; i++) {
      const source = createRouteSource(router);
      const unsub = source.subscribe(() => {});

      if (i % 100 === 0) {
        await router.navigate(i % 200 === 0 ? "users.list" : "about");
      }

      // Either release disconnects the source by itself, so each one carries
      // half of the cycles: the last unsubscribe on even cycles, destroy() with
      // the listener still attached on odd ones.
      if (i % 2 === 0) {
        unsub();
      } else {
        source.destroy();
      }
    }

    forceGC();
    forceGC();
    const after = takeHeapSnapshot();

    // Leak guard: each cycle's source goes out of scope with it, so one whose
    // release left its router subscription in place stays reachable from the
    // router. The threshold sits in [max(3× healthy, 256 KB); leak / 3].
    expect(after - baseline).toBeLessThan(MB);
  });
});

describe("S9: rapid router.start/stop cycles with live sources", () => {
  it("S9.1: sources live through 50 stop/start cycles — the transition source shows every start", async () => {
    const router = createStressRouter();

    await router.start("/");

    const nodeSource = createRouteNodeSource(router, "users");
    const activeSource = createActiveRouteSource(router, "users.list");
    const transitionSource = createTransitionSource(router);

    let transitions = 0;

    nodeSource.subscribe(() => {});
    activeSource.subscribe(() => {});
    transitionSource.subscribe(() => {
      transitions++;
    });

    for (let i = 0; i < 50; i++) {
      router.stop();
      await router.start(i % 2 === 0 ? "/users/list" : "/about");
    }

    // Each start shows its start, its leave approval and its end. The node and
    // active sources are not checked against the final state: across stop() +
    // start() they keep what they showed before the stop (#3167).
    expect(transitions).toBe(150);
    expect(transitionSource.getSnapshot()).toStrictEqual({
      isTransitioning: false,
      isLeaveApproved: false,
      toRoute: null,
      fromRoute: null,
    });

    transitionSource.destroy();
    router.stop();
  });
});

describe("S10: concurrent destroy + subscribe in the same micro-task", () => {
  it("S10.1: 1000 race attempts where destroy and subscribe both run synchronously", () => {
    const router = createStressRouter();
    const live = countLiveSubscriptions(router);
    let surfaced = false;

    // Control: a listener connects a live source through one subscription.
    const control = createRouteSource(router);
    const unsubscribeControl = control.subscribe(() => {});

    expect(live()).toBe(1);

    unsubscribeControl();

    for (let i = 0; i < 1000; i++) {
      const source = createRouteSource(router);

      // Same-task race — `destroy()` then `subscribe()` should be a no-op
      // unsubscribe. Verifies the BaseSource.subscribe destroy-check path.
      source.destroy();

      const listener = (): void => {
        surfaced = true;
      };
      const unsub = source.subscribe(listener);

      // Returned unsubscribe should be safe to call.
      unsub();
    }

    expect(live()).toBe(0);
    expect(surfaced).toBe(false);

    router.stop();
  });
});
