import { createRouter } from "@real-router/core";
import { lifecyclePluginFactory } from "@real-router/lifecycle-plugin";
import { memoryPluginFactory } from "@real-router/memory-plugin";
import { searchSchemaPlugin } from "@real-router/search-schema-plugin";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { store } from "../../../../shared/store";
import {
  productsKey,
  productsQuery,
  REQUESTS_KEY,
  SHOWN_KEY,
} from "../src/products";
import { routerOptions, routes } from "../src/routes";

import type { Product } from "../../../../shared/api";
import type { ProductsRequest } from "../src/products";
import type { Router, SearchParams, State } from "@real-router/core";

/** How long the shared API takes to answer. */
const LOAD_MS = 300;

function keyOf(search: SearchParams): string {
  return productsKey(productsQuery(search));
}

function namesUnder(key: string): string[] | undefined {
  return (store.get(key) as Product[] | undefined)?.map(
    (product) => product.name,
  );
}

/** The requests sent, newest first, as `[key, status]`. */
function requests(): [string, string][] {
  return ((store.get(REQUESTS_KEY) as ProductsRequest[] | undefined) ?? []).map(
    (request) => [request.key, request.status],
  );
}

const PAGE_1 = keyOf({});
const PAGE_2 = keyOf({ page: 2 });

describe("the products list loads what its URL names", () => {
  let router: Router;

  beforeEach(() => {
    vi.useFakeTimers();
    router = createRouter(routes, routerOptions);
    router.usePlugin(
      searchSchemaPlugin({ mode: "production" }),
      lifecyclePluginFactory(),
    );
  });

  afterEach(() => {
    router.stop();
    store.clear();
    vi.useRealTimers();
  });

  it("loads the text, the page and the order of the query", async () => {
    await router.start("/products?q=o&page=2&sort=price");

    const key = keyOf({ q: "o", page: 2, sort: "price" });

    expect(store.get(SHOWN_KEY)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    // "o" matches the three products; by price the second page holds the
    // most expensive one.
    expect(namesUnder(key)).toStrictEqual(["Laptop"]);
    expect(store.get(SHOWN_KEY)).toBe(key);
  });

  it("loads the defaults for a query the schema rejects", async () => {
    await router.start("/products?page=-1&sort=bogus");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(router.getState()?.search).toStrictEqual({ page: 1, sort: "name" });
    expect(namesUnder(PAGE_1)).toStrictEqual(["Keyboard", "Laptop"]);
  });

  it("loads a change of the query alone", async () => {
    await router.start("/products");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("products", {}, { q: "key", page: 1, sort: "name" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(namesUnder(keyOf({ q: "key" }))).toStrictEqual(["Keyboard"]);
  });

  it("keeps the list on the screen until the next one loads", async () => {
    await router.start("/products");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("products", {}, { page: 2, sort: "name" });

    expect(store.get(SHOWN_KEY)).toBe(PAGE_1);

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(store.get(SHOWN_KEY)).toBe(PAGE_2);
    expect(namesUnder(PAGE_2)).toStrictEqual(["Monitor"]);
  });

  it("aborts the request in flight when the next navigation commits", async () => {
    await router.start("/products");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("products", {}, { page: 2, sort: "name" });
    await router.navigate("products", {}, { page: 1, sort: "name" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests()).toStrictEqual([
      [PAGE_2, "aborted"],
      [PAGE_1, "done"],
    ]);
    expect(store.get(PAGE_2)).toBeUndefined();
    expect(store.get(SHOWN_KEY)).toBe(PAGE_1);
  });

  it("does not request again a query it holds", async () => {
    await router.start("/products");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("products", {}, { page: 2, sort: "name" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("products", {}, { page: 1, sort: "name" });

    // Shown at once, from the store.
    expect(store.get(SHOWN_KEY)).toBe(PAGE_1);
    expect(requests()).toStrictEqual([
      [PAGE_2, "done"],
      [PAGE_1, "done"],
    ]);
  });

  it("aborts the request in flight when the user leaves the list", async () => {
    await router.start("/products");
    await router.navigate("home");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests()).toStrictEqual([[PAGE_1, "aborted"]]);
    expect(store.get(SHOWN_KEY)).toBeUndefined();
  });
});

describe("Back and Forward show the list each query holds", () => {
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
      searchSchemaPlugin({ mode: "production" }),
      lifecyclePluginFactory(),
      memoryPluginFactory(),
    );
  });

  afterEach(() => {
    router.stop();
    store.clear();
    vi.useRealTimers();
  });

  it("shows each page at once, without requesting it again", async () => {
    await router.start("/products");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("products", {}, { page: 2, sort: "name" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    let commit = nextCommit();

    router.back();

    await expect(commit).resolves.toMatchObject({
      path: "/products?page=1&sort=name",
    });
    expect(store.get(SHOWN_KEY)).toBe(PAGE_1);

    commit = nextCommit();
    router.forward();

    await expect(commit).resolves.toMatchObject({
      path: "/products?page=2&sort=name",
    });
    expect(store.get(SHOWN_KEY)).toBe(PAGE_2);
    expect(requests()).toStrictEqual([
      [PAGE_2, "done"],
      [PAGE_1, "done"],
    ]);
  });

  it("aborts the page it leaves on Back, and requests it again on Forward", async () => {
    await router.start("/products");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("products", {}, { page: 2, sort: "name" });

    let commit = nextCommit();

    router.back();
    await commit;
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(store.get(PAGE_2)).toBeUndefined();
    expect(store.get(SHOWN_KEY)).toBe(PAGE_1);

    commit = nextCommit();
    router.forward();
    await commit;

    // The rows of the first page stay until the second one loads.
    expect(store.get(SHOWN_KEY)).toBe(PAGE_1);

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(store.get(SHOWN_KEY)).toBe(PAGE_2);
    expect(requests()).toStrictEqual([
      [PAGE_2, "done"],
      [PAGE_2, "aborted"],
      [PAGE_1, "done"],
    ]);
  });
});
