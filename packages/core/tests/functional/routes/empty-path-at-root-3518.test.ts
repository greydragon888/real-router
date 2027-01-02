import { describe, expect, it } from "vitest";

import { createRouter, errorCodes } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";

import type { Options, Route, Router } from "@real-router/core";
import type { SearchParams } from "@real-router/core/types";

/**
 * A page whose full path holds no segment — `""`, `"?tab"`, or `"~"` below
 * another page — is the page at `/`, and it prints the URL that a page declared
 * at `"/"` prints (#3518).
 *
 * Without the slash that URL is of another page or of none:
 * `history.pushState(null, "", "")` keeps the address that is shown, and
 * `matchPath("?tab=x")` opens nothing.
 */

const page = (name: string, path: string, children: Route[] = []): Route => ({
  name,
  path,
  children,
});

interface Page {
  readonly label: string;
  readonly table: Route[];
  readonly rootPath?: string;
  readonly name: string;
  readonly search?: SearchParams;
  readonly url: string;
  /** The route the URL opens, where it is not the one that prints it. */
  readonly opens?: string;
}

const PAGES: readonly Page[] = [
  { label: '""', table: [page("home", "")], name: "home", url: "/" },
  {
    label: '"", a group',
    table: [page("app", "", [page("users", "/users")])],
    name: "app",
    url: "/",
  },
  {
    label: '"", a group with an index route "/"',
    table: [page("app", "", [page("home", "/")])],
    name: "app",
    url: "/",
    opens: "app.home",
  },
  {
    label: '"" in a group ""',
    table: [page("app", "", [page("home", "")])],
    name: "app.home",
    url: "/",
  },
  {
    label: '"?tab" without a tab',
    table: [page("home", "?tab")],
    name: "home",
    url: "/",
  },
  {
    label: '"?tab" with a tab',
    table: [page("home", "?tab")],
    name: "home",
    search: { tab: "x" },
    url: "/?tab=x",
  },
  {
    label: '"" with an undeclared query key',
    table: [page("home", "")],
    name: "home",
    search: { utm: "ad" },
    url: "/?utm=ad",
  },
  {
    label: '"" with a query key of the root path',
    table: [page("home", "")],
    rootPath: "?lang",
    name: "home",
    search: { lang: "en" },
    url: "/?lang=en",
  },
  {
    label: '"~" under another page',
    table: [page("docs", "/docs", [page("home", "~")])],
    name: "docs.home",
    url: "/",
  },
];

const TRAILING_SLASH = ["preserve", "strict", "never", "always"] as const;

const routerOf = (
  { table, rootPath }: Page,
  options: Partial<Options>,
): Router => {
  const router = createRouter(table, options);

  if (rootPath !== undefined) {
    getPluginApi(router).setRootPath(rootPath);
  }

  return router;
};

describe("a page at the top of the table with no segment in its path (#3518)", () => {
  it("no table below is empty", () => {
    expect(PAGES).toHaveLength(9);
    expect(TRAILING_SLASH).toHaveLength(4);
  });

  describe.each(TRAILING_SLASH)("trailingSlash %s", (trailingSlash) => {
    it.each(PAGES)("$label prints $url, which opens the page", (row) => {
      const router = routerOf(row, { trailingSlash });
      const printed = router.buildPath(row.name, {}, row.search);

      expect({
        printed,
        opens: getPluginApi(router).matchPath(printed)?.name,
      }).toStrictEqual({ printed: row.url, opens: row.opens ?? row.name });
    });
  });

  describe("opened with a query", () => {
    const table = [page("home", "?tab"), page("users", "/users")];

    it("is opened again by the path of its state", async () => {
      const shown = createRouter(table);

      await shown.start("/users");

      const { path } = await shown.navigate("home", {}, { tab: "x" });
      const { name, search } = await createRouter(table).start(path);

      expect({ name, search }).toStrictEqual({
        name: "home",
        search: { tab: "x" },
      });
    });

    it("stays open when its table is set again", async () => {
      const router = createRouter(table);

      await router.start("/?tab=x");
      getRoutesApi(router).replace(table);

      expect(router.getState()).toMatchObject({
        name: "home",
        search: { tab: "x" },
      });
    });
  });

  it("is the page already shown after a start at /, as the one at '/' is", async () => {
    const outcomes = await Promise.all(
      ["", "/"].map(async (path) => {
        const router = createRouter([page("home", path)], {
          rewritePathOnMatch: false,
        });

        await router.start("/");

        return router.navigate("home").then(
          () => "opened again",
          (error: unknown) => (error as { code?: string }).code,
        );
      }),
    );

    expect(outcomes).toStrictEqual([
      errorCodes.SAME_STATES,
      errorCodes.SAME_STATES,
    ]);
  });
});
