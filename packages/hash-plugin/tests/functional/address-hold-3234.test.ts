import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it } from "vitest";

import { hashPluginFactory } from "@real-router/hash-plugin";

import type { Router } from "@real-router/core";

/**
 * #3234 — `getLocation()` reads the route the hash shows, and
 * `holdAddress()` keeps the entry the browser opened while hydration shows
 * the server's state there.
 */

const routes = [
  { name: "home", path: "/" },
  { name: "products", path: "/products?page" },
];

/** The traversal, the transition and the plugin's own return each take a task. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

let router: Router | undefined;

function routerAt(opened: string): Router {
  history.replaceState(null, "", opened);
  router = createRouter(routes);
  router.usePlugin(hashPluginFactory());

  return router;
}

describe("hash-plugin: getLocation and holdAddress (#3234)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
    history.replaceState(null, "", "/");
  });

  it("getLocation reads the route the hash shows", () => {
    expect(routerAt("/#/products?page=2").getLocation()).toBe(
      "/products?page=2",
    );
  });

  it("a held start records the entry's position alone, and a commit of another state writes its entry", async () => {
    const held = routerAt("/#/products?page=2");

    held.holdAddress();
    await held.start("/products");

    const kept = { hash: location.hash, entry: history.state as unknown };

    await held.navigate("home");

    expect({ kept, moved: location.hash }).toStrictEqual({
      kept: {
        hash: "#/products?page=2",
        entry: { position: { run: expect.any(String), index: 0 } },
      },
      moved: "#/",
    });
  });

  it("a refused Back returns to the entry the held start kept", async () => {
    let refuse = false;

    history.replaceState(null, "", "/#/before");
    history.pushState(null, "", "/#/products?page=2");
    router = createRouter(
      routes.map((route) =>
        route.name === "home"
          ? { ...route, canDeactivate: () => () => !refuse }
          : route,
      ),
    );
    router.usePlugin(hashPluginFactory());
    router.holdAddress();
    await router.start("/products");
    await router.navigate("home");

    refuse = true;
    history.back();
    await settle();

    const refused = location.hash;

    refuse = false;
    history.back();
    await settle();

    expect({ refused, allowed: location.hash }).toStrictEqual({
      refused: "#/",
      allowed: "#/products?page=2",
    });
  });
});
