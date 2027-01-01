import { describe, expect, it, vi } from "vitest";

import { createRouter, errorCodes } from "@real-router/core";
import { cloneRouter, getPluginApi, getRoutesApi } from "@real-router/core/api";

import type {
  GuardFnFactory,
  Params,
  Route,
  Router,
  RouteTree,
} from "@real-router/core";
import type { RouteConfigUpdate } from "@real-router/core/types";

/**
 * The URL of a route opens the target of its static `forwardTo`, and the door
 * that would leave one it cannot open refuses the table (#2572). Two things stop
 * it: a param of the target's URL that nothing on the way fills, and a param on
 * the way that the target declares with `?`.
 *
 * ⚑ The verdict is the navigation's own: the end of the chain decides, and a
 * route's `defaultParams` fill what its URL leaves open. Every row that is
 * followed is opened from its URL, so a refusal too many fails here as well.
 *
 * ⚠ A callback's target and what a codec does with the params are not known at
 * registration. Such a forward is left to the navigation.
 */
interface Shape {
  readonly label: string;
  /**
   * The entered route first. What follows it is a table a navigation can follow
   * by itself, so a door can bring the first one last.
   */
  readonly routes: readonly [Route, ...Route[]];
}

interface Followed extends Shape {
  /** The URL of the entered route, and the one it opens. */
  readonly url: string;
  readonly opens: string;
}

interface Refused extends Shape {
  readonly refused: Refusal;
}

/** The error a door refuses with, given what its message opens with. */
type Refusal = (head: string) => Error;

const at = (door: string): string => `[router.${door}] `;

/** What `remove(removed)` opens with when it would end the chain of `source` at `end`. */
const atRemoval = (removed: string, source: string, end: string): string =>
  `${at("removeRoute")}Cannot remove route "${removed}": the forwardTo chain of route "${source}" would end at "${end}". `;

const HOME: Route = { name: "home", path: "/" };

/** `s`, `m` and `t`: the entered route, one on the way, and the end. */
const s = (path: string, forwardTo: string, rest: object = {}): Route => ({
  name: "s",
  path,
  forwardTo,
  ...rest,
});
const m = (path: string, forwardTo: string, rest: object = {}): Route => ({
  name: "m",
  path,
  forwardTo,
  ...rest,
});
const t = (path: string, rest: object = {}): Route => ({
  name: "t",
  path,
  ...rest,
});

/** A `defaultParams` of one key, whatever its value. */
const fill = (id: unknown): { defaultParams: Params } => ({
  defaultParams: { id } as Params,
});

/** `byRoot`: the root path can bind the param in the source's URL. */
const unfilled =
  (
    target: string,
    params: string,
    source: string,
    byRoot?: "byRoot",
  ): Refusal =>
  (head) =>
    new Error(
      `${head}forwardTo target "${target}" requires params [${params}] that are not available in source route "${source}". ${
        byRoot === undefined
          ? "Add them to its path"
          : "Bind them in the root path, add them to its path"
      }, give them a value in its \`defaultParams\`, or return them from its \`decodeParams\`.`,
    );

const misplaced =
  (target: string, key: string, source: string, remedy: string): Refusal =>
  (head) =>
    new TypeError(
      `${head}Route "${target}" declares \`${key}\` as a query param, but it was given in ${source}, whose \`forwardTo\` leads to it — the path channel. ${remedy}; the two channels are separate since RFC-4 M2 and the router never moves a key between them.`,
    );

const inUrlOf = (source: string, target: string, key = "id"): Refusal =>
  misplaced(
    target,
    key,
    `the URL of route "${source}"`,
    `Rename it there, or pass it in \`search\`: from the \`decodeParams\` of route "${source}" for its URL, and in each \`navigate\` to it`,
  );

const inDefaultsOf = (source: string, target: string): Refusal =>
  misplaced(
    target,
    "id",
    `the \`defaultParams\` of route "${source}"`,
    "Move it to `defaultSearch`",
  );

