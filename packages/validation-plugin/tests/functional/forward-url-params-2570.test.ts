import { createRouter } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { Route, Router } from "@real-router/core";

/**
 * A forward's param check reads each end's params off its URL (#2570).
 *
 * The check refuses a forward whose target needs a param its source does not
 * hold. The root path's params are in every URL, a `~` path starts its URL over,
 * and a splat is in a URL only as its last segment — so the params a route is
 * under are not the params its URL carries.
 *
 * ⚑ A cell pins what bare core opens next to the plugin's verdict. Bare core
 * checks no params at registration: the accepted rows are the forwards it opens,
 * and the refused ones are those whose page it cannot build.
 */
interface Row {
  readonly what: string;
  readonly rootPath: string;
  /** The table, the forward's source first; `forward` is what makes it one. */
  readonly routes: (forward: Pick<Route, "forwardTo">) => Route[];
  readonly from: string;
  readonly to: string;
  /** The source's own URL, and the target's one it opens or the missing param. */
  readonly url: string;
  readonly opens?: string;
  readonly missing?: string;
}

const files = (child: Route): Route => ({
  name: "files",
  path: "/files/*path",
  children: [child],
});

const ROWS: readonly Row[] = [
  {
    what: "a page to an absolute one that repeats the root path's param",
    rootPath: "/:lang",
    routes: (forward) => [
      { name: "signin", path: "/signin", ...forward },
      { name: "login", path: "~/login/:lang" },
    ],
    from: "signin",
    to: "login",
    url: "/en/signin",
    opens: "/login/en",
  },
  {
    what: "a nested page to an absolute one that repeats the root path's param",
    rootPath: "/:lang",
    routes: (forward) => [
      {
        name: "account",
        path: "/account",
        children: [{ name: "signin", path: "/signin", ...forward }],
      },
      { name: "login", path: "~/login/:lang" },
    ],
    from: "account.signin",
    to: "login",
    url: "/en/account/signin",
    opens: "/login/en",
  },
  {
    what: "a page to an absolute one below a splat",
    rootPath: "",
    routes: (forward) => [
      { name: "go", path: "/go", ...forward },
      files({ name: "all", path: "~/everything" }),
    ],
    from: "go",
    to: "files.all",
    url: "/go",
    opens: "/everything",
  },
  {
    what: "a page to the site root, declared below a splat",
    rootPath: "",
    routes: (forward) => [
      { name: "go", path: "/go", ...forward },
      files({ name: "front", path: "~/" }),
    ],
    from: "go",
    to: "files.front",
    url: "/go",
    opens: "/",
  },
  {
    what: "a page to one below a splat, whose URL leaves the splat out",
    rootPath: "",
    routes: (forward) => [
      { name: "go", path: "/go", ...forward },
      files({ name: "edit", path: "/edit" }),
    ],
    from: "go",
    to: "files.edit",
    url: "/go",
    opens: "/files/edit",
  },
  {
    what: "an absolute page that repeats the root path's param to one under the root path",
    rootPath: "/:lang",
    routes: (forward) => [
      { name: "old", path: "~/old/:lang/:id", ...forward },
      { name: "page", path: "/page/:id" },
    ],
    from: "old",
    to: "page",
    url: "/old/en/7",
    opens: "/en/page/7",
  },
  {
    what: "a splat to a splat of the same name",
    rootPath: "",
    routes: (forward) => [
      { name: "docs", path: "/docs/*path", ...forward },
      { name: "wiki", path: "/wiki/*path" },
    ],
    from: "docs",
    to: "wiki",
    url: "/docs/a/b",
    opens: "/wiki/a/b",
  },
  {
    what: "a page below a param to one that needs it",
    rootPath: "",
    routes: (forward) => [
      {
        name: "users",
        path: "/users/:id",
        children: [{ name: "old", path: "/old", ...forward }],
      },
      { name: "profile", path: "/profile/:id" },
    ],
    from: "users.old",
    to: "profile",
    url: "/users/7/old",
    opens: "/profile/7",
  },
  {
    what: "an absolute page below a splat to one that needs the splat",
    rootPath: "",
    routes: (forward) => [
      files({ name: "all", path: "~/everything", ...forward }),
      { name: "wiki", path: "/wiki/*path" },
    ],
    from: "files.all",
    to: "wiki",
    url: "/everything",
    missing: "path",
  },
  {
    what: "a page below a splat to one that needs the splat",
    rootPath: "",
    routes: (forward) => [
      files({ name: "edit", path: "/edit", ...forward }),
      { name: "wiki", path: "/wiki/*path" },
    ],
    from: "files.edit",
    to: "wiki",
    url: "/files/edit",
    missing: "path",
  },
  {
    what: "a page to a splat with a slash after it, which is still its last segment",
    rootPath: "",
    routes: (forward) => [
      { name: "go", path: "/go", ...forward },
      { name: "wiki", path: "/wiki/*path/" },
    ],
    from: "go",
    to: "wiki",
    url: "/go",
    missing: "path",
  },
  {
    what: "a page to one that needs a param of its own beside the root path's",
    rootPath: "/:lang",
    routes: (forward) => [
      { name: "go", path: "/go", ...forward },
      { name: "page", path: "/page/:id" },
    ],
    from: "go",
    to: "page",
    url: "/en/go",
    missing: "id",
  },
];

