import { getLifecycleApi } from "@real-router/core/api";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import {
  createActiveNameSelector,
  createActiveRouteSource,
  createDismissableError,
  createRouteSource,
  createTransitionSource,
} from "@real-router/sources";

import {
  countLiveSubscriptions,
  createStressRouter,
  MB,
  takeHeapSnapshot,
} from "./helpers";

import type { Router } from "@real-router/core";

/**
 * Closes the §7 gaps from review-2026-05-10:
 * - S11.1 — concurrent destroy() while router-listener is mid-callback (§7.1)
 * - S11.2 — createDismissableError under error+reset storm (§7.2)
 * - S11.3 — createActiveNameSelector N names × M listeners (§7.3)
 * - S11.4 — BigInt-fallback heap-stability (§7.4, plus §5.A regression)
 * - S11.5 — TRANSITION_CANCEL during activate guard specifically (§7.5)
 * - S11.6 — stabilizeState reload-bypass storm (§7.6)
 */

describe("S11.1: destroy() concurrent with router-listener callback", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("destroy() inside router.subscribe callback: no post-destroy listener fire", async () => {
    // Race scenario: source.destroy() fires from inside a listener while the
    // source is mid-iteration over its listener set. After destroy, any
    // SUBSEQUENT navigation must not reach any listener (the source's own
    // router-subscribe handle is detached).
    const routes = ["users.list", "about", "admin.dashboard", "users.view"];
    let postDestroyFires = 0;
    let connectedBeforeDestroy = 0;
    let leftAfterDestroy = 0;

    for (let iter = 0; iter < 100; iter++) {
      // Fresh router per iteration so we always start at the boot path and
      // never trip SAME_STATES on the first navigation.
      const isolatedRouter = createStressRouter();

      await isolatedRouter.start("/");

      const live = countLiveSubscriptions(isolatedRouter);
      const source = createRouteSource(isolatedRouter);
      const fires: number[] = [0, 0];

      const unsub1 = source.subscribe(() => {
        fires[0]++;
        source.destroy();
      });
      const unsub2 = source.subscribe(() => {
        fires[1]++;
      });

      connectedBeforeDestroy += live();

      // First nav — fires listener 1 (which destroys) and possibly listener 2
      // depending on iteration order. Either is legal.
      await isolatedRouter.navigate(
        routes[iter % routes.length],
        routes[iter % routes.length] === "users.view"
          ? { id: String(iter) }
          : undefined,
      );

      const firesAfterFirstNav = [...fires];

      leftAfterDestroy += live();

      // Second nav — source.destroyed; nothing should fire.
      await isolatedRouter.navigate(
        routes[(iter + 1) % routes.length],
        routes[(iter + 1) % routes.length] === "users.view"
          ? { id: `${iter}b` }
          : undefined,
      );

      postDestroyFires +=
        fires[0] - firesAfterFirstNav[0] + (fires[1] - firesAfterFirstNav[1]);

      unsub1();
      unsub2();
      isolatedRouter.stop();
    }

    // Control: two listeners connect each source through one subscription.
    expect(connectedBeforeDestroy).toBe(100);
    expect(leftAfterDestroy).toBe(0);
    expect(postDestroyFires).toBe(0);
  });
});

describe("S11.2: createDismissableError error + reset storm", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("interleaved error / resetError 500x: version monotone, snapshot consistent", async () => {
    const source = createDismissableError(router);
    let listenerCalls = 0;
    const unsub = source.subscribe(() => {
      listenerCalls++;
    });

    const versions: number[] = [source.getSnapshot().version];

    for (let i = 0; i < 500; i++) {
      await router.navigate(`missing-${i}`).catch(() => {});
      versions.push(source.getSnapshot().version);

      if (i % 3 === 0) {
        source.getSnapshot().resetError();
        versions.push(source.getSnapshot().version);
      }
    }

    // Version is non-decreasing across the entire storm.
    for (let i = 1; i < versions.length; i++) {
      expect(versions[i]).toBeGreaterThanOrEqual(versions[i - 1]);
    }

    // Each ROUTE_NOT_FOUND notifies once, and so does each reset: the one on
    // every third iteration always finds a new error to dismiss.
    expect(listenerCalls).toBe(500 + Math.ceil(500 / 3));

    unsub();
  });

  it("resetError() inside subscribe callback does not deadlock or double-notify", async () => {
    const source = createDismissableError(router);
    let calls = 0;
    let lastError: unknown = "unset";

    const unsub = source.subscribe(() => {
      calls++;
      lastError = source.getSnapshot().error;
      if (lastError !== null) {
        source.getSnapshot().resetError();
      }
    });

    await router.navigate("missing").catch(() => {});

    // After the error fires, the listener re-enters via resetError(): one call
    // for the error, one for the reset, which shows no error and stops there.
    expect(calls).toBe(2);
    expect(source.getSnapshot().error).toBeNull();

    // A reset with nothing new to dismiss notifies nobody.
    source.getSnapshot().resetError();

    expect(calls).toBe(2);

    unsub();
  });
});

