import { createRouter, errorCodes, UNKNOWN_ROUTE } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";
import { afterEach, describe, expect, it } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import { createMockNavigationBrowser } from "../helpers/testUtils";

import type { Router } from "@real-router/core";
import type { NavigationMeta } from "@real-router/navigation-plugin";

/**
 * #3234 — `getLocation()` reads the address, and `holdAddress()` keeps the
 * entry the browser opened while hydration shows the server's state there.
 * The record the cross-document load staged waits for the commit that moves
 * the router to the address.
 */

const routes = [
  { name: "home", path: "/" },
  { name: "products", path: "/products?page" },
];

let router: Router | undefined;

/** A router at `opened`, loaded by a reload, with the plugin installed. */
function routerAt(opened: string): { router: Router; nav: MockNavigation } {
  const nav = new MockNavigation(`http://localhost${opened}`);

  nav.activation = {
    entry: nav.currentEntry!,
    from: null,
    navigationType: "reload",
  };
  router = createRouter(routes, { allowNotFound: true });
  router.usePlugin(
    navigationPluginFactory({}, createMockNavigationBrowser(nav)),
  );

  return { router, nav };
}

const typeOf = (state: { context: object }): string | undefined =>
  (state.context as { navigation?: NavigationMeta }).navigation?.navigationType;

