import { describe, expect, it } from "vitest";

import { createRouter, noMatch } from "@real-router/core";
import { cloneRouter, getPluginApi, getRoutesApi } from "@real-router/core/api";

import type { Route, Router } from "@real-router/core";

/**
 * One URL opens one page, so registration refuses a second one there (#3381).
 *
 * Two routes meet at a URL in two ways their declared paths do not show:
 *
 * - a route under a catch-all prints its URL without the catch-all's text, so
 *   `/files/*path` > `/edit` is `/files/edit`;
 * - an index route (`""`, `"?x"`, `"/"`) prints its parent's URL.
 *
 * A parent yields its URL to its own index child. No other two pages share one.
 *
 * ⚑ A catch-all gets the URLs that `noMatch()` leaves to it, so it is refused
 * beside a catch-all with its URLs alone, and never for the pages on them.
 */

const QUIET = { logger: { level: "none" } } as const;

type Pair = readonly [label: string, first: Route, second: Route];

const page = (name: string, path: string): Route => ({ name, path });

const filesWith = (...children: Route[]): Route => ({
  name: "files",
  path: "/files/*path",
  children,
});

/** A catch-all with one page under it. */
const files = (path: string): Route => filesWith(page("page", path));

/** A route with a child and no path of its own. */
const group = (name: string, children = [page("in", `/${name}`)]): Route => ({
  name,
  path: "",
  children,
});

const UNDER_A_CATCH_ALL: readonly Pair[] = [
  ["the route with its path", files("/edit"), page("b", "/files/edit")],
  ["a param in its place", files("/edit"), page("b", "/files/:name")],
  ["params in its place", files("/:id/edit"), page("b", "/files/:name/:tab")],
  ["a catch-all over its param", files("/x/:id"), page("b", "/files/x/*rest")],
  ["a catch-all like its own", files("/x/*rest"), page("b", "/files/x/*tail")],
  ["a wider catch-all", files("/x/*rest"), page("b", "/files/:name/*tail")],
];

const AT_ONE_PLACE: readonly Pair[] = [
  ['two pages ""', page("a", ""), page("b", "")],
  ['pages "" and "?x"', page("a", ""), page("b", "?x")],
  ['pages "" and "/"', page("a", ""), page("b", "/")],
  ['pages "?x" and "/"', page("a", "?x"), page("b", "/")],
  ["two groups", group("a"), group("b")],
  ['a group and a page ""', group("a"), page("b", "")],
  ['a group and a page "/"', group("a"), page("b", "/")],
];

/** A group that leaves every path above it. */
const ABSOLUTE: Route = { ...group("b"), path: "~" };

/** Tables with two routes at one URL among the others, and the names of the two. */
const WITH_A_PAIR: readonly (readonly [
  label: string,
  table: readonly Route[],
  first: string,
  second: string,
])[] = [
  [
    "an absolute route at the URL of its parent",
    [{ ...page("a", "/"), children: [ABSOLUTE] }],
    "a",
    "a.b",
  ],
  [
    "an absolute route at the URL of another page",
    [page("a", "/"), { ...page("p", "/p"), children: [ABSOLUTE] }],
    "a",
    "p.b",
  ],
  [
    "a page at the URL that a parent yields to its index child",
    [{ ...page("a", "/a"), children: [page("home", "/")] }, page("b", "/a")],
    "a",
    "b",
  ],
  [
    "the first of two pages under a catch-all",
    [
      filesWith(page("edit", "/edit"), page("view", "/view")),
      page("b", "/files/edit"),
    ],
    "files.edit",
    "b",
  ],
  [
    "the last of two pages under a catch-all",
    [
      filesWith(page("view", "/view"), page("edit", "/edit")),
      page("b", "/files/edit"),
    ],
    "files.edit",
    "b",
  ],
  [
    "a catch-all under a catch-all, with a third right under it",
    [filesWith({ ...page("x", "/x/*rest"), children: [page("y", "/*tail")] })],
    "files.x",
    "files.x.y",
  ],
];

