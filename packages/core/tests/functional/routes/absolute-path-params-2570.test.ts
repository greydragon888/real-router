import { describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";
import { cloneRouter, getPluginApi, getRoutesApi } from "@real-router/core/api";

import type { Params, Route, Router } from "@real-router/core";
import type { RoutesApi } from "@real-router/core/api";

/**
 * The URL of a route has to carry every `:param` bound above it, by a route it is
 * under or by the root path: without one, `matchPath` answers the URL the route
 * itself built with a state that lacks the value. Registration refuses a route
 * that drops one (#2570).
 *
 * ⚑ The paths alone decide. A clone builds its table from names and paths, with
 * no codec or forward in it, so a verdict that read either would refuse the
 * clone of a table the base accepted.
 */
interface Shape {
  readonly label: string;
  readonly routes: readonly Route[];
  readonly rootPath?: string;
  /** The full name of the route the row is about. */
  readonly name: string;
}

interface Refused extends Shape {
  /** The path of that route, as the table declares it. */
  readonly path: string;
  /** The param it drops, and the path that binds it. */
  readonly param: string;
  readonly boundBy: string;
}

interface Accepted extends Shape {
  readonly params: Params;
  readonly url: string;
}

/** `p` at `parentPath`, and the `~` route `c` under it. */
const under = (parentPath: string, path: string): Route[] => [
  { name: "p", path: parentPath, children: [{ name: "c", path }] },
];

const REFUSED: readonly Refused[] = [
  {
    label: "its `~` path leaves the parent that binds it",
    routes: under("/p/:pid", "~/c"),
    name: "p.c",
    path: "~/c",
    param: "pid",
    boundBy: "/p/:pid",
  },
  {
    label: "its `~` path leaves a route further up that binds it",
    routes: [
      {
        name: "a",
        path: "/a",
        children: [
          { name: "b", path: "/b/:bid", children: under("/p", "~/c") },
        ],
      },
    ],
    name: "a.b.p.c",
    path: "~/c",
    param: "bid",
    boundBy: "/a/b/:bid",
  },
  {
    label: "its `~` path leaves the root path that binds it",
    routes: [{ name: "c", path: "~/c" }],
    rootPath: "/:lang",
    name: "c",
    path: "~/c",
    param: "lang",
    boundBy: "/:lang",
  },
  {
    label: "its `~` path repeats the other one of two",
    routes: under("/p/:x/:y", "~/c/:y"),
    name: "p.c",
    path: "~/c/:y",
    param: "x",
    boundBy: "/p/:x/:y",
  },
  {
    label: "its `~` path leaves another `~` path that binds it",
    routes: [{ name: "a", path: "/a", children: under("~/p/:pid", "~/c") }],
    name: "a.p.c",
    path: "~/c",
    param: "pid",
    boundBy: "/p/:pid",
  },
  {
    label: "two paths above bind it, the nearer one by repeating it",
    routes: under("~/p/:lang", "~/c"),
    rootPath: "/:lang",
    name: "p.c",
    path: "~/c",
    param: "lang",
    boundBy: "/p/:lang",
  },
  {
    label: "its `~` path leaves the index route of the one that binds it",
    routes: [{ name: "a", path: "/a/:aid", children: under("/", "~/c") }],
    name: "a.p.c",
    path: "~/c",
    param: "aid",
    boundBy: "/a/:aid",
  },
  {
    label: "its `~` path names it in the query, which is the other channel",
    routes: under("/p/:pid", "~/c?pid"),
    name: "p.c",
    path: "~/c?pid",
    param: "pid",
    boundBy: "/p/:pid",
  },
  {
    label: "its `~` path names it on a splat that does not end the path",
    routes: under("/p/:pid", "~/c/*pid/edit"),
    name: "p.c",
    path: "~/c/*pid/edit",
    param: "pid",
    boundBy: "/p/:pid",
  },
  {
    label:
      "a `~` path above it repeats it as a splat, which ends that path only",
    routes: [
      {
        name: "p",
        path: "/p/:pid",
        children: [
          {
            name: "c",
            path: "~/c/*pid",
            children: [{ name: "x", path: "/x" }],
          },
        ],
      },
    ],
    name: "p.c.x",
    path: "/x",
    param: "pid",
    boundBy: "/p/:pid",
  },
  {
    label: "it groups pages that repeat the param",
    routes: [
      {
        name: "p",
        path: "/p/:pid",
        children: [
          { name: "c", path: "~", children: [{ name: "x", path: "/x/:pid" }] },
        ],
      },
    ],
    name: "p.c",
    path: "~",
    param: "pid",
    boundBy: "/p/:pid",
  },
  {
    label: "its codec would carry the value another way",
    routes: [
      {
        name: "p",
        path: "/p/:pid",
        children: [
          {
            name: "c",
            path: "~/c?user",
            encodeParams: ({ params }) => ({
              params: {},
              search: { user: params.pid },
            }),
            decodeParams: ({ search }) => ({
              params: { pid: search.user },
              search: {},
            }),
          },
        ],
      },
    ],
    name: "p.c",
    path: "~/c?user",
    param: "pid",
    boundBy: "/p/:pid",
  },
  {
    label: "its defaultParams would fill the value",
    routes: [
      {
        name: "p",
        path: "/p/:pid",
        children: [{ name: "c", path: "~/c", defaultParams: { pid: "1" } }],
      },
    ],
    name: "p.c",
    path: "~/c",
    param: "pid",
    boundBy: "/p/:pid",
  },
  {
    label: "it only forwards",
    routes: [
      { name: "home", path: "/home" },
      {
        name: "p",
        path: "/p/:pid",
        children: [{ name: "c", path: "~/c", forwardTo: "home" }],
      },
    ],
    name: "p.c",
    path: "~/c",
    param: "pid",
    boundBy: "/p/:pid",
  },
];

const ACCEPTED: readonly Accepted[] = [
  {
    label: "its `~` path repeats the parent's param",
    routes: under("/p/:pid", "~/c/:pid"),
    name: "p.c",
    params: { pid: "7" },
    url: "/c/7",
  },
  {
    label: "its `~` path repeats the root path's param",
    routes: [{ name: "c", path: "~/c/:lang" }],
    rootPath: "/:lang",
    name: "c",
    params: { lang: "en" },
    url: "/c/en",
  },
  {
    label: "its `~` path repeats both, in an order of its own",
    routes: under("/p/:pid", "~/c/:pid/:lang"),
    rootPath: "/:lang",
    name: "p.c",
    params: { lang: "en", pid: "7" },
    url: "/c/7/en",
  },
  {
    label: "its `~` path declares a query name after the param it repeats",
    routes: under("/p/:pid", "~/c/:pid?tab"),
    name: "p.c",
    params: { pid: "7" },
    url: "/c/7",
  },
  {
    label: "its `~` path repeats the param as the splat that ends it",
    routes: under("/p/:pid", "~/c/*pid"),
    name: "p.c",
    params: { pid: "7" },
    url: "/c/7",
  },
  {
    label: "a `~` path above it repeats the param",
    routes: [
      {
        name: "p",
        path: "/p/:pid",
        children: [
          {
            name: "c",
            path: "~/c/:pid",
            children: [{ name: "x", path: "/x" }],
          },
        ],
      },
    ],
    name: "p.c.x",
    params: { pid: "7" },
    url: "/c/7/x",
  },
  {
    label: "it repeats the param below a `~` path that does so as a splat",
    routes: [
      {
        name: "p",
        path: "/p/:pid",
        children: [
          {
            name: "c",
            path: "~/c/*pid",
            children: [{ name: "x", path: "/x/:pid" }],
          },
        ],
      },
    ],
    name: "p.c.x",
    params: { pid: "7" },
    url: "/c/x/7",
  },
  {
    label: "its `~` path repeats what another `~` path binds",
    routes: [
      { name: "a", path: "/a", children: under("~/p/:pid", "~/c/:pid") },
    ],
    name: "a.p.c",
    params: { pid: "7" },
    url: "/c/7",
  },
  {
    label: "nothing above binds a param",
    routes: under("/p", "~/c/:cid"),
    rootPath: "/app",
    name: "p.c",
    params: { cid: "7" },
    url: "/c/7",
  },
  {
    label: "the paths above declare query names alone",
    routes: under("/p?tab", "~/c"),
    rootPath: "?lang",
    name: "p.c",
    params: {},
    url: "/c",
  },
  {
    label: "the path above binds a splat, which a route below does not inherit",
    routes: under("/files/*rest", "~/c"),
    name: "p.c",
    params: {},
    url: "/c",
  },
];

/** Adds a table one level at a time, each route under its parent's name. */
function addByParent(
  api: RoutesApi,
  routes: readonly Route[],
  parent?: string,
): void {
  for (const { children = [], ...route } of routes) {
    api.add(route, parent === undefined ? {} : { parent });
    addByParent(
      api,
      children,
      parent === undefined ? route.name : `${parent}.${route.name}`,
    );
  }
}

function withRoot(
  { rootPath = "" }: Pick<Shape, "rootPath">,
  routes: Route[] = [],
): Router {
  const router = createRouter(routes);

  getPluginApi(router).setRootPath(rootPath);

  return router;
}

interface Door {
  readonly door: string;
  readonly build: (shape: Shape) => Router;
}

const DOORS: readonly Door[] = [
  {
    door: "createRouter, then setRootPath",
    build: (shape) => withRoot(shape, [...shape.routes]),
  },
  {
    door: "add",
    build: (shape) => {
      const router = withRoot(shape);

      getRoutesApi(router).add([...shape.routes]);

      return router;
    },
  },
  {
    door: "add under { parent }",
    build: (shape) => {
      const router = withRoot(shape);

      addByParent(getRoutesApi(router), shape.routes);

      return router;
    },
  },
  {
    door: "replace",
    build: (shape) => {
      const router = withRoot(shape, [{ name: "old", path: "/old" }]);

      getRoutesApi(router).replace([...shape.routes]);

      return router;
    },
  },
];

/** One refused call per operation, over a table that holds `p /p/:pid`. */
const OPERATIONS: readonly {
  readonly operation: string;
  readonly run: (router: Router) => void;
}[] = [
  {
    operation: "add",
    run: (router) => {
      getRoutesApi(router).add([
        { name: "extra", path: "/extra" },
        { name: "q", path: "/q/:qid", children: [{ name: "c", path: "~/c" }] },
      ]);
    },
  },
  {
    operation: "add under { parent }",
    run: (router) => {
      getRoutesApi(router).add({ name: "c", path: "~/c" }, { parent: "p" });
    },
  },
  {
    operation: "replace",
    run: (router) => {
      getRoutesApi(router).replace([
        { name: "extra", path: "/extra" },
        ...under("/p/:pid", "~/c"),
      ]);
    },
  },
  {
    operation: "setRootPath",
    run: (router) => {
      getPluginApi(router).setRootPath("/:lang");
    },
  },
];

const refusal = ({
  path,
  name,
  param,
  boundBy,
}: Pick<Refused, "path" | "name" | "param" | "boundBy">): Error =>
  new Error(
    `[router] Path "${path}" of route "${name}" drops ':${param}' (bound by "${boundBy}"): the route's URL would read back without the value. Repeat ':${param}' in the path, or declare the route where nothing above it binds ':${param}'.`,
  );

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }

  return undefined;
}

