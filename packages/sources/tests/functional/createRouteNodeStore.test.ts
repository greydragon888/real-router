import { createRouter } from "@real-router/core";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { createRouteNodeSource } from "../../src";
import { hashOf, publishUrlHash, withHash } from "../helpers";

import type { Router } from "@real-router/core";

describe("createRouteNodeSources", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter([
      { name: "home", path: "/" },
      {
        name: "users",
        path: "/users",
        children: [{ name: "view", path: "/:id" }],
      },
      { name: "admin", path: "/admin" },
    ]);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("initial snapshot for active node: route = currentState, previousRoute = undefined", () => {
    const source = createRouteNodeSource(router, "home");
    const snapshot = source.getSnapshot();

    expect(snapshot.route).toBe(router.getState());
    expect(snapshot.previousRoute).toBeUndefined();
  });

  it("initial snapshot for inactive node: route = undefined, previousRoute = undefined", () => {
    const source = createRouteNodeSource(router, "admin");
    const snapshot = source.getSnapshot();

    expect(snapshot.route).toBeUndefined();
    expect(snapshot.previousRoute).toBeUndefined();
  });

  it("root node '' is always active, returns current route", () => {
    const source = createRouteNodeSource(router, "");
    const snapshot = source.getSnapshot();

    expect(snapshot.route).toBe(router.getState());
    expect(snapshot.route?.name).toBe("home");
  });

  it("before router.start(): { route: undefined, previousRoute: undefined }", () => {
    const freshRouter = createRouter([{ name: "home", path: "/" }]);
    const source = createRouteNodeSource(freshRouter, "home");
    const snapshot = source.getSnapshot();

    expect(snapshot.route).toBeUndefined();
    expect(snapshot.previousRoute).toBeUndefined();

    freshRouter.stop();
  });

  it("listener NOT called when navigation doesn't affect the node", async () => {
    const source = createRouteNodeSource(router, "users");
    const listener = vi.fn();

    source.subscribe(listener);

    await router.navigate("admin");

    expect(listener).not.toHaveBeenCalled();
  });

  it("listener called when navigating INTO the node", async () => {
    const source = createRouteNodeSource(router, "users");
    const listener = vi.fn();

    source.subscribe(listener);

    await router.navigate("users");

    expect(listener).toHaveBeenCalledTimes(1);
    expect(source.getSnapshot().route?.name).toBe("users");
  });

  it("listener called when navigating OUT OF the node", async () => {
    await router.navigate("users");
    const source = createRouteNodeSource(router, "users");
    const listener = vi.fn();

    source.subscribe(listener);

    await router.navigate("home");

    expect(listener).toHaveBeenCalledTimes(1);
    expect(source.getSnapshot().route).toBeUndefined();
  });

  it("route = undefined when node is not active", async () => {
    const source = createRouteNodeSource(router, "users");

    source.subscribe(() => {});

    await router.navigate("users");

    expect(source.getSnapshot().route?.name).toBe("users");

    await router.navigate("home");

    expect(source.getSnapshot().route).toBeUndefined();
  });

  it("node active for child routes (users active when on users.view)", async () => {
    const source = createRouteNodeSource(router, "users");

    source.subscribe(() => {});

    await router.navigate("users.view", { id: "42" });

    expect(source.getSnapshot().route?.name).toBe("users.view");
  });

  it("dedup: same snapshot reference when navigation doesn't affect node", async () => {
    const source = createRouteNodeSource(router, "admin");

    source.subscribe(() => {});

    const initialSnapshot = source.getSnapshot();

    await router.navigate("users");

    expect(source.getSnapshot()).toBe(initialSnapshot);
  });

  it("two sources for same node work independently", async () => {
    const source1 = createRouteNodeSource(router, "users");
    const source2 = createRouteNodeSource(router, "users");

    source1.subscribe(() => {});
    source2.subscribe(() => {});

    await router.navigate("users");

    expect(source1.getSnapshot().route?.name).toBe("users");
    expect(source2.getSnapshot().route?.name).toBe("users");

    source1.destroy();

    await router.navigate("users.view", { id: "1" });

    expect(source2.getSnapshot().route?.name).toBe("users.view");
  });

  it("unsubscribe: listener no longer called after unsubscribing", async () => {
    const source = createRouteNodeSource(router, "users");
    const listener = vi.fn();

    const unsubscribe = source.subscribe(listener);

    await router.navigate("users");

    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();

    await router.navigate("home");

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("destroy: is a no-op on shared cached source (listener still receives updates)", async () => {
    const source = createRouteNodeSource(router, "users");
    const listener = vi.fn();

    source.subscribe(listener);

    source.destroy();
    await router.navigate("users");

    // Shared cached source ignores external destroy() — updates still flow.
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("destroy: idempotent — snapshot ref stable across N destroys (cached source no-op)", () => {
    const source = createRouteNodeSource(router, "users");
    const beforeDestroy = source.getSnapshot();

    source.destroy();

    expect(source.getSnapshot()).toBe(beforeDestroy);

    expect(() => {
      source.destroy();
      source.destroy();
    }).not.toThrow();

    expect(source.getSnapshot()).toBe(beforeDestroy);
  });

  it("post-destroy: getSnapshot still returns up-to-date snapshot", async () => {
    const source = createRouteNodeSource(router, "users");

    source.subscribe(() => {});

    await router.navigate("users");

    const lastSnapshot = source.getSnapshot();

    expect(lastSnapshot.route?.name).toBe("users");

    source.destroy();

    expect(source.getSnapshot()).toBe(lastSnapshot);
  });

  it("post-destroy: subscribe still works (shared source survives external teardown)", async () => {
    const source = createRouteNodeSource(router, "users");

    source.destroy();

    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);

    await router.navigate("users");

    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
  });

  // `users` is an ancestor of the page: `shouldUpdateNode` lets a reload
  // through to it.
  it("each reload of the page shown reaches the node above it (#605)", async () => {
    const source = createRouteNodeSource(router, "users");
    const listener = vi.fn();

    source.subscribe(listener);
    await router.navigate("users.view", { id: "42" });

    for (const expected of [1, 2]) {
      listener.mockClear();
      await router.navigate("users.view", { id: "42" }, undefined, {
        reload: true,
      });

      expect(listener, `reload ${expected}`).toHaveBeenCalledTimes(1);
      expect(source.getSnapshot().route).toBe(router.getState());
    }
  });

  // Neither path changes on the second one, the route's or the previous
  // route's: it announces two other State objects.
  it("the page's node takes a forced navigation that repeats the one before it, the node above it does not (#2946)", async () => {
    const source = createRouteNodeSource(router, "users.view");
    const listener = vi.fn();
    const aboveListener = vi.fn();

    source.subscribe(listener);
    createRouteNodeSource(router, "users").subscribe(aboveListener);

    await router.navigate("users.view", { id: "42" });
    await router.navigate("users.view", { id: "42" }, undefined, {
      force: true,
    });

    const shown = router.getState();

    listener.mockClear();
    await router.navigate("users.view", { id: "42" }, undefined, {
      force: true,
    });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(source.getSnapshot().route).toBe(router.getState());
    expect(source.getSnapshot().previousRoute).toBe(shown);
    // Entering the page.
    expect(aboveListener).toHaveBeenCalledTimes(1);
  });

  it("the page's node takes a same-path navigation that changes the hash (#532)", async () => {
    publishUrlHash(router);

    await router.navigate("users.view", { id: "42" }, undefined, withHash("a"));

    const source = createRouteNodeSource(router, "users.view");
    const listener = vi.fn();

    source.subscribe(listener);
    await router.navigate(
      "users.view",
      { id: "42" },
      undefined,
      withHash("b", { force: true }),
    );

    expect(listener).toHaveBeenCalledTimes(1);
    expect(hashOf(source.getSnapshot().route)).toBe("b");
  });

  it("a node is not active for a route whose name merely begins with the node's", async () => {
    const instance = createRouter([
      { name: "home", path: "/" },
      {
        name: "users",
        path: "/users",
        children: [{ name: "list", path: "/list" }],
      },
      { name: "usersAdmin", path: "/users-admin" },
    ]);

    await instance.start("/users-admin");

    const source = createRouteNodeSource(instance, "users");
    const listener = vi.fn();

    expect(source.getSnapshot().route).toBeUndefined();

    source.subscribe(listener);
    await instance.navigate("users.list");

    // Leaving the node is announced to it, with a route that is not its own.
    await instance.navigate("usersAdmin");

    expect(listener).toHaveBeenCalledTimes(2);
    expect(source.getSnapshot().route).toBeUndefined();

    instance.stop();
  });

  it("a read before the first subscribe answers from the router, and the subscribe notifies nobody (#2909)", async () => {
    const source = createRouteNodeSource(router, "users");

    expect(source.getSnapshot().route).toBeUndefined();

    await router.navigate("users");

    expect(source.getSnapshot().route?.name).toBe("users");

    const listener = vi.fn();

    source.subscribe(listener);

    expect(listener).not.toHaveBeenCalled();
  });

  it("a first subscribe with no read before it catches up and notifies its listener", async () => {
    const source = createRouteNodeSource(router, "users");

    await router.navigate("users");

    // No read: the snapshot the source holds is still the one from creation,
    // so the catch-up inside subscribe() changes it and tells the listener.
    const listener = vi.fn();

    source.subscribe(listener);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(source.getSnapshot().route?.name).toBe("users");
  });

  it("lazy: does not subscribe to router until first listener", () => {
    const originalSubscribe = router.subscribe.bind(router);
    let subscribeCalls = 0;

    vi.spyOn(router, "subscribe").mockImplementation((listener) => {
      subscribeCalls++;

      return originalSubscribe(listener);
    });

    createRouteNodeSource(router, "users");

    expect(subscribeCalls).toBe(0);
  });

  it("lazy: unsubscribes from router when last listener removed", () => {
    const originalSubscribe = router.subscribe.bind(router);
    let unsubscribeCalls = 0;

    vi.spyOn(router, "subscribe").mockImplementation((listener) => {
      const unsub = originalSubscribe(listener);

      return () => {
        unsubscribeCalls++;
        unsub();
      };
    });

    const source = createRouteNodeSource(router, "users");

    const unsub1 = source.subscribe(() => {});
    const unsub2 = source.subscribe(() => {});

    unsub1();

    expect(unsubscribeCalls).toBe(0);

    unsub2();

    expect(unsubscribeCalls).toBe(1);
  });

  it("lazy: re-subscribes to router when new listener added after all removed", () => {
    const originalSubscribe = router.subscribe.bind(router);
    let subscribeCalls = 0;

    vi.spyOn(router, "subscribe").mockImplementation((listener) => {
      subscribeCalls++;

      return originalSubscribe(listener);
    });

    const source = createRouteNodeSource(router, "users");
    const unsub = source.subscribe(() => {});

    expect(subscribeCalls).toBe(1);

    unsub();

    source.subscribe(() => {});

    expect(subscribeCalls).toBe(2);
  });
});
