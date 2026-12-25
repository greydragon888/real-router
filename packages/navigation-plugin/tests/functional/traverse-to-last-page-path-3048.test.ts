import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import {
  createMockNavigationBrowser,
  queryRouterConfig,
  routerConfig,
} from "../helpers/testUtils";

import type { Route, Router } from "@real-router/core";

/**
 * `router.traverseToLast(name)` goes to the last history entry of `name` that
 * is not the page the router shows (#3048). Besides the current entry, it skips
 * every entry of that page, whatever its trailing slash (#3051): under the
 * default `trailingSlash: "preserve"`, `/users/view/1/` and `/users/view/1` are
 * two paths of one page. When every other entry of the route is such an entry,
 * the call rejects as it does when the current entry is the only one.
 */

const ORIGIN = "http://localhost";

interface Env {
  readonly router: Router;
  readonly mock: MockNavigation;
}

type Step = (env: Env) => Promise<unknown>;

interface Cell {
  readonly name: string;
  readonly landing?: string;
  readonly routes?: Route[];
  readonly options?: { readonly rewritePathOnMatch?: boolean };
  readonly setup?: (router: Router) => void;
  readonly steps: readonly Step[];
  readonly target: string;
  readonly expected: { readonly outcome: string; readonly browser: string };
}

/** A navigation of the router's. */
const go =
  (
    name: string,
    params: Record<string, string> = {},
    search?: Record<string, string>,
  ): Step =>
  ({ router }) =>
    router.navigate(name, params, search);

/** A fragment link on a user's page, as `<Link hash>` follows it. */
const fragment =
  (id: string): Step =>
  ({ router }) =>
    router.navigate("users.view", { id }, undefined, {
      hash: "reviews",
      force: true,
      hashChange: true,
    });

/** A navigation the browser starts: a link to `path`. */
const link =
  (path: string): Step =>
  async ({ mock }) => {
    await mock.navigate(`${ORIGIN}${path}`).finished;
  };

const noEntry = (name: string): string =>
  `rejected No history entry for route "${name}"`;

const langRouterConfig: Route[] = [
  {
    name: "users",
    path: "/users",
    children: [{ name: "view", path: "/view/:id?lang" }],
  },
  { name: "home", path: "/home?lang" },
];

/**
 * A `forwardState` interceptor that adds `lang` once `persist` has run, as
 * `@real-router/persistent-params-plugin` adds a key it persists.
 */
const PERSISTED_LANG = (() => {
  let lang: string | undefined;

  return {
    setup: (router: Router): void => {
      lang = undefined;
      getPluginApi(router).addInterceptor(
        "forwardState",
        (next, name, params, search) => {
          const forwarded = next(name, params, search);

          return lang === undefined
            ? forwarded
            : { ...forwarded, search: { ...forwarded.search, lang } };
        },
      );
    },
    persist: async (): Promise<void> => {
      lang = "en";
    },
  };
})();

/**
 * A `forwardState` interceptor that parses `sort` off the URL's text and refuses
 * anything else, its own answer included. So a match reads a page of `list`, and
 * a second pass of the interceptors over the state it made throws.
 */
const PARSED_SORT = {
  routes: [
    ...routerConfig,
    {
      name: "list",
      path: "/list?sort",
      encodeParams: ({ params, search }) => ({
        params,
        search: { ...search, sort: (search.sort as string[]).join(".") },
      }),
    },
  ] satisfies Route[],
  setup: (router: Router): void => {
    getPluginApi(router).addInterceptor(
      "forwardState",
      (next, name, params, search) => {
        if (name !== "list") {
          return next(name, params, search);
        }

        if (typeof search?.sort !== "string") {
          throw new TypeError("sort is not the URL's text");
        }

        return next(name, params, { ...search, sort: search.sort.split(".") });
      },
    );
  },
};

/**
 * Two routes whose codec throws on a URL the route matches: `day` prints an
 * invalid date by throwing, and `filter` reads a value that is not JSON by
 * throwing.
 */
const codecRouterConfig: Route[] = [
  ...routerConfig,
  {
    name: "day",
    path: "/day/:day",
    decodeParams: ({ params, search }) => ({
      params: { ...params, day: new Date(params.day) },
      search,
    }),
    encodeParams: ({ params, search }) => ({
      params: {
        ...params,
        day:
          params.day instanceof Date
            ? params.day.toISOString().slice(0, 10)
            : params.day,
      },
      search,
    }),
  },
  {
    name: "filter",
    path: "/filter/:filter",
    decodeParams: ({ params, search }) => ({
      params: { ...params, filter: JSON.parse(params.filter) },
      search,
    }),
  },
];

const at = (url: string): string => {
  const parsed = new URL(url);

  return parsed.pathname + parsed.search + parsed.hash;
};