/** Where the routes of a table stand: the root path, and the parent if any. */
interface Place {
  readonly label: string;
  readonly rootPath: string;
  readonly parent?: Route;
}

const TOP: Place = { label: "at the top", rootPath: "" };
const PLACES: readonly Place[] = [
  TOP,
  { label: "under a root path", rootPath: "/app" },
  { label: "under a parent", rootPath: "", parent: page("p", "/p") },
  { label: "in a top-level group", rootPath: "", parent: page("p", "") },
];

/** The table with `children` at a place. */
const tableAt = ({ parent }: Place, children: Route[]): Route[] =>
  parent === undefined ? children : [{ ...parent, children }];

function routerAt(place: Place, table: Route[]): Router {
  const router = createRouter(table, QUIET);

  getPluginApi(router).setRootPath(place.rootPath);

  return router;
}

/** Each door that can bring the two routes of a pair to one place. */
const DOORS: readonly (readonly [
  string,
  (place: Place, routes: readonly [Route, Route]) => Router,
])[] = [
  [
    "createRouter",
    (place, routes) => routerAt(place, tableAt(place, [...routes])),
  ],
  [
    "add",
    (place, [first, second]) => {
      const router = routerAt(place, tableAt(place, [first]));
      const { parent } = place;

      getRoutesApi(router).add(
        second,
        parent === undefined ? {} : { parent: parent.name },
      );

      return router;
    },
  ],
  [
    "replace",
    (place, routes) => {
      const router = routerAt(place, [page("old", "/old")]);

      getRoutesApi(router).replace(tableAt(place, [...routes]));

      return router;
    },
  ],
];

/** Each door at each place it reaches: `createRouter` takes no root path. */
const DOORS_AT_PLACES = DOORS.flatMap(([door, run]) =>
  PLACES.filter(
    ({ rootPath }) => door !== "createRouter" || rootPath === "",
  ).map((place) => ({ door, run, place })),
);

/** Tables with no two routes at one URL until the root path is set. */
const NEW_ROOT_PATHS: readonly (readonly [
  label: string,
  table: readonly [Route, Route],
  rootPath: string,
])[] = [
  [
    "a top-level page and the absolute route with its new URL",
    [page("a", "/"), page("b", "~/app")],
    "/app",
  ],
  [
    "a route the new catch-all stands above, and one with its URL",
    [page("a", "/x"), page("b", "~/app/x")],
    "/app/*rest",
  ],
];

const opened = (router: Router, url: string): string | undefined =>
  getPluginApi(router).matchPath(url)?.name;

const refusalOf = (first: string, second: string): string =>
  `[router] Duplicate route path: routes "${first}" and "${second}" resolve to the same URL, and only one of them would open. Give them distinct paths.`;