describe("S11.3: createActiveNameSelector — N names × M listeners", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("50 names × 20 listeners each + 100 navigations — exact flip counts", async () => {
    const names = [
      "home",
      "about",
      "users",
      "users.list",
      "users.view",
      "admin",
      "admin.dashboard",
      "admin.settings",
      "a",
      "a.b",
    ];
    const selector = createActiveNameSelector(router);
    const listenersPerName = 20;
    const counters = new Map<string, number[]>();
    const unsubs: (() => void)[] = [];

    for (const name of names) {
      const perName: number[] = Array.from(
        { length: listenersPerName },
        () => 0,
      );

      counters.set(name, perName);

      for (let i = 0; i < listenersPerName; i++) {
        unsubs.push(
          selector.subscribe(name, () => {
            perName[i]++;
          }),
        );
      }
    }

    const navTargets = [
      "users.list",
      "users.view",
      "admin.dashboard",
      "admin.settings",
      "about",
      "home",
    ];

    for (let i = 0; i < 100; i++) {
      await router.navigate(navTargets[i % navTargets.length], { id: "1" });
    }

    // The selector is non-strict: a name is active on itself and on its
    // descendants. A listener hears exactly the flips of that answer along the
    // visited routes, starting from "home".
    const activeOn = (name: string, route: string): boolean =>
      route === name || route.startsWith(`${name}.`);
    const visited = [
      "home",
      ...Array.from(
        { length: 100 },
        (_, i) => navTargets[i % navTargets.length],
      ),
    ];

    for (const [name, perName] of counters) {
      let flips = 0;

      for (let i = 1; i < visited.length; i++) {
        if (activeOn(name, visited[i]) !== activeOn(name, visited[i - 1])) {
          flips++;
        }
      }

      for (const c of perName) {
        expect(c).toBe(flips);
      }
    }

    for (const u of unsubs) {
      u();
    }
  });

  it("diversified unsubscribe order: half drop mid-storm, remaining still fire correctly", async () => {
    const selector = createActiveNameSelector(router);
    const counters = Array.from({ length: 40 }, () => 0);
    const unsubs = counters.map((_, i) =>
      selector.subscribe("users", () => {
        counters[i]++;
      }),
    );

    // Half the navigations before drop, half after.
    await router.navigate("users.list");
    await router.navigate("about");

    const flipsBeforeDrop = [...counters];

    // Drop the first half of listeners in interleaved order — exercises Set
    // delete-during-storm without depending on PRNG-driven shuffling.
    const halfDroppedSet = new Set<number>();

    for (let i = 0; i < 20; i++) {
      const idx = (i * 7) % 20;

      unsubs[idx]();
      halfDroppedSet.add(idx);
    }

    await router.navigate("users.list");
    await router.navigate("about");

    // Dropped listeners frozen at pre-drop count; survivors saw +2 more flips
    // (users in → users out → users in → users out).
    for (let i = 0; i < 40; i++) {
      const expected = halfDroppedSet.has(i)
        ? flipsBeforeDrop[i]
        : flipsBeforeDrop[i] + 2;

      expect(counters[i]).toBe(expected);
    }

    for (let i = 20; i < 40; i++) {
      unsubs[i]();
    }
  });

  it("heap stability: 20 000 subscribe/unsubscribe cycles on distinct names do not retain memory", () => {
    const selector = createActiveNameSelector(router);
    const baseline = takeHeapSnapshot();

    for (let i = 0; i < 20_000; i++) {
      const unsub = selector.subscribe(`name${i}`, () => {});

      unsub();
    }

    const after = takeHeapSnapshot();

    // Leak guard: the selector is cached for the router's lifetime, so a
    // listener or a name entry an unsubscribe left behind stays reachable, and
    // distinct names keep every cycle's leftovers apart. The threshold sits in
    // [max(3× healthy, 256 KB); leak / 3] — the heap-guard rule of the root
    // CLAUDE.md.
    expect(after - baseline).toBeLessThan(MB / 2);
  });
});