interface Door {
  readonly door: string;
  /** The routes the router holds when the plugin arrives. */
  readonly held: (row: Row) => Route[];
  /** Whether the plugin arrives last, so that its arrival is the check. */
  readonly pluginLast?: true;
  readonly act: (router: Router, row: Row) => void;
  readonly refusal: (row: Row) => string;
}

const requires = ({ from, to, missing }: Row, head: string): string =>
  `[${head}] forwardTo target "${to}" requires params [${missing}] that are not available in source route "${from}"`;

const wired = (row: Row): Route[] => row.routes({ forwardTo: row.to });

const DOORS: readonly Door[] = [
  {
    door: "usePlugin",
    held: wired,
    pluginLast: true,
    act: (router) => {
      router.usePlugin(validationPlugin());
    },
    refusal: ({ from, to, missing }) =>
      `[validation-plugin] validateForwardToConsistency: forwardTo target "${to}" requires params [${missing}] not available in source route "${from}"`,
  },
  {
    door: "add, both ends in the batch",
    held: () => [],
    act: (router, row) => {
      getRoutesApi(router).add(wired(row));
    },
    refusal: (row) => requires(row, "router.addRoute"),
  },
  {
    door: "add, the target in the table",
    held: (row) => wired(row).slice(1),
    act: (router, row) => {
      getRoutesApi(router).add(wired(row).slice(0, 1));
    },
    refusal: (row) => requires(row, "router.addRoute"),
  },
  {
    door: "replace",
    held: () => [{ name: "before", path: "/before" }],
    act: (router, row) => {
      getRoutesApi(router).replace(wired(row));
    },
    refusal: (row) => requires(row, "router.addRoute"),
  },
  {
    door: "update",
    held: (row) => row.routes({}),
    act: (router, row) => {
      getRoutesApi(router).update(row.from, { forwardTo: row.to });
    },
    refusal: (row) => requires(row, "router.updateRoute"),
  },
];

const UNDER_PARENT: Door = {
  door: "add under { parent }",
  held: (row) => {
    const [{ name, path }, ...rest] = wired(row);

    return [{ name, path }, ...rest];
  },
  act: (router, row) => {
    const [{ name, children = [] }] = wired(row);

    getRoutesApi(router).add(children, { parent: name });
  },
  refusal: (row) => requires(row, "router.addRoute"),
};

function routerOver(rootPath: string, routes: Route[]): Router {
  const router = createRouter();

  getPluginApi(router).setRootPath(rootPath);

  if (routes.length > 0) {
    getRoutesApi(router).add(routes);
  }

  return router;
}

function verdict({ held, pluginLast, act }: Door, row: Row): string {
  const router = routerOver(row.rootPath, held(row));

  if (pluginLast === undefined) {
    router.usePlugin(validationPlugin());
  }

  try {
    act(router, row);

    return "accepted";
  } catch (error) {
    return (error as Error).message;
  }
}

/** The path bare core opens on the source's URL, or why it opens none. */
const opened = (row: Row): Promise<string> =>
  routerOver(row.rootPath, wired(row))
    .start(row.url)
    .then(
      ({ path }) => path,
      (error: unknown) => (error as Error).message,
    );

describe("a forward's param check reads each end's params off its URL (#2570)", () => {
  it.each(ROWS)("bare core, forwarding $what", async (row) => {
    await expect(opened(row)).resolves.toBe(
      row.opens ?? `[router.buildPath] Missing required param '${row.missing}'`,
    );
  });

  describe.each(DOORS)("$door", (door) => {
    it.each(ROWS)("judges a forward from $what", (row) => {
      expect(verdict(door, row)).toBe(
        row.missing === undefined ? "accepted" : door.refusal(row),
      );
    });
  });

  it("leaves an absolute target that drops a param to core, whose refusal says so", () => {
    const routes = [
      { name: "go", path: "/go", forwardTo: "user.list" },
      {
        name: "user",
        path: "/user/:id",
        children: [{ name: "list", path: "~/list" }],
      },
    ];
    const refusal = (withPlugin: boolean): string => {
      const router = routerOver("", []);

      if (withPlugin) {
        router.usePlugin(validationPlugin());
      }

      try {
        getRoutesApi(router).add(routes);

        return "accepted";
      } catch (error) {
        return (error as Error).message;
      }
    };

    expect(refusal(false)).toContain("':id' (bound by \"/user/:id\")");
    expect(refusal(true)).toBe(refusal(false));
  });

  it.each(ROWS.filter(({ from }) => from.includes(".")))(
    "add under { parent } judges a forward from $what",
    (row) => {
      expect(verdict(UNDER_PARENT, row)).toBe(
        row.missing === undefined ? "accepted" : UNDER_PARENT.refusal(row),
      );
    },
  );
});
