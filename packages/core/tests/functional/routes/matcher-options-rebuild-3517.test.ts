import { describe, it, expect } from "vitest";

import { createRouter } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";

import type { Options, Route, Router } from "@real-router/core";

/**
 * A door that rebuilds the route table hands the matcher the options the router
 * was created with (#3517). Each door passes them by itself, and one that forgets
 * leaves a router that matches and prints by the defaults from then on.
 */
const HOME: Route = { name: "home", path: "/home" };
const PAGES: Route[] = [
  { name: "list", path: "/list?tags" },
  { name: "item", path: "/item/:id" },
];

const OPTIONS: Partial<Options> = {
  caseSensitive: false,
  trailingSlash: "strict",
  queryParamsMode: "strict",
  urlParamsEncoding: "uri",
  queryParams: { arrayFormat: "brackets" },
};

/** One reading per option, each of which the default answers differently. */
function readings(router: Router): Record<string, string | undefined> {
  const { matchPath } = getPluginApi(router);

  return {
    caseSensitive: matchPath("/LIST")?.name,
    trailingSlash: matchPath("/list/")?.name,
    queryParamsMode: matchPath("/list?stray=1")?.name,
    urlParamsEncoding: router.buildPath("item", { id: "a,b&c" }),
    queryParams: router.buildPath("list", {}, { tags: ["a", "b"] }),
  };
}

/** The doors that rebuild a table with routes in it: what it holds, the call. */
const DOORS: [string, Route[], (router: Router) => void][] = [
  [
    "add",
    [HOME],
    (router) => {
      getRoutesApi(router).add(PAGES);
    },
  ],
  [
    "replace",
    [HOME],
    (router) => {
      getRoutesApi(router).replace([HOME, ...PAGES]);
    },
  ],
  [
    "remove",
    [HOME, ...PAGES, { name: "gone", path: "/gone" }],
    (router) => {
      getRoutesApi(router).remove("gone");
    },
  ],
  [
    "setRootPath",
    [HOME, ...PAGES],
    (router) => {
      getPluginApi(router).setRootPath("?lang");
    },
  ],
];

describe("a rebuild of the route table keeps the options of the matcher (#3517)", () => {
  const created = readings(createRouter([HOME, ...PAGES], OPTIONS));

  it("CONTROL — each option has a reading that tells it from the default", () => {
    const byDefault = readings(createRouter([HOME, ...PAGES]));

    expect(Object.keys(created)).toStrictEqual(Object.keys(OPTIONS));
    expect(
      Object.keys(created).filter((name) => created[name] === byDefault[name]),
    ).toStrictEqual([]);
    expect(DOORS).toHaveLength(4);
  });

  it.each(DOORS)("%s", (_door, before, rebuild) => {
    const router = createRouter(before, OPTIONS);

    rebuild(router);

    expect(readings(router)).toStrictEqual(created);
  });
});
