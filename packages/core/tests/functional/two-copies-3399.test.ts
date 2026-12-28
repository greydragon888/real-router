import { afterEach, describe, expect, it, vi } from "vitest";

import type { Route, Router } from "@real-router/core";
import type { ParamsSearch } from "@real-router/core/types";

/**
 * Copies of one build of core are one core (#3399): a page or a process loads
 * a package twice when two of its files are resolved in different ways — Vite's
 * dev server pre-bundles the root entry and leaves the subpaths an adapter
 * imports raw, and Node reads one build for `import` and another for
 * `require`. A router of either copy goes to the doors of the other.
 *
 * A copy here is core evaluated again. `__CORE_BUILD__` names its build, as the
 * bundler does in what is published; the source itself names none.
 */

type Core = typeof import("@real-router/core") &
  typeof import("@real-router/core/api") &
  typeof import("@real-router/core/utils");

const { toString } = Object.prototype;

const LOADED: string[] = [];

/**
 * A build nobody loaded yet. The record of a build stays on `globalThis` for
 * the rest of the file, so under a name used before both copies of a pair would
 * take it from there, and the first to load is the one that has to put it.
 */
const freshBuild = (): string => {
  const build = `1.2.3+${String(LOADED.length).padStart(8, "0")}`;

  LOADED.push(build);

  return build;
};

async function copyOf(build: string | undefined): Promise<Core> {
  vi.resetModules();
  vi.stubGlobal("__CORE_BUILD__", build);

  return {
    ...(await import("@real-router/core")),
    ...(await import("@real-router/core/api")),
    ...(await import("@real-router/core/utils")),
  };
}

const REFUSED = new RangeError("no such document");

const decode = ({ params, search }: ParamsSearch): ParamsSearch => {
  if (params.id === "refused") {
    throw REFUSED;
  }

  return { params, search };
};

const documents = (name: string): Route => ({
  name,
  path: `/${name}/:id`,
  decodeParams: decode,
});

const ROUTES: Route[] = [
  { name: "home", path: "/" },
  { name: "locked", path: "/locked", canActivate: () => () => false },
  documents("doc"),
];

async function started(
  { createRouter }: Core,
  allowNotFound = true,
): Promise<Router> {
  const router = createRouter(ROUTES, { allowNotFound });

  await router.start("/");

  return router;
}

/** What `run` throws or rejects with; `undefined` when it does neither. */
async function failure(run: () => unknown): Promise<unknown> {
  try {
    await run();

    return undefined;
  } catch (error) {
    return error;
  }
}

/** What `run` throws, by its class and its message. */
const refusal = async (run: () => unknown): Promise<string> =>
  String(await failure(run));

/** What refuses a navigation of `core` whose guard waits on one of `other`. */
async function codeOfWaiting(core: Core, other: Core): Promise<string> {
  const awaited = await started(other);
  const router = core.createRouter([
    { name: "home", path: "/" },
    {
      name: "next",
      path: "/next",
      canActivate: () => async () => {
        await awaited.navigate("nowhere");

        return true;
      },
    },
  ]);

  await router.start("/");

  const refused = await failure(() => router.navigate("next"));

  return (refused as InstanceType<Core["RouterError"]>).code;
}

/**
 * `Error` as a class that extends it calls it once TypeScript has compiled the
 * class to ES5: what comes back has none of the methods of the class.
 */
function errorInES5(message: string): Error {
  return new Error(message);
}

interface Operation {
  readonly title: string;
  /** `owner` builds the router, `door` serves it. */
  readonly run: (owner: Core, door: Core) => unknown;
  readonly answer: unknown;
}

