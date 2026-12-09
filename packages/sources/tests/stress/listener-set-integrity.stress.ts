import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { createRouteSource, createRouteNodeSource } from "@real-router/sources";

import {
  countAlive,
  countLiveSubscriptions,
  createStressRouter,
} from "./helpers";

import type { Router } from "@real-router/core";
import type { RouterSource } from "@real-router/sources";

// Subscribes a counting listener and returns a weak reference to it. The
// listener is created here, so the test's own frame never holds it.
function subscribeCounted(
  source: RouterSource<unknown>,
  calls: { count: number },
): WeakRef<object> {
  const listener = (): void => {
    calls.count++;
  };

  source.subscribe(listener);

  return new WeakRef(listener);
}

describe("S1: Listener set integrity", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("S1.1: RouteSource: 1000 subscribe/unsubscribe cycles leave no active listeners", async () => {
    const source = createRouteSource(router);
    let callCount = 0;

    for (let i = 0; i < 1000; i++) {
      const unsub = source.subscribe(() => {
        callCount++;
      });

      unsub();
    }

    await router.navigate("about");

    expect(callCount).toBe(0);
  });

  it("S1.2: RouteNodeSource: 1000 subscribe/unsubscribe cycles leave no active listeners", async () => {
    const source = createRouteNodeSource(router, "users");
    let callCount = 0;

    for (let i = 0; i < 1000; i++) {
      const unsub = source.subscribe(() => {
        callCount++;
      });

      unsub();
    }

    await router.navigate("users.list");

    expect(callCount).toBe(0);
  });

  it("S1.3: 100 listeners, 50 unsubscribed, 100 navigations produce exactly 5000 calls", async () => {
    const source = createRouteSource(router);
    let callCount = 0;
    const unsubs: (() => void)[] = [];

    for (let i = 0; i < 100; i++) {
      unsubs.push(
        source.subscribe(() => {
          callCount++;
        }),
      );
    }

    for (let i = 0; i < 50; i++) {
      unsubs[i]();
    }

    const routes = ["users.list", "about", "admin.dashboard", "home"];

    for (let i = 0; i < 100; i++) {
      await router.navigate(routes[i % routes.length]);
    }

    expect(callCount).toBe(5000);
  });

  it("S1.4: Listener subscribed from within a callback is included in current or next iteration", async () => {
    const source = createRouteSource(router);
    let bCallCount = 0;
    let subscribed = false;

    source.subscribe(() => {
      if (!subscribed) {
        subscribed = true;
        source.subscribe(() => {
          bCallCount++;
        });
      }
    });

    for (let i = 0; i < 100; i++) {
      await router.navigate(i % 2 === 0 ? "users.list" : "about");
    }

    // Added on the first navigation, B fires on that one's iteration or from
    // the next: 100 or 99 times, and never more.
    expect(bCallCount).toBeGreaterThanOrEqual(99);
    expect(bCallCount).toBeLessThanOrEqual(100);
  });

  it("S1.5: Self-removing listener triggers at most once and causes no errors", async () => {
    const source = createRouteSource(router);
    let callCount = 0;
    let selfUnsub: () => void = () => {};

    selfUnsub = source.subscribe(() => {
      callCount++;
      selfUnsub();
    });

    for (let i = 0; i < 100; i++) {
      await router.navigate(i % 2 === 0 ? "users.list" : "about");
    }

    expect(callCount).toBe(1);
  });

  it("S1.6: RouteSource subscribe after destroy opens no router subscription, listener never called", async () => {
    const live = countLiveSubscriptions(router);
    const source = createRouteSource(router);
    let callCount = 0;

    // Control: a listener connects the live source through one subscription.
    const unsubscribe = source.subscribe(() => {});

    expect(live()).toBe(1);

    unsubscribe();
    source.destroy();
    source.subscribe(() => {
      callCount++;
    });

    expect(live()).toBe(0);

    for (let i = 0; i < 200; i++) {
      await router.navigate(i % 2 === 0 ? "users.list" : "about");
    }

    expect(callCount).toBe(0);
  });

  it("S1.7: destroy() called 500 times is idempotent, listener not called after first destroy and dropped by the source", async () => {
    const source = createRouteSource(router);
    const calls = { count: 0 };
    const listener = subscribeCounted(source, calls);

    // Control: a subscribed source holds its listener.
    await expect(countAlive([listener])).resolves.toBe(1);

    for (let i = 0; i < 500; i++) {
      source.destroy();
    }

    await router.navigate("about");

    expect(calls.count).toBe(0);
    // The destroyed source is still referenced below, so only its own
    // listener set could keep the listener alive.
    await expect(countAlive([listener])).resolves.toBe(0);

    source.destroy();
  });

  // Audit-2026-05-16 §7 #3 — subscribe storm at 10× the previous size.
  it("S1.8: RouteSource: 10 000 concurrent listeners all receive every notification (subscribe storm)", async () => {
    const source = createRouteSource(router);
    const COUNT = 10_000;
    const calls: number[] = Array.from({ length: COUNT }, () => 0);
    const unsubs: (() => void)[] = Array.from({ length: COUNT });

    for (let i = 0; i < COUNT; i++) {
      unsubs[i] = source.subscribe(() => {
        calls[i]++;
      });
    }

    await router.navigate("about");
    await router.navigate("users.list");

    // Every listener observed both navigations — no skip, no fan-out failure.
    for (let i = 0; i < COUNT; i++) {
      expect(calls[i]).toBe(2);
    }

    for (let i = 0; i < COUNT; i++) {
      unsubs[i]();
    }

    // After unsubscribe storm, a third nav must trigger zero further calls.
    await router.navigate("admin.dashboard");
    for (let i = 0; i < COUNT; i++) {
      expect(calls[i]).toBe(2);
    }
  });

  // Audit-2026-05-16 §7 #12 — snapshot identity preservation under no-op events.
  it("S1.9: 10 000 forced same-route navigations preserve snapshot reference (stabilizeState dedup at scale)", async () => {
    const source = createRouteSource(router);
    let calls = 0;
    const unsub = source.subscribe(() => {
      calls++;
    });

    // A forced navigation is announced with fresh State objects. The first one
    // moves previousRoute from "home" to "admin.dashboard"; from then on the
    // route and the previous route carry the paths the snapshot holds, so
    // stabilizeState returns the snapshot's own references.
    await router.navigate("admin.dashboard");
    await router.navigate("admin.dashboard", {}, {}, { force: true });

    const stableSnapshot = source.getSnapshot();

    expect(calls).toBe(2);

    for (let i = 0; i < 10_000; i++) {
      await router.navigate("admin.dashboard", {}, {}, { force: true });
    }

    expect(source.getSnapshot()).toBe(stableSnapshot);
    expect(calls).toBe(2);

    unsub();
  });
});