describe("one URL, one page (#3381)", () => {
  it("CONTROL — no table of cells is empty", () => {
    expect(DOORS).toHaveLength(3);
    expect(DOORS_AT_PLACES).toHaveLength(11);
    expect(UNDER_A_CATCH_ALL).toHaveLength(6);
    expect(AT_ONE_PLACE).toHaveLength(7);
    expect(WITH_A_PAIR).toHaveLength(6);
    expect(NEW_ROOT_PATHS).toHaveLength(2);
    expect(TAKEN).toHaveLength(16);
  });

  describe.each(DOORS)("%s", (_door, run) => {
    it.each(UNDER_A_CATCH_ALL)(
      "refuses a page under a catch-all beside %s, in either order",
      (_label, first, second) => {
        expect(() => run(TOP, [first, second])).toThrow(
          refusalOf("files.page", "b"),
        );
        expect(() => run(TOP, [second, first])).toThrow(
          refusalOf("b", "files.page"),
        );
      },
    );
  });

  describe.each(DOORS_AT_PLACES)(
    "$door, $place.label",
    ({ door, run, place }) => {
      const prefix = place.parent === undefined ? "" : "p.";

      it.each(AT_ONE_PLACE)(
        "refuses %s, in either order",
        (_label, first, second) => {
          // `replace` refuses one path twice in its batch earlier, in other words.
          const words = (one: Route, two: Route): string =>
            door === "replace" && one.path === two.path
              ? '[router.addRoute] Path "" is already defined'
              : refusalOf(`${prefix}${one.name}`, `${prefix}${two.name}`);

          expect(() => run(place, [first, second])).toThrow(
            words(first, second),
          );
          expect(() => run(place, [second, first])).toThrow(
            words(second, first),
          );
        },
      );
    },
  );

  it.each(NEW_ROOT_PATHS)(
    "setRootPath refuses %s",
    (_label, table, rootPath) => {
      const router = createRouter([...table], QUIET);

      expect(() => {
        getPluginApi(router).setRootPath(rootPath);
      }).toThrow(refusalOf("a", "b"));
      expect(router.buildPath("a")).toBe(table[0].path);
    },
  );

  it.each(WITH_A_PAIR)("refuses %s", (_label, table, first, second) => {
    expect(() => createRouter([...table], QUIET)).toThrow(
      refusalOf(first, second),
    );
  });

  it("leaves the table as it was when it refuses a route", () => {
    const router = createRouter([files("/edit")], QUIET);

    expect(() => {
      getRoutesApi(router).add(page("b", "/files/edit"));
    }).toThrow(refusalOf("files.page", "b"));
    expect(opened(router, "/files/edit")).toBe("files.page");
    expect(getRoutesApi(router).has("b")).toBe(false);
  });

  // `/files/edit/deep` keeps `/files/edit` from the param route, so its removal
  // is what gives the URL to another page.
  it("removes nothing when the table that is left is refused", async () => {
    const router = createRouter(
      [
        page("home", "/"),
        files("/edit"),
        page("file", "/files/:name"),
        {
          name: "deep",
          path: "/files/edit/deep",
          defaultSearch: { tab: "log" },
          canActivate: () => () => false,
        },
        { name: "old", path: "/old", forwardTo: "deep" },
      ],
      QUIET,
    );
    const routes = getRoutesApi(router);
    const records = (): unknown[] =>
      ["deep", "old"].map((name) => routes.get(name));

    await router.start("/");

    const before = records();

    expect(opened(router, "/files/edit")).toBe("files.page");
    expect(() => {
      routes.remove("deep");
    }).toThrow(refusalOf("files.page", "file"));
    expect(opened(router, "/files/edit/deep")).toBe("deep");
    expect(records()).toStrictEqual(before);
    await expect(router.navigate("deep")).rejects.toMatchObject({
      code: "CANNOT_ACTIVATE",
    });
  });
});

const under = (...children: Route[]): Route[] => [
  { name: "p", path: "/p", children },
];

/** The table with the routes of each level the other way round. */
const reversed = (routes: readonly Route[]): Route[] =>
  routes
    .toReversed()
    .map((route) =>
      route.children === undefined
        ? route
        : { ...route, children: reversed(route.children) },
    );

/** `route` with a codec that takes `values` of its param and leaves the rest. */
const taking = (route: Route, param: string, values: RegExp): Route => ({
  ...route,
  decodeParams: (channels) => {
    if (values.test(channels.params[param])) {
      return channels;
    }

    throw noMatch();
  },
});

