import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { getTransitionSource } from "@real-router/sources";
import { mount, flushPromises } from "@vue/test-utils";
import { describe, beforeEach, afterEach, it, expect } from "vitest";
import { defineComponent, h } from "vue";

import { RouterProvider, useRouterTransition } from "@real-router/vue";

import type { Router } from "@real-router/core";
import type { RouterTransitionSnapshot } from "@real-router/sources";
import type { ShallowRef } from "vue";

function mountWithRouter(
  router: Router,
  composable: () => ShallowRef<RouterTransitionSnapshot>,
) {
  let result: ShallowRef<RouterTransitionSnapshot>;
  const App = defineComponent({
    setup() {
      result = composable();

      return () => h("div");
    },
  });

  const wrapper = mount(
    defineComponent({
      setup: () => () =>
        h(RouterProvider, { router }, { default: () => h(App) }),
    }),
  );

  return {
    get result() {
      return result!;
    },
    wrapper,
  };
}

describe("useRouterTransition", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter([
      { name: "home", path: "/" },
      { name: "dashboard", path: "/dashboard" },
      { name: "settings", path: "/settings" },
    ]);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("isTransitioning === false initially", () => {
    const { result } = mountWithRouter(router, () => useRouterTransition());

    expect(result.value.isTransitioning).toBe(false);
  });

  it("isTransitioning === true upon TRANSITION_START", async () => {
    const lifecycle = getLifecycleApi(router);
    let resolveGuard!: (value: boolean) => void;

    lifecycle.addActivateGuard("dashboard", () => () => {
      return new Promise<boolean>((resolve) => {
        resolveGuard = resolve;
      });
    });

    const { result } = mountWithRouter(router, () => useRouterTransition());

    void router.navigate("dashboard");
    await Promise.resolve();
    await flushPromises();

    expect(result.value.isTransitioning).toBe(true);

    resolveGuard(true);
    await flushPromises();
  });

  // The snapshot of a transition is not frozen: held in a deep `ref`, it would
  // come back as a reactive proxy instead of the source's own object.
  it("hands out the transition source's own snapshot during a transition", async () => {
    const lifecycle = getLifecycleApi(router);
    let resolveGuard!: (value: boolean) => void;

    lifecycle.addActivateGuard("dashboard", () => () => {
      return new Promise<boolean>((resolve) => {
        resolveGuard = resolve;
      });
    });

    const { result } = mountWithRouter(router, () => useRouterTransition());

    void router.navigate("dashboard");
    await flushPromises();

    expect(result.value.isTransitioning).toBe(true);
    expect(result.value).toBe(getTransitionSource(router).getSnapshot());

    resolveGuard(true);
    await flushPromises();
  });

  it("isTransitioning === false upon TRANSITION_SUCCESS", async () => {
    const { result } = mountWithRouter(router, () => useRouterTransition());

    await router.navigate("dashboard");
    await flushPromises();

    expect(result.value.isTransitioning).toBe(false);
  });

  it("isTransitioning === false upon TRANSITION_ERROR", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const { result } = mountWithRouter(router, () => useRouterTransition());

    await router.navigate("dashboard").catch(() => {});
    await flushPromises();

    expect(result.value.isTransitioning).toBe(false);
  });

  it("toRoute and fromRoute === null when no transition", () => {
    const { result } = mountWithRouter(router, () => useRouterTransition());

    // Full IDLE shape: both route fields are null and transition is not active
    expect(result.value).toMatchObject({
      toRoute: null,
      fromRoute: null,
      isTransitioning: false,
    });
  });

  it("snapshot returns to IDLE shape after a successful transition (not just idle on mount)", async () => {
    const { result } = mountWithRouter(router, () => useRouterTransition());

    // Capture the initial idle snapshot so we can prove the post-success
    // snapshot is the same canonical shape (full idle reset, not stale fields).
    const idleOnMount = result.value;

    expect(idleOnMount.isTransitioning).toBe(false);
    expect(idleOnMount.toRoute).toBeNull();
    expect(idleOnMount.fromRoute).toBeNull();
    expect(idleOnMount.isLeaveApproved).toBe(false);

    await router.navigate("dashboard");
    await flushPromises();

    expect(result.value.isTransitioning).toBe(false);
    expect(result.value.toRoute).toBeNull();
    expect(result.value.fromRoute).toBeNull();
    expect(result.value.isLeaveApproved).toBe(false);
  });

  it("should set isLeaveApproved to true after deactivation guards pass", async () => {
    const lifecycle = getLifecycleApi(router);
    let resolveGuard!: (value: boolean) => void;

    lifecycle.addActivateGuard("dashboard", () => () => {
      return new Promise<boolean>((resolve) => {
        resolveGuard = resolve;
      });
    });

    const { result } = mountWithRouter(router, () => useRouterTransition());

    expect(result.value.isLeaveApproved).toBe(false);

    void router.navigate("dashboard");
    await Promise.resolve();
    await flushPromises();

    expect(result.value.isTransitioning).toBe(true);
    expect(result.value.isLeaveApproved).toBe(true);

    resolveGuard(true);
    await flushPromises();

    expect(result.value.isTransitioning).toBe(false);
    expect(result.value.isLeaveApproved).toBe(false);
  });

  it("SSR: always returns IDLE_SNAPSHOT", () => {
    const freshRouter = createRouter([{ name: "home", path: "/" }]);

    const { result } = mountWithRouter(freshRouter, () =>
      useRouterTransition(),
    );

    expect(result.value.isTransitioning).toBe(false);
    expect(result.value.toRoute).toBeNull();
    expect(result.value.fromRoute).toBeNull();
  });
});
