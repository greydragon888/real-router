import { flushPromises } from "@vue/test-utils";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { defineComponent, h, ref, nextTick } from "vue";

import { useRoute } from "../../src/composables/useRoute";
import { useRouteNode } from "../../src/composables/useRouteNode";
import {
  countLiveSubscriptions,
  createStressRouter,
  mountWithProvider,
  navigateSequentially,
  roundRobinRoutes,
} from "./helpers";

import type { Router } from "@real-router/core";

describe("subscription-fanout stress tests (Vue)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(50);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("1.1: 50 useRouteNode on different nodes + 100 navigations — each re-renders only when its node is navigated to", async () => {
    const renderCounts: number[] = Array.from({ length: 50 }, () => 0);

    const subscribers = Array.from({ length: 50 }, (_, i) => {
      const index = i;

      return defineComponent({
        name: `Sub${i}`,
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

    mountWithProvider(router, () =>
      subscribers.map((Sub, i) => h(Sub, { key: i })),
    );

    const countsAfterMount = [...renderCounts];

    await router.navigate("users.list");
    await nextTick();
    await flushPromises();

    const routeNames = Array.from({ length: 50 }, (_, i) => `route${i}`);
    const sequence = roundRobinRoutes(routeNames, 100);

    await navigateSequentially(
      router,
      sequence.map((name) => ({ name })),
    );

    // 100 navs round-robin over 50 routes → each route activates exactly 2x.
    // Each activation calls render → renderCounts[i] increments by 2 (the
    // deactivation render also fires, but is gated by `if (route.value)`).
    for (let i = 0; i < 50; i++) {
      const delta = renderCounts[i] - countsAfterMount[i];

      expect(delta).toBe(2);
    }
  });

  it("1.2: 20 useRoute + 30 useRouteNode('') consumers + 100 navigations — each re-renders on every navigation", async () => {
    await router.navigate("users.list");
    await nextTick();
    await flushPromises();

    let routeRenders = 0;
    let rootNodeRenders = 0;

    const RouteConsumer = defineComponent({
      name: "RouteConsumer",
      setup() {
        const { route } = useRoute();

        return () => {
          // Read .value to register the watch dependency.
          // eslint-disable-next-line @typescript-eslint/no-unused-expressions
          route.value;
          routeRenders++;

          return h("div");
        };
      },
    });

    const RootNodeConsumer = defineComponent({
      name: "RootNodeConsumer",
      setup() {
        const { route } = useRouteNode("");

        return () => {
          if (route.value) {
            rootNodeRenders++;
          }

          return h("div");
        };
      },
    });

    mountWithProvider(router, () => [
      ...Array.from({ length: 20 }, (_, i) =>
        h(RouteConsumer, { key: `r-${i}` }),
      ),
      ...Array.from({ length: 30 }, (_, i) =>
        h(RootNodeConsumer, { key: `n-${i}` }),
      ),
    ]);

    const routeAfterMount = routeRenders;
    const rootAfterMount = rootNodeRenders;

    const routeNames = Array.from({ length: 10 }, (_, i) => `route${i}`);
    const sequence = roundRobinRoutes(routeNames, 100);

    await navigateSequentially(
      router,
      sequence.map((name) => ({ name })),
    );

    expect(routeRenders - routeAfterMount).toBe(20 * 100);
    expect(rootNodeRenders - rootAfterMount).toBe(30 * 100);
  });

  it("1.3: 30 useRouteNode('users') effects fire only during users navigations", async () => {
    const effectCounts: number[] = Array.from({ length: 30 }, () => 0);

    const subscribers = Array.from({ length: 30 }, (_, i) => {
      const index = i;

      return defineComponent({
        name: `UsersSub${i}`,
        setup() {
          const { route } = useRouteNode("users");

          return () => {
            if (route.value) {
              effectCounts[index]++;
            }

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

    // Reset after mount
    const countsAfterMount = [...effectCounts];

    // Navigate to non-users routes — effects should NOT fire
    await router.navigate("route1");
    await nextTick();
    await flushPromises();

    await router.navigate("route2");
    await nextTick();
    await flushPromises();

    await router.navigate("route3");
    await nextTick();
    await flushPromises();

    const countsAfterNonUsers = [...effectCounts];

    // No additional renders for non-users navigations
    for (let i = 0; i < 30; i++) {
      expect(countsAfterNonUsers[i]).toBe(countsAfterMount[i]);
    }

    // Navigate to users.list — all 30 effects should fire
    await router.navigate("users.list");
    await nextTick();
    await flushPromises();

    for (let i = 0; i < 30; i++) {
      expect(effectCounts[i]).toBeGreaterThan(countsAfterNonUsers[i]);
    }

    const countsAfterUsersList = [...effectCounts];

    // Navigate within users subtree — effects fire again
    await router.navigate("users.view", { id: "42" });
    await nextTick();
    await flushPromises();

    for (let i = 0; i < 30; i++) {
      expect(effectCounts[i]).toBeGreaterThan(countsAfterUsersList[i]);
    }

    const countsAfterUsersView = [...effectCounts];

    // Navigate away from users — effects fire (node deactivation)
    await router.navigate("route5");
    await nextTick();
    await flushPromises();

    // After navigating away, the node becomes inactive, so route.value is undefined.
    // The render still fires but with route.value undefined (no increment due to guard).
    // Navigate to more non-users routes — should NOT fire
    await router.navigate("route6");
    await nextTick();
    await flushPromises();

    await router.navigate("route7");
    await nextTick();
    await flushPromises();

    // effectCounts should not have grown beyond what deactivation caused
    for (let i = 0; i < 30; i++) {
      expect(effectCounts[i]).toBe(countsAfterUsersView[i]);
    }
  });

  it("1.4: mount/unmount 10 components concurrently with navigation — hidden consumers keep no router subscription", async () => {
    let errorThrown: unknown = null;

    const showRef = ref(true);

    const NodeComp = defineComponent({
      name: "NodeComp",
      props: { nodeName: { type: String, required: true } },
      setup(props) {
        useRouteNode(props.nodeName);

        return () => h("div");
      },
    });

    const Toggle = defineComponent({
      name: "Toggle",
      setup() {
        return () =>
          h("div", [
            showRef.value
              ? Array.from({ length: 10 }, (_, i) => {
                  const key = i;
                  const nodeName = `route${i % 5}`;

                  return h(NodeComp, { key, nodeName });
                })
              : null,
          ]);
      },
    });

    const live = countLiveSubscriptions(router);

    mountWithProvider(router, () => h(Toggle));

    try {
      for (let i = 0; i < 10; i++) {
        showRef.value = !showRef.value;
        await nextTick();
        await router.navigate(`route${(i % 5) + 1}`);
        await nextTick();
        await flushPromises();
      }
    } catch (error) {
      errorThrown = error;
    }

    expect(errorThrown).toBeNull();

    // Ten toggles leave the consumers shown: the provider's route source and
    // one node source per distinct name (route0..route4) hold a subscription.
    expect(live()).toBe(1 + 5);

    showRef.value = false;
    await nextTick();

    // Hidden, the node sources lost their last listener and let go.
    expect(live()).toBe(1);
  });
});
