import { createRouter, errorCodes } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { flushPromises } from "@vue/test-utils";
import { describe, it, expect, afterEach, vi } from "vitest";
import { defineComponent, h, nextTick } from "vue";

import { useRouterTransition } from "../../src/composables/useRouterTransition";
import { createStressRouter, mountWithProvider } from "./helpers";

import type { RouterTransitionSnapshot } from "@real-router/sources";

describe("V7 — useRouterTransition stress (Vue)", () => {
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

    lifecycle.addActivateGuard("target", () => {
      return () =>
        new Promise<boolean>((resolve) => {
          resolveGuard = resolve;
        });
    });

    let snapshot: RouterTransitionSnapshot = {
      isTransitioning: false,
      isLeaveApproved: false,
      toRoute: null,
      fromRoute: null,
    };

    const Consumer = defineComponent({
      name: "Consumer",
      setup() {
        const transition = useRouterTransition();

        return () => {
          snapshot = transition.value;

          return h("div");
        };
      },
    });

    mountWithProvider(router, () => h(Consumer));

    await nextTick();
    await flushPromises();

    for (let i = 0; i < 50; i++) {
      void router.navigate("target");
      await nextTick();
      await flushPromises();

      expect(snapshot.isTransitioning).toBe(true);

      resolveGuard(true);
      await nextTick();
      await flushPromises();

      expect(snapshot.isTransitioning).toBe(false);

      if (i < 49) {
        await router.navigate(i % 2 === 0 ? "alt" : "home");
        await nextTick();
        await flushPromises();
      }
    }

    expect(snapshot.isTransitioning).toBe(false);

    router.stop();
  });

  it("7.2: 50 concurrent navigations — last wins, isTransitioning finally false", async () => {
    const router = createStressRouter(50);

    await router.start("/route0");

    let snapshot: RouterTransitionSnapshot = {
      isTransitioning: false,
      isLeaveApproved: false,
      toRoute: null,
      fromRoute: null,
    };

    const Consumer = defineComponent({
      name: "Consumer",
      setup() {
        const transition = useRouterTransition();

        return () => {
          snapshot = transition.value;

          return h("div");
        };
      },
    });

    mountWithProvider(router, () => h(Consumer));

    await nextTick();
    await flushPromises();

    // The last call goes to route2, away from the route0 the router starts on.
    for (let i = 1; i <= 50; i++) {
      void router.navigate(`route${(i % 49) + 1}`);
    }

    await nextTick();
    await flushPromises();

    expect(snapshot.isTransitioning).toBe(false);
    expect(router.getState()?.name).toBe("route2");

    router.stop();
  });

  it("7.3: 20 useRouterTransition consumers + 50 navigations — all consistent", async () => {
    const router = createStressRouter(50);

    await router.start("/route0");

    const snapshots: RouterTransitionSnapshot[] = Array.from(
      { length: 20 },
      () => ({
        isTransitioning: false,
        isLeaveApproved: false,
        toRoute: null,
        fromRoute: null,
      }),
    );

    const subscribers = Array.from({ length: 20 }, (_, i) => {
      const index = i;

      return defineComponent({
        name: `TransSub${i}`,
        setup() {
          const transition = useRouterTransition();

          return () => {
            snapshots[index] = transition.value;

            return h("div");
          };
        },
      });
    });

    mountWithProvider(router, () =>
      subscribers.map((Sub, i) => h(Sub, { key: i })),
    );

    await nextTick();
    await flushPromises();

    for (let nav = 0; nav < 50; nav++) {
      await router.navigate(`route${(nav % 49) + 1}`);
      await nextTick();
      await flushPromises();
    }

    const transitioning = snapshots.map((s) => s.isTransitioning);

    expect(new Set(transitioning).size).toBe(1);
    expect(transitioning[0]).toBe(false);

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

    lifecycle.addActivateGuard("guarded", () => {
      return () => new Promise<boolean>(() => {});
    });

    let snapshot: RouterTransitionSnapshot = {
      isTransitioning: false,
      isLeaveApproved: false,
      toRoute: null,
      fromRoute: null,
    };

    const Consumer = defineComponent({
      name: "Consumer",
      setup() {
        const transition = useRouterTransition();

        return () => {
          snapshot = transition.value;

          return h("div");
        };
      },
    });

    mountWithProvider(router, () => h(Consumer));

    await nextTick();
    await flushPromises();

    for (let i = 0; i < 50; i++) {
      void router.navigate("guarded");
      await nextTick();

      await router.navigate(i % 2 === 0 ? "other" : "home");
      await nextTick();
      await flushPromises();

      expect(snapshot.isTransitioning).toBe(false);
    }

    expect(snapshot.isTransitioning).toBe(false);

    router.stop();
  });

  it("7.5: router.stop() mid-transition — no unhandled rejections, no warnings", async () => {
    const router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "slow", path: "/slow" },
      ],
      { defaultRoute: "home" },
    );

    await router.start("/");

    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard(
      "slow",
      () => () =>
        new Promise<boolean>((resolve) => {
          setTimeout(() => {
            resolve(true);
          }, 50);
        }),
    );

    const Consumer = defineComponent({
      name: "Consumer",
      setup() {
        useRouterTransition();

        return () => h("div");
      },
    });

    const wrapper = mountWithProvider(router, () => h(Consumer));
    const warn = vi.spyOn(console, "warn");
    const error = vi.spyOn(console, "error");

    // Pending guard, do NOT await.
    let cancelled: unknown;
    const pending = router.navigate("slow").catch((error: unknown) => {
      cancelled = error;
    });

    router.stop();
    wrapper.unmount();

    await pending;

    await new Promise<void>((resolve) => setTimeout(resolve, 100));

    // stop() landed mid-transition. The guard resolves into the stopped
    // router; a rejection that escapes fails the run through vitest's own
    // handler.
    expect(cancelled).toMatchObject({ code: errorCodes.TRANSITION_CANCELLED });
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("7.6: concurrent navigations with mixed-duration async guards — no zombie isTransitioning", async () => {
    const router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "fast", path: "/fast" },
        { name: "medium", path: "/medium" },
        { name: "slow", path: "/slow" },
      ],
      { defaultRoute: "home" },
    );

    await router.start("/");

    const lifecycle = getLifecycleApi(router);
    const makeDelayedGuard = (delayMs: number) => () => () =>
      new Promise<boolean>((resolve) => {
        setTimeout(() => {
          resolve(true);
        }, delayMs);
      });

    lifecycle.addActivateGuard("fast", makeDelayedGuard(10));
    lifecycle.addActivateGuard("medium", makeDelayedGuard(40));
    lifecycle.addActivateGuard("slow", makeDelayedGuard(80));

    let snapshot: RouterTransitionSnapshot = {
      isTransitioning: false,
      isLeaveApproved: false,
      toRoute: null,
      fromRoute: null,
    };

    const Consumer = defineComponent({
      name: "Consumer",
      setup() {
        const transition = useRouterTransition();

        return () => {
          snapshot = transition.value;

          return h("div");
        };
      },
    });

    mountWithProvider(router, () => h(Consumer));

    await nextTick();
    await flushPromises();

    // Fire all three concurrently — slow first, then fast, then medium.
    // Last navigate wins (medium); slow and fast must not leave isTransitioning
    // stuck even though they resolve out of order.
    void router.navigate("slow").catch(() => {});
    void router.navigate("fast").catch(() => {});
    void router.navigate("medium").catch(() => {});
    await new Promise<void>((resolve) => setTimeout(resolve, 200));
    await nextTick();
    await flushPromises();

    expect(snapshot.isTransitioning).toBe(false);
    expect(router.getState()?.name).toBe("medium");

    router.stop();
  });
});
