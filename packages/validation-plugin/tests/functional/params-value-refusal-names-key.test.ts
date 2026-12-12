/**
 * A params bag that is a plain object, refused by `isParams` for one of its
 * VALUES — `NaN`, `Infinity`, a function, a class instance, a cycle — is refused
 * with a message that names the key and says what its value is, at each refusal
 * `isParams` decides, `isState`'s included. A bag that is not a plain object,
 * one no single key accounts for, and one whose read throws keep the shape
 * message.
 */

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { Params, Route, Router } from "@real-router/core";

const KINDS =
  "a string, a boolean, a finite number, null, a Date, or an array or plain object of those";

let decoded: unknown;

const ROUTES: Route[] = [
  { name: "home", path: "/" },
  { name: "items", path: "/items/:id" },
  {
    name: "decoded",
    path: "/decoded/:id",
    decodeParams: ({ params, search }) => ({
      params: { ...params, extra: decoded } as Params,
      search,
    }),
  },
];

const routerWithPlugin = async (): Promise<Router> => {
  const router = createRouter(ROUTES, { logger: { level: "none" } });

  router.usePlugin(validationPlugin());
  await router.start("/");

  return router;
};

const stateWith = (params: unknown) => ({
  name: "items",
  params,
  path: "/items/1",
  search: {},
  context: {},
});

/** What a door threw synchronously, or a string naming what it did instead. */
const thrownBy = async (act: (router: Router) => unknown): Promise<unknown> => {
  const router = await routerWithPlugin();

  try {
    act(router);
  } catch (error: unknown) {
    return error;
  } finally {
    router.dispose();
  }

  return "no synchronous throw";
};

interface Site {
  readonly door: string;
  readonly act: (router: Router, params: Record<string, unknown>) => unknown;
  readonly family: "navigate" | "builder";
  readonly message: (defect: string) => string;
}

const navigateFamily =
  (door: string): Site["message"] =>
  (defect) =>
    `[router.${door}] ${defect} — use ${KINDS}.`;

const builderFamily =
  (door: string, label: string): Site["message"] =>
  (defect) =>
    `[router.${door}] Invalid ${label}: ${defect}. Expected ${KINDS}.`;

const SITES: readonly Site[] = [
  {
    door: "navigate",
    act: (router, params) => router.navigate("items", params as Params),
    family: "navigate",
    message: navigateFamily("navigate"),
  },
  {
    door: "buildPath",
    act: (router, params) => router.buildPath("items", params as Params),
    family: "navigate",
    message: navigateFamily("buildPath"),
  },
  {
    door: "buildPathResolved",
    act: (router, params) =>
      getPluginApi(router).buildPathResolved("items", params as Params),
    family: "navigate",
    message: navigateFamily("buildPathResolved"),
  },
  {
    door: "canNavigateTo",
    act: (router, params) => router.canNavigateTo("items", params as Params),
    family: "navigate",
    message: navigateFamily("canNavigateTo"),
  },
  {
    door: "navigateToState",
    act: (router, params) =>
      getPluginApi(router).navigateToState(stateWith(params) as never),
    family: "builder",
    message: builderFamily("navigateToState", "state.params"),
  },
  {
    door: "makeState",
    act: (router, params) =>
      getPluginApi(router).makeState("items", params as Params),
    family: "builder",
    message: builderFamily("makeState", "params"),
  },
  {
    door: "buildNavigationState",
    act: (router, params) =>
      getPluginApi(router).buildNavigationState("items", params as Params),
    family: "builder",
    message: builderFamily("buildNavigationState", "routeParams"),
  },
  {
    door: "forwardState",
    act: (router, params) =>
      getPluginApi(router).forwardState("items", params as Params),
    family: "builder",
    message: builderFamily("forwardState", "routeParams"),
  },
  {
    door: "matchPath",
    act: (router, params) => {
      decoded = params.extra;

      return getPluginApi(router).matchPath("/decoded/1");
    },
    family: "builder",
    message: builderFamily("matchPath", "routeParams"),
  },
  {
    door: "areStatesEqual",
    act: (router, params) =>
      router.areStatesEqual(
        stateWith(params) as never,
        stateWith({ id: "1" }) as never,
      ),
    family: "builder",
    message: builderFamily("areStatesEqual", "state1.params"),
  },
  {
    door: "areStatesEqual",
    family: "builder",
    act: (router, params) =>
      router.areStatesEqual(
        stateWith({ id: "1" }) as never,
        stateWith(params) as never,
      ),
    message: builderFamily("areStatesEqual", "state2.params"),
  },
];