describe("a route's URL carries every param bound above it (#2570)", () => {
  it("covers every door that can put a route under a path", () => {
    // Anti-vacuum: an emptied table registers no cell and passes silently.
    expect(DOORS).toHaveLength(4);
    expect(REFUSED).toHaveLength(14);
    expect(ACCEPTED).toHaveLength(11);
    expect(OPERATIONS).toHaveLength(4);
  });

  describe.each(DOORS)("$door", ({ build }) => {
    it.each(REFUSED)("refuses a route when $label", (shape) => {
      expect(thrown(() => build(shape))).toStrictEqual(refusal(shape));
    });

    it.each(ACCEPTED)(
      "accepts a route when $label, and its URL reads back",
      (shape) => {
        const { name, params, url } = shape;
        const router = build(shape);
        const matched = getPluginApi(router).matchPath(url);

        expect(router.buildPath(name, params)).toBe(url);
        expect([matched?.name, matched?.params]).toStrictEqual([name, params]);
      },
    );
  });

  it("names every param the path drops, each with the path that binds it", () => {
    const router = withRoot({ rootPath: "/:lang" });

    expect(
      thrown(() => {
        getRoutesApi(router).add(under("/p/:pid/:tab", "~/c/:tab"));
      }),
    ).toStrictEqual(
      new Error(
        `[router] Path "~/c/:tab" of route "p.c" drops ':lang' (bound by "/:lang"), ':pid' (bound by "/:lang/p/:pid/:tab"): the route's URL would read back without the value. Repeat ':lang', ':pid' in the path, or declare the route where nothing above it binds ':lang', ':pid'.`,
      ),
    );
  });

  it.each(ACCEPTED)("a clone stands when $label", (shape) => {
    const { name, params, url } = shape;
    const clone = cloneRouter(DOORS[0].build(shape));

    expect(clone.buildPath(name, params)).toBe(url);
  });

  it.each(OPERATIONS)("a refused $operation changes nothing", async (row) => {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "p", path: "/p/:pid", children: [{ name: "kid", path: "/kid" }] },
      { name: "about", path: "~/about" },
    ]);
    const routes = getRoutesApi(router);
    const heard: string[] = [];

    await router.start("/p/7/kid");

    routes.subscribeChanges(({ op }) => {
      heard.push(op);
    });

    const tree = getPluginApi(router).getTree();
    const state = router.getState();

    expect(
      thrown(() => {
        row.run(router);
      }),
    ).toBeInstanceOf(Error);

    expect(
      ["home", "p", "p.kid", "about", "extra", "p.c"].filter((name) =>
        routes.has(name),
      ),
    ).toStrictEqual(["home", "p", "p.kid", "about"]);
    expect(getPluginApi(router).getRootPath()).toBe("");
    expect(getPluginApi(router).getTree()).toBe(tree);
    expect(router.getState()).toBe(state);
    expect(heard).toStrictEqual([]);
  });
});