const OPERATIONS: readonly Operation[] = [
  {
    title: "getPluginApi() reads the router's table",
    run: async (owner, door) =>
      door.getPluginApi(await started(owner)).matchPath("/doc/7")?.name,
    answer: "doc",
  },
  {
    title: "getRoutesApi() changes the router's table",
    run: async (owner, door) => {
      const router = await started(owner);

      door.getRoutesApi(router).add([documents("note")]);

      return router.buildPath("note", { id: "7" });
    },
    answer: "/note/7",
  },
  {
    title: "getDependenciesApi() sets a dependency of the router",
    run: (owner, door) => {
      const router = owner.createRouter<{ locale?: string }>(ROUTES);

      door.getDependenciesApi(router).set("locale", "en");

      return owner.getDependenciesApi(router).getAll();
    },
    answer: { locale: "en" },
  },
  {
    title: "getLifecycleApi() guards a route of the router",
    run: async (owner, door) => {
      const router = await started(owner);

      door.getLifecycleApi(router).addActivateGuard("doc", false);

      return router.canNavigateTo("doc", { id: "7" });
    },
    answer: false,
  },
  {
    title: "cloneRouter() keeps a route's codec",
    run: async (owner, door) => {
      const clone = door.cloneRouter(await started(owner));

      return door.getRoutesApi(clone).get("doc")?.decodeParams === decode;
    },
    answer: true,
  },
  {
    title: "a door hands out the codec the application registered",
    run: async (owner, door) =>
      door.getRoutesApi(await started(owner)).get("doc")?.decodeParams ===
      decode,
    answer: true,
  },
  {
    title: "cloneRouter() keeps a codec a door of the other added",
    run: async (owner, door) => {
      const router = await started(owner);

      door.getRoutesApi(router).add([documents("note")]);

      const clone = owner.cloneRouter(router);

      return owner.getRoutesApi(clone).get("note")?.decodeParams === decode;
    },
    answer: true,
  },
  {
    title: "readPath() takes the router to its not-found page",
    run: async (owner, door) => {
      const router = await started(owner);

      await door.getPluginApi(router).readPath("/nowhere").navigate();

      return router.getState()?.path;
    },
    answer: "/nowhere",
  },
  {
    title: "readPath() rejects with what the route's codec threw",
    run: async (owner, door) => {
      const api = door.getPluginApi(await started(owner));

      return failure(() => api.readPath("/doc/refused").navigate());
    },
    answer: REFUSED,
  },
  {
    title: "noMatch() leaves the URL to no route",
    run: ({ createRouter, getPluginApi }, door) => {
      const router = createRouter([
        {
          name: "day",
          path: "/:day",
          decodeParams: () => {
            throw door.noMatch();
          },
        },
      ]);

      return getPluginApi(router).matchPath("/someday");
    },
    answer: undefined,
  },
  {
    title: "isExpectedRejection() knows a guard's refusal",
    run: async (owner, door) => {
      const router = await started(owner);

      return door.isExpectedRejection(
        await failure(() => router.navigate("locked")),
      );
    },
    answer: true,
  },
  {
    title: "a door's refusal is an instance of the RouterError of the other",
    run: async (owner, door) => {
      const router = await started(owner);

      router.dispose();

      return (
        (await failure(() =>
          door.getPluginApi(router).claimContextNamespace("note"),
        )) instanceof owner.RouterError
      );
    },
    answer: true,
  },
  {
    title: "a guard waiting on a navigation a door began refuses its own",
    run: async (owner, door) => {
      const router = owner.createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "next",
            path: "/next",
            canActivate: (guarded) => async () => {
              await door.getPluginApi(guarded).readPath("/nowhere").navigate();

              return true;
            },
          },
        ],
        { allowNotFound: false },
      );

      await router.start("/");

      const refused = await failure(() => router.navigate("next"));

      return (refused as InstanceType<Core["RouterError"]>).code;
    },
    answer: "CANNOT_ACTIVATE",
  },
  {
    title: "a subclass of either RouterError admits its own instances alone",
    run: (owner, door) => {
      class Refusal extends owner.RouterError {}
      const Locked = Refusal.bind(null, "LOCKED");

      return [
        new Refusal("LOCKED") instanceof door.RouterError,
        ...[Refusal, Locked].flatMap((asked) => [
          new Refusal("LOCKED") instanceof asked,
          new owner.RouterError("LOCKED") instanceof asked,
          new door.RouterError("LOCKED") instanceof asked,
        ]),
      ];
    },
    answer: [true, true, false, false, true, false, false],
  },
  {
    title: "a subclass of either Router admits its own instances alone",
    run: async (owner, door) => {
      class App extends owner.Router {}

      return [
        new App(ROUTES) instanceof door.Router,
        new App(ROUTES) instanceof App,
        (await started(owner)) instanceof App,
        (await started(door)) instanceof App,
      ];
    },
    answer: [true, true, false, false],
  },
  {
    title: "a guard waiting on a router of the other refuses its own",
    run: codeOfWaiting,
    answer: "CANNOT_ACTIVATE",
  },
  {
    title: "a door tells a Proxy over the router from another copy's router",
    run: async (owner, door) => {
      const router = new Proxy(await started(owner), {});
      const refused = await refusal(() => door.getPluginApi(router));

      return refused.slice(0, refused.indexOf(","));
    },
    answer:
      "TypeError: [real-router] This is not the router itself but a stand-in",
  },
  {
    title: "a router is an instance of the Router of the other",
    run: async (owner, door) => (await started(owner)) instanceof door.Router,
    answer: true,
  },
  {
    title: "a router has one plugin API, one routes API and one navigator",
    run: async (owner, door) => {
      const router = await started(owner);

      return [
        door.getPluginApi(router) === owner.getPluginApi(router),
        door.getRoutesApi(router) === owner.getRoutesApi(router),
        door.getNavigator(router) === owner.getNavigator(router),
      ];
    },
    answer: [true, true, true],
  },
];

