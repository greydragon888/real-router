import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { tick } from "svelte";
import { describe, it, expect, afterEach } from "vitest";

import TransitionConsumer from "./components/TransitionConsumer.svelte";
import { createStressRouter, renderWithRouter } from "./helpers";

import type { RouterTransitionSnapshot } from "@real-router/sources";

const neverResolveGuard = () => new Promise<boolean>(() => {});

describe("SV7 — useRouterTransition stress (Svelte)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("7.1: 50 navigations with async guard — isTransitioning true→false each time", async () => {
    const router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "target", path: "/target" },
        { name: "alt", path: "/alt" },
      ],
      { defaultRoute: "home" },
    );

    await router.start("/");

    const lifecycle = getLifecycleApi(router);
    let resolveGuard!: (v: boolean) => void;

    const guardFactory = () =>
      new Promise<boolean>((resolve) => {
        resolveGuard = resolve;
      });

    lifecycle.addActivateGuard("target", () => guardFactory);

    let snapshot: RouterTransitionSnapshot = {
      isTransitioning: false,
      isLeaveApproved: false,
      toRoute: null,
      fromRoute: null,
    };

    const { unmount } = renderWithRouter(router, TransitionConsumer, {
      onTransition: (t: RouterTransitionSnapshot) => {
        snapshot = t;
      },
    });

    await tick();

    for (let i = 0; i < 50; i++) {
      const navPromise = router.navigate("target");

      await tick();

      expect(snapshot.isTransitioning).toBe(true);

      // Await the navigation's actual settlement (deterministic) instead of a
      // fixed flush count; tick() flushes Svelte's render for the assertion.
      resolveGuard(true);
      await navPromise;
      await tick();

      expect(snapshot.isTransitioning).toBe(false);

      if (i < 49) {
        await router.navigate(i % 2 === 0 ? "alt" : "home");
        await tick();
      }
    }

    expect(snapshot.isTransitioning).toBe(false);

    unmount();
    router.stop();
  });

  it("7.2: 50 concurrent navigations — consumers see the last one in flight, and it wins", async () => {
    const router = createStressRouter(50);

    // An async guard on every route, so a navigation stays in flight until a
    // microtask and the next one supersedes it.
    const lifecycle = getLifecycleApi(router);

    for (let i = 0; i < 50; i++) {
      lifecycle.addActivateGuard(
        `route${i}`,
        () => () => Promise.resolve(true),
      );
    }

    await router.start("/route0");

    const seen: RouterTransitionSnapshot[] = [];

    const { unmount } = renderWithRouter(router, TransitionConsumer, {
      onTransition: (t: RouterTransitionSnapshot) => {
        seen.push(t);
      },
    });

    await tick();

    const results: Promise<unknown>[] = [];

    for (let i = 1; i <= 50; i++) {
      results.push(router.navigate(`route${i % 50}`).catch(() => {}));
    }

    await Promise.allSettled(results);
    await tick();

    // route0 is the committed state while the burst runs, so the 50th
    // navigation is refused as SAME_STATES and the 49th is the last in flight.
    expect(
      seen.some((t) => t.isTransitioning && t.toRoute?.name === "route49"),
    ).toBe(true);
    expect(seen.at(-1)?.isTransitioning).toBe(false);
    expect(router.getState()?.name).toBe("route49");

    unmount();
    router.stop();
  });

  it("7.3: 20 useRouterTransition consumers + 50 navigations — all consistent", async () => {
    const router = createStressRouter(50);

    await router.start("/route0");

    // Every navigation below waits for its guard until the test releases it.
    const lifecycle = getLifecycleApi(router);
    let release!: (allowed: boolean) => void;

    for (let i = 0; i < 50; i++) {
      lifecycle.addActivateGuard(
        `route${i}`,
        () => () =>
          new Promise<boolean>((resolve) => {
            release = resolve;
          }),
      );
    }

    const snapshots: RouterTransitionSnapshot[] = Array.from(
      { length: 20 },
      () => ({
        isTransitioning: false,
        isLeaveApproved: false,
        toRoute: null,
        fromRoute: null,
      }),
    );

    const components = Array.from({ length: 20 }, (_, i) =>
      renderWithRouter(router, TransitionConsumer, {
        onTransition: (t: RouterTransitionSnapshot) => {
          snapshots[i] = t;
        },
      }),
    );

    await tick();

    for (let nav = 0; nav < 50; nav++) {
      const target = `route${(nav % 49) + 1}`;
      const navigation = router.navigate(target);

      await tick();

      // In flight: every consumer sees the same pending target.
      for (const s of snapshots) {
        expect(s.isTransitioning).toBe(true);
        expect(s.toRoute?.name).toBe(target);
      }

      release(true);
      await navigation;
      await tick();

      for (const s of snapshots) {
        expect(s.isTransitioning).toBe(false);
      }
    }

    for (const comp of components) {
      comp.unmount();
    }

    router.stop();
  });

  it("7.4: navigate + cancel pattern × 50 — isTransitioning never stuck", async () => {
    const router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "guarded", path: "/guarded" },
        { name: "other", path: "/other" },
      ],
      { defaultRoute: "home" },
    );

    await router.start("/");

    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("guarded", () => neverResolveGuard);

    let snapshot: RouterTransitionSnapshot = {
      isTransitioning: false,
      isLeaveApproved: false,
      toRoute: null,
      fromRoute: null,
    };

    const { unmount } = renderWithRouter(router, TransitionConsumer, {
      onTransition: (t: RouterTransitionSnapshot) => {
        snapshot = t;
      },
    });

    await tick();

    for (let i = 0; i < 50; i++) {
      void router.navigate("guarded");
      await tick();

      // The guarded navigation hangs in flight until the next one cancels it.
      expect(snapshot.isTransitioning).toBe(true);
      expect(snapshot.toRoute?.name).toBe("guarded");

      await router.navigate(i % 2 === 0 ? "other" : "home");
      await tick();

      expect(snapshot.isTransitioning).toBe(false);
    }

    expect(snapshot.isTransitioning).toBe(false);

    unmount();
    router.stop();
  });
});