/** Tables that registration takes, and the route each URL opens. */
const TAKEN: readonly (readonly [
  label: string,
  table: readonly Route[],
  urls: Readonly<Record<string, string>>,
])[] = [
  [
    "a parent and its index child",
    under(page("home", "/"), page("x", "/x")),
    { "/p": "p.home", "/p/x": "p.x" },
  ],
  [
    "an index child of an index child",
    under(group("a", [group("b", [page("c", "/")])])),
    { "/p": "p.a.b.c" },
  ],
  [
    "a group alone in its place",
    under(group("a")),
    { "/p": "p.a", "/p/a": "p.a.in" },
  ],
  [
    "a group with the page of its place in it",
    under(group("a", [page("home", "/")])),
    { "/p": "p.a.home" },
  ],
  [
    "a top-level group with the page at `/` in it",
    [group("a", [page("home", "/"), page("x", "/x")]), page("y", "/y")],
    { "/": "a.home", "/x": "a.x", "/y": "y" },
  ],
  [
    "a page under a catch-all, with no other route at its URL",
    [files("/edit"), page("b", "/files/edit/b")],
    { "/files/edit": "files.page", "/files/edit/b": "b", "/files/x": "files" },
  ],
  [
    "a page under a catch-all with an index child",
    [filesWith({ ...page("edit", "/edit"), children: [page("home", "/")] })],
    { "/files/edit": "files.edit.home" },
  ],
  [
    "a page under a catch-all beside a param route that ends elsewhere",
    [files("/edit"), page("b", "/files/:name/history")],
    { "/files/edit": "files.page", "/files/x/history": "b" },
  ],
  [
    "a param page under a catch-all beside one of its URLs",
    [files("/:id"), page("b", "/files/new")],
    { "/files/7": "files.page", "/files/new": "b", "/files/7/x": "files" },
  ],
  [
    "a param page under a catch-all at the root beside the page at `/`",
    [
      page("home", "/"),
      { ...page("all", "/*rest"), children: [page("id", "/:id")] },
    ],
    { "/": "home", "/7": "all.id", "/7/x": "all" },
  ],
  [
    "a catch-all under a catch-all beside a param of one segment",
    [
      {
        name: "docs",
        path: "/docs/*page",
        children: [page("rev", "/raw/:rev"), page("raw", "/raw/*file")],
      },
    ],
    { "/docs/raw/1": "docs.rev", "/docs/raw/1/x": "docs.raw" },
  ],
  [
    "a catch-all with what is left of it by a deeper one",
    [files("/:lang/*rest")],
    { "/files/x": "files", "/files/en/x": "files.page" },
  ],
  [
    "a catch-all under a catch-all beside a page with its shortest URL",
    [files("/x/*rest"), page("b", "/files/x/:id")],
    { "/files/x/1": "b", "/files/x/1/2": "files.page" },
  ],
  [
    "a catch-all with the URLs that the pages under it leave",
    [
      {
        name: "docs",
        path: "/docs/*page",
        children: [
          taking(page("lang", "/:lang"), "lang", /^en$/),
          taking(page("file", "/:lang/*file"), "lang", /^en$/),
        ],
      },
    ],
    {
      "/docs/en": "docs.lang",
      "/docs/en/x": "docs.file",
      "/docs/x": "docs",
      "/docs/x/y": "docs",
    },
  ],
  [
    "a catch-all with the URLs that a catch-all right under it leaves",
    [
      {
        name: "docs",
        path: "/docs/*page",
        children: [taking(page("raw", "/*file"), "file", /\.md$/)],
      },
    ],
    { "/docs/x/y.md": "docs.raw", "/docs/x/y": "docs" },
  ],
  [
    "a catch-all with the URLs that one written right after it leaves",
    [
      page("all", "/*page"),
      taking(page("raw", "/*page/*file"), "file", /\.md$/),
    ],
    { "/x/y.md": "raw", "/x/y": "all" },
  ],
];

describe("a table with no such pair is taken (#3381)", () => {
  it.each(TAKEN)("%s, in either order", (_label, table, urls) => {
    const answers = (of: Router): Record<string, string | undefined> =>
      Object.fromEntries(
        Object.keys(urls).map((url) => [url, opened(of, url)]),
      );

    for (const routes of [[...table], reversed(table)]) {
      const router = createRouter(routes, QUIET);

      expect(answers(router)).toStrictEqual(urls);
      expect(answers(cloneRouter(router))).toStrictEqual(urls);
    }
  });
});