describe("copies of one build of core are one core (#3399)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("the table has every operation, one at least per function of /api", async () => {
    const doors = Object.keys(await import("@real-router/core/api"));

    expect(OPERATIONS).toHaveLength(19);
    expect(doors).toContain("getPluginApi");
    expect(
      doors.filter((door) =>
        OPERATIONS.every(({ run }) => !String(run).includes(`door.${door}(`)),
      ),
    ).toStrictEqual([]);
  });

  it.each(OPERATIONS)("CONTROL, one copy — $title", async ({ run, answer }) => {
    const core = await copyOf(freshBuild());

    await expect(Promise.resolve(run(core, core))).resolves.toStrictEqual(
      answer,
    );
  });

  it.each(OPERATIONS)("two copies — $title", async ({ run, answer }) => {
    const build = freshBuild();
    const owner = await copyOf(build);
    const door = await copyOf(build);

    expect(door.createRouter).not.toBe(owner.createRouter);

    await expect(Promise.resolve(run(owner, door))).resolves.toStrictEqual(
      answer,
    );
  });

  // A stub of a test library is made this way, and here no constructor has run.
  it("an object made over a class's prototype is an instance of the class", async () => {
    const { Router } = await copyOf(freshBuild());

    expect(Object.create(Router.prototype)).toBeInstanceOf(Router);
  });

  it("a value that is not an object is no instance of the class", async () => {
    const { RouterError } = await copyOf(freshBuild());
    const values: readonly unknown[] = [undefined, null, "text", 1, true];

    expect(
      values.filter((value) => value instanceof RouterError),
    ).toStrictEqual([]);
  });

  it("a guard waiting on the other copy refuses its own when one of them is compiled to ES5", async () => {
    const build = freshBuild();
    const native = await copyOf(build);
    const es5 = await copyOf(build);

    Object.setPrototypeOf(es5.RouterError, errorInES5);

    await expect(
      Promise.all([codeOfWaiting(native, es5), codeOfWaiting(es5, native)]),
    ).resolves.toStrictEqual(["CANNOT_ACTIVATE", "CANNOT_ACTIVATE"]);
  });

  // Two bundles can compile core to different syntax, and a class compiled to a
  // function cannot extend one that is not.
  it("the classes of a copy extend none of another copy's", async () => {
    const parentsOf = ({ Router, RouterError }: Core): unknown[] => [
      Object.getPrototypeOf(Router),
      Object.getPrototypeOf(RouterError),
    ];
    const build = freshBuild();
    const first = parentsOf(await copyOf(build));
    const second = parentsOf(await copyOf(build));

    expect(second.filter((parent) => first.includes(parent))).toStrictEqual([]);
  });

  // A development server loads core again on every save, and a class or a
  // function in the record would hold the copy it comes from.
  it("the record holds weak collections and a symbol alone", async () => {
    const build = freshBuild();

    await copyOf(build);

    const record = Reflect.get(
      globalThis,
      Symbol.for(`@real-router/core@${build}`),
    ) as ReadonlyMap<string, unknown>;

    expect(
      new Set([...record.values()].map((value) => toString.call(value))),
    ).toStrictEqual(
      new Set(["[object WeakMap]", "[object WeakSet]", "[object Symbol]"]),
    );
  });

  it("a page that lists its globals does not meet the record", async () => {
    const build = freshBuild();

    await copyOf(build);

    expect(
      Object.getOwnPropertyDescriptor(
        globalThis,
        Symbol.for(`@real-router/core@${build}`),
      ),
    ).toStrictEqual({
      value: expect.any(Map),
      enumerable: false,
      writable: false,
      configurable: false,
    });
  });
});

