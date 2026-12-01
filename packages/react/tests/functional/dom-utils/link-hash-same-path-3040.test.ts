import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { navigateWithHash } from "../../../src/dom-utils/link-utils";

import type {
  NavigationOptions,
  Options,
  Params,
  Route,
  Router,
  SearchParams,
} from "@real-router/core";

/**
 * `<Link hash>` on the page the router shows (#3040).
 *
 * Core refuses a navigation as `SAME_STATES` when neither `reload` nor `force`
 * is truthy in its options and the path it builds equals the committed one
 * (`isSameNavigation` in `executeNavigation.ts`). A link can build that path
 * with values other than the page's — one that prints no key, a key an
 * interceptor adds, the parent of an index route. The helper then re-commits
 * the page itself with the new fragment. A link whose values match the page
 * keeps the bypass `isActiveRoute` decides (#1555), with the page's query
 * where it names none (#1925).
 */

const HASH = "reviews";

const PRODUCTS: Route[] = [
  { name: "home", path: "/" },
  { name: "products", path: "/products?tags&q" },
];

const OLD: Route = { name: "old", path: "/old", forwardTo: "products" };

const DOCS: Route[] = [
  { name: "home", path: "/" },
  { name: "docs", path: "/docs?q", children: [{ name: "index", path: "" }] },
];

type Arrival = string | readonly [string, Params, SearchParams?];

interface Page {
  name: string;
  params: Params;
  search: SearchParams;
  path: string;
}

interface Click {
  outcome: string;
  /** The one navigation the helper made: target, query and options. */
  call: readonly unknown[] | undefined;
  /** The state the router shows after the click. */
  page: Page | undefined;
}

let router: Router | undefined;

async function startOn(
  routes: Route[],
  arrival: Arrival,
  options: Partial<Options> = {},
  setup?: (created: Router) => void,
): Promise<Router> {
  const created = createRouter(routes, options);

  router = created;
  setup?.(created);

  if (typeof arrival === "string") {
    await created.start(arrival);
  } else {
    await created.start("/");
    await created.navigate(arrival[0], arrival[1], arrival[2]);
  }

  return created;
}

function pageOf(target: Router): Page | undefined {
  const state = target.getState();

  return (
    state && {
      name: state.name,
      params: state.params,
      search: state.search,
      path: state.path,
    }
  );
}

async function click(
  target: Router,
  name: string,
  params: Params,
  search: SearchParams | undefined,
  hash = HASH,
  options?: NavigationOptions,
): Promise<Click> {
  const navigate = vi.spyOn(target, "navigate");
  let outcome = "navigated";

  try {
    await navigateWithHash(target, name, params, search, hash, options);
  } catch (error) {
    outcome = (error as { code?: string }).code ?? String(error);
  }

  expect(navigate).toHaveBeenCalledTimes(1);

  return { outcome, call: navigate.mock.calls[0], page: pageOf(target) };
}

const BYPASS: NavigationOptions = { hash: HASH, force: true, hashChange: true };

/** The page stays: the helper re-commits the route, params and query it shows, with the fragment. */
const keptPage = (
  page: Page,
  path = page.path,
  options: NavigationOptions = {},
): Click => ({
  outcome: "navigated",
  call: [page.name, page.params, page.search, { ...options, ...BYPASS }],
  page: { ...page, path },
});

/** The link's values match the page: the bypass navigates with them (#1555). */
const bypassed = (
  name: string,
  params: Params,
  search: SearchParams,
  page: Page,
): Click => ({
  outcome: "navigated",
  call: [name, params, search, BYPASS],
  page,
});

/** No bypass: the link's own navigation, as written. */
const asWritten = (
  outcome: string,
  link: readonly [string, Params, SearchParams | undefined],
  page: Page,
  hash = HASH,
  options: NavigationOptions = {},
): Click => ({
  outcome,
  call: [...link, { ...options, hash }],
  page,
});

