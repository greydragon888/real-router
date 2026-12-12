/**
 * An argument the plugin's checks cannot read is refused as the plugin's own
 * `TypeError`, synchronously, with what the read threw as `cause` (#3240).
 *
 * Reading an object the caller passed runs the caller's code — a getter, a
 * `Proxy` trap — and a revoked proxy throws on every operation. The first
 * table compares every door with bare core: installing the plugin changes an
 * outcome only into a refusal. The second names, check by check, the refusal
 * and its `cause`.
 */

import { createRouter } from "@real-router/core";
import {
  cloneRouter,
  getDependenciesApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { Router } from "@real-router/core";

const SENTINEL = new Error("the caller's object threw");

const boom = (): never => {
  throw SENTINEL;
};

type Bag = Record<string, unknown>;

/** Builds an object whose read throws, from a readable `target`. */
type Hostile = (target: Bag, key: string) => object;

const KINDS: Readonly<Record<string, Hostile>> = {
  getter: (target, key) =>
    Object.defineProperty({ ...target }, key, { enumerable: true, get: boom }),
  "get trap": (target) => new Proxy(target, { get: boom }),
  "getPrototypeOf trap": (target) =>
    new Proxy(target, { getPrototypeOf: boom }),
  "ownKeys trap": (target) => new Proxy(target, { ownKeys: boom }),
  "getOwnPropertyDescriptor trap": (target) =>
    new Proxy(target, { getOwnPropertyDescriptor: boom }),
  revoked: (target) => {
    const { proxy, revoke } = Proxy.revocable(target, {});

    revoke();

    return proxy;
  },
};

const ROUTES = [
  { name: "home", path: "/" },
  { name: "user", path: "/users/:id?tab" },
];

const routerFor = async (
  installed: boolean,
  started: boolean,
): Promise<Router> => {
  const router = createRouter(ROUTES, {
    defaultRoute: "user",
    defaultParams: { id: "7" },
    logger: { level: "none" },
  });

  if (installed) {
    router.usePlugin(validationPlugin());
  }

  if (started) {
    await router.start("/");
  }

  return router;
};

const state = (): Bag => ({
  name: "user",
  params: { id: "7" },
  search: {},
  path: "/users/7",
});

interface Slot {
  /** `<door>: <argument>`. */
  readonly name: string;
  /** `start` is the one door asked of a router that has not started. */
  readonly started?: false;
  readonly act: (router: Router, hostile: Hostile) => unknown;
}

const SLOTS: readonly Slot[] = [
  {
    name: "navigate: params",
    act: (r, h) => r.navigate("user", h({ id: "7" }, "id") as never),
  },
  {
    name: "navigate: search",
    act: (r, h) =>
      r.navigate("user", { id: "7" }, h({ tab: "a" }, "tab") as never),
  },
  {
    name: "navigate: options",
    act: (r, h) =>
      r.navigate(
        "user",
        { id: "7" },
        undefined,
        h({ replace: true }, "replace") as never,
      ),
  },
  {
    name: "navigateToState: state",
    act: (r, h) => getPluginApi(r).navigateToState(h(state(), "name") as never),
  },
  {
    name: "navigateToState: options",
    act: (r, h) =>
      getPluginApi(r).navigateToState(
        state() as never,
        h({ replace: true }, "replace"),
      ),
  },
  {
    name: "navigateToDefault: options",
    act: (r, h) => r.navigateToDefault(h({ replace: true }, "replace")),
  },
  {
    name: "start: path",
    started: false,
    act: (r, h) => r.start(h({ length: 1 }, "length") as never),
  },
  {
    name: "canNavigateTo: params",
    act: (r, h) => r.canNavigateTo("user", h({ id: "7" }, "id") as never),
  },
  {
    name: "canNavigateTo: search",
    act: (r, h) =>
      r.canNavigateTo("user", { id: "7" }, h({ tab: "a" }, "tab") as never),
  },
  {
    name: "isActiveRoute: params",
    act: (r, h) => r.isActiveRoute("user", h({ id: "7" }, "id") as never),
  },
  {
    name: "isActiveRoute: search",
    act: (r, h) =>
      r.isActiveRoute("user", { id: "7" }, h({ tab: "a" }, "tab") as never),
  },
  {
    name: "buildPath: params",
    act: (r, h) => r.buildPath("user", h({ id: "7" }, "id") as never),
  },
  {
    name: "buildPath: search",
    act: (r, h) =>
      r.buildPath("user", { id: "7" }, h({ tab: "a" }, "tab") as never),
  },
  {
    name: "buildPathResolved: params",
    act: (r, h) =>
      getPluginApi(r).buildPathResolved("user", h({ id: "7" }, "id") as never),
  },
  {
    name: "buildPathResolved: search",
    act: (r, h) =>
      getPluginApi(r).buildPathResolved(
        "user",
        { id: "7" },
        h({ tab: "a" }, "tab") as never,
      ),
  },
  {
    name: "forwardState: params",
    act: (r, h) =>
      getPluginApi(r).forwardState("user", h({ id: "7" }, "id") as never),
  },
  {
    name: "forwardState: search",
    act: (r, h) =>
      getPluginApi(r).forwardState(
        "user",
        { id: "7" },
        h({ tab: "a" }, "tab") as never,
      ),
  },
  {
    name: "makeState: params",
    act: (r, h) =>
      getPluginApi(r).makeState("user", h({ id: "7" }, "id") as never),
  },
  {
    name: "makeState: search",
    act: (r, h) =>
      getPluginApi(r).makeState(
        "user",
        { id: "7" },
        h({ tab: "a" }, "tab") as never,
      ),
  },
  {
    name: "buildNavigationState: params",
    act: (r, h) =>
      getPluginApi(r).buildNavigationState(
        "user",
        h({ id: "7" }, "id") as never,
      ),
  },
  {
    name: "buildNavigationState: search",
    act: (r, h) =>
      getPluginApi(r).buildNavigationState(
        "user",
        { id: "7" },
        h({ tab: "a" }, "tab") as never,
      ),
  },
  {
    name: "areStatesEqual: state1",
    act: (r, h) =>
      r.areStatesEqual(h(state(), "name") as never, state() as never),
  },
  {
    name: "areStatesEqual: state2",
    act: (r, h) =>
      r.areStatesEqual(state() as never, h(state(), "name") as never),
  },
  {
    name: "usePlugin: plugin",
    act: (r, h) =>
      r.usePlugin(() => h({ onStart: () => undefined }, "onStart")),
  },
  {
    name: "setDependencies: dependencies",
    act: (r, h) => {
      getDependenciesApi(r).setAll(h({ a: 1 }, "a"));
    },
  },
  {
    name: "setDependency: value",
    act: (r, h) => {
      getDependenciesApi(r).set("svc" as never, h({ a: 1 }, "a") as never);
    },
  },
  {
    name: "cloneRouter: dependencies",
    act: (r, h) => cloneRouter(r, h({ a: 1 }, "a") as never),
  },
  {
    name: "updateRoute: updates",
    act: (r, h) => {
      getRoutesApi(r).update(
        "user",
        h({ defaultParams: { id: "8" } }, "defaultParams"),
      );
    },
  },
  {
    name: "addRoute: route",
    act: (r, h) => {
      getRoutesApi(r).add(
        h({ name: "extra", path: "/extra" }, "name") as never,
      );
    },
  },
];

interface Outcome {
  readonly channel: "throws" | "rejects" | "returns" | "resolves";
  readonly error?: unknown;
}

const outcomeOf = async (act: () => unknown): Promise<Outcome> => {
  let result: unknown;

  try {
    result = act();
  } catch (error: unknown) {
    return { channel: "throws", error };
  }

  if (result instanceof Promise) {
    return result.then(
      (): Outcome => ({ channel: "resolves" }),
      (error: unknown): Outcome => ({ channel: "rejects", error }),
    );
  }

  return { channel: "returns" };
};

const REFUSAL_HEAD = /^\[(?:router\.\w+|cloneRouter)\] /u;

const isRefusal = (error: unknown): boolean =>
  error instanceof TypeError && REFUSAL_HEAD.test(error.message);

/** `refused` for a synchronous refusal; otherwise the channel and the error's class. */
const verdictOf = ({ channel, error }: Outcome): string => {
  if (channel === "throws" && isRefusal(error)) {
    return "refused";
  }

  return error instanceof Error
    ? `${channel} ${error.constructor.name}`
    : channel;
};

const CELLS = SLOTS.flatMap((slot) =>
  Object.entries(KINDS).map(([kind, hostile]) => ({ slot, kind, hostile })),
);

describe("an argument whose read throws: the plugin changes the outcome only into a refusal (#3240)", () => {
  it.each(CELLS)("$slot.name × $kind", async ({ slot, hostile }) => {
    const started = slot.started ?? true;
    const bareRouter = await routerFor(false, started);
    const pluginRouter = await routerFor(true, started);
    const expected = verdictOf(
      await outcomeOf(() => slot.act(bareRouter, hostile)),
    );
    const actual = verdictOf(
      await outcomeOf(() => slot.act(pluginRouter, hostile)),
    );

    expect(["refused", expected]).toContain(actual);
  });
});

describe("the refusal names the door and the argument, and carries what the read threw (#3240)", () => {
  const refusalOf = async (
    act: (router: Router) => unknown,
  ): Promise<unknown> => {
    const router = await routerFor(true, true);

    try {
      act(router);
    } catch (error: unknown) {
      return error;
    }

    return "no synchronous throw";
  };

  const getter = KINDS.getter;
  const getTrap = KINDS["get trap"];
  const getPrototypeOfTrap = KINDS["getPrototypeOf trap"];
  const ownKeysTrap = KINDS["ownKeys trap"];

  interface Refusal {
    readonly name: string;
    readonly message: string;
    readonly act: (router: Router) => unknown;
  }

  it.each<Refusal>([
    {
      name: "navigate: an options getter",
      message: "[router.navigate] options cannot be read",
      act: (r: Router) =>
        r.navigate(
          "user",
          { id: "7" },
          undefined,
          getter({ replace: true }, "replace") as never,
        ),
    },
    {
      name: "navigate: a params proxy whose prototype cannot be read",
      message: "[router.navigate] params cannot be read",
      act: (r: Router) =>
        r.navigate("user", getPrototypeOfTrap({ id: "7" }, "id") as never),
    },
    {
      name: "navigateToState: a state.name getter",
      message: "[router.navigateToState] state.name cannot be read",
      act: (r: Router) =>
        getPluginApi(r).navigateToState(getter(state(), "name") as never),
    },
    {
      name: "navigateToState: a state.params getter",
      message: "[router.navigateToState] state.params cannot be read",
      act: (r: Router) =>
        getPluginApi(r).navigateToState(getter(state(), "params") as never),
    },
    {
      name: "navigateToState: a state.path getter",
      message: "[router.navigateToState] state.path cannot be read",
      act: (r: Router) =>
        getPluginApi(r).navigateToState(getter(state(), "path") as never),
    },
    {
      name: "navigateToState: an options getter",
      message: "[router.navigateToState] options cannot be read",
      act: (r: Router) =>
        getPluginApi(r).navigateToState(
          state() as never,
          getter({ replace: true }, "replace"),
        ),
    },
    {
      name: "navigateToDefault: an options getter",
      message: "[router.navigateToDefault] options cannot be read",
      act: (r: Router) =>
        r.navigateToDefault(getter({ replace: true }, "replace")),
    },
    {
      name: "canNavigateTo: a params proxy whose prototype cannot be read",
      message: "[router.canNavigateTo] params cannot be read",
      act: (r: Router) =>
        r.canNavigateTo("user", getPrototypeOfTrap({ id: "7" }, "id") as never),
    },
    {
      name: "buildPath: a params proxy whose prototype cannot be read",
      message: "[router.buildPath] params cannot be read",
      act: (r: Router) =>
        r.buildPath("user", getPrototypeOfTrap({ id: "7" }, "id") as never),
    },
    {
      name: "areStatesEqual: a state1.name getter",
      message: "[router.areStatesEqual] state1 cannot be read",
      act: (r: Router) =>
        r.areStatesEqual(getter(state(), "name") as never, state() as never),
    },
    {
      name: "areStatesEqual: a state2 proxy whose get trap throws",
      message: "[router.areStatesEqual] state2 cannot be read",
      act: (r: Router) =>
        r.areStatesEqual(state() as never, getTrap(state(), "") as never),
    },
    {
      name: "areStatesEqual: a state1.search getter, compared with search",
      message: "[router.areStatesEqual] state1.search cannot be read",
      act: (r: Router) =>
        r.areStatesEqual(
          getter(state(), "search") as never,
          state() as never,
          false,
        ),
    },
    {
      name: "areStatesEqual: a state2.search getter, compared with search",
      message: "[router.areStatesEqual] state2.search cannot be read",
      act: (r: Router) =>
        r.areStatesEqual(
          state() as never,
          getter(state(), "search") as never,
          false,
        ),
    },
    {
      name: "setDependencies: a bag whose keys cannot be read",
      message: "[router.setDependencies] dependencies cannot be read",
      act: (r: Router) => {
        getDependenciesApi(r).setAll(ownKeysTrap({ a: 1 }, "a"));
      },
    },
    {
      name: "cloneRouter: a bag whose prototype cannot be read",
      message: "[cloneRouter] dependencies cannot be read",
      act: (r: Router) =>
        cloneRouter(r, getPrototypeOfTrap({ a: 1 }, "a") as never),
    },
    {
      name: "updateRoute: an updates getter",
      message: "[router.updateRoute] updates cannot be read",
      act: (r: Router) => {
        getRoutesApi(r).update(
          "user",
          getter({ defaultParams: { id: "8" } }, "defaultParams"),
        );
      },
    },
    {
      name: "usePlugin: a plugin object whose prototype cannot be read",
      message: "[router.usePlugin] the plugin object cannot be read",
      act: (r: Router) =>
        r.usePlugin(() =>
          getPrototypeOfTrap({ onStart: () => undefined }, "onStart"),
        ),
    },
  ])("$name", async ({ message, act }) => {
    const error = await refusalOf(act);

    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toBe(message);
    expect((error as Error).cause).toBe(SENTINEL);
  });

  it.each<Refusal>([
    {
      name: "navigate: a revoked search proxy",
      message: "[router.navigate] search cannot be read",
      act: (r: Router) =>
        r.navigate("user", { id: "7" }, KINDS.revoked({}, "") as never),
    },
    {
      name: "buildPath: a revoked search proxy",
      message: "[router.buildPath] search cannot be read",
      act: (r: Router) =>
        r.buildPath("user", { id: "7" }, KINDS.revoked({}, "") as never),
    },
    {
      name: "buildPathResolved: a revoked search proxy",
      message: "[router.buildPathResolved] search cannot be read",
      act: (r: Router) =>
        getPluginApi(r).buildPathResolved(
          "user",
          { id: "7" },
          KINDS.revoked({}, "") as never,
        ),
    },
    {
      name: "forwardState: a revoked search proxy",
      message: "[router.forwardState] search cannot be read",
      act: (r: Router) =>
        getPluginApi(r).forwardState(
          "user",
          { id: "7" },
          KINDS.revoked({}, "") as never,
        ),
    },
    {
      name: "makeState: a revoked search proxy",
      message: "[router.makeState] search cannot be read",
      act: (r: Router) =>
        getPluginApi(r).makeState(
          "user",
          { id: "7" },
          KINDS.revoked({}, "") as never,
        ),
    },
    {
      name: "buildNavigationState: a revoked search proxy",
      message: "[router.buildNavigationState] search cannot be read",
      act: (r: Router) =>
        getPluginApi(r).buildNavigationState(
          "user",
          { id: "7" },
          KINDS.revoked({}, "") as never,
        ),
    },
    {
      name: "updateRoute: a revoked updates proxy",
      message: "[router.updateRoute] updates cannot be read",
      act: (r: Router) => {
        getRoutesApi(r).update("user", KINDS.revoked({}, ""));
      },
    },
  ])(
    "$name: the cause is the engine's own TypeError",
    async ({ message, act }) => {
      const error = await refusalOf(act);

      expect((error as Error).message).toBe(message);
      expect((error as Error).cause).toBeInstanceOf(TypeError);
    },
  );

  it("a state field is read once: the refusal describes the value judged", async () => {
    const answers: unknown[] = [42, "user"];
    const fickle = Object.defineProperty(state(), "name", {
      enumerable: true,
      get: () => answers.shift(),
    });
    const error = await refusalOf((r) =>
      getPluginApi(r).navigateToState(fickle as never),
    );

    expect((error as Error).message).toBe(
      "[router.navigateToState] Invalid state.name: number. Expected string.",
    );
  });

  it("CONTROL: a readable invalid options bag is refused with no cause", async () => {
    const error = await refusalOf((r) =>
      r.navigate("user", { id: "7" }, undefined, { replace: "yes" } as never),
    );

    expect((error as Error).message).toMatch(
      /^\[router\.navigate\] Invalid options: object/u,
    );
    expect((error as Error).cause).toBeUndefined();
  });

  it.each([
    { search: null, type: "null" },
    { search: [], type: "array[0]" },
  ])(
    "CONTROL: a readable invalid search ($type) is refused with no cause",
    async ({ search, type }) => {
      const error = await refusalOf((r) =>
        r.navigate("user", { id: "7" }, search as never),
      );

      expect((error as Error).message).toBe(
        `[router.navigate] search must be a plain object, got ${type}`,
      );
      expect((error as Error).cause).toBeUndefined();
    },
  );

  it("CONTROL: a readable valid options bag goes through", async () => {
    const router = await routerFor(true, true);

    await expect(
      router.navigate("user", { id: "7" }, undefined, { replace: true }),
    ).resolves.toMatchObject({ name: "user" });
  });
});

describe("the comparison's own instruments (#3240)", () => {
  it("CONTROL: the first table drives every slot under every kind", () => {
    expect(Object.keys(KINDS)).toStrictEqual([
      "getter",
      "get trap",
      "getPrototypeOf trap",
      "ownKeys trap",
      "getOwnPropertyDescriptor trap",
      "revoked",
    ]);
    expect(SLOTS.length).toBeGreaterThanOrEqual(29);
    expect(CELLS).toHaveLength(SLOTS.length * 6);
  });

  it("CONTROL: isRefusal tells the plugin's refusal from any other throw", () => {
    expect(isRefusal(new TypeError("[router.navigate] options"))).toBe(true);
    expect(isRefusal(new TypeError("[cloneRouter] dependencies"))).toBe(true);
    expect(isRefusal(SENTINEL)).toBe(false);
    expect(isRefusal(new Error("[router.navigate] options"))).toBe(false);
    expect(isRefusal(new TypeError("Cannot perform 'IsArray'"))).toBe(false);
  });

  it("CONTROL: verdictOf names a refusal, and otherwise the channel and the error's class", () => {
    expect(
      verdictOf({
        channel: "throws",
        error: new TypeError("[router.navigate] options"),
      }),
    ).toBe("refused");
    expect(verdictOf({ channel: "throws", error: SENTINEL })).toBe(
      "throws Error",
    );
    expect(verdictOf({ channel: "rejects", error: new TypeError("raw") })).toBe(
      "rejects TypeError",
    );
    expect(verdictOf({ channel: "returns" })).toBe("returns");
  });

  it("CONTROL: the first table sees a refusal bare core does not make", async () => {
    const slot = SLOTS.find(({ name }) => name === "navigate: options");
    const bareRouter = await routerFor(false, true);
    const pluginRouter = await routerFor(true, true);
    const bare = verdictOf(
      await outcomeOf(() => slot?.act(bareRouter, KINDS.getter)),
    );
    const installed = verdictOf(
      await outcomeOf(() => slot?.act(pluginRouter, KINDS.getter)),
    );

    expect(slot).toBeDefined();
    expect(bare).toBe("rejects Error");
    expect(installed).toBe("refused");
  });

  it("CONTROL: outcomeOf tells the four channels apart", async () => {
    await expect(outcomeOf(boom)).resolves.toStrictEqual({
      channel: "throws",
      error: SENTINEL,
    });
    await expect(
      outcomeOf(() => Promise.reject(SENTINEL)),
    ).resolves.toStrictEqual({ channel: "rejects", error: SENTINEL });
    await expect(outcomeOf(() => Promise.resolve(1))).resolves.toStrictEqual({
      channel: "resolves",
    });
    await expect(outcomeOf(() => 1)).resolves.toStrictEqual({
      channel: "returns",
    });
  });
});
