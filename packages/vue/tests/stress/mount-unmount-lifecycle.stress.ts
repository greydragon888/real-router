import { getLifecycleApi } from "@real-router/core/api";
import { createRouteNodeSource } from "@real-router/sources";
import { flushPromises } from "@vue/test-utils";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { defineComponent, h, ref, nextTick } from "vue";

import { Link } from "../../src/components/Link";
import { useRoute } from "../../src/composables/useRoute";
import { useRouteNode } from "../../src/composables/useRouteNode";
import { useRouterTransition } from "../../src/composables/useRouterTransition";
import {
  countLiveSubscriptions,
  createStressRouter,
  mountWithProvider,
  takeHeapSnapshot,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";

/**
 * Renders a consumer of node `index` takes along `path`, the route indices the
 * router visits: one at mount, then one each time its node turns active or
 * inactive.
 */
function expectedRenders(path: number[], index: number): number {
  return (
    1 +
    path
      .slice(1)
      .filter((to, step) => (to === index) !== (path[step] === index)).length
  );
}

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

    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md). A listener the node source keeps
    // after its consumer unmounts adds too little to this reading to cross
    // it; tests/functional/useRefFromSource.test.ts and
    // tests/functional/useRouteNode.test.ts count the release.
    expect(heapAfter - heapBefore).toBeLessThan(18 * MB);
  });

  it("3.2: mount/unmount useRoute × 2000 cycles — the provider keeps no route listener", () => {
    const RouteConsumer = defineComponent({
      name: "RouteConsumer",
      setup() {
        useRoute();

        return () => h("div");
      },
    });

    const cycle = (): void => {
      mountWithProvider(router, () => h(RouteConsumer)).unmount();
    };

    // The first cycles pay one-time costs that the reading must not carry,
    // the code V8 optimizes after thousands of calls among them.
    for (let i = 0; i < 4000; i++) {
      cycle();
    }

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 2000; i++) {
      cycle();
    }

    const heapAfter = takeHeapSnapshot();

    // Catches a route listener the provider keeps after it unmounts: its route
    // source stays on the router. The line sits between max(3× the healthy
    // maximum, 256 KB) and a third of the delta with that leak, both over the
    // whole stress suite (root CLAUDE.md).
    expect(heapAfter - heapBefore).toBeLessThan(0.5 * MB);
  });

  it("3.3: 50 components mount → navigate × 10 → unmount → remount → navigate × 10 — each follows its node before and after the remount", async () => {
    const renderCounts: number[] = Array.from({ length: 50 }, () => 0);

    const consumers = Array.from({ length: 50 }, (_, i) => {
      const index = i;

      return defineComponent({
        name: `Consumer${i}`,
        setup() {
          const { route } = useRouteNode(`route${i}`);

          return () => {
            renderCounts[index]++;

            return h("div", route.value?.name ?? "none");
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

    const firstPath = Array.from({ length: 11 }, (_, i) => i);

    expect(renderCounts).toStrictEqual(
      renderCounts.map((_, i) => expectedRenders(firstPath, i)),
    );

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

    const secondPath = [10, ...Array.from({ length: 10 }, (_, i) => i)];

    expect(renderCounts).toStrictEqual(
      renderCounts.map((_, i) => expectedRenders(secondPath, i)),
    );

    wrapper2.unmount();
  });

  it("3.4: conditional toggle 20 useRouteNode × 100 — hidden consumers release their router subscriptions", async () => {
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

    const live = countLiveSubscriptions(router);

    mountWithProvider(router, () => h(Toggle));

    for (let i = 0; i < 100; i++) {
      showRef.value = !showRef.value;
      await nextTick();
    }

    // Shown after an even number of toggles: the provider's route source and
    // one source for each of the 20 nodes hold the router.
    expect(live()).toBe(1 + 20);

    showRef.value = false;
    await nextTick();

    // Hidden, the node sources lost their last listener and let go.
    expect(live()).toBe(1);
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

    // route0 at mount, then route1..route5: each of those nodes rendered
    // active once.
    expect(renderCounts).toStrictEqual(
      renderCounts.map((_, i) => (i <= 5 ? 1 : 0)),
    );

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

    // Lower bounds only: a node source keeps the route it showed before
    // stop() (#3167), so route5's consumer does not render again.
    renderCounts.forEach((count, i) => {
      expect(count).toBeGreaterThanOrEqual(countsAfterFirstPhase[i]);
    });

    const totalAfter = renderCounts.reduce((a, b) => a + b, 0);
    const totalBefore = countsAfterFirstPhase.reduce((a, b) => a + b, 0);

    expect(totalAfter).toBeGreaterThan(totalBefore);
  });

  it("3.6: mount/unmount Link × 200 cycles — no router subscription survives, Link navigates after cycles", async () => {
    const live = countLiveSubscriptions(router);

    for (let i = 0; i < 200; i++) {
      const wrapper = mountWithProvider(router, () =>
        h(Link, { routeName: "route0" }, { default: () => "L" }),
      );

      wrapper.unmount();
    }

    // The provider's route source and the Link's active-name selector let go
    // of the router when their last listener leaves.
    expect(live()).toBe(0);

    const wrapper = mountWithProvider(router, () =>
      h(
        Link,
        { routeName: "route1", activeClassName: "active" },
        { default: () => "go" },
      ),
    );

    const link = wrapper.find("a");

    await link.trigger("click");
    await nextTick();
    await flushPromises();

    expect(router.getState()?.name).toBe("route1");
    expect(link.classes()).toContain("active");

    wrapper.unmount();
  });

  it("3.7: mount/unmount useRouterTransition × 200 cycles — a consumer mounted after them follows a transition", async () => {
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

    let release: (allowed: boolean) => void = () => {};

    getLifecycleApi(router).addActivateGuard(
      "route1",
      () => () =>
        new Promise<boolean>((resolve) => {
          release = resolve;
        }),
    );

    const wrapper = mountWithProvider(router, () => h(TransitionConsumer));

    expect(wrapper.text()).toBe("false");

    const navigation = router.navigate("route1");

    await nextTick();

    expect(wrapper.text()).toBe("true");

    release(true);
    await navigation;
    await nextTick();

    expect(wrapper.text()).toBe("false");
    expect(router.getState()?.name).toBe("route1");

    wrapper.unmount();
  });

  it("3.8: navigate during teardown — no errors, the router lands on the last navigation and a later consumer shows it", async () => {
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

    // The last cycle navigated to route1.
    expect(router.getState()?.name).toBe("route1");

    const LaterConsumer = defineComponent({
      name: "LaterConsumer",
      setup() {
        const { route } = useRouteNode("route1");

        return () => h("div", route.value?.name ?? "none");
      },
    });

    const wrapper = mountWithProvider(router, () => h(LaterConsumer));

    await nextTick();
    await flushPromises();

    expect(wrapper.text()).toBe("route1");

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

    const routerLive = countLiveSubscriptions(router);
    const nodeLive = countLiveSubscriptions(createRouteNodeSource(router, ""));

    const wrapper = mountWithProvider(router, () => h(NodeConsumer));

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 10_000; i++) {
      await router.navigate(`route${(i % 49) + 1}`);
    }

    await nextTick();
    await flushPromises();

    const heapAfter = takeHeapSnapshot();

    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md). The counts below hold the
    // listeners.
    expect(heapAfter - heapBefore).toBeLessThan(4 * MB);

    // The provider's route source and the root node's source hold the router;
    // the consumer holds the node source. The navigations add no listener.
    expect(routerLive()).toBe(2);
    expect(nodeLive()).toBe(1);

    // The last navigation went to route4.
    expect(router.getState()?.name).toBe("route4");
    expect(wrapper.text()).toBe("route4");

    wrapper.unmount();
  });
});
