import { describe, it, expect, beforeEach, afterEach } from "vitest";

import {
  createRouteSource,
  createActiveRouteSource,
  createErrorSource,
  createTransitionSource,
  getTransitionSource,
} from "@real-router/sources";

import {
  countAlive,
  countLiveSubscriptions,
  createStressRouter,
  takeHeapSnapshot,
  forceGC,
  createManySources,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";

const ROUTES = ["users.list", "about", "admin.dashboard", "home"];

const IDLE = {
  isTransitioning: false,
  isLeaveApproved: false,
  toRoute: null,
  fromRoute: null,
};

// S3. Shared cached sources do not leak. createActiveRouteSource is lazy
// (#766) — it connects on first listener and disconnects on last — while
// createTransitionSource / createErrorSource are eager (S3.6–S3.8).
describe("S3. Shared cached sources do not leak", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("S3.1: createActiveRouteSource × 200 with same args returns one shared instance", () => {
    const sources = createManySources(
      () => createActiveRouteSource(router, "home"),
      200,
    );

    expect(sources.every((s) => s === sources[0])).toBe(true);
  });

  it("S3.2: createActiveRouteSource destroy() is a no-op — a listener subscribed after 200 destroy() calls receives every flip", async () => {
    const sources = createManySources(
      () => createActiveRouteSource(router, "home"),
      200,
    );

    for (const s of sources) {
      s.destroy();
    }

    let calls = 0;
    const unsubscribe = sources[0].subscribe(() => {
      calls++;
    });

    for (let i = 0; i < 100; i++) {
      await router.navigate(ROUTES[i % ROUTES.length]);
    }

    // Each four-step cycle leaves "home" on its first step and enters it on
    // its last: two flips a cycle.
    expect(calls).toBe(50);
    expect(sources[0].getSnapshot()).toBe(true);

    unsubscribe();
  });

  it("S3.3: getTransitionSource × 200 returns one shared instance", () => {
    const sources = createManySources(() => getTransitionSource(router), 200);

    expect(sources.every((s) => s === sources[0])).toBe(true);
  });

  it("S3.4: getTransitionSource destroy() is a no-op — a listener subscribed after 100 destroy() calls sees every transition", async () => {
    const sources = createManySources(() => getTransitionSource(router), 100);

    for (const s of sources) {
      s.destroy();
    }

    let calls = 0;
    const unsubscribe = sources[0].subscribe(() => {
      calls++;
    });

    for (let i = 0; i < 100; i++) {
      await router.navigate(ROUTES[i % ROUTES.length]);
    }

    // Each navigation shows its start, its leave approval and its end.
    expect(calls).toBe(300);
    expect(sources[0].getSnapshot()).toStrictEqual(IDLE);

    unsubscribe();
  });

  it("S3.5: lazy RouteSources disconnect on their last unsubscribe; ActiveRouteSources with the same args share one instance", () => {
    const live = countLiveSubscriptions(router);
    const routeSources = createManySources(() => createRouteSource(router), 50);
    const unsubs = routeSources.map((s) => s.subscribe(() => {}));

    // Control: each connected RouteSource holds one router subscription.
    expect(live()).toBe(50);

    for (const u of unsubs) {
      u();
    }

    expect(live()).toBe(0);

    const activeSources = createManySources(
      () => createActiveRouteSource(router, "home"),
      50,
    );

    expect(new Set(activeSources).size).toBe(1);
  });

  // `createTransitionSource` / `createErrorSource` register their router-event
  // listeners at construction. When the consumer never calls
  // `source.subscribe`, the router keeps those listeners until the source's
  // `destroy()` runs. The cached `get*` wrappers add a no-op destroy, so their
  // listeners stay for the router's lifetime — which is intentional (the
  // WeakMap entry releases on router GC).

  it("S3.6: non-cached eager sources with 0 listeners — destroy() lets the router drop them", async () => {
    // The sources are created inside these calls, so this test's own frame
    // keeps none of them once a call returns.
    const createHeld = (): WeakRef<object>[] => [
      new WeakRef(createTransitionSource(router)),
      new WeakRef(createErrorSource(router)),
    ];
    const createReleased = (): WeakRef<object>[] => {
      const transition = createTransitionSource(router);
      const error = createErrorSource(router);

      transition.destroy();
      error.destroy();

      return [new WeakRef(transition), new WeakRef(error)];
    };
    const held: WeakRef<object>[] = [];
    const released: WeakRef<object>[] = [];

    for (let i = 0; i < 10; i++) {
      held.push(...createHeld());
      released.push(...createReleased());
    }

    // Control: the router's listeners alone keep a live eager source.
    await expect(countAlive(held)).resolves.toBe(20);
    await expect(countAlive(released)).resolves.toBe(0);
  });

  it("S3.7: non-cached eager source with 0 listeners — post-destroy navigations do not move the snapshot", async () => {
    const source = createTransitionSource(router);

    // Eagerly settled (router state is at "home" post-start; no transition).
    const snapshotBeforeDestroy = source.getSnapshot();

    expect(snapshotBeforeDestroy.isTransitioning).toBe(false);

    source.destroy();

    for (let i = 0; i < 5; i++) {
      await router.navigate(i % 2 === 0 ? "users.list" : "about");
    }

    expect(source.getSnapshot()).toBe(snapshotBeforeDestroy);
  });

  it("S3.8: cached getTransitionSource with 0 listeners — 5 000 router events leave no per-event heap", async () => {
    const shared = getTransitionSource(router);

    // Never call shared.subscribe — exercise the "eager but unsubscribed-from"
    // path. The router still emits events; the source still updates its
    // private snapshot; no listeners fire. The first navigations pay one-time
    // costs (JIT, lazy caches), so they run before the baseline.
    for (let i = 0; i < 1000; i++) {
      await router.navigate(ROUTES[i % ROUTES.length]);
    }

    forceGC();
    const heapBaseline = takeHeapSnapshot();

    for (let i = 0; i < 5000; i++) {
      await router.navigate(ROUTES[i % ROUTES.length]);
    }

    // Snapshot is observable post-loop — the source IS alive (cached, shared)
    // and its eager subscription forwarded every event through updateSnapshot.
    expect(shared.getSnapshot()).toStrictEqual(IDLE);

    const heapAfter = takeHeapSnapshot();

    // Leak guard: the shared source lives as long as the router, so a snapshot
    // it kept per event stays reachable. The threshold sits in
    // [max(3× healthy, 256 KB); leak / 3] — the heap-guard rule of the root
    // CLAUDE.md.
    expect(heapAfter - heapBaseline).toBeLessThan((3 * MB) / 4);
  });
});
