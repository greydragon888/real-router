import { getRoutesApi } from "@real-router/core/api";
import { createRouteNodeSource } from "@real-router/sources";
import { render, renderHook, act } from "@testing-library/react";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { RouterProvider, useRouteNode } from "@real-router/react";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { FC, PropsWithChildren } from "react";

const wrapper: FC<PropsWithChildren<{ router: Router }>> = ({
  children,
  router,
}) => <RouterProvider router={router}>{children}</RouterProvider>;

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

const UsersNodeConsumer: FC = () => (
  <span>{useRouteNode("users").route?.name}</span>
);

describe("useRouteNode", () => {
  let router: Router;

  beforeEach(() => {
    router = createTestRouterWithADefaultRouter();
  });

  afterEach(() => {
    router.stop();
  });

  it("should return the router", () => {
    const { result } = renderHook(() => useRouteNode(""), {
      wrapper: (props) => wrapper({ ...props, router }),
    });

    expect(result.current.navigator.navigate).toBe(router.navigate);
    expect(result.current.navigator.getState).toBe(router.getState);
    expect(result.current.navigator.isActiveRoute).toBe(router.isActiveRoute);
    expect(result.current.navigator.canNavigateTo).toBe(router.canNavigateTo);
    expect(result.current.navigator.subscribe).toBe(router.subscribe);
    expect(result.current.navigator.subscribeLeave).toBe(router.subscribeLeave);
    expect(result.current.navigator.isLeaveApproved).toBe(
      router.isLeaveApproved,
    );
  });

  it("should not return a null route with a default route and the router started", async () => {
    const { result } = renderHook(() => useRouteNode(""), {
      wrapper: (props) => wrapper({ ...props, router }),
    });

    await act(async () => {
      await router.start();
    });

    expect(result.current.route?.name).toStrictEqual("test");
  });

  it("should change route if hook was subscribed to root node", async () => {
    const { result } = renderHook(() => useRouteNode(""), {
      wrapper: (props) => wrapper({ ...props, router }),
    });

    await act(async () => {
      await router.start();
    });

    expect(result.current.route?.name).toStrictEqual("test");

    await act(async () => {
      await router.navigate("one-more-test");
    });

    expect(result.current.route?.name).toStrictEqual("one-more-test");
  });

  it("should change route if hook was subscribed to changed node", async () => {
    const { result } = renderHook(() => useRouteNode("items"), {
      wrapper: (props) => wrapper({ ...props, router }),
    });

    await act(async () => {
      await router.start();
    });

    expect(result.current.route?.name).toBeUndefined();

    await act(async () => {
      await router.navigate("items");
    });

    expect(result.current.route?.name).toStrictEqual("items");

    await act(async () => {
      await router.navigate("items.item", { id: 6 });
    });

    expect(result.current.route?.name).toStrictEqual("items.item");
    expect(result.current.route?.params).toStrictEqual({ id: 6 });

    await act(async () => {
      await router.navigate("items");
    });

    expect(result.current.route?.name).toStrictEqual("items");
    expect(result.current.route?.params).toStrictEqual({});
  });

  it("should update only when node is affected", async () => {
    const { result } = renderHook(() => useRouteNode("users"), {
      wrapper: (props) => wrapper({ ...props, router }),
    });

    await act(async () => {
      await router.start();
    });

    expect(result.current.route).toBeUndefined();

    await act(async () => {
      await router.navigate("home");
    });

    expect(result.current.route).toBeUndefined();

    await act(async () => {
      await router.navigate("users.list");
    });

    expect(result.current.route?.name).toBe("users.list");

    await act(async () => {
      await router.navigate("users.view", { id: "123" });
    });

    expect(result.current.route?.name).toBe("users.view");

    await act(async () => {
      await router.navigate("home");
    });

    expect(result.current.route).toBeUndefined();
  });

  it("should return stable reference when nothing changes", async () => {
    await act(async () => {
      await router.start();
    });

    // Test with root node ("")
    const { result: rootResult, rerender: rerenderRoot } = renderHook(
      () => useRouteNode(""),
      {
        wrapper: (props) => wrapper({ ...props, router }),
      },
    );

    const firstRootResult = rootResult.current;

    rerenderRoot();

    expect(rootResult.current).toBe(firstRootResult);

    // Test with specific node ("users")
    const { result: nodeResult, rerender: rerenderNode } = renderHook(
      () => useRouteNode("users"),
      {
        wrapper: (props) => wrapper({ ...props, router }),
      },
    );

    const firstNodeResult = nodeResult.current;

    rerenderNode();

    expect(nodeResult.current).toBe(firstNodeResult);
  });

  it("should throw error if router instance was not passed to provider", () => {
    expect(() => renderHook(() => useRouteNode(""))).toThrow(
      "useRouter must be used within a RouterProvider",
    );
  });

  describe("shouldUpdateNode behavior", () => {
    it("should handle navigation between unrelated nodes", async () => {
      const { result } = renderHook(() => useRouteNode("items"), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      await act(async () => {
        await router.start();
      });

      // Navigate to items.item
      await act(() => router.navigate("items.item", { id: "1" }));

      expect(result.current.route?.name).toBe("items.item");

      // Navigate to users.list (unrelated node)
      await act(() => router.navigate("users.list"));

      // items node should become inactive
      expect(result.current.route).toBeUndefined();

      // Navigate back to items.edit
      await act(() => router.navigate("items.item", { id: "2" }));

      // items node should become active again
      expect(result.current.route?.name).toBe("items.item");
      expect(result.current.route?.params).toStrictEqual({ id: "2" });
    });

    it("should update node when parameters change", async () => {
      const { result } = renderHook(() => useRouteNode("users"), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      await act(async () => {
        await router.start();
      });

      // Navigate to users.view with id=1
      await act(() => router.navigate("users.view", { id: "1" }));

      expect(result.current.route?.name).toBe("users.view");
      expect(result.current.route?.params).toStrictEqual({ id: "1" });

      // Navigate to users.view with id=2
      await act(() => router.navigate("users.view", { id: "2" }));

      expect(result.current.route?.name).toBe("users.view");
      expect(result.current.route?.params).toStrictEqual({ id: "2" });
      expect(result.current.previousRoute?.name).toBe("users.view");
      expect(result.current.previousRoute?.params).toStrictEqual({ id: "1" });
    });

    it("should fire a fresh snapshot on reload (#605, transition.reload bypasses dedupe)", async () => {
      const { result } = renderHook(() => useRouteNode("users"), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      await act(async () => {
        await router.start();
      });

      await act(() => router.navigate("users.list"));

      const initialRoute = result.current.route;

      // Navigate to same route with reload: true.
      await act(() =>
        router.navigate("users.list", {}, undefined, { reload: true }),
      );

      // Reload is the user's explicit non-idempotent signal — observers
      // see fresh refs so they react to context changes (e.g. data
      // refreshed by `invalidate(router, "data")` + reload).
      expect(result.current.route?.name).toBe("users.list");
      expect(result.current.route).not.toBe(initialRoute);
      expect(result.current.route?.path).toBe(initialRoute?.path);
    });
  });

  describe("Root node edge cases", () => {
    it("should handle root node with undefined state", () => {
      // Router not started yet
      const { result } = renderHook(() => useRouteNode(""), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      expect(result.current.route).toBeUndefined();
      expect(result.current.previousRoute).toBeUndefined();
      expect(result.current.navigator.navigate).toBe(router.navigate);
    });

    it("should handle root node when navigating to non-existent route", async () => {
      const { result } = renderHook(() => useRouteNode(""), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      await act(async () => {
        await router.start();
      });

      const initialRoute = result.current.route;
      const errorHandler = vi.fn<(err: unknown) => void>();

      await act(async () => {
        await router.navigate("non-existent-route").catch(errorHandler);
      });

      // Navigation MUST reject — otherwise the whole premise of "handle gracefully" is bogus.
      expect(errorHandler).toHaveBeenCalledTimes(1);
      expect(errorHandler).toHaveBeenCalledWith(
        expect.objectContaining({ code: expect.any(String) }),
      );

      // Root node keeps the previous valid route after the failed transition.
      expect(result.current.route).toBe(initialRoute);
    });

    it("should handle dynamic nodeName switching", async () => {
      let nodeName = "";

      const { result, rerender } = renderHook(
        ({ name }: { name: string }) => useRouteNode(name),
        {
          wrapper: (props) => wrapper({ ...props, router }),
          initialProps: { name: nodeName },
        },
      );

      await act(async () => {
        await router.start("/");
      });

      await act(async () => {
        await router.navigate("users.list");
      });

      // Root node should show users.list
      expect(result.current.route?.name).toBe("users.list");

      // Switch to users node
      nodeName = "users";
      rerender({ name: nodeName });

      expect(result.current.route?.name).toBe("users.list");

      // Switch back to root node
      nodeName = "";
      rerender({ name: nodeName });

      expect(result.current.route?.name).toBe("users.list");
    });
  });

  describe("Node activity and state", () => {
    it("should handle node becoming inactive and active again", async () => {
      const { result } = renderHook(() => useRouteNode("users"), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      await act(async () => {
        await router.start();
      });

      // Navigate to users.view
      await act(() => router.navigate("users.view", { id: "123" }));

      expect(result.current.route?.name).toBe("users.view");

      // Navigate to home (users becomes inactive)
      await act(() => router.navigate("home"));

      expect(result.current.route).toBeUndefined();
      expect(result.current.previousRoute?.name).toBe("users.view");

      // Navigate to users.list (users becomes active again)
      await act(() => router.navigate("users.list"));

      expect(result.current.route?.name).toBe("users.list");
      expect(result.current.previousRoute?.name).toBe("home");
    });

    it("should handle parallel nodes independently", async () => {
      const { result: usersResult } = renderHook(() => useRouteNode("users"), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      const { result: itemsResult } = renderHook(() => useRouteNode("items"), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      await act(async () => {
        await router.start("/");
      });

      // Navigate to users
      await act(async () => {
        await router.navigate("users.list");
      });

      expect(usersResult.current.route?.name).toBe("users.list");
      expect(itemsResult.current.route).toBeUndefined();

      // Navigate to items
      await act(() => router.navigate("items.item", { id: "1" }));

      expect(usersResult.current.route).toBeUndefined();
      expect(itemsResult.current.route?.name).toBe("items.item");

      // Navigate back to users
      await act(() => router.navigate("users.view", { id: "456" }));

      expect(usersResult.current.route?.name).toBe("users.view");
      expect(itemsResult.current.route).toBeUndefined();
    });

    it("should handle deeply nested node correctly", async () => {
      // Add deeply nested route for testing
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

      const { result } = renderHook(() => useRouteNode("admin.settings"), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      await act(async () => {
        await router.start();
      });

      // Navigate to different levels
      await act(() => router.navigate("admin"));

      // admin.settings should be inactive at admin level
      expect(result.current.route).toBeUndefined();

      await act(() => router.navigate("admin.settings"));

      expect(result.current.route?.name).toBe("admin.settings");

      await act(() => router.navigate("admin.settings.security"));

      // admin.settings should still be active for child route
      expect(result.current.route?.name).toBe("admin.settings.security");
    });
  });

  describe("Race conditions and synchronization", () => {
    it("should handle rapid nodeName switching", async () => {
      const { result, rerender } = renderHook(
        ({ name }: { name: string }) => useRouteNode(name),
        {
          wrapper: (props) => wrapper({ ...props, router }),
          initialProps: { name: "users" },
        },
      );

      await act(async () => {
        await router.start();
      });

      await act(() => router.navigate("users.list"));

      expect(result.current.route?.name).toBe("users.list");

      // Switch to items node
      rerender({ name: "items" });

      // Navigate to items to see the change
      await act(() => router.navigate("items.item", { id: "1" }));

      expect(result.current.route?.name).toBe("items.item");

      // Switch back to users node
      rerender({ name: "users" });

      // Navigate back to users
      await act(() => router.navigate("users.view", { id: "2" }));

      expect(result.current.route?.name).toBe("users.view");

      // Switch to root node
      rerender({ name: "" });

      // Root node shows current route
      expect(result.current.route?.name).toBe("users.view");
    });

    it("should handle multiple hooks for same node", async () => {
      const { result: result1 } = renderHook(() => useRouteNode("users"), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      const { result: result2 } = renderHook(() => useRouteNode("users"), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      const { result: result3 } = renderHook(() => useRouteNode("users"), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      await act(async () => {
        await router.start();
      });

      await act(() => router.navigate("users.list"));

      // All hooks should have the same values
      expect(result1.current.route?.name).toBe("users.list");
      expect(result2.current.route?.name).toBe("users.list");
      expect(result3.current.route?.name).toBe("users.list");

      await act(() => router.navigate("users.view", { id: "123" }));

      expect(result1.current.route?.name).toBe("users.view");
      expect(result2.current.route?.name).toBe("users.view");
      expect(result3.current.route?.name).toBe("users.view");

      // All should have same params
      expect(result1.current.route?.params).toStrictEqual({ id: "123" });
      expect(result2.current.route?.params).toStrictEqual({ id: "123" });
      expect(result3.current.route?.params).toStrictEqual({ id: "123" });
    });

    it("should handle nodeName change after navigation completes", async () => {
      const { result, rerender } = renderHook(
        ({ name }: { name: string }) => useRouteNode(name),
        {
          wrapper: (props) => wrapper({ ...props, router }),
          initialProps: { name: "users" },
        },
      );

      await act(async () => {
        await router.start();
      });

      // Navigate to users.list
      await act(() => router.navigate("users.list"));

      expect(result.current.route?.name).toBe("users.list");

      // Change nodeName to items and navigate
      rerender({ name: "items" });

      await act(() => router.navigate("items.item", { id: "1" }));

      // Should now show items route
      expect(result.current.route?.name).toBe("items.item");

      // Change back to users
      rerender({ name: "users" });

      // Navigate to users again
      await act(() => router.navigate("users.view", { id: "2" }));

      // Should show users route
      expect(result.current.route?.name).toBe("users.view");
    });
  });

  describe("previousRoute edge cases", () => {
    it("should have undefined previousRoute on start and global prior route on first node navigation", async () => {
      const { result } = renderHook(() => useRouteNode("users"), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      await act(async () => {
        await router.start("/"); // Pin to "/" → defaultRoute "test" for determinism
      });

      expect(result.current.previousRoute).toBeUndefined();

      // First navigation to users node
      await act(() => router.navigate("users.list"));

      expect(result.current.route?.name).toBe("users.list");
      // previousRoute is global: the state before users.list was the start state ("test")
      expect(result.current.previousRoute?.name).toBe("test");
    });

    it("should preserve previousRoute when leaving node", async () => {
      const { result } = renderHook(() => useRouteNode("users"), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      await act(async () => {
        await router.start();
      });

      await act(() => router.navigate("users.view", { id: "123" }));

      const routeWhenActive = result.current.route;

      // Leave users node
      await act(() => router.navigate("home"));

      // route should be undefined, but previousRoute should preserve last active route
      expect(result.current.route).toBeUndefined();
      expect(result.current.previousRoute?.name).toBe("users.view");
      expect(result.current.previousRoute).toStrictEqual(routeWhenActive);
    });

    it("should track previousRoute through navigation chain", async () => {
      const { result } = renderHook(() => useRouteNode("users"), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      await act(async () => {
        await router.start();
      });

      const chain: {
        route: string | undefined;
        previousRoute: string | undefined;
      }[] = [];

      // Navigation chain: users.list → users.view → users.edit → home
      await act(() => router.navigate("users.list"));

      chain.push({
        route: result.current.route?.name,
        previousRoute: result.current.previousRoute?.name,
      });

      await act(() => router.navigate("users.view", { id: "1" }));

      chain.push({
        route: result.current.route?.name,
        previousRoute: result.current.previousRoute?.name,
      });

      await act(() => router.navigate("users.edit", { id: "1" }));

      chain.push({
        route: result.current.route?.name,
        previousRoute: result.current.previousRoute?.name,
      });

      await act(() => router.navigate("home"));

      chain.push({
        route: result.current.route?.name,
        previousRoute: result.current.previousRoute?.name,
      });

      // Verify the chain - each step should have the correct route
      expect(chain[0]?.route).toBe("users.list");
      expect(chain[1]).toStrictEqual({
        route: "users.view",
        previousRoute: "users.list",
      });
      expect(chain[2]).toStrictEqual({
        route: "users.edit",
        previousRoute: "users.view",
      });
      expect(chain[3]).toStrictEqual({
        route: undefined,
        previousRoute: "users.edit",
      });
    });

    it("should return global previousRoute, not node-scoped previousRoute (gotcha)", async () => {
      const { result } = renderHook(() => useRouteNode("users"), {
        wrapper: (props) => wrapper({ ...props, router }),
      });

      await act(async () => {
        await router.start();
      });

      // Navigate: users.list → items → users.view
      // The gotcha: previousRoute should be "items" (global), not "users.list" (node-scoped)

      // Step 1: Navigate to users.list
      await act(() => router.navigate("users.list"));

      expect(result.current.route?.name).toBe("users.list");

      // Step 2: Navigate to items (users node becomes inactive)
      await act(() => router.navigate("items"));

      expect(result.current.route).toBeUndefined();

      // Step 3: Navigate to users.view (users node becomes active again)
      await act(() => router.navigate("users.view", { id: "123" }));

      expect(result.current.route?.name).toBe("users.view");
      // previousRoute should be "items" (global previous), NOT "users.list"
      expect(result.current.previousRoute?.name).toBe("items");
    });
  });

  describe("SSR snapshot", () => {
    it("should return same value from getServerSnapshot as getSnapshot when router is not started", () => {
      // createRouteNodeSource returns a source where getSnapshot is used as both
      // getSnapshot and getServerSnapshot (third arg to useSyncExternalStore).
      // When the router is not started, both must return the same value —
      // otherwise React throws a hydration mismatch error.
      const source = createRouteNodeSource(router, "");

      const clientSnapshot = source.getSnapshot();
      // The hook passes store.getSnapshot as the third argument (getServerSnapshot)
      // so they are the same function reference. Verify the value is consistent.
      const serverSnapshot = source.getSnapshot();

      expect(serverSnapshot).toBe(clientSnapshot);
      expect(serverSnapshot.route).toBeUndefined();
      expect(serverSnapshot.previousRoute).toBeUndefined();

      source.destroy();
    });

    it("should return same value from getServerSnapshot as getSnapshot after router starts", async () => {
      await router.start();

      const source = createRouteNodeSource(router, "");

      const clientSnapshot = source.getSnapshot();
      // The hook passes store.getSnapshot as getServerSnapshot (third arg),
      // so they are the same function — verify the snapshot is referentially stable.
      const serverSnapshot = source.getSnapshot();

      expect(serverSnapshot).toBe(clientSnapshot);
      // Route name matches whatever the browser URL resolved to on start.
      expect(serverSnapshot.route?.name).toStrictEqual(router.getState()?.name);

      source.destroy();
    });
  });

  // Two trees: a node source cached per provider rather than per router would
  // pass with one.
  describe("one router subscription per node (#467)", () => {
    it("consumers of one node in two trees on one router add one subscription to the providers' own", async () => {
      await router.start("/");

      const live = countLiveSubscriptions(router);
      const mountTree = (consumers: number): ReturnType<typeof render> =>
        render(
          <RouterProvider router={router}>
            {Array.from({ length: consumers }, (_, i) => (
              <UsersNodeConsumer key={i} />
            ))}
          </RouterProvider>,
        );

      const bare = [mountTree(0), mountTree(0)];
      const providersOwn = live();

      for (const tree of bare) {
        tree.unmount();
      }

      const trees = [mountTree(3), mountTree(3)];

      expect(live()).toBe(providersOwn + 1);

      await act(async () => {
        await router.navigate("users.list");
        await router.navigate("users.view", { id: "1" });
        await router.navigate("home");
        await router.navigate("users.edit", { id: "2" });
      });

      expect(live()).toBe(providersOwn + 1);

      for (const tree of trees) {
        tree.unmount();
      }

      expect(live()).toBe(0);
    });
  });
});