const FOLLOWED: readonly Followed[] = [
  {
    label: "the source's path binds the param",
    routes: [s("/s/:id", "t"), t("/t/:id")],
    url: "/s/5",
    opens: "/t/5",
  },
  ...["7", 7, 0, "0", false].map((value): Followed => ({
    label: `the target's default is ${JSON.stringify(value)}`,
    routes: [s("/s", "t"), t("/t/:id", fill(value))],
    url: "/s",
    opens: `/t/${String(value)}`,
  })),
  {
    label: "the source's default fills the param",
    routes: [s("/s", "t", fill("7")), t("/t/:id")],
    url: "/s",
    opens: "/t/7",
  },
  {
    label: "the default of a route on the way fills the param",
    routes: [s("/s", "m"), m("/m", "t", fill("7")), t("/t/:id")],
    url: "/s",
    opens: "/t/7",
  },
  {
    label: "the default of the source stands over an empty one on the way",
    routes: [s("/s", "m", fill("5")), m("/m/:id", "t", fill("")), t("/t/:id")],
    url: "/s",
    opens: "/t/5",
  },
  {
    label: "the default of the source stands over an empty one of the target",
    routes: [s("/s", "t", fill("5")), t("/t/:id", fill(""))],
    url: "/s",
    opens: "/t/5",
  },
  {
    label: "the source's URL stands over an empty default of its own",
    routes: [s("/s/:id", "t", fill("")), t("/t/:id")],
    url: "/s/5",
    opens: "/t/5",
  },
  {
    label: "an undefined default leaves the slot to the target's",
    routes: [s("/s", "t", fill(undefined)), t("/t/:id", fill("5"))],
    url: "/s",
    opens: "/t/5",
  },
  {
    label: "only a route on the way needs the param",
    routes: [s("/s", "m"), m("/m/:id", "t"), t("/t")],
    url: "/s",
    opens: "/t",
  },
  {
    label: "a route on the way declares as a query param what the end does not",
    routes: [s("/s/:id", "m"), m("/m?id", "t"), t("/t")],
    url: "/s/5",
    opens: "/t",
  },
  {
    label: "the target declares the param in its path and in its query",
    routes: [s("/s/:id", "t"), t("/t/:id?id")],
    url: "/s/5",
    opens: "/t/5",
  },
  {
    label: "the two ends share a param name that is not a word",
    routes: [s("/s/:user-id", "t"), t("/t/:user-id")],
    url: "/s/5",
    opens: "/t/5",
  },
  {
    label:
      "the target's query param is named `:id`, and the source's param `id`",
    routes: [s("/s/:id", "t"), t("/t?:id")],
    url: "/s/5",
    opens: "/t",
  },
  {
    label: "the target stands below a splat, which ends no URL there",
    routes: [
      s("/s", "files.edit"),
      {
        name: "files",
        path: "/files/*rest",
        children: [{ name: "edit", path: "/edit" }],
      },
    ],
    url: "/s",
    opens: "/files/edit",
  },
  {
    label:
      "the source binds what the target declares with `?` to a splat that does not end its path",
    routes: [s("/s/*id/edit", "t"), t("/t?id")],
    url: "/s/edit",
    opens: "/t",
  },
  {
    label: "the source's default stands in `defaultSearch`",
    routes: [s("/s", "t", { defaultSearch: { id: "7" } }), t("/t?id")],
    url: "/s",
    opens: "/t?id=7",
  },
  {
    label: "the source's decoder renames the param",
    routes: [
      s("/s/:user", "t", {
        decodeParams: ({ params }: { params: Params }) => ({
          params: { id: params.user },
          search: {},
        }),
      }),
      t("/t/:id"),
    ],
    url: "/s/5",
    opens: "/t/5",
  },
  {
    label: "the source's decoder moves the param to the query",
    routes: [
      s("/s/:id", "t", {
        decodeParams: ({ params }: { params: Params }) => ({
          params: {},
          search: { id: params.id },
        }),
      }),
      t("/t?id"),
    ],
    url: "/s/5",
    opens: "/t?id=5",
  },
  {
    label: "the target's encoder fills the param",
    routes: [
      s("/s", "t"),
      t("/t/:id", {
        encodeParams: ({ search }: { search: Params }) => ({
          params: { id: "9" },
          search,
        }),
      }),
    ],
    url: "/s",
    opens: "/t/9",
  },
  {
    label: "the chain ends at a callback",
    routes: [
      s("/s", "m"),
      { name: "m", path: "/m/:id", forwardTo: () => "home" },
      t("/t/:id"),
    ],
    url: "/s",
    opens: "/",
  },
  {
    label: "the source's default fills the route a callback names",
    routes: [
      s("/s", "m", fill("7")),
      { name: "m", path: "/m", forwardTo: () => "t" },
      t("/t/:id"),
    ],
    url: "/s",
    opens: "/t/7",
  },
];

