import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { hashPluginFactory } from "@real-router/hash-plugin";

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

function routerWith(
  options: { base?: string; hashPrefix?: string } = {},
  table = routes,
): Router {
  router = createRouter(table, { defaultRoute: "home" });
  router.usePlugin(hashPluginFactory(options));

  return router;
}

/** The URL a browser gives an anchor with this `href`. */
const hrefOf = (href: string): string => {
  const anchor = document.createElement("a");

  anchor.href = href;

  return anchor.href;
};

describe("hash-plugin: urlToPath (#3017)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
  });

  it.each([{}, { base: "/app" }, { hashPrefix: "!" }])(
    "gives back the path buildUrl printed, as text and off an anchor, under %j",
    (options) => {
      const client = routerWith(options);

      for (const [name, params, search] of [
        ["home", {}, {}],
        ["item", { id: "7" }, { tab: "a" }],
        ["item", { id: "a b" }, {}],
      ] as const) {
        const url = client.buildUrl(name, params, search);
        const path = client.buildPath(name, params, search);

        expect(client.urlToPath(url)).toBe(path);
        expect(client.urlToPath(hrefOf(url))).toBe(path);
      }
    },
  );

  it.each([
    ["another origin", "https://other.example/#/items/7"],
    ["the page's host as a login", `http://${HOST}@other.example/#/items/7`],
    [
      "the page's host behind a backslash",
      String.raw`http://other.example\@${HOST}/#/items/7`,
    ],
    ["a host with no scheme", "//other.example/#/items/7"],
    ["mailto:", "mailto:someone@other.example"],
    ["a URL without a fragment", `${ORIGIN}/items/7`],
    ["a path without a fragment", "/items/7"],
    ["an anchor of the page", "#section"],
    ["an anchor of the page, off a link", `${ORIGIN}/#section`],
    ["a path under another prefix", "#!/items/7"],
    ["nothing", ""],
  ])("gives nothing for %s", (_name, url) => {
    expect(routerWith().urlToPath(url)).toBeUndefined();
  });

  // A page opened with a login: its links carry it, `location.href` does not.
  it("reads a link that carries a login", () => {
    expect(routerWith().urlToPath(`http://user:pass@${HOST}/#/items/7`)).toBe(
      "/items/7",
    );
  });

  it("gives nothing for a path without the configured prefix", () => {
    const client = routerWith({ hashPrefix: "!" });

    expect(client.urlToPath("#/items/7")).toBeUndefined();
    expect(client.urlToPath("#!/items/7")).toBe("/items/7");
  });

  it("reads an empty fragment as the root path, as matchUrl does", () => {
    const client = routerWith();

    expect(client.urlToPath(`${ORIGIN}/#`)).toBe("/");
    expect(client.matchUrl(`${ORIGIN}/#`)?.name).toBe("home");
  });

  it("calls no callback of a route and does not throw where reading throws", () => {
    const decodeParams = vi.fn(() => {
      throw new Error("decodeParams refused");
    });
    const client = routerWith({}, [
      { name: "home", path: "/" },
      { name: "item", path: "/items/:id", decodeParams },
    ]);
    const path = client.urlToPath(`${ORIGIN}/#/items/7`);

    expect(path).toBe("/items/7");
    expect(decodeParams).not.toHaveBeenCalled();
    expect(() => client.matchUrl(`${ORIGIN}/#/items/7`)).toThrow(
      "decodeParams refused",
    );
    expect(getPluginApi(client).readPath("/items/7").refused?.message).toBe(
      "decodeParams refused",
    );
  });

  it("goes with the plugin", () => {
    const client = createRouter(routes, { defaultRoute: "home" });
    const remove = client.usePlugin(hashPluginFactory());

    expect(client.urlToPath("#/items/7")).toBe("/items/7");

    remove();

    expect((client as Partial<Router>).urlToPath).toBeUndefined();

    client.dispose();
  });
});
