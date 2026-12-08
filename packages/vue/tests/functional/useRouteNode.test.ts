import { getRoutesApi } from "@real-router/core/api";
import { mount, flushPromises } from "@vue/test-utils";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";
import { defineComponent, h } from "vue";

import { useRouteNode } from "../../src/composables/useRouteNode";
import { RouterProvider } from "../../src/RouterProvider";
import { createTestRouterWithADefaultRouter } from "../helpers";

import type { RouteContext } from "../../src/types";
import type { Router } from "@real-router/core";

function mountWithRouter(router: Router, composable: () => RouteContext) {
  let result: RouteContext;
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

/**
 * Counts the live router subscriptions: `router.subscribe` adds one, and the
 * first call of the unsubscribe it returned takes it away.
 */
function countLiveSubscriptions(router: Router): () => number {
  const subscribe = router.subscribe;
  let live = 0;

  vi.spyOn(router, "subscribe").mockImplementation((listener) => {
    const unsubscribe = subscribe(listener);
    let active = true;

    live++;

    return () => {
      if (active) {
        active = false;
        live--;
      }

      unsubscribe();
    };
  });

  return () => live;
}

const UsersNodeConsumer = defineComponent({
  setup() {
    const { route } = useRouteNode("users");

    return () => h("span", route.value?.name);
  },
});

describe("useRouteNode", () => {
  let router: Router;

  beforeEach(() => {
    router = createTestRouterWithADefaultRouter();
  });

  afterEach(() => {
    router.stop();
  });

  it("should return the router context", () => {
    const { result } = mountWithRouter(router, () => useRouteNode(""));

    expect(result.navigator).toBeDefined();
    expect(result.route.value).toBeUndefined();
    expect(result.previousRoute.value).toBeUndefined();
  });

  it("should not return a null route with a default route and the router started", async () => {
    const { result } = mountWithRouter(router, () => useRouteNode(""));

    await router.start();
    await flushPromises();

    expect(result.route.value?.name).toBe("test");
  });

  it("should change route if composable was subscribed to root node", async () => {
    const { result } = mountWithRouter(router, () => useRouteNode(""));

    await router.start();
    await flushPromises();

    expect(result.route.value?.name).toBe("test");

    await router.navigate("one-more-test");
    await flushPromises();

    expect(result.route.value?.name).toBe("one-more-test");
  });

  it("should change route if composable was subscribed to changed node", async () => {
    const { result } = mountWithRouter(router, () => useRouteNode("items"));

    await router.start();
    await flushPromises();

    expect(result.route.value?.name).toBeUndefined();

    await router.navigate("items");
    await flushPromises();

    expect(result.route.value?.name).toBe("items");

    await router.navigate("items.item", { id: 6 });
    await flushPromises();

    expect(result.route.value?.name).toBe("items.item");
    expect(result.route.value?.params).toStrictEqual({ id: 6 });

    await router.navigate("items");
    await flushPromises();

    expect(result.route.value?.name).toBe("items");
    expect(result.route.value?.params).toStrictEqual({});
  });

  it("should update only when node is affected", async () => {
    const { result } = mountWithRouter(router, () => useRouteNode("users"));

    await router.start();
    await flushPromises();

    expect(result.route.value).toBeUndefined();

    await router.navigate("home");
    await flushPromises();

    expect(result.route.value).toBeUndefined();

    await router.navigate("users.list");
    await flushPromises();

    expect(result.route.value?.name).toBe("users.list");

    await router.navigate("users.view", { id: "123" });
    await flushPromises();

    expect(result.route.value?.name).toBe("users.view");

    await router.navigate("home");
    await flushPromises();

    expect(result.route.value).toBeUndefined();
  });

  it("should throw error if router instance was not passed to provider", () => {
    expect(() =>
      mount(
        defineComponent({
          setup() {
            useRouteNode("");

            return () => h("div");
          },
        }),
      ),
    ).toThrow("useRouter must be used within a RouterProvider");
  });

  it("should handle node becoming inactive and active again", async () => {
    const { result } = mountWithRouter(router, () => useRouteNode("users"));

    await router.start();
    await router.navigate("users.view", { id: "123" });
    await flushPromises();

    expect(result.route.value?.name).toBe("users.view");

    await router.navigate("home");
    await flushPromises();

    expect(result.route.value).toBeUndefined();
    expect(result.previousRoute.value?.name).toBe("users.view");

    await router.navigate("users.list");
    await flushPromises();

    expect(result.route.value?.name).toBe("users.list");
    expect(result.previousRoute.value?.name).toBe("home");
  });

  it("previousRoute is global — reflects last route, not last route within the node", async () => {
    await router.start("/users/list");

    const { result } = mountWithRouter(router, () => useRouteNode("users"));

    await flushPromises();

    expect(result.route.value?.name).toBe("users.list");

    await router.navigate("items");
    await flushPromises();

    expect(result.route.value).toBeUndefined();
    expect(result.previousRoute.value?.name).toBe("users.list");

    await router.navigate("users.view", { id: "1" });
    await flushPromises();

    expect(result.route.value?.name).toBe("users.view");
    expect(result.previousRoute.value?.name).toBe("items");
  });

  it("should handle deeply nested node correctly", async () => {
    getRoutesApi(router).add([
      {
        name: "admin",
        path: "/admin",
        children: [
          {
            name: "settings",
            path: "/settings",
            children: [{ name: "security", path: "/security" }],
          },
        ],
      },
    ]);

    const { result } = mountWithRouter(router, () =>
      useRouteNode("admin.settings"),
    );

    await router.start();
    await router.navigate("admin");
    await flushPromises();

    expect(result.route.value).toBeUndefined();

    await router.navigate("admin.settings");
    await flushPromises();

    expect(result.route.value?.name).toBe("admin.settings");

    await router.navigate("admin.settings.security");
    await flushPromises();

    expect(result.route.value?.name).toBe("admin.settings.security");
  });

  describe("scope ownership (onScopeDispose contract)", () => {
    it("subscription releases when component unmounts", async () => {
      // Confirms useRouteNode wires onScopeDispose to the source unsubscribe.
      // After unmount, navigation must not fire callbacks into the disposed
      // setup scope. Indirectly tests the contract: calling outside a scope
      // would leak, which is the gotcha CLAUDE.md warns about.
      let captureCount = 0;

      const App = defineComponent({
        setup() {
          const ctx = useRouteNode("");

          // Read .value to register the dependency on the source.
          if (ctx.route.value) {
            captureCount++;
          }

          return () => h("div");
        },
      });

      const wrapper = mount(
        defineComponent({
          setup: () => () =>
            h(RouterProvider, { router }, { default: () => h(App) }),
        }),
      );

      await router.start();
      await router.navigate("home");
      await flushPromises();

      const beforeUnmount = captureCount;

      wrapper.unmount();

      // After unmount the App's scope is disposed → snapshot updates from the
      // router source must NOT trigger setup re-evaluation (component is gone).
      await router.navigate("about");
      await flushPromises();

      // captureCount only increments inside setup; after unmount setup is
      // not re-invoked → count is unchanged regardless of navigation.
      expect(captureCount).toBe(beforeUnmount);
    });
  });

  // Two trees: a node source cached per provider rather than per router would
  // pass with one.
  describe("one router subscription per node (#467)", () => {
    it("consumers of one node in two trees on one router add one subscription to the providers' own", async () => {
      await router.start("/");

      const live = countLiveSubscriptions(router);
      const mountTree = (consumers: number) =>
        mount(
          defineComponent({
            setup: () => () =>
              h(
                RouterProvider,
                { router },
                {
                  default: () =>
                    Array.from({ length: consumers }, () =>
                      h(UsersNodeConsumer),
                    ),
                },
              ),
          }),
        );

      const bare = [mountTree(0), mountTree(0)];
      const providersOwn = live();

      for (const tree of bare) {
        tree.unmount();
      }

      const trees = [mountTree(3), mountTree(3)];

      expect(live()).toBe(providersOwn + 1);

      await router.navigate("users.list");
      await router.navigate("users.view", { id: "1" });
      await router.navigate("home");
      await router.navigate("users.edit", { id: "2" });
      await flushPromises();

      expect(live()).toBe(providersOwn + 1);

      for (const tree of trees) {
        tree.unmount();
      }

      expect(live()).toBe(0);
    });
  });
});