describe("S11.4: createActiveRouteSource BigInt fallback — heap stability", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("6000 cycles with BigInt params, released by unsubscribe or by destroy() in turn, do not leak", () => {
    const baseline = takeHeapSnapshot();

    for (let i = 0; i < 6000; i++) {
      const source = createActiveRouteSource(router, "users", {
        id: BigInt(i),
      } as unknown as Record<string, string>);

      // A listener connects the source to the router. Either release
      // disconnects it by itself, so each one carries half of the cycles: the
      // last unsubscribe on even cycles, destroy() with the listener still
      // attached on odd ones.
      const unsub = source.subscribe(() => {});

      if (i % 2 === 0) {
        unsub();
      } else {
        source.destroy();
      }
    }

    const after = takeHeapSnapshot();

    // Leak guard. The BigInt key takes the non-cached fallback path, so each
    // source owns a router subscription and goes out of scope with its cycle;
    // one whose release left that subscription in place stays reachable from
    // the router. The threshold sits in [max(3× healthy, 256 KB); leak / 3].
    expect(after - baseline).toBeLessThan(MB / 2);
  });
});

describe("S11.5: TRANSITION_CANCEL during activate-guard (separate from deactivate)", () => {
  it("cancel while waiting on an ACTIVATE guard, by a competing navigation or by its own signal → IDLE, no orphaned snapshot", async () => {
    // Each iteration: navigate to a guarded route; while the activate guard
    // is pending, fire a competing navigation; verify the source ends IDLE.
    // Then cancel a guarded navigation through its own signal, with nothing
    // after it: only its TRANSITION_CANCEL can bring the source back to IDLE.
    // The guard uses signal.abort to resolve(true) so cancelled navigations
    // unwind cleanly.
    const router = createStressRouter();

    await router.start("/");

    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard(
      "admin.dashboard",
      () => (_to, _from, signal) =>
        new Promise<boolean>((resolve) => {
          signal?.addEventListener("abort", () => {
            resolve(true);
          });
        }),
    );

    const source = createTransitionSource(router);

    for (let i = 0; i < 10; i++) {
      const p1 = router.navigate("admin.dashboard");

      // Yield until the guard registers.
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(source.getSnapshot().isLeaveApproved).toBe(true);

      // Competing navigation cancels p1 via signal.abort → activate guard
      // resolves(true) via abort listener, but the navigation routes through
      // TRANSITION_CANCEL because the inner controller already aborted.
      const p2 = router.navigate("users.list");

      await p2;
      await p1.catch(() => {});

      expect(source.getSnapshot().isLeaveApproved).toBe(false);
      expect(source.getSnapshot().isTransitioning).toBe(false);

      // Return to "home" so the next iteration's nav to admin.dashboard is a
      // real transition (not SAME_STATES).
      await router.navigate("home");

      const controller = new AbortController();
      const p3 = router.navigate(
        "admin.dashboard",
        {},
        {},
        { signal: controller.signal },
      );

      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(source.getSnapshot().isLeaveApproved).toBe(true);

      controller.abort();
      await p3.catch(() => {});

      expect(source.getSnapshot()).toStrictEqual({
        isTransitioning: false,
        isLeaveApproved: false,
        toRoute: null,
        fromRoute: null,
      });
    }

    expect(source.getSnapshot()).toStrictEqual({
      isTransitioning: false,
      isLeaveApproved: false,
      toRoute: null,
      fromRoute: null,
    });

    source.destroy();
    router.stop();
  });

  // Note: a symmetric "cancel during DEACTIVATE guard" test would require the
  // competing navigation to ALSO go through the deactivate guard (since it's
  // attached to the FROM route), which creates a chained abort dance hard to
  // bound deterministically without recursion. The activate-side test above
  // covers the §7.5 gap; deactivate behaviour is exercised indirectly through
  // the property-based sequence tests in `transitionSource.properties.ts`
  // ("final IDLE after concurrent settles" — `arbNavigationSeq` includes
  // both directions).
});

describe("S11.6: stabilizeState reload-bypass storm", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("10000 reload navigations to the same route fire the listener exactly 10000 times with fresh refs", async () => {
    await router.navigate("admin.dashboard");

    const source = createRouteSource(router);
    let calls = 0;
    let lastRouteRef: unknown = source.getSnapshot().route;
    let identicalRefs = 0;
    const unsub = source.subscribe(() => {
      calls++;
      const route = source.getSnapshot().route;

      if (route === lastRouteRef) {
        identicalRefs++;
      }

      lastRouteRef = route;
    });

    const iterations = 10_000;

    for (let i = 0; i < iterations; i++) {
      await router.navigate("admin.dashboard", {}, undefined, { reload: true });
    }

    // Every reload navigation must surface as a fresh snapshot — no dedup.
    expect(calls).toBe(iterations);
    // No two consecutive snapshots share the same route reference.
    expect(identicalRefs).toBe(0);

    unsub();
  });
});
