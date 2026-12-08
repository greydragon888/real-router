// packages/preact/tests/stress/rapid-start-stop-no-mount.stress.tsx

/**
 * Stress test for the adapter's source factories used WITHOUT a
 * RouterProvider mount.
 *
 * Closes review §7 #1 (LOW): "rapid start/stop без навигаций —
 * `mount-unmount-lifecycle.stress.tsx` (3.6b) делает 50 циклов start/stop
 * с mounted consumers; **нет** теста pure start/stop без mount. Listener
 * leaks в `getRouteSource` / `createRouteNodeSource` если router использован
 * без RouterProvider."
 *
 * Scope: router-only consumers — Node SSR scripts, console tools, tests,
 * anywhere `createRouter()` is used without a Preact tree mounted around it.
 *
 * Invariants:
 *   - `createRouteSource(router).getSnapshot()` is a pure read: it makes no
 *     router subscription (the source connects on its first listener)
 *   - `createRouteNodeSource` returns one source per (router, nodeName)
 *   - the per-router caches of `@real-router/sources` keep no router alive
 *     after it stops and its last reference goes
 *
 * Start/stop cycles of a bare router run no adapter code: core's
 * `stop-start-cycles.stress.ts` owns them.
 */

import { createRouter } from "@real-router/core";
import {
  createActiveNameSelector,
  createActiveRouteSource,
  createDismissableError,
  createRouteNodeSource,
  createRouteSource,
  getTransitionSource,
} from "@real-router/sources";
import { afterEach, describe, expect, it } from "vitest";

import {
  countLiveSubscriptions,
  forceGC,
  getHeapUsedBytes,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";

function makeRouter(): Router {
  return createRouter(
    [
      { name: "home", path: "/" },
      {
        name: "users",
        path: "/users",
        children: [{ name: "list", path: "/list" }],
      },
    ],
    { defaultRoute: "home" },
  );
}

describe("preact stress — source factories without RouterProvider (§7 #1)", () => {
  afterEach(() => {
    forceGC();
  });

  it("createRouteSource().getSnapshot() does NOT subscribe (no listener leak across reads)", async () => {
    // The lazy-connection invariant of `createRouteSource`: subscribing to
    // the router happens only on the first `.subscribe(listener)` call, never
    // on `.getSnapshot()`.
    const router = makeRouter();
    const live = countLiveSubscriptions(router);

    await router.start("/");

    const source = createRouteSource(router);

    for (let i = 0; i < 100; i++) {
      source.getSnapshot();
    }

    expect(live()).toBe(0);

    let notifications = 0;
    const unsubscribe = source.subscribe(() => {
      notifications++;
    });

    expect(live()).toBe(1);

    await router.navigate("users.list");

    expect(notifications).toBe(1);
    expect(source.getSnapshot().route?.name).toBe("users.list");

    unsubscribe();

    expect(live()).toBe(0);

    router.stop();
  });

  it("createRouteNodeSource caches per (router, nodeName) across multiple no-mount calls", async () => {
    // `createRouteNodeSource` is per-(router, nodeName) cached — calling it
    // 100 times with the same args must return the SAME source instance, so
    // there is only one underlying router subscription regardless of how many
    // bare-router consumers call the factory.
    const router = makeRouter();

    await router.start("/");

    const first = createRouteNodeSource(router, "users");

    for (let i = 0; i < 100; i++) {
      const sample = createRouteNodeSource(router, "users");

      expect(sample).toBe(first);
    }

    router.stop();
  });

  it("router GC after stop releases per-router cached sources (WeakMap)", async () => {
    // Per `packages/sources/CLAUDE.md`: "Cached sources live as long as the
    // router. The WeakMap entry releases automatically when the router is
    // garbage-collected." Every per-router cache gets an entry here.
    const cycle = async (): Promise<void> => {
      const router = makeRouter();

      await router.start("/");

      createRouteSource(router);
      createRouteNodeSource(router, "users");
      createActiveRouteSource(router, "users");
      createActiveNameSelector(router);
      getTransitionSource(router);
      createDismissableError(router);
      router.stop();
    };

    // The first cycles pay one-time costs that the reading must not carry.
    for (let i = 0; i < 10; i++) {
      await cycle();
    }

    forceGC();

    const baseline = getHeapUsedBytes();

    for (let i = 0; i < 100; i++) {
      await cycle();
    }

    forceGC();

    const heapGrowth = getHeapUsedBytes() - baseline;

    // Catches a cache that holds its router key strongly. The line sits
    // between max(3× the healthy maximum, 256 KB) and a third of the delta
    // with every router kept, both over the whole stress suite (root
    // CLAUDE.md).
    expect(heapGrowth).toBeLessThan(0.8 * MB);
  });
});