async function traverse(cell: Cell): Promise<Cell["expected"]> {
  const mock = new MockNavigation(`${ORIGIN}${cell.landing ?? "/"}`);
  const router = createRouter(cell.routes ?? routerConfig, {
    defaultRoute: "home",
    ...cell.options,
  });

  cell.setup?.(router);
  router.usePlugin(
    navigationPluginFactory({}, createMockNavigationBrowser(mock)),
  );
  await router.start();

  for (const step of cell.steps) {
    await step({ router, mock });
  }

  const outcome = await router.traverseToLast(cell.target).then(
    (state) => `resolved ${state.path}`,
    (error: unknown) => `rejected ${(error as Error).message}`,
  );
  const result = { outcome, browser: at(mock.currentUrl) };

  router.stop();

  return result;
}

const SKIPPED: readonly Cell[] = [
  {
    name: "a fragment of the page the router shows, then the previous user",
    steps: [
      go("users.view", { id: "1" }),
      go("users.view", { id: "2" }),
      fragment("2"),
    ],
    target: "users.view",
    expected: { outcome: "resolved /users/view/1", browser: "/users/view/1" },
  },
  {
    name: "a fragment of the only user",
    steps: [go("users.view", { id: "2" }), fragment("2")],
    target: "users.view",
    expected: {
      outcome: noEntry("users.view"),
      browser: "/users/view/2#reviews",
    },
  },
  {
    name: "the same URL earlier in the history",
    steps: [
      go("users.view", { id: "1" }),
      go("home"),
      go("users.view", { id: "1" }),
    ],
    target: "users.view",
    expected: { outcome: noEntry("users.view"), browser: "/users/view/1" },
  },
  {
    name: "the same query earlier in the history",
    routes: queryRouterConfig,
    steps: [
      go("users.list", {}, { tab: "a" }),
      go("home"),
      go("users.list", {}, { tab: "a" }),
    ],
    target: "users.list",
    expected: { outcome: noEntry("users.list"), browser: "/users/list?tab=a" },
  },
  {
    // The earlier entry's URL lacks the key, and matching that URL adds it: the
    // entry's state prints the path the page's state prints.
    name: "a key a forwardState interceptor adds, absent from the earlier entry's URL",
    routes: langRouterConfig,
    setup: PERSISTED_LANG.setup,
    steps: [
      go("users.view", { id: "1" }),
      PERSISTED_LANG.persist,
      go("home"),
      go("users.view", { id: "1" }),
    ],
    target: "users.view",
    expected: {
      outcome: noEntry("users.view"),
      browser: "/users/view/1?lang=en",
    },
  },
  {
    name: "a landing URL with a trailing slash, then a fragment",
    landing: "/users/view/2/",
    steps: [fragment("2")],
    target: "users.view",
    expected: {
      outcome: noEntry("users.view"),
      browser: "/users/view/2#reviews",
    },
  },
  {
    name: "a link with a trailing slash, a fragment, then the previous user",
    steps: [
      go("users.view", { id: "1" }),
      link("/users/view/2/"),
      fragment("2"),
    ],
    target: "users.view",
    expected: { outcome: "resolved /users/view/1", browser: "/users/view/1" },
  },
  {
    name: "a link with a trailing slash earlier, the page at the path without it",
    steps: [link("/users/view/1/"), go("home"), go("users.view", { id: "1" })],
    target: "users.view",
    expected: { outcome: noEntry("users.view"), browser: "/users/view/1" },
  },
  {
    name: "the same params earlier, without the trailing slash the page keeps",
    steps: [go("users.view", { id: "1" }), go("home"), link("/users/view/1/")],
    target: "users.view",
    expected: { outcome: noEntry("users.view"), browser: "/users/view/1/" },
  },
  {
    name: "the same link with a trailing slash earlier in the history",
    steps: [link("/users/view/1/"), go("home"), link("/users/view/1/")],
    target: "users.view",
    expected: { outcome: noEntry("users.view"), browser: "/users/view/1/" },
  },
  {
    // A fragment link the browser follows keeps the page's trailing slash.
    name: "a page with a trailing slash, a fragment link on it, then the previous user",
    steps: [
      link("/users/view/1/"),
      link("/users/view/2/"),
      link("/users/view/2/#reviews"),
    ],
    target: "users.view",
    expected: { outcome: "resolved /users/view/1/", browser: "/users/view/1/" },
  },
  {
    name: "the same query earlier, without the trailing slash the page keeps",
    routes: queryRouterConfig,
    steps: [
      link("/users/list?tab=a"),
      link("/home"),
      link("/users/list/?tab=a"),
    ],
    target: "users.list",
    expected: { outcome: noEntry("users.list"), browser: "/users/list/?tab=a" },
  },
  {
    // The route's codec cannot read the path the router printed for the page,
    // so the page keeps that path, and the entry that prints it is skipped.
    name: "the same filter earlier, the page at a path its route's codec cannot read",
    routes: codecRouterConfig,
    options: { rewritePathOnMatch: false },
    steps: [
      link("/filter/%22x%22"),
      link("/home"),
      go("filter", { filter: "x" }),
    ],
    target: "filter",
    expected: { outcome: noEntry("filter"), browser: "/filter/x" },
  },
];

