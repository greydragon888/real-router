import { flushPromises } from "@vue/test-utils";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { defineComponent, h, ref, nextTick } from "vue";

import { Link } from "../../src/components/Link";
import { useRoute } from "../../src/composables/useRoute";
import { useRouteNode } from "../../src/composables/useRouteNode";
import { useRouterTransition } from "../../src/composables/useRouterTransition";
import {
  createStressRouter,
  mountWithProvider,
  takeHeapSnapshot,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";

describe("mount/unmount subscription lifecycle (Vue)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(50);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("3.1: mount/unmount useRouteNode × 200 cycles — no errors, bounded heap", () => {
    const NodeConsumer = defineComponent({
      name: "NodeConsumer",
      setup() {
        useRouteNode("route0");

        return () => h("div");
      },
    });

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 200; i++) {
      const wrapper = mountWithProvider(router, () => h(NodeConsumer));

      wrapper.unmount();
    }

    const heapAfter = takeHeapSnapshot();

    // THROUGHPUT GUARD (not a leak gate). Each cycle drops the wrapper ref, so
    // the GC reclaims the churn and a broken useRouteNode cleanup leaks only
    // ~0.3KB/iter on the shared ref-counted source (verified via the
    // useRefFromSource leak-sim) — far below the ~2MB healthy churn that
    // dominates. Per-cycle cleanup is proven by the functional tests. Healthy
    // delta measured ~1994KB (stable <0.1% across 3 runs); guard set to ~9×.
    expect(heapAfter - heapBefore).toBeLessThan(18 * MB);
  });

  it("3.2: mount/unmount useRoute × 200 cycles — no errors, bounded heap", () => {
    const RouteConsumer = defineComponent({
      name: "RouteConsumer",
      setup() {
        useRoute();

        return () => h("div");
      },
    });

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 200; i++) {
      const wrapper = mountWithProvider(router, () => h(RouteConsumer));

      wrapper.unmount();
    }

    const heapAfter = takeHeapSnapshot();

    // THROUGHPUT GUARD (not a leak gate). `useRoute` holds no subscription: it
    // injects the route `RouterProvider` keeps, and each cycle mounts a
    // provider. Measured over the 200 cycles: healthy delta ~2.0MB; with the
    // provider's `onScopeDispose(unsubscribe)` removed, ~2.3MB — a leak of
    // ~1.4KB/iter that heap cannot separate from the churn. Per-cycle cleanup
    // is proven by the functional tests. Ceiling anchored at a few MB to catch
    // only gross runaway growth.
    expect(heapAfter - heapBefore).toBeLessThan(5 * MB);
  });

  it("3.3: 50 components mount → navigate × 10 → unmount → remount → navigate × 10", async () => {
    const renderCounts: number[] = Array.from({ length: 50 }, () => 0);

    const consumers = Array.from({ length: 50 }, (_, i) => {
      const index = i;

      return defineComponent({
        name: `Consumer${i}`,
        setup() {
          useRouteNode(`route${i}`);

          return () => {
            renderCounts[index]++;

            return h("div");
          };
        },
      });
    });

    const wrapper = mountWithProvider(router, () =>
      consumers.map((C, i) => h(C, { key: i })),
    );

    for (let i = 0; i < 10; i++) {
      await router.navigate(`route${i + 1}`);
      await nextTick();
      await flushPromises();
    }

    const countsAfterFirstCycle = [...renderCounts];

    countsAfterFirstCycle.forEach((count) => {
      expect(count).toBeGreaterThan(0);
    });

    wrapper.unmount();

    renderCounts.fill(0);

    const wrapper2 = mountWithProvider(router, () =>
      consumers.map((C, i) => h(C, { key: i })),
    );

    for (let i = 0; i < 10; i++) {
      await router.navigate(`route${i % 10}`);
      await nextTick();
      await flushPromises();
    }

    renderCounts.forEach((count) => {
      expect(count).toBeGreaterThan(0);
    });

    wrapper2.unmount();
  });

  it("3.4: conditional toggle 20 useRouteNode × 100 — no errors", async () => {
    const showRef = ref(true);

    const consumers = Array.from({ length: 20 }, (_, i) => {
      const index = i;

      return defineComponent({
        name: `ToggleConsumer${i}`,
        setup() {
          useRouteNode(`route${index}`);

          return () => h("div");
        },
      });
    });

    const Toggle = defineComponent({
      name: "Toggle",
      setup() {
        return () =>
          showRef.value
            ? consumers.map((C, i) => {
                const key = i;

                return h(C, { key });
              })
            : null;
      },
    });

    mountWithProvider(router, () => h(Toggle));

    for (let i = 0; i < 100; i++) {
      showRef.value = !showRef.value;
      await nextTick();
    }

    // After 100 toggles: router still functional (stack didn't crash) and
    // navigation works. This replaces the previous expect(true).toBe(true)
    // tautology with a real liveness check.
    await router.navigate("route1");
    await nextTick();
    await flushPromises();

    expect(router.getState()?.name).toBe("route1");
  });

  it("3.5: router stop/restart while 50 components mounted — components receive post-restart navigations", async () => {
    const renderCounts: number[] = Array.from({ length: 50 }, () => 0);

    const consumers = Array.from({ length: 50 }, (_, i) => {
      const index = i;

      return defineComponent({
        name: `RestartConsumer${i}`,
        setup() {
          const { route } = useRouteNode(`route${i}`);

          return () => {
            if (route.value) {
              renderCounts[index]++;
            }

            return h("div");
          };
        },
      });
    });

    mountWithProvider(router, () => consumers.map((C, i) => h(C, { key: i })));

    for (let i = 0; i < 5; i++) {
      await router.navigate(`route${i + 1}`);
      await nextTick();
      await flushPromises();
    }

    const countsAfterFirstPhase = [...renderCounts];

    router.stop();
    await router.start("/route0");
    await nextTick();
    await flushPromises();

    for (let i = 0; i < 5; i++) {
      await router.navigate(`route${i + 1}`);
      await nextTick();
      await flushPromises();
    }

    renderCounts.forEach((count, i) => {
      expect(count).toBeGreaterThanOrEqual(countsAfterFirstPhase[i]);
    });

    const totalAfter = renderCounts.reduce((a, b) => a + b, 0);
    const totalBefore = countsAfterFirstPhase.reduce((a, b) => a + b, 0);

    expect(totalAfter).toBeGreaterThan(totalBefore);
  });

  it("3.6: mount/unmount Link × 200 cycles — no crashes, Link works after cycles", async () => {
    for (let i = 0; i < 200; i++) {
      const wrapper = mountWithProvider(router, () =>
        h(Link, { routeName: "route0" }, { default: () => "L" }),
      );

      wrapper.unmount();
    }

    const wrapper = mountWithProvider(router, () =>
      h(Link, { routeName: "route1" }, { default: () => "go" }),
    );

    const link = wrapper.find("a");

    expect(link.exists()).toBe(true);

    await router.navigate("route1");
    await nextTick();
    await flushPromises();

    expect(router.getState()?.name).toBe("route1");

    wrapper.unmount();
  });

  it("3.7: mount/unmount useRouterTransition × 200 cycles — no crashes, post-cycle transition works", () => {
    const TransitionConsumer = defineComponent({
      name: "TransitionConsumer",
      setup() {
        const transition = useRouterTransition();

        return () => h("div", String(transition.value.isTransitioning));
      },
    });

    for (let i = 0; i < 200; i++) {
      const wrapper = mountWithProvider(router, () => h(TransitionConsumer));

      wrapper.unmount();
    }

    const wrapper = mountWithProvider(router, () => h(TransitionConsumer));

    expect(wrapper.text()).toBe("false");

    wrapper.unmount();
  });

  it("3.8: navigate during teardown — no errors, router state consistent", async () => {
    const NodeConsumer = defineComponent({
      name: "NodeConsumer",
      setup() {
        const { route } = useRouteNode("route0");

        return () => h("div", route.value?.name ?? "none");
      },
    });

    for (let cycle = 0; cycle < 50; cycle++) {
      const wrapper = mountWithProvider(router, () =>
        Array.from({ length: 10 }, (_, i) => h(NodeConsumer, { key: i })),
      );

      void router.navigate(`route${(cycle % 49) + 1}`);
      wrapper.unmount();

      await nextTick();
      await flushPromises();
    }

    expect(router.getState()).toBeDefined();

    const wrapper = mountWithProvider(router, () => h(NodeConsumer));

    await nextTick();
    await flushPromises();

    wrapper.unmount();
  });

  it("3.9: 10000 navigate cycles — bounded heap, no listener accumulation", async () => {
    const NodeConsumer = defineComponent({
      name: "NodeConsumer",
      setup() {
        const { route } = useRouteNode("");

        return () => h("div", route.value?.name ?? "none");
      },
    });

    const wrapper = mountWithProvider(router, () => h(NodeConsumer));

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 10_000; i++) {
      await router.navigate(`route${(i % 49) + 1}`);
    }

    await nextTick();
    await flushPromises();

    const heapAfter = takeHeapSnapshot();

    // THROUGHPUT GUARD (not a strict leak gate). One consumer stays mounted on
    // the live router while 10k navs fire, so a per-nav subscription leak would
    // be reachable-at-snapshot — but it is structurally bounded here: routes
    // round-robin over only 49 names (→ ≤49 unique frozen state snapshots) and
    // the core EventEmitter caps at 10k listeners/event, so neither a state-
    // retention nor a listener-accumulation leak can exceed ~0.5MB (verified:
    // a state-retaining leak-sim moved delta 650KB→1121KB only). Healthy delta
    // measured ~650KB (stable <0.1% across 3 runs); guard set to ~9× to catch
    // gross regressions without chasing a signal heap cannot resolve.
    expect(heapAfter - heapBefore).toBeLessThan(6 * MB);

    expect(router.getState()?.name).toBeDefined();

    wrapper.unmount();
  });

  it("3.10: rapid router.start/stop × 100 (no navigations between) — bounded heap, navigation works after", async () => {
    const heapBefore = takeHeapSnapshot();

    for (let cycle = 0; cycle < 100; cycle++) {
      router.stop();
      await router.start("/route0");
    }

    const heapAfter = takeHeapSnapshot();

    // THROUGHPUT GUARD (not a leak gate). Each start/stop round-trip resets
    // FSM/event-bus state; healthy delta is actually NEGATIVE (~ -37KB), so
    // there is no positive leak signal heap can resolve. Ceiling anchored at a
    // few MB to catch only gross FSM/event-bus state runaway.
    expect(heapAfter - heapBefore).toBeLessThan(5 * MB);

    // Final router is healthy: navigation still resolves.
    await router.navigate("route1");

    expect(router.getState()?.name).toBe("route1");
  });
});
