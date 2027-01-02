import { describe, expect, it } from "vitest";

import { createRouter, noMatch } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";

import type { Options, Route, Router } from "@real-router/core";

/**
 * Under `trailingSlash: "strict"` a path with a trailing slash and the path
 * without one are two URLs, and each opens the route that declares it (#3520).
 *
 * Two routes can meet at the two forms of one path:
 *
 * - a page and its index child at `"/"`: `/users` and `/users/`;
 * - a catch-all and a route before it, a page or a nearer catch-all: `/*rest`
 *   has the form that the page `/users/` does not.
 *
 * The walk down the trie comes to one of the two first. Under the other modes
 * the two forms are one URL, and that route takes it.
 */

const page = (name: string, path: string, children: Route[] = []): Route => ({
  name,
  path,
  children,
});

/** The route a URL opens and its params, or nothing. */
type Opened =
  readonly [name: string, params: Record<string, string>] | undefined;

interface Place {
  readonly label: string;
  readonly table: Route[];
  readonly rootPath?: string;
  /** The path without a trailing slash. */
  readonly path: string;
  /** What opens at `path`. */
  readonly bare: Opened;
  /** What opens at `path` with a trailing slash. */
  readonly slashed: Opened;
}

const REST = page("rest", "/*rest");

const PLACES: readonly Place[] = [
  {
    label: 'a page with an index child "/"',
    table: [page("users", "/users", [page("list", "/")])],
    path: "/users",
    bare: ["users", {}],
    slashed: ["users.list", {}],
  },
  {
    label: 'a page with a param and two index children "/" in a row',
    table: [
      page("user", "/users/:id", [page("card", "/", [page("main", "/")])]),
    ],
    path: "/users/7",
    bare: ["user", { id: "7" }],
    slashed: ["user.card.main", { id: "7" }],
  },
  {
    label: 'an index child "" with two index children "/" in a row',
    table: [
      page("users", "/users", [
        page("all", "", [page("list", "/", [page("rows", "/")])]),
      ]),
    ],
    path: "/users",
    bare: ["users.all", {}],
    slashed: ["users.all.list.rows", {}],
  },
  {
    label: "a group at the root path with an index child",
    table: [page("shell", "", [page("home", "/")])],
    rootPath: "/app",
    path: "/app",
    bare: ["shell", {}],
    slashed: ["shell.home", {}],
  },
  {
    label: "a page under a catch-all with an index child",
    table: [
      page("docs", "/docs/*page", [page("edit", "/edit", [page("tab", "/")])]),
    ],
    path: "/docs/edit",
    bare: ["docs.edit", {}],
    slashed: ["docs.edit.tab", {}],
  },
  {
    label: "a page with a slash and a catch-all without one",
    table: [page("users", "/users/"), REST],
    path: "/users",
    bare: ["rest", { rest: "users" }],
    slashed: ["users", {}],
  },
  {
    label: "a page without a slash and a catch-all with one",
    table: [page("users", "/users"), page("rest", "/*rest/")],
    path: "/users",
    bare: ["users", {}],
    slashed: ["rest", { rest: "users" }],
  },
  {
    label: "a page with a param and a slash beside a catch-all",
    table: [page("user", "/users/:id/"), page("rest", "/users/*rest")],
    path: "/users/7",
    bare: ["rest", { rest: "7" }],
    slashed: ["user", { id: "7" }],
  },
  {
    label: "a page with a slash under a catch-all",
    table: [page("docs", "/docs/*page", [page("edit", "/edit/")])],
    path: "/docs/edit",
    bare: ["docs", { page: "edit" }],
    slashed: ["docs.edit", {}],
  },
  {
    label: "a page with a slash beside a page under a catch-all",
    table: [
      page("users", "/users/"),
      page("rest", "/*rest", [page("item", "/:id")]),
    ],
    path: "/users",
    bare: ["rest.item", { id: "users" }],
    slashed: ["users", {}],
  },
  {
    label: "a catch-all with a slash before a wider one without",
    table: [page("docs", "/docs/*page/"), REST],
    path: "/docs/intro",
    bare: ["rest", { rest: "docs/intro" }],
    slashed: ["docs", { page: "intro" }],
  },
  {
    label: "a URL declined beside a catch-all with a slash",
    table: [
      {
        ...page("user", "/users/:id"),
        decodeParams: () => {
          throw noMatch();
        },
      },
      page("below", "/users/*rest/"),
      REST,
    ],
    path: "/users/7",
    bare: ["rest", { rest: "users/7" }],
    slashed: ["below", { rest: "7" }],
  },
  {
    label: 'CONTROL: an index child "" takes the one form its page has',
    table: [page("users", "/users", [page("list", "")])],
    path: "/users",
    bare: ["users.list", {}],
    slashed: undefined,
  },
  {
    label: 'CONTROL: an index child "" takes the slash of its page too',
    table: [page("users", "/users/", [page("list", "")])],
    path: "/users",
    bare: undefined,
    slashed: ["users.list", {}],
  },
  {
    label: "CONTROL: a page with a slash leaves no form to its index child",
    table: [page("users", "/users/", [page("list", "/")])],
    path: "/users",
    bare: undefined,
    slashed: ["users.list", {}],
  },
  {
    label: "CONTROL: a page above does not take the path of the page below it",
    table: [
      page("users", "/users", [page("new", "/new/", [page("form", "/")])]),
    ],
    path: "/users/new",
    bare: undefined,
    slashed: ["users.new.form", {}],
  },
  {
    label: 'CONTROL: a page at "/" under a root path has a slash',
    table: [page("home", "/")],
    rootPath: "/app",
    path: "/app",
    bare: undefined,
    slashed: ["home", {}],
  },
  {
    label: "CONTROL: a catch-all takes the one form it has",
    table: [page("users", "/users"), REST],
    path: "/other",
    bare: ["rest", { rest: "other" }],
    slashed: undefined,
  },
  {
    label: "CONTROL: so does a catch-all with a page under it",
    table: [page("docs", "/docs/*page", [page("edit", "/edit")])],
    path: "/docs/other",
    bare: ["docs", { page: "other" }],
    slashed: undefined,
  },
];

