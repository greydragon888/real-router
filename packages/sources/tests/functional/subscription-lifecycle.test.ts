import { createRouter } from "@real-router/core";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import {
  createErrorSource,
  createRouteNodeSource,
  createRouteSource,
  createTransitionSource,
} from "../../src";

import type { Router } from "@real-router/core";

describe("Issue #270: RouteNodeSource no longer leaks router subscriptions", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter([
      { name: "home", path: "/" },
      {
        name: "users",
        path: "/users",
        children: [{ name: "list", path: "/list" }],
      },
    ]);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("lazy subscription: does not subscribe to router until first listener", () => {
    const originalSubscribe = router.subscribe.bind(router);
    let subscribeCalls = 0;

    vi.spyOn(router, "subscribe").mockImplementation((listener) => {
      subscribeCalls++;

      return originalSubscribe(listener);
    });

    createRouteNodeSource(router, "users");

    expect(subscribeCalls).toBe(0);
  });

  it("removing all listeners unsubscribes from router", () => {
    const originalSubscribe = router.subscribe.bind(router);
    let subscribeCalls = 0;
    let unsubscribeCalls = 0;

    vi.spyOn(router, "subscribe").mockImplementation((listener) => {
      subscribeCalls++;
      const unsub = originalSubscribe(listener);

      return () => {
        unsubscribeCalls++;
        unsub();
      };
    });

    const source = createRouteNodeSource(router, "users");
    const unsub = source.subscribe(() => {});

    expect(subscribeCalls).toBe(1);

    unsub();

    expect(unsubscribeCalls).toBe(1);
  });

  it("N mount/unmount cycles produce zero leaked subscriptions", () => {
    const originalSubscribe = router.subscribe.bind(router);
    let subscribeCalls = 0;
    let unsubscribeCalls = 0;

    vi.spyOn(router, "subscribe").mockImplementation((listener) => {
      subscribeCalls++;
      const unsub = originalSubscribe(listener);

      return () => {
        unsubscribeCalls++;
        unsub();
      };
    });

    const count = 50;

    for (let i = 0; i < count; i++) {
      const source = createRouteNodeSource(router, "users");
      const unsub = source.subscribe(() => {});

      unsub();
    }

    expect(subscribeCalls).toBe(count);
    expect(unsubscribeCalls).toBe(count);
  });

  it("no zombie callbacks after all listeners removed", async () => {
    let callbackCount = 0;
    const originalSubscribe = router.subscribe.bind(router);

    vi.spyOn(router, "subscribe").mockImplementation((listener) => {
      const wrappedListener: typeof listener = (state) => {
        callbackCount++;
        listener(state);
      };

      return originalSubscribe(wrappedListener);
    });

    const source = createRouteNodeSource(router, "users");
    // Subscribe a real source-level listener too, so the zombie scenario
    // (router callback fires after source unsub) would observably leak via
    // `sourceListener` if BaseSource forgot to remove the router subscription.
    const sourceListener = vi.fn();
    const unsub = source.subscribe(sourceListener);

    unsub();
    callbackCount = 0;

    await router.navigate("users.list");

    expect(callbackCount).toBe(0);
    expect(sourceListener).not.toHaveBeenCalled();
  });

  it("matches createRouteSource lazy pattern", () => {
    const originalSubscribe = router.subscribe.bind(router);
    let subscribeCalls = 0;
    let unsubscribeCalls = 0;

    vi.spyOn(router, "subscribe").mockImplementation((listener) => {
      subscribeCalls++;
      const unsub = originalSubscribe(listener);

      return () => {
        unsubscribeCalls++;
        unsub();
      };
    });

    const source = createRouteSource(router);

    expect(subscribeCalls).toBe(0);

    const unsub = source.subscribe(() => {});

    expect(subscribeCalls).toBe(1);

    unsub();

    expect(unsubscribeCalls).toBe(1);
  });

  // An adapter can reach one unsubscribe from two teardown paths — an effect
  // cleanup and a destroy hook. The second call has nothing left to remove.
  it("a second call of one listener's unsubscribe leaves the other listeners subscribed", async () => {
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
    const kept = vi.fn();
    const unsub = source.subscribe(() => {});

    source.subscribe(kept);
    unsub();
    unsub();

    await router.navigate("users.list");

    expect(unsubscribeCalls).toBe(0);
    expect(kept).toHaveBeenCalledTimes(1);
  });
});

describe("destroy() takes back what a source holds on the router", () => {
  const routes = [
    { name: "home", path: "/" },
    { name: "about", path: "/about" },
  ];

  // Counts the router subscriptions open right now, without recording calls.
  function countLiveSubscriptions(router: Router): () => number {
    const subscribe = router.subscribe;
    let live = 0;

    router.subscribe = (listener) => {
      const unsubscribe = subscribe(listener);
      let open = true;

      live++;

      return () => {
        if (open) {
          open = false;
          live--;
        }

        unsubscribe();
      };
    };

    return () => live;
  }

  it("createRouteSource: destroy() with a listener attached ends its router subscription", async () => {
    const router = createRouter(routes);

    await router.start("/");

    const live = countLiveSubscriptions(router);
    const source = createRouteSource(router);

    source.subscribe(() => {});

    // Control: the listener connects the source through one subscription.
    expect(live()).toBe(1);

    source.destroy();

    expect(live()).toBe(0);

    router.stop();
  });

  it("createRouteSource: subscribe() after destroy() opens no router subscription", async () => {
    const router = createRouter(routes);

    await router.start("/");

    const live = countLiveSubscriptions(router);
    const source = createRouteSource(router);
    const unsubscribe = source.subscribe(() => {});

    // Control: on the live source a listener opens the subscription.
    expect(live()).toBe(1);

    unsubscribe();
    source.destroy();
    source.subscribe(() => {});

    expect(live()).toBe(0);

    router.stop();
  });

  // The router refuses a listener past `limits.maxListeners` for an event, so
  // the limit counts the listeners a source registers.
  it.each([
    ["createTransitionSource", createTransitionSource],
    ["createErrorSource", createErrorSource],
  ] as const)(
    "%s: destroy() takes back its router listeners",
    async (_name, create) => {
      const router = createRouter(routes, {
        limits: { maxListeners: 2, warnListeners: 0 },
      });

      await router.start("/");

      // Control: two live sources take the slots, so a third is refused.
      const first = [create(router), create(router)];

      expect(() => create(router)).toThrow(/Listener limit \(2\) reached/);

      first.forEach((source) => {
        source.destroy();
      });

      // The slots come back with destroy(): two live sources are admitted
      // again, and a third is refused again.
      const second = [create(router), create(router)];

      expect(() => create(router)).toThrow(/Listener limit \(2\) reached/);

      second.forEach((source) => {
        source.destroy();
      });
      router.stop();
    },
  );
});
