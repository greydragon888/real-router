import { describe, it, expect } from "vitest";

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import type { Route, Router } from "@real-router/core";

/**
 * A URL that spells a route's own marker — a link whose `:id` nobody filled in —
 * carries that text as the param's value (#3017).
 *
 * ⚑ In every row but the first the URL is the full path of a route whose OWN
 * segment binds nothing, and the marker is an ancestor's. The static cache keys
 * a route by that text, so caching such a route answers the URL without the
 * ancestor's param.
 */
interface Row {
  readonly label: string;
  readonly routes: Route[];
  readonly rootPath?: string;
  readonly url: string;
  readonly name: string;
  readonly params: Record<string, string>;
}

const USERS: Route[] = [
  {
    name: "users",
    path: "/users/:id",
    children: [
      { name: "edit", path: "/edit", children: [{ name: "tab", path: "/" }] },
      { name: "log", path: "/log?q" },
    ],
  },
];

const ROWS: readonly Row[] = [
  {
    label: "the route with the marker",
    routes: USERS,
    url: "/users/:id",
    name: "users",
    params: { id: ":id" },
  },
  {
    label: "a static child of it",
    routes: USERS,
    url: "/users/:id/log",
    name: "users.log",
    params: { id: ":id" },
  },
  {
    label: "a static child of it, with a query",
    routes: USERS,
    url: "/users/:id/log?q=x",
    name: "users.log",
    params: { id: ":id" },
  },
  {
    label: "the index of a static child",
    routes: USERS,
    url: "/users/:id/edit",
    name: "users.edit.tab",
    params: { id: ":id" },
  },
  {
    label: "a static route under a root path with a marker",
    routes: [{ name: "home", path: "/home" }],
    rootPath: "/:locale",
    url: "/:locale/home",
    name: "home",
    params: { locale: ":locale" },
  },
  {
    label: "a static child of a splat, which the splat captures",
    routes: [
      {
        name: "files",
        path: "/files/*path",
        children: [{ name: "raw", path: "/raw" }],
      },
    ],
    url: "/files/*path/raw",
    name: "files",
    params: { path: "*path/raw" },
  },
];

function routerOf(row: Row): Router {
  const router = createRouter(row.routes);

  if (row.rootPath !== undefined) {
    getPluginApi(router).setRootPath(row.rootPath);
  }

  return router;
}

describe("a URL that spells a marker holds it as the param's value (#3017)", () => {
  it("CONTROL — every row registers a cell", () => {
    expect(ROWS).toHaveLength(6);
  });

  it.each(ROWS)("$label: $url", (row) => {
    const state = getPluginApi(routerOf(row)).matchPath(row.url);

    expect(state?.name).toBe(row.name);
    expect(state?.params).toStrictEqual(row.params);
    expect(state?.path).toBe(row.url);
  });

  it("CONTROL — an absolute child leaves the ancestor's marker out of its path", () => {
    const router = createRouter([
      {
        name: "files",
        path: "/files/*path",
        children: [{ name: "all", path: "~/everything" }],
      },
    ]);

    const state = getPluginApi(router).matchPath("/everything");

    expect(state?.name).toBe("files.all");
    expect(state?.params).toStrictEqual({});
  });
});