const REFUSED: readonly Refused[] = [
  {
    label: "nothing fills the param",
    routes: [s("/s", "t"), t("/t/:id")],
    refused: unfilled("t", "id", "s"),
  },
  {
    label: "two params are left, and a third is filled",
    routes: [s("/s/:b", "t"), t("/t/:a/:b/:c")],
    refused: unfilled("t", "a, c", "s"),
  },
  ...["", null, undefined].map((value): Refused => ({
    label: `the target's default is ${JSON.stringify(value)}`,
    routes: [s("/s", "t"), t("/t/:id", fill(value))],
    refused: unfilled("t", "id", "s"),
  })),
  ...["", null].map((value): Refused => ({
    label: `the source's default ${JSON.stringify(value)} stands over the target's`,
    routes: [s("/s", "t", fill(value)), t("/t/:id", fill("5"))],
    refused: unfilled("t", "id", "s"),
  })),
  {
    label: "the source's empty default stands over the one on the way",
    routes: [s("/s", "m", fill("")), m("/m", "t", fill("5")), t("/t/:id")],
    refused: unfilled("t", "id", "s"),
  },
  {
    label: "only the default of the target's parent holds the param",
    routes: [
      s("/s", "p.t"),
      {
        name: "p",
        path: "/p/:id",
        ...fill("1"),
        children: [{ name: "t", path: "/t" }],
      },
    ],
    refused: unfilled("p.t", "id", "s"),
  },
  {
    label: "the value stands in the other channel",
    routes: [s("/s", "t", { defaultSearch: { id: "7" } }), t("/t/:id")],
    refused: unfilled("t", "id", "s"),
  },
  {
    label: "the source's param is only the beginning of the target's name",
    routes: [s("/s/:user", "t"), t("/t/:user-id")],
    refused: unfilled("t", "user-id", "s"),
  },
  {
    label: "the param has a name that every object inherits",
    routes: [
      s("/s", "t", { defaultParams: { other: "1" } }),
      t("/t/:toString"),
    ],
    refused: unfilled("t", "toString", "s"),
  },
  {
    label: "neither end stands under the root path, which could bind the param",
    routes: [s("~/s", "t"), t("~/t/:id")],
    refused: unfilled("t", "id", "s"),
  },
  {
    label: "the source declares the param with `?`",
    routes: [s("/s?id", "t"), t("/t/:id")],
    refused: unfilled("t", "id", "s"),
  },
  {
    label: "the source binds the param to a splat that does not end its path",
    routes: [s("/s/*id/edit", "t"), t("/t/:id")],
    refused: unfilled("t", "id", "s"),
  },
  {
    label: "the target declares the param of the source's URL with `?`",
    routes: [s("/s/:id", "t"), t("/t?id")],
    refused: inUrlOf("s", "t"),
  },
  {
    label: "one param is misplaced and another is left: the first is named",
    routes: [s("/s/:id", "t"), t("/t/:slug?id")],
    refused: inUrlOf("s", "t"),
  },
  {
    label:
      "the end of the chain declares the param of the source's URL with `?`",
    routes: [s("/s/:id", "m"), m("/m", "t"), t("/t?id")],
    refused: inUrlOf("s", "t"),
  },
  {
    label: "the target's encoder would drop the param it declares with `?`",
    routes: [
      s("/s/:id", "t"),
      t("/t?id", { encodeParams: () => ({ params: {}, search: {} }) }),
    ],
    refused: inUrlOf("s", "t"),
  },
  ...["7", "", null].map((value): Refused => ({
    label: `the source's default ${JSON.stringify(value)} names what the target declares with \`?\``,
    routes: [s("/s", "t", fill(value)), t("/t?id")],
    refused: inDefaultsOf("s", "t"),
  })),
  {
    label:
      "the source's default goes past a route to an end that declares it with `?`",
    routes: [s("/s", "m", fill("7")), m("/m", "t"), t("/t?id")],
    refused: inDefaultsOf("s", "t"),
  },
  {
    label: "a decoder of the source leaves its own misplaced default in place",
    routes: [
      s("/s", "t", {
        ...fill("7"),
        decodeParams: () => ({ params: {}, search: {} }),
      }),
      t("/t?id"),
    ],
    refused: inDefaultsOf("s", "t"),
  },
];

const withHome = (routes: readonly Route[]): Route[] => [HOME, ...routes];

interface Door {
  readonly door: string;
  /** The door its refusals name. */
  readonly names: string;
  /** A router, and the call that completes its table to `HOME` and `routes`. */
  readonly prepare: (routes: Shape["routes"]) => {
    readonly router: Router;
    readonly register: () => void;
  };
}

const DOORS: readonly Door[] = [
  {
    door: "add, the chain in one batch",
    names: "addRoute",
    prepare: (routes) => {
      const router = createRouter([HOME]);

      return {
        router,
        register: () => {
          getRoutesApi(router).add([...routes]);
        },
      };
    },
  },
  {
    door: "add, the rest of the chain in the table",
    names: "addRoute",
    prepare: ([entered, ...rest]) => {
      const router = createRouter(withHome(rest));

      return {
        router,
        register: () => {
          getRoutesApi(router).add(entered);
        },
      };
    },
  },
  {
    door: "replace",
    names: "addRoute",
    prepare: (routes) => {
      const router = createRouter([
        HOME,
        { name: "old", path: "/old", canActivate: () => () => false },
      ]);

      return {
        router,
        register: () => {
          getRoutesApi(router).replace(withHome(routes));
        },
      };
    },
  },
  {
    door: "update, the forward with what the patch brings",
    names: "updateRoute",
    prepare: ([{ name, path, ...patch }, ...rest]) => {
      const router = createRouter(withHome([{ name, path }, ...rest]));

      return {
        router,
        register: () => {
          getRoutesApi(router).update(name, patch);
        },
      };
    },
  },
];

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }

  return undefined;
}

const namesOf = ({ children }: RouteTree): string[] =>
  [...children.values()].flatMap((child) => [
    child.fullName,
    ...namesOf(child),
  ]);

