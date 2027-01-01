import { describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";

import type { Route, Router } from "@real-router/core";

/**
 * The params of a forward's two ends are those of their URLs (#2570).
 *
 * The root path's params are in every URL below it, a `~` path starts its URL
 * over, and a splat is in a URL only as its last segment: what a route is under
 * is not what its URL carries. A row is about where a param of one end comes
 * from; `forward-params-2572.test.ts` holds the rule that compares the two.
 *
 * ⚑ A cell pins what the navigation does beside the door's verdict: a forward a
 * door takes opens its target, and the page of a refused one cannot be built,
 * as the same forward spelled as a callback shows.
 */
interface Row {
  readonly what: string;
  readonly rootPath: string;
  /** The table, the forward's source first; `forward` is what makes it one. */
  readonly routes: (forward: Pick<Route, "forwardTo">) => Route[];
  readonly from: string;
  readonly to: string;
  /** The source's own URL. */
  readonly url: string;
}

interface Opened extends Row {
  /** The URL of the target the source's one opens. */
  readonly opens: string;
}

interface Refused extends Row {
  readonly missing: string;
}

const files = (child: Route): Route => ({
  name: "files",
  path: "/files/*path",
  children: [child],
});

const OPENED: readonly Opened[] = [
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
];

const REFUSED: readonly Refused[] = [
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
  /** The door its refusals name. */
  readonly names: string;
  /** Registers the table through the door, on a router of its own. */
  readonly register: (row: Row) => Router;
}

const wired = (row: Row): Route[] => row.routes({ forwardTo: row.to });

/** A router that holds `held` under the root path of the row. */
function routerOver({ rootPath }: Row, held: readonly Route[]): Router {
  const router = createRouter([...held]);

  getPluginApi(router).setRootPath(rootPath);

  return router;
}

const DOORS: readonly Door[] = [
  {
    door: "createRouter, the root path after it",
    names: "addRoute",
    register: (row) => routerOver(row, wired(row)),
  },
  {
    door: "add, both ends in the batch",
    names: "addRoute",
    register: (row) => {
      const router = routerOver(row, []);

      getRoutesApi(router).add(wired(row));

      return router;
    },
  },
  {
    door: "add, the target in the table",
    names: "addRoute",
    register: (row) => {
      const [source, ...rest] = wired(row);
      const router = routerOver(row, rest);

      getRoutesApi(router).add(source);

      return router;
    },
  },
  {
    door: "replace",
    names: "addRoute",
    register: (row) => {
      const router = routerOver(row, [{ name: "before", path: "/before" }]);

      getRoutesApi(router).replace(wired(row));

      return router;
    },
  },
  {
    door: "update",
    names: "updateRoute",
    register: (row) => {
      const router = routerOver(row, row.routes({}));

      getRoutesApi(router).update(row.from, { forwardTo: row.to });

      return router;
    },
  },
];

/** The source arrives under a parent the table holds. */
const UNDER_PARENT: Door = {
  door: "add under { parent }",
  names: "addRoute",
  register: (row) => {
    const [{ name, path, children = [] }, ...rest] = wired(row);
    const router = routerOver(row, [{ name, path }, ...rest]);

    getRoutesApi(router).add(children, { parent: name });

    return router;
  },
};

const isNested = ({ from }: Row): boolean => from.includes(".");

/** Each door, and which rows it can bring. */
const BROUGHT: readonly (Door & { brings: (row: Row) => boolean })[] = [
  ...DOORS.map((door) => ({ ...door, brings: () => true })),
  { ...UNDER_PARENT, brings: isNested },
];

describe("a forward's params are read off the URLs of its two ends (#2570)", () => {
  it("covers every row at every door that can bring it", () => {
    // Anti-vacuum: an emptied table registers no cell and passes silently.
    expect(OPENED).toHaveLength(8);
    expect(REFUSED).toHaveLength(4);
    expect(BROUGHT).toHaveLength(6);
    expect(
      BROUGHT.map(
        ({ brings }) =>
          [...OPENED, ...REFUSED].filter((row) => brings(row)).length,
      ),
    ).toStrictEqual([12, 12, 12, 12, 12, 4]);
  });

  describe.each(BROUGHT)("$door", ({ names, register, brings }) => {
    it.each(OPENED.filter((row) => brings(row)))(
      "takes a forward from $what",
      async (row) => {
        const router = register(row);

        await expect(router.start(row.url)).resolves.toMatchObject({
          path: row.opens,
        });

        router.dispose();
      },
    );

    it.each(REFUSED.filter((row) => brings(row)))(
      "refuses a forward from $what",
      (row) => {
        expect(() => register(row)).toThrow(
          new Error(
            `[router.${names}] forwardTo target "${row.to}" requires params [${row.missing}] that are not available in source route "${row.from}". Add them to its path, give them a value in its \`defaultParams\`, or return them from its \`decodeParams\`.`,
          ),
        );
      },
    );
  });

  it.each(REFUSED)(
    "the navigation cannot follow a forward from $what",
    async (row) => {
      const router = routerOver(row, row.routes({ forwardTo: () => row.to }));

      await expect(router.start(row.url)).rejects.toThrow(
        `[router.buildPath] Missing required param '${row.missing}'`,
      );

      router.dispose();
    },
  );
});
