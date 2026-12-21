import { createRouter } from "@real-router/core";
import { memoryPluginFactory } from "@real-router/memory-plugin";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { store } from "../../../../shared/store";
import {
  ORDERS_KEY,
  orderKey,
  paymentsKey,
  REQUESTS_KEY,
  segmentData,
  segmentDataPluginFactory,
} from "../src/data";
import { routerOptions, routes } from "../src/routes";

import type { DataRequest } from "../src/data";
import type { Route, Router, State } from "@real-router/core";

/** How long the shared API takes to answer. */
const LOAD_MS = 300;

/** The requests sent, oldest first, as `[key, status]`. */
function requests(): [string, string][] {
  return ((store.get(REQUESTS_KEY) as DataRequest[] | undefined) ?? [])
    .map((request): [string, string] => [request.key, request.status])
    .toReversed();
}

// A route whose guard refuses: a navigation to it never commits.
const refused: Route = {
  name: "refused",
  path: "/refused",
  canActivate: () => () => false,
};

describe("each level loads its own data once its navigation commits", () => {
  let router: Router;

  beforeEach(() => {
    vi.useFakeTimers();
    router = createRouter([...routes, refused], routerOptions);
    router.usePlugin(segmentDataPluginFactory(segmentData));
  });

  afterEach(() => {
    router.stop();
    store.clear();
    vi.useRealTimers();
  });

  it("loads all three levels on a deep link", async () => {
    await router.start("/orders/2/payments");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests()).toStrictEqual([
      [ORDERS_KEY, "done"],
      [orderKey("2"), "done"],
      [paymentsKey("2"), "done"],
    ]);
    expect(store.get(orderKey("2"))).toMatchObject({ customer: "Bob" });
    expect(store.get(paymentsKey("2"))).toHaveLength(1);
  });

  it("loads only the tab when the tab changes", async () => {
    await router.start("/orders/2");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("orders.order.payments", { id: "2" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("orders.order", { id: "2" });

    expect(requests()).toStrictEqual([
      [ORDERS_KEY, "done"],
      [orderKey("2"), "done"],
      [paymentsKey("2"), "done"],
    ]);
  });

  it("keeps the load of the order when the tab changes during it", async () => {
    await router.start("/orders/2");
    await router.navigate("orders.order.payments", { id: "2" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests()).toStrictEqual([
      [ORDERS_KEY, "done"],
      [orderKey("2"), "done"],
      [paymentsKey("2"), "done"],
    ]);
  });

  it("loads the order and keeps the list when the order changes", async () => {
    await router.start("/orders/1");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("orders.order", { id: "3" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests()).toStrictEqual([
      [ORDERS_KEY, "done"],
      [orderKey("1"), "done"],
      [orderKey("3"), "done"],
    ]);
  });

  it("does not request again an order it holds", async () => {
    await router.start("/orders/1");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("orders.order", { id: "3" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("orders.order", { id: "1" });

    expect(requests()).toHaveLength(3);
  });

  it("aborts the load of a segment a committed navigation re-enters", async () => {
    await router.start("/orders/1");
    await router.navigate("orders.order", { id: "3" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests()).toStrictEqual([
      [ORDERS_KEY, "done"],
      [orderKey("1"), "aborted"],
      [orderKey("3"), "done"],
    ]);
    expect(store.get(orderKey("1"))).toBeUndefined();
  });

  it("aborts every load when a committed navigation leaves the orders", async () => {
    await router.start("/orders/1/payments");
    await router.navigate("home");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests().map(([, status]) => status)).toStrictEqual([
      "aborted",
      "aborted",
      "aborted",
    ]);
  });

  it("aborts nothing when a navigation does not commit", async () => {
    await router.start("/orders/1");

    await expect(router.navigate("refused")).rejects.toThrow();

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(router.getState()?.name).toBe("orders.order");
    expect(requests()).toStrictEqual([
      [ORDERS_KEY, "done"],
      [orderKey("1"), "done"],
    ]);
  });

  it("aborts every load when the router stops", async () => {
    await router.start("/orders/1");
    router.stop();
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests().map(([, status]) => status)).toStrictEqual([
      "aborted",
      "aborted",
    ]);
  });
});

describe("Back and Forward show what each level holds", () => {
  let router: Router;

  /** The state the next navigation commits: `back()` and `forward()` return nothing. */
  function nextCommit(): Promise<State> {
    return new Promise((resolve) => {
      const unsubscribe = router.subscribe(({ route }) => {
        unsubscribe();
        resolve(route);
      });
    });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    router = createRouter(routes, routerOptions);
    router.usePlugin(
      segmentDataPluginFactory(segmentData),
      memoryPluginFactory(),
    );
  });

  afterEach(() => {
    router.stop();
    store.clear();
    vi.useRealTimers();
  });

  it("requests nothing again on Back and Forward between pages it holds", async () => {
    await router.start("/orders/1/payments");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("orders.order", { id: "3" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    let commit = nextCommit();

    router.back();

    await expect(commit).resolves.toMatchObject({ path: "/orders/1/payments" });
    expect(store.get(orderKey("1"))).toMatchObject({ customer: "Alice" });
    expect(store.get(paymentsKey("1"))).toHaveLength(1);

    commit = nextCommit();
    router.forward();

    await expect(commit).resolves.toMatchObject({ path: "/orders/3" });
    expect(store.get(orderKey("3"))).toMatchObject({ customer: "Carol" });
    expect(requests()).toStrictEqual([
      [ORDERS_KEY, "done"],
      [orderKey("1"), "done"],
      [paymentsKey("1"), "done"],
      [orderKey("3"), "done"],
    ]);
  });

  it("aborts the order it leaves on Back, and requests it again on Forward", async () => {
    await router.start("/orders/1");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("orders.order", { id: "3" });

    let commit = nextCommit();

    router.back();

    await expect(commit).resolves.toMatchObject({ path: "/orders/1" });

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(store.get(orderKey("3"))).toBeUndefined();

    commit = nextCommit();
    router.forward();

    await expect(commit).resolves.toMatchObject({ path: "/orders/3" });

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests()).toStrictEqual([
      [ORDERS_KEY, "done"],
      [orderKey("1"), "done"],
      [orderKey("3"), "aborted"],
      [orderKey("3"), "done"],
    ]);
  });
});