describe("navigateWithHash — <Link hash> on the page the router shows (#3040)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
    vi.restoreAllMocks();
  });

  describe("core refuses the link's own navigation: the page is re-committed", () => {
    describe.each(["none", "brackets", "index", "comma"] as const)(
      "an empty array, arrayFormat %s",
      (arrayFormat) => {
        const options = { queryParams: { arrayFormat } };

        it("in the link", async () => {
          const started = await startOn(PRODUCTS, "/products", options);

          await expect(
            click(started, "products", {}, { tags: [] }),
          ).resolves.toStrictEqual(
            keptPage({
              name: "products",
              params: {},
              search: {},
              path: "/products",
            }),
          );
        });

        it("in the state", async () => {
          const started = await startOn(
            PRODUCTS,
            ["products", {}, { tags: [] }],
            options,
          );

          await expect(
            click(started, "products", {}, {}),
          ).resolves.toStrictEqual(
            keptPage({
              name: "products",
              params: {},
              search: { tags: [] },
              path: "/products",
            }),
          );
        });
      },
    );

    describe('null under nullFormat "hidden"', () => {
      const options = { queryParams: { nullFormat: "hidden" as const } };

      it("in the link", async () => {
        const started = await startOn(PRODUCTS, "/products", options);

        await expect(
          click(started, "products", {}, { tags: null }),
        ).resolves.toStrictEqual(
          keptPage({
            name: "products",
            params: {},
            search: {},
            path: "/products",
          }),
        );
      });

      it("in the state", async () => {
        const started = await startOn(
          PRODUCTS,
          ["products", {}, { tags: null }],
          options,
        );

        await expect(click(started, "products", {}, {})).resolves.toStrictEqual(
          keptPage({
            name: "products",
            params: {},
            search: { tags: null },
            path: "/products",
          }),
        );
      });

      it("an array of null in the link", async () => {
        const started = await startOn(PRODUCTS, "/products", options);

        await expect(
          click(started, "products", {}, { tags: [null] }),
        ).resolves.toStrictEqual(
          keptPage({
            name: "products",
            params: {},
            search: {},
            path: "/products",
          }),
        );
      });
    });

    it("an empty array beside a value that prints", async () => {
      const started = await startOn(PRODUCTS, "/products?q=x");

      await expect(
        click(started, "products", {}, { tags: [], q: "x" }),
      ).resolves.toStrictEqual(
        keptPage({
          name: "products",
          params: {},
          search: { q: "x" },
          path: "/products?q=x",
        }),
      );
    });

    it("an empty array on a link to a forwarding source of the page", async () => {
      // `router.buildPath("old")` prints `/old`: only the resolving print
      // follows `forwardTo` to the path the navigation builds.
      const started = await startOn([...PRODUCTS, OLD], "/products");

      await expect(
        click(started, "old", {}, { tags: [] }),
      ).resolves.toStrictEqual(
        keptPage({
          name: "products",
          params: {},
          search: {},
          path: "/products",
        }),
      );
    });

    it("an empty array on a link to an alias whose defaultParams fill the page's path slot", async () => {
      // `forwardState` hands the alias's defaults to the target: the print
      // needs the forwarded params, not the link's empty bag.
      const started = await startOn(
        [
          { name: "home", path: "/" },
          { name: "u", path: "/u/:id?tags" },
          {
            name: "me",
            path: "/me",
            forwardTo: "u",
            defaultParams: { id: "me" },
          },
        ],
        "/u/me",
      );

      await expect(
        click(started, "me", {}, { tags: [] }),
      ).resolves.toStrictEqual(
        keptPage({
          name: "u",
          params: { id: "me" },
          search: {},
          path: "/u/me",
        }),
      );
    });

    it("a query value a forwardState interceptor injects", async () => {
      // The shape persistent-params and a search-schema default share: the
      // link names the query it knows about, and the seam adds the rest on the
      // way to the URL the click would commit.
      const started = await startOn(
        [
          { name: "home", path: "/" },
          { name: "products", path: "/products?q&lang" },
        ],
        "/products?q=x",
        {},
        (created) => {
          getPluginApi(created).addInterceptor(
            "forwardState",
            (next, name, params, search) => {
              const result = next(name, params, search);

              return result.search.lang === undefined
                ? { ...result, search: { ...result.search, lang: "en" } }
                : result;
            },
          );
        },
      );

      await expect(
        click(started, "products", {}, { q: "x" }),
      ).resolves.toStrictEqual(
        keptPage({
          name: "products",
          params: {},
          search: { q: "x", lang: "en" },
          path: "/products?q=x&lang=en",
        }),
      );
    });

    it("a link to the parent of an index route whose path is empty", async () => {
      const started = await startOn(DOCS, ["docs.index", {}]);

      await expect(
        click(started, "docs", {}, undefined),
      ).resolves.toStrictEqual(
        keptPage({
          name: "docs.index",
          params: {},
          search: {},
          path: "/docs",
        }),
      );
    });

    it("a params key the route declares nowhere, valued differently", async () => {
      const started = await startOn(
        [
          { name: "home", path: "/" },
          { name: "u", path: "/u/:id" },
        ],
        ["u", { id: "7", tab: "settings" }],
      );

      await expect(
        click(started, "u", { id: "7", tab: "other" }, undefined),
      ).resolves.toStrictEqual(
        keptPage({
          name: "u",
          params: { id: "7", tab: "settings" },
          search: {},
          path: "/u/7",
        }),
      );
    });

    it("a default the URL does not show, under rewritePathOnMatch: false", async () => {
      // The page's own print carries the default, so the re-commit writes it.
      const started = await startOn(
        [
          { name: "home", path: "/" },
          {
            name: "docs",
            path: "/docs?sort",
            children: [
              { name: "index", path: "", defaultSearch: { sort: "asc" } },
            ],
          },
        ],
        "/docs",
        { rewritePathOnMatch: false },
      );

      await expect(
        click(started, "docs", {}, undefined),
      ).resolves.toStrictEqual(
        keptPage(
          {
            name: "docs.index",
            params: {},
            search: { sort: "asc" },
            path: "/docs",
          },
          "/docs?sort=asc",
        ),
      );
    });

    it("a link to the index route of the parent the router shows", async () => {
      const started = await startOn(DOCS, ["docs", {}]);

      await expect(
        click(started, "docs.index", {}, undefined),
      ).resolves.toStrictEqual(
        keptPage({ name: "docs", params: {}, search: {}, path: "/docs" }),
      );
    });

    it("a link to another route whose pattern prints the page's URL", async () => {
      const started = await startOn(
        [
          { name: "w", path: "/w" },
          { name: "pg", path: "/:slug" },
        ],
        "/w",
      );

      await expect(
        click(started, "pg", { slug: "w" }, undefined),
      ).resolves.toStrictEqual(
        keptPage({ name: "w", params: {}, search: {}, path: "/w" }),
      );
    });

    it.each<{ flag: string; options: NavigationOptions }>([
      { flag: "force: false", options: { force: false } },
      { flag: "reload: false", options: { reload: false } },
    ])("a link whose options carry $flag", async ({ options }) => {
      const started = await startOn(PRODUCTS, "/products");

      await expect(
        click(started, "products", {}, { tags: [] }, HASH, options),
      ).resolves.toStrictEqual(
        keptPage(
          { name: "products", params: {}, search: {}, path: "/products" },
          "/products",
          options,
        ),
      );
    });

    describe("no guard runs on a fragment click", () => {
      const guarded = (
        log: string[],
        names: readonly string[],
      ): ((created: Router) => void) => {
        return (created) => {
          const lifecycle = getLifecycleApi(created);

          for (const name of names) {
            lifecycle.addActivateGuard(name, () => () => {
              log.push(`activate ${name}`);

              return true;
            });
            lifecycle.addDeactivateGuard(name, () => () => {
              log.push(`deactivate ${name}`);

              return true;
            });
          }
        };
      };

      it("an empty array in the link", async () => {
        const log: string[] = [];
        const started = await startOn(
          PRODUCTS,
          "/products",
          {},
          guarded(log, ["products"]),
        );

        expect(log).toStrictEqual(["activate products"]);

        log.length = 0;

        await expect(
          click(started, "products", {}, { tags: [] }),
        ).resolves.toStrictEqual(
          keptPage({
            name: "products",
            params: {},
            search: {},
            path: "/products",
          }),
        );
        expect(log).toStrictEqual([]);
      });

      it("a link to the parent of an index route", async () => {
        const log: string[] = [];
        const started = await startOn(
          DOCS,
          ["docs.index", {}],
          {},
          guarded(log, ["docs", "docs.index"]),
        );

        expect(log).toStrictEqual(["activate docs", "activate docs.index"]);

        log.length = 0;

        await expect(
          click(started, "docs", {}, undefined),
        ).resolves.toStrictEqual(
          keptPage({
            name: "docs.index",
            params: {},
            search: {},
            path: "/docs",
          }),
        );
        expect(log).toStrictEqual([]);
      });
    });
  });

  describe("the link's values match the page: the value arm (#1555)", () => {
    it("a value that prints as itself", async () => {
      const started = await startOn(PRODUCTS, "/products?tags=a");

      await expect(
        click(started, "products", {}, { tags: "a" }),
      ).resolves.toStrictEqual(
        bypassed(
          "products",
          {},
          { tags: "a" },
          {
            name: "products",
            params: {},
            search: { tags: "a" },
            path: "/products?tags=a",
          },
        ),
      );
    });

    it("a link to a forwarding source of the page", async () => {
      const started = await startOn([...PRODUCTS, OLD], "/products");

      await expect(click(started, "old", {}, {})).resolves.toStrictEqual(
        bypassed(
          "old",
          {},
          {},
          { name: "products", params: {}, search: {}, path: "/products" },
        ),
      );
    });

    it("the same link on a router getPluginApi refuses: the value arm still answers", async () => {
      const started = await startOn([...PRODUCTS, OLD], "/products");
      const wrapped = new Proxy(started, {});

      expect(() => getPluginApi(wrapped)).toThrow();

      await expect(click(wrapped, "old", {}, {})).resolves.toStrictEqual(
        bypassed(
          "old",
          {},
          {},
          { name: "products", params: {}, search: {}, path: "/products" },
        ),
      );
    });

    // The committed path is not the print of its own state here, so the paths
    // differ; the link matches by value and keeps the page's query (#1925).
    it("a link naming no query on a trailing slash the committed path keeps", async () => {
      const started = await startOn(PRODUCTS, "/products/?q=shoes");

      expect(started.getState()?.path).toBe("/products/?q=shoes");

      await expect(
        click(started, "products", {}, undefined),
      ).resolves.toStrictEqual(
        bypassed(
          "products",
          {},
          { q: "shoes" },
          {
            name: "products",
            params: {},
            search: { q: "shoes" },
            path: "/products?q=shoes",
          },
        ),
      );
    });

    it("a link naming no query on a query order rewritePathOnMatch: false keeps", async () => {
      const started = await startOn(PRODUCTS, "/products?q=x&tags=a", {
        rewritePathOnMatch: false,
      });

      expect(started.getState()?.path).toBe("/products?q=x&tags=a");

      await expect(
        click(started, "products", {}, undefined),
      ).resolves.toStrictEqual(
        bypassed(
          "products",
          {},
          { q: "x", tags: "a" },
          {
            name: "products",
            params: {},
            search: { q: "x", tags: "a" },
            path: "/products?tags=a&q=x",
          },
        ),
      );
    });
  });

  describe("core accepts the link's own navigation: made as written", () => {
    it("null under the default nullFormat prints a key", async () => {
      const started = await startOn(PRODUCTS, "/products");

      await expect(
        click(started, "products", {}, { tags: null }),
      ).resolves.toStrictEqual(
        asWritten("navigated", ["products", {}, { tags: null }], {
          name: "products",
          params: {},
          search: { tags: null },
          path: "/products?tags",
        }),
      );
    });

    it("a link to another route", async () => {
      const started = await startOn(PRODUCTS, "/products");

      await expect(click(started, "home", {}, {})).resolves.toStrictEqual(
        asWritten("navigated", ["home", {}, {}], {
          name: "home",
          params: {},
          search: {},
          path: "/",
        }),
      );
    });

    it("a link naming no query to the parent of an index route, on a page with a query", async () => {
      const started = await startOn(DOCS, "/docs?q=x");

      expect(started.getState()?.name).toBe("docs.index");

      await expect(
        click(started, "docs", {}, undefined),
      ).resolves.toStrictEqual(
        asWritten("navigated", ["docs", {}, undefined], {
          name: "docs",
          params: {},
          search: {},
          path: "/docs",
        }),
      );
    });

    it("a link to a parent route from a child page at another URL", async () => {
      const started = await startOn(
        [
          { name: "home", path: "/" },
          {
            name: "users",
            path: "/users",
            children: [{ name: "view", path: "/:id" }],
          },
        ],
        "/users/7",
      );

      await expect(
        click(started, "users", {}, undefined),
      ).resolves.toStrictEqual(
        asWritten("navigated", ["users", {}, undefined], {
          name: "users",
          params: {},
          search: {},
          path: "/users",
        }),
      );
    });

    it.each<{ flag: string; options: NavigationOptions }>([
      { flag: "force", options: { force: true } },
      { flag: "reload", options: { reload: true } },
    ])(
      "a link whose options carry $flag, which core does not refuse",
      async ({ options }) => {
        const started = await startOn(PRODUCTS, "/products");

        await expect(
          click(started, "products", {}, { tags: [] }, HASH, options),
        ).resolves.toStrictEqual(
          asWritten(
            "navigated",
            ["products", {}, { tags: [] }],
            {
              name: "products",
              params: {},
              search: { tags: [] },
              path: "/products",
            },
            HASH,
            options,
          ),
        );
      },
    );
  });

  describe("refusals that stay", () => {
    const PAGE: Page = {
      name: "products",
      params: {},
      search: {},
      path: "/products",
    };

    it("the fragment the router already shows", async () => {
      const started = await startOn(PRODUCTS, "/products");

      await expect(
        click(started, "products", {}, { tags: [] }, ""),
      ).resolves.toStrictEqual(
        asWritten("SAME_STATES", ["products", {}, { tags: [] }], PAGE, ""),
      );
    });

    it("an unknown route is refused by navigate, not by the helper", async () => {
      const started = await startOn(PRODUCTS, "/products");

      await expect(click(started, "nope", {}, {})).resolves.toStrictEqual(
        asWritten("ROUTE_NOT_FOUND", ["nope", {}, {}], PAGE),
      );
    });

    it("a 404 page is not re-committed: navigate cannot target UNKNOWN_ROUTE", async () => {
      const started = await startOn([{ name: "home", path: "/" }], "/admin", {
        allowNotFound: true,
      });

      getRoutesApi(started).add({ name: "admin", path: "/admin" });

      await expect(
        click(started, "admin", {}, undefined),
      ).resolves.toStrictEqual(
        asWritten("SAME_STATES", ["admin", {}, undefined], {
          name: UNKNOWN_ROUTE,
          params: {},
          search: {},
          path: "/admin",
        }),
      );
    });

    it("a router getPluginApi refuses gets no path arm, and no report", async () => {
      const started = await startOn(PRODUCTS, "/products");
      const report = vi.spyOn(console, "error");

      await expect(
        click(new Proxy(started, {}), "products", {}, { tags: [] }),
      ).resolves.toStrictEqual(
        asWritten("SAME_STATES", ["products", {}, { tags: [] }], PAGE),
      );
      expect(report).not.toHaveBeenCalled();
    });

    it("a structural double: its literal print is never compared", async () => {
      const navigate = vi.fn(() => Promise.resolve());
      const double = {
        getState: () => ({ name: "home", params: {}, search: {} }),
        isActiveRoute: () => false,
        navigate,
        buildPath: () => undefined,
      } as unknown as Router;

      await navigateWithHash(double, "about", {}, undefined, HASH);

      expect(navigate.mock.calls).toStrictEqual([
        ["about", {}, undefined, { hash: HASH }],
      ]);
    });
  });

  describe("the forwardState chain runs once more only where the path arm is asked", () => {
    it.each<{
      link: string;
      arrival: string;
      name: string;
      search: SearchParams;
      hash: string | undefined;
      options?: NavigationOptions;
      passes: number;
    }>([
      {
        link: "a link to another route, no fragment",
        arrival: "/products",
        name: "home",
        search: {},
        hash: undefined,
        passes: 1,
      },
      {
        link: "a link whose values match the page",
        arrival: "/products",
        name: "products",
        search: {},
        hash: HASH,
        passes: 1,
      },
      {
        link: "a link whose own navigation core refuses",
        arrival: "/products",
        name: "products",
        search: { tags: [] },
        hash: HASH,
        passes: 2,
      },
      {
        link: "a link to another route, a fragment",
        arrival: "/products",
        name: "home",
        search: {},
        hash: HASH,
        passes: 2,
      },
      {
        link: "a link on a 404 page",
        arrival: "/nowhere",
        name: "products",
        search: { tags: [] },
        hash: HASH,
        passes: 1,
      },
      {
        link: "a link whose options carry force: true",
        arrival: "/products",
        name: "products",
        search: { tags: [] },
        hash: HASH,
        options: { force: true },
        passes: 1,
      },
    ])(
      "$link: $passes",
      async ({
        arrival,
        name,
        search,
        hash,
        options: routeOptions,
        passes,
      }) => {
        let count = 0;
        const options = { allowNotFound: true };
        const started = await startOn(PRODUCTS, arrival, options, (created) => {
          getPluginApi(created).addInterceptor(
            "forwardState",
            (next, ...args) => {
              count += 1;

              return next(...args);
            },
          );
        });

        count = 0;
        await navigateWithHash(started, name, {}, search, hash, routeOptions);

        expect(count).toBe(passes);
      },
    );
  });
});
