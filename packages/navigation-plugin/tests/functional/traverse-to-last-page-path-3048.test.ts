import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { navigationPluginFactory } from "../../src";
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
 * an entry whose navigation builds that page's path, a navigation core refuses
 * as `SAME_STATES`. When every other entry of the route is such an entry, the
 * call rejects as it does when the current entry is the only one.
 *
 * A trailing slash separates two paths: under the default
 * `trailingSlash: "preserve"` an entry at `/users/view/1/` is matched with the
 * slash, and the navigation to it builds `/users/view/1`.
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

const at = (url: string): string => {
  const parsed = new URL(url);

  return parsed.pathname + parsed.search + parsed.hash;
};

async function traverse(cell: Cell): Promise<Cell["expected"]> {
  const mock = new MockNavigation(`${ORIGIN}${cell.landing ?? "/"}`);
  const router = createRouter(cell.routes ?? routerConfig, {
    defaultRoute: "home",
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
    // The earlier entry's URL lacks the key; matching it adds the key, as the
    // navigation to it does.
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
    name: "a link with a trailing slash earlier, the page at the path its navigation builds",
    steps: [link("/users/view/1/"), go("home"), go("users.view", { id: "1" })],
    target: "users.view",
    expected: { outcome: noEntry("users.view"), browser: "/users/view/1" },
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
    // The path rule: `/users/view/1/` and `/users/view/1` are two paths, and
    // core does not refuse a navigation from one to the other.
    name: "the same params at the path without the trailing slash the page keeps",
    steps: [go("users.view", { id: "1" }), go("home"), link("/users/view/1/")],
    target: "users.view",
    expected: { outcome: "resolved /users/view/1", browser: "/users/view/1" },
  },
  {
    // The entry's URL is the page's, and the navigation to it builds
    // `/users/view/1`: core does not refuse that navigation.
    name: "the same link with a trailing slash earlier in the history",
    steps: [link("/users/view/1/"), go("home"), link("/users/view/1/")],
    target: "users.view",
    expected: { outcome: "resolved /users/view/1", browser: "/users/view/1/" },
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
];

describe("navigation-plugin — traverseToLast skips the page the router shows (#3048)", () => {
  it("has a cell per shape — the tables are not vacuously green", () => {
    expect(SKIPPED).toHaveLength(8);
    expect(KEPT).toHaveLength(8);
  });

  it.each(SKIPPED)(
    "skips an entry whose navigation builds the page's path: $name",
    async (cell) => {
      await expect(traverse(cell)).resolves.toStrictEqual(cell.expected);
    },
  );

  it.each(KEPT)(
    "keeps an entry whose navigation builds another path: $name",
    async (cell) => {
      await expect(traverse(cell)).resolves.toStrictEqual(cell.expected);
    },
  );
});