class Point {
  readonly x = 1;
}

class Bag {
  readonly extra = Number.NaN;
}

const cycle: Record<string, unknown> = {};

cycle.self = cycle;

const VALUES: readonly {
  readonly label: string;
  readonly value: unknown;
  readonly defect: string;
}[] = [
  { label: "NaN", value: Number.NaN, defect: 'param "extra" is NaN' },
  {
    label: "Infinity",
    value: Number.POSITIVE_INFINITY,
    defect: 'param "extra" is Infinity',
  },
  {
    label: "-Infinity",
    value: Number.NEGATIVE_INFINITY,
    defect: 'param "extra" is -Infinity',
  },
  {
    label: "a function",
    value: () => 1,
    defect: 'param "extra" is a function',
  },
  {
    label: "a Map",
    value: new Map(),
    defect: 'param "extra" is an instance of Map',
  },
  {
    label: "a class instance",
    value: new Point(),
    defect: 'param "extra" is an instance of Point',
  },
  {
    label: "an object with a prototype of its own",
    value: Object.create({ inherited: 1 }) as object,
    defect: 'param "extra" is an object with a prototype of its own',
  },
  {
    label: "NaN inside an object",
    value: { min: Number.NaN },
    defect: 'param "extra" is an object holding a value params cannot hold',
  },
  {
    label: "NaN inside an array",
    value: [1, Number.NaN],
    defect: 'param "extra" is an array holding a value params cannot hold',
  },
  {
    label: "NaN inside a null-prototype object",
    value: Object.assign(Object.create(null) as object, { min: Number.NaN }),
    defect: 'param "extra" is an object holding a value params cannot hold',
  },
  {
    label: "a cycle",
    value: cycle,
    defect: 'param "extra" is an object holding a value params cannot hold',
  },
];

const CELLS = SITES.flatMap((site) =>
  VALUES.map((entry) => ({ ...entry, site })),
);