/** Two copies that share nothing: each serves its own routers alone. */
const STRANGERS: readonly {
  readonly title: string;
  readonly load: () => Promise<readonly [Core, Core]>;
  /** What the refusal calls the copy that built the router and its own. */
  readonly names: readonly [string, string];
}[] = [
  {
    title: "two builds of one version",
    load: async () => [
      await copyOf("1.2.3+bbbbbbbb"),
      await copyOf("1.2.3+cccccccc"),
    ],
    names: ["1.2.3+bbbbbbbb", "1.2.3+cccccccc"],
  },
  {
    title: "a build and a source checkout",
    load: async () => [await copyOf("1.2.3+bbbbbbbb"), await copyOf(undefined)],
    names: ["1.2.3+bbbbbbbb", "a source checkout"],
  },
  {
    title: "two source checkouts",
    load: async () => [await copyOf(undefined), await copyOf(undefined)],
    names: ["a source checkout", "a source checkout"],
  },
  {
    title: "one build under a global object that takes no new property",
    load: async () => {
      vi.spyOn(Reflect, "defineProperty").mockReturnValue(false);

      return [await copyOf("1.2.3+dddddddd"), await copyOf("1.2.3+dddddddd")];
    },
    names: ["1.2.3+dddddddd", "1.2.3+dddddddd"],
  },
];

describe("copies that share nothing stay apart (#3399)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("the table has every pair", () => {
    expect(STRANGERS).toHaveLength(4);
  });

  it.each(STRANGERS)("$title: each serves its own", async ({ load }) => {
    const served = [];

    for (const core of await load()) {
      const router = await started(core);

      served.push(
        core.getRoutesApi(router).get("doc")?.decodeParams === decode,
      );
    }

    expect(served).toStrictEqual([true, true]);
  });

  it.each(STRANGERS)(
    "$title: a door names both copies in its refusal",
    async ({ load, names }) => {
      const [built, own] = names;
      const [owner, door] = await load();
      const router = await started(owner);

      await expect(refusal(() => door.getPluginApi(router))).resolves.toBe(
        `TypeError: [real-router] This router belongs to another copy of @real-router/core: ${built} built it, and this copy is ${own}. Copies share routers when they are of one build and on one global object — dedupe @real-router/core to one version.`,
      );
    },
  );

  it.each(STRANGERS)(
    "$title: neither class takes the other's instance",
    async ({ load }) => {
      const [owner, door] = await load();
      const router = await started(owner);
      const refused = await failure(() => router.navigate("locked"));

      expect(refused).toBeInstanceOf(owner.RouterError);
      expect(refused).not.toBeInstanceOf(door.RouterError);
      expect(door.isExpectedRejection(refused)).toBe(false);
      expect(router).toBeInstanceOf(owner.Router);
      expect(router).not.toBeInstanceOf(door.Router);
    },
  );

  // A door that knew the error and not that it ends a navigation would read
  // `SAME_STATES` as its own: a URL plugin then rewrites the entry the browser
  // is on, where it has to go back to the router's.
  it.each(STRANGERS)(
    "$title: a guard that waits on the other's router refuses as before",
    async ({ load }) => {
      const [widgets, hosts] = await load();
      const widget = await started(widgets);
      const logged: string[] = [];
      const host = hosts.createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "next",
            path: "/next",
            canActivate: () => async () => {
              await widget.navigate("home");

              return true;
            },
          },
        ],
        {
          logger: {
            level: "none",
            callbackIgnoresLevel: true,
            callback: (_level, _context, text) => {
              logged.push(text);
            },
          },
        },
      );

      await host.start("/");
      await failure(() => host.navigate("next"));

      expect(logged).toStrictEqual(["Unexpected navigation error"]);
    },
  );
});
