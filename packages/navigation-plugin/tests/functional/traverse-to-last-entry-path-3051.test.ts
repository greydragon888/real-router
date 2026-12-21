import { createRouter } from "@real-router/core";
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
 * `router.traverseToLast(name)` commits the state the URL of the entry it
 * traverses to matches, as a browser traversal onto that entry does (#3051).
 * Under the default `trailingSlash: "preserve"` that state keeps the entry's
 * trailing slash, which a path rebuilt from the route drops.
 */

const ORIGIN = "http://localhost";

interface Env {
  readonly router: Router;
  readonly mock: MockNavigation;
}

type Step = (env: Env) => Promise<unknown>;

interface Cell {
  readonly name: string;
  readonly base?: string;
  readonly routes?: Route[];
  readonly steps: readonly Step[];
  readonly target: string;
  /** The path of the entry the call reaches, without the base and the fragment. */
  readonly entry: string;
}

/** A navigation of the router's. */
const go =
  (name: string, params: Record<string, string> = {}): Step =>
  ({ router }) =>
    router.navigate(name, params);

/** A navigation the browser starts: a link to `path`. */
const link =
  (path: string): Step =>
  async ({ mock }) => {
    await mock.navigate(`${ORIGIN}${path}`).finished;
  };

/** `history.pushState()`: a navigation that stays in the document. */
const historyPush =
  (path: string): Step =>
  async ({ mock }) => {
    await mock.historyPushState(`${ORIGIN}${path}`).finished;
  };

const back: Step = async ({ mock }) => {
  await mock.back().finished;
};

const traverse =
  (name: string): Step =>
  ({ router }) =>
    router.traverseToLast(name);

async function setUp(cell: Cell): Promise<Env> {
  const base = cell.base ?? "";
  const mock = new MockNavigation(`${ORIGIN}${base}/`);
  const router = createRouter(cell.routes ?? routerConfig, {
    defaultRoute: "home",
  });

  router.usePlugin(
    navigationPluginFactory({ base }, createMockNavigationBrowser(mock)),
  );
  await router.start();

  for (const step of cell.steps) {
    await step({ router, mock });
  }

  return { router, mock };
}

/** The path the router shows and the address bar's, without the base and the fragment. */
function shown({ router, mock }: Env, cell: Cell) {
  const url = new URL(mock.currentUrl);

  return {
    router: router.getState()?.path,
    addressBar: url.pathname.slice((cell.base ?? "").length) + url.search,
  };
}

/** `traverseToLast`, and the index of the entry it reaches. */
async function viaTraverseToLast(cell: Cell) {
  const env = await setUp(cell);

  await env.router.traverseToLast(cell.target);

  const result = {
    shown: shown(env, cell),
    // -1 reaches no entry, and the browser traversal below throws on it.
    index: env.mock.currentEntry?.index ?? -1,
  };

  env.router.stop();

  return result;
}

/** A browser traversal onto the entry at `index`: Back or Forward. */
async function viaBrowserTraversal(cell: Cell, index: number) {
  const env = await setUp(cell);

  await env.mock.traverseTo(env.mock.entries()[index].key).finished;

  const result = shown(env, cell);

  env.router.stop();

  return result;
}

const CELLS: readonly Cell[] = [
  {
    // The control: the router built the entry's URL.
    name: "an entry the router built",
    steps: [go("users.view", { id: "1" }), go("home")],
    target: "users.view",
    entry: "/users/view/1",
  },
  {
    name: "back onto an entry with a trailing slash, from another route",
    steps: [link("/users/view/1/"), link("/home")],
    target: "users.view",
    entry: "/users/view/1/",
  },
  {
    name: "back onto another user's entry with a trailing slash",
    steps: [link("/users/view/1/"), link("/users/view/2/")],
    target: "users.view",
    entry: "/users/view/1/",
  },
  {
    name: "forward onto an entry with a trailing slash",
    steps: [
      link("/users/view/1/"),
      link("/home"),
      link("/users/view/2/"),
      back,
    ],
    target: "users.view",
    entry: "/users/view/2/",
  },
  {
    name: "a second call, from the page the first one committed",
    steps: [
      link("/users/view/1/"),
      link("/users/view/2/"),
      link("/home"),
      traverse("users.view"),
    ],
    target: "users.view",
    entry: "/users/view/1/",
  },
  {
    name: "an entry with a trailing slash and a query",
    routes: queryRouterConfig,
    steps: [
      link("/users/list/?tab=b"),
      link("/home"),
      link("/users/list/?tab=a"),
    ],
    target: "users.list",
    entry: "/users/list/?tab=b",
  },
  {
    name: "an entry with a trailing slash under a base",
    base: "/app",
    steps: [link("/app/users/view/1/"), link("/app/home")],
    target: "users.view",
    entry: "/users/view/1/",
  },
  {
    name: "an entry with a trailing slash, from a 404 page",
    steps: [link("/users/view/1/"), historyPush("/nope/")],
    target: "users.view",
    entry: "/users/view/1/",
  },
];

describe("navigation-plugin — traverseToLast commits the entry it traverses to (#3051)", () => {
  it("has a cell per shape — the table is not vacuously green", () => {
    expect(CELLS).toHaveLength(8);
  });

  it.each(CELLS)(
    "shows the entry's own path, as a browser traversal onto it does: $name",
    async (cell) => {
      const traversed = await viaTraverseToLast(cell);
      const browserTraversal = await viaBrowserTraversal(cell, traversed.index);

      expect({
        traverseToLast: traversed.shown,
        browserTraversal,
      }).toStrictEqual({
        traverseToLast: { router: cell.entry, addressBar: cell.entry },
        browserTraversal: { router: cell.entry, addressBar: cell.entry },
      });
    },
  );
});