describe("a params value the checks refuse is named with its key", () => {
  it.each(CELLS)("$site.door: $label", async ({ site, value, defect }) => {
    const error = await thrownBy((router) =>
      site.act(router, { id: "1", extra: value }),
    );

    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toBe(site.message(defect));
  });

  it.each(SITES.filter(({ family }) => family === "builder"))(
    "$door: a symbol and a bigint are named too",
    async ({ act, message }) => {
      for (const [value, defect] of [
        [Symbol("s"), 'param "extra" is a symbol'],
        [1n, 'param "extra" is a bigint'],
      ] as const) {
        const error = await thrownBy((router) =>
          act(router, { id: "1", extra: value }),
        );

        expect((error as Error).message).toBe(message(defect));
      }
    },
  );

  it.each(VALUES)(
    "navigateToDefault: a defaultParams callback answering $label",
    async ({ value, defect }) => {
      const router = createRouter(ROUTES, {
        logger: { level: "none" },
        defaultRoute: "items",
        defaultParams: () => ({ id: "1", extra: value }) as Params,
      });

      router.usePlugin(validationPlugin());
      await router.start("/");

      let outcome: unknown;

      try {
        outcome = await router.navigateToDefault();
      } catch (error: unknown) {
        outcome = error;
      } finally {
        router.dispose();
      }

      expect(outcome).toBeInstanceOf(TypeError);
      expect((outcome as Error).message).toBe(
        builderFamily("navigate", "routeParams")(defect),
      );
    },
  );

  it("names the first key, in the bag's own order, whose value is refused", async () => {
    const error = await thrownBy((router) =>
      router.navigate("items", {
        id: "1",
        first: Number.NaN,
        second: () => 1,
      } as never),
    );

    expect((error as Error).message).toBe(
      navigateFamily("navigate")('param "first" is NaN'),
    );
  });

  it("a bag with a null prototype names its key too", async () => {
    const error = await thrownBy((router) =>
      getPluginApi(router).navigateToState(
        stateWith(
          Object.assign(Object.create(null) as object, {
            id: "1",
            extra: Number.NaN,
          }),
        ) as never,
      ),
    );

    expect((error as Error).message).toBe(
      builderFamily("navigateToState", "state.params")('param "extra" is NaN'),
    );
  });

  it("CONTROL: the table drives every site under every value", () => {
    expect(SITES).toHaveLength(11);
    expect(VALUES).toHaveLength(11);
    expect(CELLS).toHaveLength(SITES.length * VALUES.length);
    expect(SITES.filter(({ family }) => family === "builder")).toHaveLength(7);
  });

  it.each([
    {
      name: "navigate, a bag that is a string",
      act: (router: Router) => router.navigate("items", "x" as never),
      message: "[router.navigate] params must be a plain object, got string",
    },
    {
      name: "navigateToState, a bag that is an array",
      act: (router: Router) =>
        getPluginApi(router).navigateToState(stateWith([]) as never),
      message:
        "[router.navigateToState] Invalid state.params: array[0]. Expected plain object.",
    },
    {
      name: "makeState, a bag that is a string",
      act: (router: Router) =>
        getPluginApi(router).makeState("items", "x" as never),
      message:
        "[router.makeState] Invalid params: string. Expected plain object.",
    },
    {
      name: "buildNavigationState, a bag that is a string",
      act: (router: Router) =>
        getPluginApi(router).buildNavigationState("items", "x" as never),
      message:
        "[router.buildNavigationState] Invalid routeParams: string. Expected plain object.",
    },
    {
      name: "areStatesEqual, a state that is a string",
      act: (router: Router) =>
        router.areStatesEqual("x" as never, stateWith({ id: "1" }) as never),
      message:
        "[router.areStatesEqual] Invalid state1: string. Expected State object.",
    },
    {
      name: "areStatesEqual, a state whose name is refused as well",
      act: (router: Router) =>
        router.areStatesEqual(
          { ...stateWith({ extra: Number.NaN }), name: 7 } as never,
          stateWith({ id: "1" }) as never,
        ),
      message:
        "[router.areStatesEqual] Invalid state1: object. Expected State object.",
    },
    {
      name: "navigateToState, a getter inside state.params that throws (#1052)",
      act: (router: Router) =>
        getPluginApi(router).navigateToState(
          stateWith(
            Object.defineProperty({ id: "1" }, "extra", {
              enumerable: true,
              get: () => {
                throw new Error("the getter threw");
              },
            }),
          ) as never,
        ),
      message:
        "[router.navigateToState] Invalid state.params: object. Expected plain object.",
    },
    {
      name: "navigateToState, an array whose prototype is null",
      act: (router: Router) =>
        getPluginApi(router).navigateToState(
          stateWith(Object.setPrototypeOf([Number.NaN], null)) as never,
        ),
      message:
        "[router.navigateToState] Invalid state.params: array[1]. Expected plain object.",
    },
    {
      name: "makeState, a bag that is a class instance holding a refused value",
      act: (router: Router) =>
        getPluginApi(router).makeState("items", new Bag() as never),
      message: "[router.makeState] Invalid params: Bag. Expected plain object.",
    },
    {
      name: "areStatesEqual, a state that is null",
      act: (router: Router) =>
        router.areStatesEqual(null as never, stateWith({ id: "1" }) as never),
      message:
        "[router.areStatesEqual] Invalid state1: null. Expected State object.",
    },
    {
      name: "navigate, a value no single key's judgement confirms",
      act: (router: Router) => {
        let reads = 0;
        const drifting = {
          get x() {
            reads += 1;

            return reads === 1 ? Number.NaN : 1;
          },
        };

        return router.navigate("items", { id: "1", extra: drifting } as never);
      },
      message: "[router.navigate] params must be a plain object, got object",
    },
    {
      name: "navigate, a symbol keeps its round-trip message",
      act: (router: Router) =>
        router.navigate("items", { id: "1", extra: Symbol("s") } as never),
      message:
        '[router.navigate] param "extra" cannot be a symbol — it does not round-trip through the URL path. Use a string, number, or boolean.',
    },
  ])("CONTROL: $name keeps its message", async ({ act, message }) => {
    const error = await thrownBy(act);

    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toBe(message);
  });

  it("CONTROL: a bag of admitted values goes through", async () => {
    const router = await routerWithPlugin();

    await expect(
      router.navigate("items", {
        id: "1",
        when: new Date(0),
        list: [1, "a", null],
        nested: { flag: true },
      } as never),
    ).resolves.toMatchObject({ name: "items" });

    router.dispose();
  });
});