/** What a refused call may not change: each route, where it leads, and the rest. */
const tableOf = (router: Router): unknown => {
  const api = getPluginApi(router);

  return {
    routes: namesOf(api.getTree()).map((name) => ({
      route: getRoutesApi(router).get(name),
      leadsTo: thrown(() => api.forwardState(name, {})) ?? name,
    })),
    rootPath: api.getRootPath(),
    state: router.getState(),
  };
};

/** What an interceptor could do for a forward, on a table refused all the same. */
const INTERCEPTORS: readonly {
  readonly does: string;
  readonly params: Params;
  readonly target: Route;
  readonly source: Route;
  readonly refused: Refusal;
}[] = [
  {
    does: "drops the misplaced param",
    params: {},
    target: t("/t?id"),
    source: s("/s/:id", "t"),
    refused: inUrlOf("s", "t"),
  },
  {
    does: "fills the param",
    params: { id: "5" },
    target: t("/t/:id"),
    source: s("/s", "t"),
    refused: unfilled("t", "id", "s"),
  },
];

describe("the URL of a route opens the target of its static forwardTo (#2572)", () => {
  it("covers every row at every door that brings a forward after construction", () => {
    // Anti-vacuum: an emptied table registers no cell and passes silently.
    expect(DOORS).toHaveLength(4);
    expect(FOLLOWED).toHaveLength(25);
    expect(REFUSED).toHaveLength(24);
    expect(INTERCEPTORS).toHaveLength(2);
  });

  describe("createRouter", () => {
    it.each(FOLLOWED)(
      "takes a forward when $label",
      async ({ routes, url, opens }) => {
        const router = createRouter(withHome(routes));

        await expect(router.start(url)).resolves.toMatchObject({ path: opens });

        router.dispose();
      },
    );

    it.each(REFUSED)("refuses a forward when $label", ({ routes, refused }) => {
      expect(thrown(() => createRouter(withHome(routes)))).toStrictEqual(
        refused(at("addRoute")),
      );
    });
  });

  describe.each(DOORS)("$door", ({ names, prepare }) => {
    it.each(FOLLOWED)(
      "takes a forward when $label",
      async ({ routes, url, opens }) => {
        const { router, register } = prepare(routes);

        register();

        await expect(router.start(url)).resolves.toMatchObject({ path: opens });

        router.dispose();
      },
    );

    it.each(REFUSED)("refuses a forward when $label", ({ routes, refused }) => {
      const { router, register } = prepare(routes);
      const before = tableOf(router);

      expect(thrown(register)).toStrictEqual(refused(at(names)));
      expect(tableOf(router)).toStrictEqual(before);
    });

    it("a refusal on a running router announces nothing and compiles no guard", async () => {
      const [entered, ...rest] = REFUSED[0].routes;
      const canActivate = vi.fn<GuardFnFactory>(() => () => true);
      const { router, register } = prepare([
        { ...entered, canActivate },
        ...rest,
      ]);
      const heard: string[] = [];

      await router.start("/");

      getRoutesApi(router).subscribeChanges(({ op }) => {
        heard.push(op);
      });

      expect(thrown(register)).toStrictEqual(REFUSED[0].refused(at(names)));
      expect(heard).toStrictEqual([]);
      expect(canActivate).not.toHaveBeenCalled();
      expect(router.getState()?.name).toBe("home");

      // CONTROL — a call the router takes is heard.
      getRoutesApi(router).add({ name: "extra", path: "/extra" });

      expect(heard).toStrictEqual(["add"]);

      router.dispose();
    });
  });

  it("a refused replace leaves the guards of the table it did not replace", async () => {
    const router = createRouter([
      HOME,
      { name: "admin", path: "/admin", canActivate: () => () => false },
    ]);

    await router.start("/");

    expect(
      thrown(() => {
        getRoutesApi(router).replace(withHome(REFUSED[0].routes));
      }),
    ).toBeInstanceOf(Error);

    await expect(router.navigate("admin")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    router.dispose();
  });

  it("names the routes in full below a parent", () => {
    const batch: Route[] = [
      { name: "s", path: "/s", forwardTo: "p.t" },
      { name: "t", path: "/t/:id" },
    ];
    const routes = getRoutesApi(createRouter([{ name: "p", path: "/p" }]));

    expect(
      thrown(() => {
        routes.add(batch, { parent: "p" });
      }),
    ).toStrictEqual(unfilled("p.t", "id", "p.s")(at("addRoute")));
  });

  it("judges a route on the way as one that is entered itself", () => {
    // `s` opens `t`: its default fills the param. `m` does not.
    expect(
      thrown(() =>
        createRouter([s("/s", "m", fill("7")), m("/m", "t"), t("/t/:id")]),
      ),
    ).toStrictEqual(unfilled("t", "id", "m")(at("addRoute")));
  });

  it.each(INTERCEPTORS)(
    "an interceptor of `forwardState` that $does takes no part",
    ({ params, target, source, refused }) => {
      const router = createRouter([HOME, target]);

      getPluginApi(router).addInterceptor("forwardState", (next, name) =>
        next(name, params),
      );

      expect(
        thrown(() => {
          getRoutesApi(router).add(source);
        }),
      ).toStrictEqual(refused(at("addRoute")));
    },
  );

  describe("update changes what a forward stands on", () => {
    /** One patch over a table in which every forward can be followed. */
    const PATCHES: readonly {
      readonly label: string;
      readonly table: readonly Route[];
      readonly name: string;
      readonly patch: RouteConfigUpdate;
      readonly refused: Refusal;
    }[] = [
      {
        label: "the chain ends earlier",
        table: [s("/s", "m"), m("/m/:id", "t"), t("/t")],
        name: "m",
        patch: { forwardTo: null },
        refused: unfilled("m", "id", "s"),
      },
      {
        label: "the chain no longer ends at a callback",
        table: [
          s("/s", "m"),
          { name: "m", path: "/m/:id", forwardTo: () => "home" },
        ],
        name: "m",
        patch: { forwardTo: null },
        refused: unfilled("m", "id", "s"),
      },
      {
        label: "the target loses its defaults",
        table: [s("/s", "t"), t("/t/:id", fill("7"))],
        name: "t",
        patch: { defaultParams: null },
        refused: unfilled("t", "id", "s"),
      },
      {
        label: "the source's defaults no longer hold the param",
        table: [s("/s", "t", fill("7")), t("/t/:id")],
        name: "s",
        patch: { defaultParams: { other: "1" } },
        refused: unfilled("t", "id", "s"),
      },
      {
        label: "a route on the way gets a default the end declares with `?`",
        table: [s("/s", "m"), m("/m", "t"), t("/t?id")],
        name: "m",
        patch: fill("7"),
        refused: inDefaultsOf("m", "t"),
      },
      {
        label: "the source loses the decoder that renamed the param",
        table: [
          s("/s/:user", "t", {
            decodeParams: ({ params }: { params: Params }) => ({
              params: { id: params.user },
              search: {},
            }),
          }),
          t("/t/:id"),
        ],
        name: "s",
        patch: { decodeParams: null },
        refused: unfilled("t", "id", "s"),
      },
      {
        label: "the target loses the encoder that filled the param",
        table: [
          s("/s", "t"),
          t("/t/:id", {
            encodeParams: () => ({ params: { id: "9" }, search: {} }),
          }),
        ],
        name: "t",
        patch: { encodeParams: null },
        refused: unfilled("t", "id", "s"),
      },
    ];

    it("covers every field of a patch that a forward stands on", () => {
      expect(PATCHES).toHaveLength(7);
      expect(
        new Set(PATCHES.flatMap(({ patch }) => Object.keys(patch))),
      ).toStrictEqual(
        new Set(["forwardTo", "defaultParams", "decodeParams", "encodeParams"]),
      );
    });

    it.each(PATCHES)(
      "refuses when $label",
      ({ table, name, patch, refused }) => {
        const router = createRouter(withHome(table));
        const before = tableOf(router);

        expect(
          thrown(() => {
            getRoutesApi(router).update(name, patch);
          }),
        ).toStrictEqual(refused(at("updateRoute")));
        expect(tableOf(router)).toStrictEqual(before);
      },
    );

    it("CONTROL — takes a patch that ends the chain at a callback", async () => {
      const router = createRouter([HOME, s("/s", "t"), t("/t/:id", fill("7"))]);

      getRoutesApi(router).update("t", {
        forwardTo: () => "home",
        defaultParams: null,
      });

      await expect(router.start("/s")).resolves.toMatchObject({ path: "/" });

      router.dispose();
    });

    it("CONTROL — takes a patch beside the codec that answers for the forward", async () => {
      const router = createRouter([
        HOME,
        s("/s/:user", "t", {
          decodeParams: ({ params }: { params: Params }) => ({
            params: { id: params.user },
            search: {},
          }),
        }),
        t("/t/:id"),
        { name: "old", path: "/old", forwardTo: "new" },
        {
          name: "new",
          path: "/new/:id",
          encodeParams: ({ search }: { search: Params }) => ({
            params: { id: "9" },
            search,
          }),
        },
      ]);
      const routes = getRoutesApi(router);

      routes.update("t", { defaultParams: { other: "1" } });
      routes.update("old", { defaultParams: { other: "1" } });

      await expect(router.start("/s/5")).resolves.toMatchObject({
        path: "/t/5",
      });
      await expect(router.navigate("old")).resolves.toMatchObject({
        path: "/new/9",
      });

      router.dispose();
    });

    it("CONTROL — takes a patch that keeps the forward filled", async () => {
      const router = createRouter([HOME, s("/s", "t"), t("/t/:id", fill("7"))]);

      getRoutesApi(router).update("t", fill("8"));

      await expect(router.start("/s")).resolves.toMatchObject({
        path: "/t/8",
      });

      router.dispose();
    });

    it("CONTROL — takes a patch beside a source named `constructor`", () => {
      // Read off a plain object, its defaults would be a function, which holds `name`.
      const router = createRouter([
        HOME,
        { name: "constructor", path: "/made", forwardTo: "t" },
        t("/t?name"),
      ]);
      const routes = getRoutesApi(router);

      routes.update("t", { defaultParams: { other: "1" } });

      expect(routes.get("t")?.defaultParams).toStrictEqual({ other: "1" });

      router.dispose();
    });
  });

  describe("remove ends a chain earlier", () => {
    const REMOVALS: readonly {
      readonly label: string;
      readonly table: readonly Route[];
      readonly remove: string;
      /** The chain the removal cuts, from its source to its new end. */
      readonly cut: readonly [source: string, end: string];
      readonly refused: Refusal;
    }[] = [
      {
        label: "its new end needs a param nothing fills",
        table: [s("/s", "m"), m("/m/:id", "t"), t("/t")],
        remove: "t",
        cut: ["s", "m"],
        refused: unfilled("m", "id", "s"),
      },
      {
        label: "the removed route stands in the middle of the chain",
        table: [
          { name: "a", path: "/a", forwardTo: "s" },
          s("/s/:id", "m"),
          m("/m", "t"),
          t("/t"),
        ],
        remove: "m",
        cut: ["a", "s"],
        refused: unfilled("s", "id", "a"),
      },
      {
        label: "another route stands before its new end",
        table: [
          { name: "a", path: "/a", forwardTo: "s" },
          s("/s", "m"),
          m("/m/:id", "t"),
          t("/t"),
        ],
        remove: "t",
        cut: ["a", "m"],
        refused: unfilled("m", "id", "a"),
      },
      {
        label: "its new end declares the param of the source's URL with `?`",
        table: [s("/s/:id", "m"), m("/m?id", "t"), t("/t")],
        remove: "t",
        cut: ["s", "m"],
        refused: inUrlOf("s", "m"),
      },
      {
        label: "the route it ended at goes with its parent",
        table: [
          s("/s", "m"),
          m("/m/:id", "p.t"),
          { name: "p", path: "/p", children: [{ name: "t", path: "/t" }] },
        ],
        remove: "p",
        cut: ["s", "m"],
        refused: unfilled("m", "id", "s"),
      },
    ];

    it("covers each way a removal cuts a chain", () => {
      expect(REMOVALS).toHaveLength(5);
    });

    it.each(REMOVALS)(
      "refuses when $label",
      ({ table, remove, cut, refused }) => {
        const router = createRouter(withHome(table));
        const before = tableOf(router);

        expect(
          thrown(() => {
            getRoutesApi(router).remove(remove);
          }),
        ).toStrictEqual(refused(atRemoval(remove, ...cut)));
        expect(tableOf(router)).toStrictEqual(before);
      },
    );

    it("CONTROL — a forward of a removed route is not judged", () => {
      const router = createRouter([
        HOME,
        m("/m/:id", "p.t"),
        {
          name: "p",
          path: "/p",
          children: [s("/s", "m"), { name: "t", path: "/t" }],
        },
      ]);

      getRoutesApi(router).remove("p");

      expect(getRoutesApi(router).has("p")).toBe(false);
      expect(getRoutesApi(router).has("m")).toBe(true);
    });

    it("CONTROL — a forward to the removed route goes with it", async () => {
      const router = createRouter([HOME, s("/s/:id", "t"), t("/t")]);

      getRoutesApi(router).remove("t");

      await expect(router.start("/s/5")).resolves.toMatchObject({
        name: "s",
        path: "/s/5",
      });

      router.dispose();
    });
  });

  it("setRootPath refuses a query name that a source carries in its path", async () => {
    const router = createRouter([HOME, s("/s/:lang", "t"), t("/t")]);
    const before = tableOf(router);

    expect(
      thrown(() => getPluginApi(router).setRootPath("?lang")),
    ).toStrictEqual(inUrlOf("s", "t", "lang")(at("setRootPath")));
    expect(tableOf(router)).toStrictEqual(before);

    await expect(router.start("/s/en")).resolves.toMatchObject({ path: "/t" });

    router.dispose();
  });

  /**
   * A root path stands above every route without `~` and above none with it, so
   * it can still fill a forward from the one to the other. `createRouter` builds
   * the table before anyone can set a root path, so the doors leave such a
   * forward open until the router starts.
   */
  describe("a param only the root path can still fill", () => {
    const LOGIN: Route = { name: "login", path: "~/login/:lang" };
    const SIGNIN: Route = {
      name: "signin",
      path: "/signin",
      forwardTo: "login",
    };
    const TABLE: readonly Route[] = [HOME, LOGIN, SIGNIN];
    const open = unfilled("login", "lang", "signin", "byRoot");
    /** The address of the forward, and one no route matches. */
    const ADDRESSES = ["/signin", "/nope"] as const;

    const OPEN_DOORS: readonly {
      readonly door: string;
      readonly build: () => Router;
    }[] = [
      { door: "createRouter", build: () => createRouter([...TABLE]) },
      {
        door: "add",
        build: () => {
          const router = createRouter([HOME, LOGIN]);

          getRoutesApi(router).add(SIGNIN);

          return router;
        },
      },
      {
        door: "replace",
        build: () => {
          const router = createRouter([HOME]);

          getRoutesApi(router).replace([...TABLE]);

          return router;
        },
      },
      {
        door: "update",
        build: () => {
          const router = createRouter([
            HOME,
            LOGIN,
            { name: "signin", path: "/signin" },
          ]);

          getRoutesApi(router).update("signin", { forwardTo: "login" });

          return router;
        },
      },
      {
        door: "remove",
        build: () => {
          const router = createRouter([
            HOME,
            { ...LOGIN, forwardTo: "home" },
            { name: "extra", path: "/extra" },
            SIGNIN,
          ]);

          getRoutesApi(router).update("login", { forwardTo: "extra" });
          getRoutesApi(router).remove("extra");

          return router;
        },
      },
      {
        door: "setRootPath",
        build: () => {
          const router = createRouter([...TABLE]);

          getPluginApi(router).setRootPath("/app");

          return router;
        },
      },
    ];

    it("covers every door of a router that does not run, and both addresses", () => {
      expect(OPEN_DOORS).toHaveLength(6);
      expect(ADDRESSES).toHaveLength(2);
    });

    it.each(OPEN_DOORS)(
      "$door leaves the forward open, and the root path fills it",
      async ({ build }) => {
        const router = build();

        getPluginApi(router).setRootPath("/:lang");

        await expect(router.start("/en/signin")).resolves.toMatchObject({
          name: "login",
          path: "/login/en",
        });

        router.dispose();
      },
    );

    it.each(OPEN_DOORS)(
      "$door leaves the forward open, and start() refuses it",
      async ({ build }) => {
        const router = build();

        await expect(router.start("/")).rejects.toStrictEqual(
          open(at("start")),
        );

        router.dispose();
      },
    );

    it.each(ADDRESSES)(
      "start(%o) is refused for the table, not for the address",
      async (url) => {
        const router = createRouter([...TABLE], { allowNotFound: false });

        await expect(router.start(url)).rejects.toStrictEqual(
          open(at("start")),
        );

        router.dispose();
      },
    );

    it("a target below a `~` route is left open as well", async () => {
      const router = createRouter([
        HOME,
        {
          name: "p",
          path: "/p",
          children: [
            {
              name: "auth",
              path: "~/auth/:lang",
              children: [{ name: "login", path: "/login" }],
            },
          ],
        },
        { ...SIGNIN, forwardTo: "p.auth.login" },
      ]);

      getPluginApi(router).setRootPath("/:lang");

      await expect(router.start("/en/signin")).resolves.toMatchObject({
        path: "/auth/en/login",
      });

      router.dispose();
    });

    it("the refused start reports once and leaves the router running without a page", async () => {
      const router = createRouter([...TABLE]);
      const onStart = vi.fn<() => void>();
      const heard: unknown[] = [];

      router.usePlugin(() => ({
        onStart,
        onTransitionError: (_to, _from, error) => {
          heard.push(error);
        },
      }));

      const error: unknown = await router
        .start("/")
        .catch((error_: unknown) => error_);

      expect(heard).toStrictEqual([error]);
      expect(heard[0]).toBe(error);
      expect(onStart).toHaveBeenCalledTimes(1);
      expect(router.isActive()).toBe(true);
      expect(router.getState()).toBeUndefined();

      getPluginApi(router).setRootPath("/:lang");

      await expect(router.start("/en/signin")).resolves.toMatchObject({
        path: "/login/en",
      });

      router.dispose();
    });

    it("a page the application opens beside the refused start stays", async () => {
      const router = createRouter([...TABLE]);
      const start = router.start("/");
      const opened = await router.navigate("home");

      await expect(start).rejects.toStrictEqual(open(at("start")));
      expect(router.getState()).toBe(opened);

      router.dispose();
    });

    describe("start() judges the table as the application leaves it", () => {
      const complete = (router: Router): void => {
        getRoutesApi(router).add({ name: "extra", path: "/extra" });
        getPluginApi(router).setRootPath("/:lang");
      };

      it("in a start interceptor", async () => {
        const router = createRouter([...TABLE]);

        getPluginApi(router).addInterceptor("start", (next, path) => {
          complete(router);

          return next(path);
        });

        await expect(router.start("/en/signin")).resolves.toMatchObject({
          path: "/login/en",
        });

        router.dispose();
      });

      it("in an onStart hook", async () => {
        const router = createRouter([...TABLE]);

        router.usePlugin(() => ({
          onStart: () => {
            complete(router);
          },
        }));

        await expect(router.start("/en/signin")).resolves.toMatchObject({
          path: "/login/en",
        });

        router.dispose();
      });
    });

    it("a clone is judged at its own start", async () => {
      const base = createRouter([...TABLE]);

      await expect(cloneRouter(base).start("/")).rejects.toStrictEqual(
        open(at("start")),
      );

      getPluginApi(base).setRootPath("/:lang");

      await expect(
        cloneRouter(base).start("/en/signin"),
      ).resolves.toMatchObject({ path: "/login/en" });
    });

    describe("on a running router the door judges it", () => {
      const RUNNING: readonly {
        readonly door: string;
        readonly table: readonly Route[];
        readonly rootPath: string;
        readonly run: (router: Router) => void;
        readonly names: string;
        readonly refused: Refusal;
      }[] = [
        {
          door: "add",
          table: [HOME, LOGIN],
          rootPath: "",
          run: (router) => {
            getRoutesApi(router).add(SIGNIN);
          },
          names: "addRoute",
          refused: open,
        },
        {
          door: "replace",
          table: [HOME, LOGIN],
          rootPath: "",
          run: (router) => {
            getRoutesApi(router).replace([...TABLE]);
          },
          names: "addRoute",
          refused: open,
        },
        {
          door: "update",
          table: [HOME, LOGIN, { name: "signin", path: "/signin" }],
          rootPath: "",
          run: (router) => {
            getRoutesApi(router).update("signin", { forwardTo: "login" });
          },
          names: "updateRoute",
          refused: open,
        },
        {
          door: "remove",
          table: [
            HOME,
            { ...LOGIN, forwardTo: "extra" },
            { name: "extra", path: "/extra" },
            SIGNIN,
          ],
          rootPath: "",
          run: (router) => {
            getRoutesApi(router).remove("extra");
          },
          names: "removeRoute",
          refused: () => open(atRemoval("extra", "signin", "login")),
        },
        {
          door: "setRootPath",
          table: TABLE,
          rootPath: "/:lang",
          run: (router) => {
            getPluginApi(router).setRootPath("");
          },
          names: "setRootPath",
          refused: open,
        },
      ];

      it("covers every door of a running router", () => {
        expect(RUNNING).toHaveLength(5);
      });

      it.each(RUNNING)(
        "$door",
        async ({ table, rootPath, run, names, refused }) => {
          const router = createRouter([...table]);

          getPluginApi(router).setRootPath(rootPath);
          await router.start(rootPath === "" ? "/" : "/en");

          const before = tableOf(router);

          expect(
            thrown(() => {
              run(router);
            }),
          ).toStrictEqual(refused(at(names)));
          expect(tableOf(router)).toStrictEqual(before);

          router.dispose();
        },
      );

      it("add judges the forwards it brings, not one start() has refused", async () => {
        const router = createRouter([...TABLE]);

        await expect(router.start("/")).rejects.toStrictEqual(
          open(at("start")),
        );

        getRoutesApi(router).add([
          { name: "old", path: "/old", forwardTo: "new" },
          { name: "new", path: "/new" },
        ]);

        await expect(router.navigate("old")).resolves.toMatchObject({
          name: "new",
        });

        router.dispose();
      });

      it("update judges the chains its route is on, not one start() has refused", async () => {
        const router = createRouter([
          ...TABLE,
          { name: "register", path: "~/register/:lang" },
          { name: "signup", path: "/signup", forwardTo: "register" },
        ]);
        const routes = getRoutesApi(router);

        await expect(router.start("/")).rejects.toStrictEqual(
          open(at("start")),
        );

        // No field of this patch moves a forward.
        routes.update("signin", { canActivate: () => () => true });
        routes.update("signin", { defaultParams: { lang: "en" } });
        routes.update("register", { defaultParams: { lang: "de" } });

        await expect(router.navigate("signin")).resolves.toMatchObject({
          path: "/login/en",
        });
        await expect(router.navigate("signup")).resolves.toMatchObject({
          path: "/register/de",
        });

        router.dispose();
      });

      it("remove judges the chains it cuts, not one start() has refused", async () => {
        // A chain read off a plain object would not end at `constructor`.
        const router = createRouter([
          HOME,
          { ...LOGIN, name: "constructor" },
          { name: "way", path: "/way", forwardTo: "constructor" },
          { ...SIGNIN, forwardTo: "way" },
          { name: "extra", path: "/extra" },
        ]);

        await expect(router.start("/")).rejects.toBeInstanceOf(Error);

        getRoutesApi(router).remove("extra");

        expect(getRoutesApi(router).has("extra")).toBe(false);

        router.dispose();
      });

      it("after stop() it is left open again", async () => {
        const router = createRouter([...TABLE]);
        const api = getPluginApi(router);

        api.setRootPath("/:lang");
        await router.start("/en");
        router.stop();

        api.setRootPath("");

        await expect(router.start("/")).rejects.toStrictEqual(
          open(at("start")),
        );

        router.dispose();
      });
    });
  });
});
