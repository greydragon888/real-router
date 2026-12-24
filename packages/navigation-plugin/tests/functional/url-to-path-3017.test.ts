import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import { createMockNavigationBrowser } from "../helpers/testUtils";

import type { Route, Router } from "@real-router/core";

/**
 * `router.urlToPath(url)` gives the router path of a URL the application
 * prints, and `undefined` for any other (#3017). `api.readPath()` reads that
 * path, so a plugin that asks what a link leads to needs no `matchUrl`.
 */

const routes: Route[] = [
  { name: "home", path: "/" },
  { name: "item", path: "/items/:id?tab" },
];

const { origin: ORIGIN, host: HOST } = globalThis.location;

let router: Router | undefined;

const mockBrowser = (): ReturnType<typeof createMockNavigationBrowser> =>
  createMockNavigationBrowser(new MockNavigation(`${ORIGIN}/`));

function routerWith(base = "", table = routes): Router {
  router = createRouter(table, { defaultRoute: "home" });
  router.usePlugin(navigationPluginFactory({ base }, mockBrowser()));

  return router;
}

/** The URL a browser gives an anchor with this `href`. */
const hrefOf = (href: string): string => {
  const anchor = document.createElement("a");

  anchor.href = href;

  return anchor.href;
};

describe("navigation-plugin: urlToPath (#3017)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
    vi.unstubAllGlobals();
  });

  it.each(["", "/app"])(
    "gives back the path buildUrl printed, as text and off an anchor, under base %j",
    (base) => {
      const client = routerWith(base);

      for (const [name, params, search] of [
        ["home", {}, {}],
        ["item", { id: "7" }, { tab: "a" }],
        ["item", { id: "a b" }, {}],
      ] as const) {
        const url = client.buildUrl(name, params, search);
        const path = client.buildPath(name, params, search);

        expect(client.urlToPath(url)).toBe(path);
        expect(client.urlToPath(hrefOf(url))).toBe(path);
        expect(client.urlToPath(`${hrefOf(url)}#top`)).toBe(path);
      }
    },
  );

  it.each([
    ["another origin", "https://other.example/items/7"],
    ["another port", "http://localhost:1/items/7"],
    ["another scheme", `${ORIGIN.replace("http:", "https:")}/items/7`],
    ["the page's host as a login", `http://${HOST}@other.example/items/7`],
    [
      "the page's host behind a backslash",
      String.raw`http://other.example\@${HOST}/items/7`,
    ],
    ["a host with no scheme", "//other.example/items/7"],
    ["a host written with a backslash", String.raw`/\other.example/items/7`],
    ["mailto:", "mailto:someone@other.example"],
    ["tel:", "tel:123"],
    ["a script", "javascript:void(0)"],
    ["a relative reference", "items/7"],
    ["a fragment", "#top"],
    ["nothing", ""],
  ])("gives nothing for %s", (_name, url) => {
    expect(routerWith().urlToPath(url)).toBeUndefined();
  });

  it.each([
    ["a path beside it", "/items/7"],
    ["a longer segment", "/application/items/7"],
  ])("gives nothing for a URL outside `base`: %s", (_name, path) => {
    const client = routerWith("/app");

    expect(client.urlToPath(path)).toBeUndefined();
    expect(client.urlToPath(ORIGIN + path)).toBeUndefined();
  });

  // A page opened with a login: its links carry it, `location.href` does not.
  it("reads a link that carries a login", () => {
    expect(routerWith().urlToPath(`http://user:pass@${HOST}/items/7`)).toBe(
      "/items/7",
    );
  });

  it("takes the page's own scheme for its origin, as a desktop shell serves it", () => {
    vi.stubGlobal("location", { href: "app://bundle/index.html" });

    const client = routerWith();

    expect(client.urlToPath("app://bundle/items/7?tab=a")).toBe(
      "/items/7?tab=a",
    );
    expect(client.urlToPath("app://other/items/7")).toBeUndefined();
    expect(client.urlToPath(`${ORIGIN}/items/7`)).toBeUndefined();
  });

  it("without a page, gives the path of a relative URL and nothing for an absolute one", () => {
    const client = routerWith();

    vi.stubGlobal("window", undefined);

    expect(client.urlToPath("/items/7?tab=a")).toBe("/items/7?tab=a");
    expect(client.urlToPath(`${ORIGIN}/items/7`)).toBeUndefined();
  });

  it("calls no callback of a route and does not throw where reading throws", () => {
    const decodeParams = vi.fn(() => {
      throw new Error("decodeParams refused");
    });
    const client = routerWith("", [
      { name: "home", path: "/" },
      { name: "item", path: "/items/:id", decodeParams },
    ]);
    const path = client.urlToPath(`${ORIGIN}/items/7`);

    expect(path).toBe("/items/7");
    expect(decodeParams).not.toHaveBeenCalled();
    expect(() => client.matchUrl(`${ORIGIN}/items/7`)).toThrow(
      "decodeParams refused",
    );
    expect(getPluginApi(client).readPath("/items/7").refused?.message).toBe(
      "decodeParams refused",
    );
  });

  it("goes with the plugin", () => {
    const client = createRouter(routes, { defaultRoute: "home" });
    const remove = client.usePlugin(navigationPluginFactory({}, mockBrowser()));

    expect(client.urlToPath("/items/7")).toBe("/items/7");

    remove();

    expect((client as Partial<Router>).urlToPath).toBeUndefined();

    client.dispose();
  });
});
