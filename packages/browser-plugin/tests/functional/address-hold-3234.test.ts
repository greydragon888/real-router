import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it } from "vitest";

import { browserPluginFactory } from "@real-router/browser-plugin";

import type { Router } from "@real-router/core";

/**
 * #3234 — `getLocation()` reads the address, and `holdAddress()` keeps the
 * entry the browser opened while hydration shows the server's state there:
 * the start's commit, and each later commit of that state, write nothing.
 */

const routes = [
  { name: "home", path: "/" },
  { name: "products", path: "/products?page" },
];

const address = (): string =>
  location.pathname + location.search + location.hash;

/** The traversal, the transition and the plugin's own return each take a task. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

/** The record a held entry carries: its place among the plugin's entries. */
const positionOnly = { position: { run: expect.any(String), index: 0 } };

let router: Router | undefined;

function routerAt(opened: string): Router {
  history.replaceState(null, "", opened);
  router = createRouter(routes);
  router.usePlugin(browserPluginFactory());

  return router;
}

describe("browser-plugin: getLocation and holdAddress (#3234)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
    history.replaceState(null, "", "/");
  });

  it("getLocation reads the path and the query of the address", () => {
    expect(routerAt("/products?page=2#top").getLocation()).toBe(
      "/products?page=2",
    );
  });

  it("a held start keeps the entry's address and records its position alone", async () => {
    const held = routerAt("/products?page=2#top");

    held.holdAddress();
    await held.start("/products");

    expect({ address: address(), entry: history.state }).toStrictEqual({
      address: "/products?page=2#top",
      entry: positionOnly,
    });
  });

  it("a held commit of the started state keeps the entry as the start left it", async () => {
    const held = routerAt("/products?page=2");

    held.holdAddress();
    await held.start("/products");

    const started: unknown = history.state;

    await held.navigate("products", {}, {}, { reload: true });

    expect({ address: address(), entry: history.state }).toStrictEqual({
      address: "/products?page=2",
      entry: started,
    });
  });

  it("a commit of another state writes its entry, and the hold is over", async () => {
    const held = routerAt("/products?page=2");

    held.holdAddress();
    await held.start("/products");
    await held.navigate("home");

    const moved = address();

    await held.navigate("products");

    expect({ moved, address: address() }).toStrictEqual({
      moved: "/",
      address: "/products",
    });
  });

  it("a refused Back returns to the entry the held start kept", async () => {
    let refuse = false;

    history.replaceState(null, "", "/before");
    history.pushState(null, "", "/products?page=2");
    router = createRouter(
      routes.map((route) =>
        route.name === "home"
          ? { ...route, canDeactivate: () => () => !refuse }
          : route,
      ),
    );
    router.usePlugin(browserPluginFactory());
    router.holdAddress();
    await router.start("/products");
    await router.navigate("home");

    refuse = true;
    history.back();
    await settle();

    const refused = address();

    refuse = false;
    history.back();
    await settle();

    expect({ refused, allowed: address() }).toStrictEqual({
      refused: "/",
      allowed: "/products?page=2",
    });
  });

  it("after the release a commit of the started state writes its entry", async () => {
    const held = routerAt("/products?page=2");
    const release = held.holdAddress();

    await held.start("/products");
    release();
    await held.navigate("products", {}, {}, { reload: true });

    expect(address()).toBe("/products");
  });

  it("a hold the next holdAddress() replaced is not ended by its own release", async () => {
    const held = routerAt("/products?page=2");
    const first = held.holdAddress();

    held.holdAddress();
    first();
    await held.start("/products");

    expect(address()).toBe("/products?page=2");
  });

  it("holds a not-found start and each not-found of its path, and ends at one of another path", async () => {
    history.replaceState(null, "", "/missing?x=1");
    router = createRouter(routes, { allowNotFound: true });
    router.usePlugin(browserPluginFactory());
    router.holdAddress();
    await router.start("/missing");
    router.navigateToNotFound("/missing");

    const same = address();

    router.navigateToNotFound("/gone");

    expect({ same, other: address() }).toStrictEqual({
      same: "/missing?x=1",
      other: "/gone",
    });
  });

  it("a commit of the held route with another query is another state, and ends the hold", async () => {
    const held = routerAt("/products?page=2");

    held.holdAddress();
    await held.start("/products");
    await held.navigate("products", {}, { page: "3" });

    expect(address()).toBe("/products?page=3");
  });
});