describe("navigation-plugin: getLocation and holdAddress (#3234)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
  });

  it("getLocation reads the path and the query of the address", () => {
    expect(routerAt("/products?page=2#top").router.getLocation()).toBe(
      "/products?page=2",
    );
  });

  it("a held start writes no entry and leaves the load's record to the move", async () => {
    const { router: held, nav } = routerAt("/products?page=2");

    held.holdAddress();

    const started = await held.start("/products");
    const entry = nav.currentEntry?.getState();
    const moved = await held.navigate("products", {}, { page: "2" });

    expect({
      entry,
      written: nav.currentEntry?.getState(),
      url: nav.currentUrl,
      started: typeOf(started),
      moved: typeOf(moved),
    }).toStrictEqual({
      entry: undefined,
      written: {
        name: "products",
        params: {},
        search: { page: "2" },
        path: "/products?page=2",
      },
      url: "http://localhost/products?page=2",
      started: "replace",
      moved: "reload",
    });
  });

  it("a held not-found start writes no entry and leaves the load's record to the move", async () => {
    const { router: held, nav } = routerAt("/products?page=2");

    held.holdAddress();
    await held.start("/missing");

    const entry = nav.currentEntry?.getState();
    const moved = await held.navigate("products", {}, { page: "2" });

    expect({ entry, moved: typeOf(moved) }).toStrictEqual({
      entry: undefined,
      moved: "reload",
    });
  });

  it("a held start at the address itself leaves the load's record too", async () => {
    const { router: held } = routerAt("/products?page=2");

    held.holdAddress();

    expect(typeOf(await held.start("/products?page=2"))).toBe("replace");
  });

  it("a release drops the load's record", async () => {
    const { router: held } = routerAt("/products?page=2");
    const release = held.holdAddress();

    await held.start("/products");
    release();

    const moved = await held.navigate("products", {}, { page: "2" });

    expect(typeOf(moved)).toBe("push");
  });

  it("a navigation to another state before the move takes its own record, and its commit drops the load's", async () => {
    const { router: held } = routerAt("/products?page=2");

    held.holdAddress();
    await held.start("/products");

    const left = await held.navigate("home");
    const returned = await held.navigate("products", {}, { page: "2" });

    expect({ left: typeOf(left), returned: typeOf(returned) }).toStrictEqual({
      left: "push",
      returned: "push",
    });
  });

  it("a navigation to the address's route with another query before the move takes its own record", async () => {
    const { router: held } = routerAt("/products?page=2");

    held.holdAddress();
    await held.start("/products");

    const other = await held.navigate("products", {}, { page: "3" });

    expect(typeOf(other)).toBe("push");
  });

  it("a navigation to another state the router refuses leaves the load's record to the move", async () => {
    const { router: held } = routerAt("/products?page=2");

    getLifecycleApi(held).addActivateGuard("home", () => () => false);
    held.holdAddress();
    await held.start("/products");

    const refused = await held.navigate("home").then(
      () => "committed",
      (error: unknown) => (error as { code?: unknown }).code,
    );
    const moved = await held.navigate("products", {}, { page: "2" });

    expect({ refused, moved: typeOf(moved) }).toStrictEqual({
      refused: errorCodes.CANNOT_ACTIVATE,
      moved: "reload",
    });
  });

  it("a link to another state the router refuses leaves the load's record to the move", async () => {
    const { router: held, nav } = routerAt("/products?page=2");

    getLifecycleApi(held).addActivateGuard("home", () => () => false);
    held.holdAddress();
    await held.start("/products");

    const refused = await nav
      .clickLink("http://localhost/", document.createElement("a"))
      .finished.then(
        () => "committed",
        (error: unknown) => (error as { code?: unknown }).code,
      );
    const url = nav.currentUrl;
    const moved = await held.navigate("products", {}, { page: "2" });

    expect({ refused, url, moved: typeOf(moved) }).toStrictEqual({
      refused: errorCodes.CANNOT_ACTIVATE,
      url: "http://localhost/products?page=2",
      moved: "reload",
    });
  });

  it("a move a refused navigation supersedes leaves the load's record to the move after it", async () => {
    const { router: held } = routerAt("/products?page=2");
    let first = true;

    getLifecycleApi(held).addActivateGuard(
      "home",
      () => () => Promise.resolve(false),
    );
    held.holdAddress();
    await held.start("/products");
    // The first move waits in its leave phase, as a loader does, until a
    // newer navigation supersedes it.
    held.subscribeLeave(async ({ signal }) => {
      if (first) {
        first = false;
        await new Promise<void>((resolve) => {
          signal.addEventListener("abort", () => {
            resolve();
          });
        });
      }
    });

    const superseded = held.navigate("products", {}, { page: "2" }).then(
      () => "committed",
      (error: unknown) => (error as { code?: unknown }).code,
    );
    const refused = await held.navigate("home").then(
      () => "committed",
      (error: unknown) => (error as { code?: unknown }).code,
    );
    const moved = await held.navigate("products", {}, { page: "2" });

    expect({
      superseded: await superseded,
      refused,
      moved: typeOf(moved),
    }).toStrictEqual({
      superseded: errorCodes.TRANSITION_CANCELLED,
      refused: errorCodes.CANNOT_ACTIVATE,
      moved: "reload",
    });
  });

  it("a release after a start a guard refused drops the load's record, as that start takes it without the hold", async () => {
    const refusedBy = (start: Promise<unknown>): Promise<unknown> =>
      start.then(
        () => "committed",
        (error: unknown) => (error as { code?: unknown }).code,
      );
    const { router: unheld } = routerAt("/products?page=2");

    getLifecycleApi(unheld).addActivateGuard("products", () => () => false);

    const controlRefused = await refusedBy(unheld.start("/products"));
    const control = typeOf(await unheld.start("/"));

    unheld.dispose();

    const { router: held } = routerAt("/products?page=2");

    getLifecycleApi(held).addActivateGuard("products", () => () => false);

    const release = held.holdAddress();
    const refused = await refusedBy(held.start("/products"));

    release();

    const started = typeOf(await held.start("/"));

    expect({ controlRefused, control, refused, started }).toStrictEqual({
      controlRefused: errorCodes.CANNOT_ACTIVATE,
      control: "replace",
      refused: errorCodes.CANNOT_ACTIVATE,
      started: "replace",
    });
  });

  it("a not-found page committed before the move takes no record of the load, as without the hold", async () => {
    const { router: unheld } = routerAt("/products?page=2");

    await unheld.start("/products");

    const control = typeOf(unheld.navigateToNotFound("/missing"));

    unheld.dispose();

    const { router: held } = routerAt("/products?page=2");

    held.holdAddress();
    await held.start("/products");

    const missing = typeOf(held.navigateToNotFound("/missing"));
    const returned = typeOf(await held.navigate("products", {}, { page: "2" }));

    // A navigation from a not-found page replaces it.
    expect({ control, missing, returned }).toStrictEqual({
      control: "replace",
      missing: "replace",
      returned: "replace",
    });
  });

  it("at an address no route matches, the move onto the not-found page there takes the load's record", async () => {
    const { router: held } = routerAt("/missing");
    const api = getPluginApi(held);

    held.holdAddress();
    await held.start("/products");

    const moved = await api.navigateToState(
      api.makeState(UNKNOWN_ROUTE, {}, {}, "/missing"),
      { replace: true, force: true, forceDeactivate: true },
    );

    expect(typeOf(moved)).toBe("reload");
  });

  it("at an address no route matches, a navigation or a not-found page elsewhere takes its own record", async () => {
    const { router: home } = routerAt("/missing");

    home.holdAddress();
    await home.start("/products");

    const left = typeOf(await home.navigate("home"));

    home.dispose();

    const { router: other } = routerAt("/missing");

    other.holdAddress();
    await other.start("/products");

    const elsewhere = typeOf(other.navigateToNotFound("/other"));

    expect({ left, elsewhere }).toStrictEqual({
      left: "push",
      elsewhere: "replace",
    });
  });

  it("at an address no route matches, a route's state made at that path takes its own record", async () => {
    const { router: held } = routerAt("/missing");
    const api = getPluginApi(held);

    held.holdAddress();
    await held.start("/products");

    const made = await api.navigateToState(
      api.makeState("home", {}, {}, "/missing"),
    );

    expect(typeOf(made)).toBe("push");
  });

  it("an address no route can read shows no state, so a navigation before the move takes its own record", async () => {
    const nav = new MockNavigation("http://localhost/items/1");

    nav.activation = {
      entry: nav.currentEntry!,
      from: null,
      navigationType: "reload",
    };
    router = createRouter(
      [
        ...routes,
        {
          name: "items",
          path: "/items/:id",
          decodeParams: () => {
            throw new Error("decodeParams refused");
          },
        },
      ],
      { allowNotFound: true },
    );
    router.usePlugin(
      navigationPluginFactory({}, createMockNavigationBrowser(nav)),
    );
    router.holdAddress();
    await router.start("/products");

    const left = await router.navigate("home");

    expect(typeOf(left)).toBe("push");
  });
});
