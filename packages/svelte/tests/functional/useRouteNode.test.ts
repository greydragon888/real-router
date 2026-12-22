import { getNavigator } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { render } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import {
  createTestRouterWithADefaultRouter,
  renderWithRouter,
} from "../helpers";
import RouteNodeCapture from "../helpers/RouteNodeCapture.svelte";
import RouteNodeTree from "../helpers/RouteNodeTree.svelte";

import type { Router } from "@real-router/core";
import type { RouteContext } from "@real-router/svelte";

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

describe("useRouteNode", () => {
  let router: Router;

  beforeEach(() => {
    router = createTestRouterWithADefaultRouter();
  });

  afterEach(() => {
    router.stop();
  });

  it("should return the router context", () => {
    let result: RouteContext | undefined;

    renderWithRouter(router, RouteNodeCapture, {
      nodeName: "",
      onCapture: (r: RouteContext) => {
        result = r;
      },
    });

    expect(result!.navigator).toBe(getNavigator(router));
    expect(result!.route.current).toBeUndefined();
    expect(result!.previousRoute.current).toBeUndefined();
  });

  it("should not return a null route with a default route and the router started", async () => {
    let result: RouteContext | undefined;

    renderWithRouter(router, RouteNodeCapture, {
      nodeName: "",
      onCapture: (r: RouteContext) => {
        result = r;
      },
    });

    await router.start();
    flushSync();

    expect(result!.route.current?.name).toStrictEqual("test");
  });

  it("should change route if composable was subscribed to root node", async () => {
    let result: RouteContext | undefined;

    renderWithRouter(router, RouteNodeCapture, {
      nodeName: "",
      onCapture: (r: RouteContext) => {
        result = r;
      },
    });

    await router.start();
    flushSync();

    expect(result!.route.current?.name).toStrictEqual("test");

    await router.navigate("one-more-test");
    flushSync();

    expect(result!.route.current?.name).toStrictEqual("one-more-test");
  });

  it("should change route if composable was subscribed to changed node", async () => {
    let result: RouteContext | undefined;

    renderWithRouter(router, RouteNodeCapture, {
      nodeName: "items",
      onCapture: (r: RouteContext) => {
        result = r;
      },
    });

    await router.start();
    flushSync();

    expect(result!.route.current?.name).toBeUndefined();

    await router.navigate("items");
    flushSync();

    expect(result!.route.current?.name).toStrictEqual("items");

    await router.navigate("items.item", { id: 6 });
    flushSync();

    expect(result!.route.current?.name).toStrictEqual("items.item");
    expect(result!.route.current?.params).toStrictEqual({ id: 6 });

    await router.navigate("items");
    flushSync();

    expect(result!.route.current?.name).toStrictEqual("items");
    expect(result!.route.current?.params).toStrictEqual({});
  });

  it("should update only when node is affected", async () => {
    let result: RouteContext | undefined;

    renderWithRouter(router, RouteNodeCapture, {
      nodeName: "users",
      onCapture: (r: RouteContext) => {
        result = r;
      },
    });

    await router.start();
    flushSync();

    expect(result!.route.current).toBeUndefined();

    await router.navigate("home");
    flushSync();

    expect(result!.route.current).toBeUndefined();

    await router.navigate("users.list");
    flushSync();

    expect(result!.route.current?.name).toBe("users.list");

    await router.navigate("users.view", { id: "123" });
    flushSync();

    expect(result!.route.current?.name).toBe("users.view");

    await router.navigate("home");
    flushSync();

    expect(result!.route.current).toBeUndefined();
  });

  it("should handle node becoming inactive and active again", async () => {
    let result: RouteContext | undefined;

    renderWithRouter(router, RouteNodeCapture, {
      nodeName: "users",
      onCapture: (r: RouteContext) => {
        result = r;
      },
    });

    await router.start();
    await router.navigate("users.view", { id: "123" });
    flushSync();

    expect(result!.route.current?.name).toBe("users.view");

    await router.navigate("home");
    flushSync();

    expect(result!.route.current).toBeUndefined();
    expect(result!.previousRoute.current?.name).toBe("users.view");

    await router.navigate("users.list");
    flushSync();

    expect(result!.route.current?.name).toBe("users.list");
    expect(result!.previousRoute.current?.name).toBe("home");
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

    let result: RouteContext | undefined;

    renderWithRouter(router, RouteNodeCapture, {
      nodeName: "admin.settings",
      onCapture: (r: RouteContext) => {
        result = r;
      },
    });

    await router.start();
    await router.navigate("admin");
    flushSync();

    expect(result!.route.current).toBeUndefined();

    await router.navigate("admin.settings");
    flushSync();

    expect(result!.route.current?.name).toBe("admin.settings");

    await router.navigate("admin.settings.security");
    flushSync();

    expect(result!.route.current?.name).toBe("admin.settings.security");
  });

  it("should throw error if router instance was not passed to provider", () => {
    expect(() =>
      renderWithRouter(undefined as unknown as Router, RouteNodeCapture, {
        nodeName: "",
        onCapture: () => {},
      }),
    ).toThrow();
  });

  // Documents gotcha #9 from CLAUDE.md: previousRoute is GLOBAL, not node-scoped.
  // After navigating users.list → items → users.view, previousRoute observed by
  // useRouteNode("users") must equal "items" (the last global route), NOT "users.list".
  it("should expose the global previous route, not the previous route within the node scope", async () => {
    let result: RouteContext | undefined;

    renderWithRouter(router, RouteNodeCapture, {
      nodeName: "users",
      onCapture: (r: RouteContext) => {
        result = r;
      },
    });

    await router.start();
    await router.navigate("users.list");
    flushSync();

    expect(result!.route.current?.name).toBe("users.list");

    await router.navigate("items");
    flushSync();

    // Node "users" deactivated; previous remains the last route the node observed.
    expect(result!.route.current).toBeUndefined();

    await router.navigate("users.view", { id: "42" });
    flushSync();

    // Critical: previousRoute reflects the global previous route ("items"),
    // NOT the previous "users.*" route ("users.list").
    expect(result!.route.current?.name).toBe("users.view");
    expect(result!.previousRoute.current?.name).toBe("items");
  });

  // Last of the cells that start the router from the URL: it leaves the
  // address on /users/1.
  it("keeps one route and one previousRoute object for the consumer's life", async () => {
    let result!: RouteContext;

    renderWithRouter(router, RouteNodeCapture, {
      nodeName: "users",
      onCapture: (r: RouteContext) => {
        result = r;
      },
    });

    const { route, previousRoute } = result;

    await router.start("/home");
    await router.navigate("users.view", { id: "1" });
    flushSync();

    expect({
      sameRoute: result.route === route,
      samePreviousRoute: result.previousRoute === previousRoute,
      route: route.current?.name,
      previousRoute: previousRoute.current?.name,
    }).toStrictEqual({
      sameRoute: true,
      samePreviousRoute: true,
      route: "users.view",
      previousRoute: "home",
    });
  });

  // Two trees: a node source cached per provider rather than per router would
  // pass with one.
  describe("one router subscription per node (#467)", () => {
    it("consumers of one node in two trees on one router add one subscription to the providers' own", async () => {
      await router.start("/");

      const live = countLiveSubscriptions(router);
      const mountTree = (consumers: number): ReturnType<typeof render> =>
        render(RouteNodeTree, {
          props: { router, nodeName: "users", consumers },
        });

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
      flushSync();

      expect(live()).toBe(providersOwn + 1);

      for (const tree of trees) {
        tree.unmount();
      }

      expect(live()).toBe(0);
    });
  });
});