const ONE_URL = ["preserve", "never", "always"] as const;

const MODES = ["strict", ...ONE_URL] as const;

const routerOf = (
  { table, rootPath }: Pick<Place, "table" | "rootPath">,
  trailingSlash: Options["trailingSlash"],
): Router => {
  const router = createRouter(table, { trailingSlash });

  if (rootPath !== undefined) {
    getPluginApi(router).setRootPath(rootPath);
  }

  return router;
};

const openedAt = (router: Router, url: string): Opened => {
  const state = getPluginApi(router).matchPath(url);

  return state && [state.name, state.params as Record<string, string>];
};

describe('trailingSlash "strict": each form of a path opens its own route (#3520)', () => {
  it("no table below is empty", () => {
    expect(PLACES).toHaveLength(19);
    expect(ONE_URL).toHaveLength(3);
    expect(MODES).toHaveLength(4);
  });

  it.each(PLACES)("$label", ({ path, bare, slashed, ...place }) => {
    const router = routerOf(place, "strict");

    expect({
      bare: openedAt(router, path),
      slashed: openedAt(router, `${path}/`),
    }).toStrictEqual({ bare, slashed });
  });

  describe("the page whose index child has the other form", () => {
    const table = [
      page("home", "/"),
      page("users", "/users", [page("list", "/")]),
    ];

    it("is opened again by the URL it was shown at", async () => {
      const shown = createRouter(table, { trailingSlash: "strict" });

      await shown.start("/");

      const { path } = await shown.navigate("users");
      const reloaded = createRouter(table, { trailingSlash: "strict" });
      const { name } = await reloaded.start(path);

      expect({ path, name }).toStrictEqual({ path: "/users", name: "users" });
    });

    it("stays open when its table is set again", async () => {
      const router = createRouter(table, { trailingSlash: "strict" });

      await router.start("/");

      const shown = await router.navigate("users");

      getRoutesApi(router).replace(table);

      const kept = router.getState();

      expect(kept).not.toBe(shown);
      expect(kept).toMatchObject({ name: "users", path: "/users" });
    });
  });

  it("sends the URL of a page to the index child it forwards to", async () => {
    const router = createRouter(
      [
        {
          ...page("users", "/users", [page("list", "/")]),
          forwardTo: "users.list",
        },
      ],
      { trailingSlash: "strict" },
    );

    const { name, path } = await router.start("/users");

    expect({ name, path }).toStrictEqual({
      name: "users.list",
      path: "/users/",
    });
  });

  it.each(MODES)(
    "CONTROL: under %s two pages at the two forms of one path are refused",
    (trailingSlash) => {
      const beside = [page("list", "/list"), page("all", "/list/")];
      const underCatchAll = [
        page("edit", "/docs/edit"),
        page("docs", "/docs/*page", [page("edit", "/edit/")]),
      ];

      for (const table of [beside, underCatchAll]) {
        expect(() => createRouter(table, { trailingSlash })).toThrow(
          "[router] Duplicate route path",
        );
      }
    },
  );

  it.each(ONE_URL)(
    "CONTROL: under %s both forms open the index child",
    (trailingSlash) => {
      const router = routerOf(PLACES[0], trailingSlash);

      expect([
        openedAt(router, "/users"),
        openedAt(router, "/users/"),
      ]).toStrictEqual([
        ["users.list", {}],
        ["users.list", {}],
      ]);
    },
  );
});