const KEPT: readonly Cell[] = [
  {
    name: "another route",
    steps: [go("users.list"), go("users.view", { id: "1" })],
    target: "users.list",
    expected: { outcome: "resolved /users/list", browser: "/users/list" },
  },
  {
    name: "the same route at another path",
    steps: [
      go("users.view", { id: "1" }),
      go("home"),
      go("users.view", { id: "2" }),
    ],
    target: "users.view",
    expected: { outcome: "resolved /users/view/1", browser: "/users/view/1" },
  },
  {
    name: "the route's last entry, a fragment, seen from another route",
    steps: [go("users.view", { id: "1" }), fragment("1"), go("home")],
    target: "users.view",
    expected: {
      outcome: "resolved /users/view/1",
      browser: "/users/view/1#reviews",
    },
  },
  {
    name: "the same route with another query",
    routes: queryRouterConfig,
    steps: [go("users.list", {}, { tab: "a" }), go("users.list")],
    target: "users.list",
    expected: {
      outcome: "resolved /users/list?tab=a",
      browser: "/users/list?tab=a",
    },
  },
  {
    name: "another user, both with a trailing slash",
    steps: [link("/users/view/1/"), link("/users/view/2/")],
    target: "users.view",
    expected: { outcome: "resolved /users/view/1/", browser: "/users/view/1/" },
  },
  {
    // The page is the router's: a 404 page shown at another path keeps the
    // URL of a user visited earlier, and that user's entry is a destination.
    name: "an earlier entry at the URL a 404 page keeps",
    steps: [
      go("users.view", { id: "2" }),
      go("users.view", { id: "1" }),
      go("home"),
      go("users.view", { id: "1" }),
      async ({ router }) => router.navigateToNotFound("/missing"),
    ],
    target: "users.view",
    expected: { outcome: "resolved /users/view/1", browser: "/users/view/1" },
  },
  {
    // The current entry is skipped by its key: a 404 page shown at another
    // path keeps the URL of the user it replaced.
    name: "an earlier user, the current entry under a 404 page shown at another path",
    steps: [
      go("users.view", { id: "2" }),
      go("users.view", { id: "1" }),
      async ({ router }) => router.navigateToNotFound("/missing"),
    ],
    target: "users.view",
    expected: { outcome: "resolved /users/view/2", browser: "/users/view/2" },
  },
  {
    // The router printed the page's path from the text a link passed, and
    // reading it back throws: the route's codec cannot print the invalid date
    // it decodes from that text.
    name: "an earlier user, the page at a day its route's codec cannot print",
    routes: codecRouterConfig,
    steps: [
      link("/users/view/1/"),
      link("/home"),
      go("day", { day: "garbage" }),
    ],
    target: "users.view",
    expected: { outcome: "resolved /users/view/1/", browser: "/users/view/1/" },
  },
  {
    // The page is read, and printing it as an entry is printed throws.
    name: "an earlier user, the page at a list whose interceptor refuses its own answer",
    ...PARSED_SORT,
    steps: [link("/users/view/1/"), link("/home"), link("/list?sort=a.b")],
    target: "users.view",
    expected: { outcome: "resolved /users/view/1/", browser: "/users/view/1/" },
  },
  {
    // Reading the page throws: a 404 page shown at a URL whose route's codec
    // cannot read it.
    name: "an earlier user, a 404 page at a URL its route's codec cannot read",
    routes: codecRouterConfig,
    steps: [
      link("/users/view/1/"),
      link("/home"),
      async ({ router }) => router.navigateToNotFound("/filter/x"),
    ],
    target: "users.view",
    expected: { outcome: "resolved /users/view/1/", browser: "/users/view/1/" },
  },
];

describe("navigation-plugin — traverseToLast skips the page the router shows (#3048, #3051)", () => {
  it("has a cell per shape — the tables are not vacuously green", () => {
    expect(SKIPPED).toHaveLength(13);
    expect(KEPT).toHaveLength(10);
  });

  it.each(SKIPPED)(
    "skips an entry of the page the router shows: $name",
    async (cell) => {
      await expect(traverse(cell)).resolves.toStrictEqual(cell.expected);
    },
  );

  it.each(KEPT)("keeps an entry of another page: $name", async (cell) => {
    await expect(traverse(cell)).resolves.toStrictEqual(cell.expected);
  });
});
