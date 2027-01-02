import { describe, expect, it } from "vitest";

import { constants, createRouter, Router } from "@real-router/core";
import {
  cloneRouter,
  getDependenciesApi,
  getRoutesApi,
} from "@real-router/core/api";

import type { Route } from "@real-router/core";
import type { RoutesApi } from "@real-router/core/api";

/**
 * A string `defaultRoute` names a route of the table it is declared with, and a
 * router declared with one that does not is refused (#3516).
 *
 * ⚑ The refusal belongs at the declaration because an accepted one waits for
 * `navigateToDefault()`, and a call nobody awaits, a click handler's say, then
 * opens nothing, and core logs nothing.
 *
 * ⚠ A callback is not judged here. `navigateToDefault()` asks it on every call,
 * so it is how a default names a route that the table gets later.
 */

const refusal = (name: string): Error =>
  new Error(
    `[router] defaultRoute "${name}" does not exist — declare the route, or pass a callback if it is added later`,
  );

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }

  return undefined;
}

const table = (): Route[] => [
  { name: "home", path: "/" },
  { name: "old", path: "/old", forwardTo: "home" },
  { name: "shop", path: "/shop", children: [{ name: "cart", path: "/cart" }] },
];

interface Door {
  readonly door: string;
  readonly declare: (routes: Route[], defaultRoute: string) => Router;
}

const DOORS: readonly Door[] = [
  {
    door: "createRouter",
    declare: (routes, defaultRoute) => createRouter(routes, { defaultRoute }),
  },
  {
    door: "new Router",
    declare: (routes, defaultRoute) => new Router(routes, { defaultRoute }),
  },
];

const MISSING: readonly (readonly [label: string, name: string])[] = [
  ["a typo", "hmoe"],
  ["a child by its short name", "cart"],
  ["a typo under a route that is there", "shop.crat"],
  ["the name of the 404 state", constants.UNKNOWN_ROUTE],
  ["a name of `Object.prototype`", "constructor"],
];

interface Present {
  readonly defaultRoute: string;
  readonly from: string;
  readonly opens: string;
}

const PRESENT: readonly Present[] = [
  { defaultRoute: "home", from: "/shop", opens: "home" },
  { defaultRoute: "shop", from: "/", opens: "shop" },
  { defaultRoute: "shop.cart", from: "/", opens: "shop.cart" },
  { defaultRoute: "old", from: "/shop", opens: "home" },
];

/** What takes the default's route out of a table that held it. */
const REMOVALS: readonly (readonly [
  door: string,
  take: (routes: RoutesApi) => void,
])[] = [
  [
    "remove",
    (routes) => {
      routes.remove("home");
    },
  ],
  [
    "replace",
    (routes) => {
      routes.replace([{ name: "shop", path: "/shop" }]);
    },
  ],
];

describe("a string defaultRoute names a route of its table (#3516)", () => {
  it("covers both doors that declare one", () => {
    // Anti-vacuum: an emptied table registers no cell and passes silently.
    expect(DOORS).toHaveLength(2);
    expect(MISSING).toHaveLength(5);
    expect(PRESENT).toHaveLength(4);
    expect(REMOVALS).toHaveLength(2);
  });

  describe.each(DOORS)("$door", ({ declare }) => {
    it.each(MISSING)("refuses %s", (_label, name) => {
      expect(thrown(() => declare(table(), name))).toStrictEqual(refusal(name));
    });

    it("refuses any name beside an empty table", () => {
      expect(thrown(() => declare([], "home"))).toStrictEqual(refusal("home"));
    });

    it.each(PRESENT)(
      "CONTROL — admits $defaultRoute, and navigateToDefault() opens $opens",
      async ({ defaultRoute, from, opens }) => {
        const router = declare(table(), defaultRoute);

        await router.start(from);
        const state = await router.navigateToDefault();

        expect(state.name).toBe(opens);
      },
    );

    it("CONTROL — an empty name configures no default, whatever the table", () => {
      expect(thrown(() => declare([], ""))).toBeUndefined();
      expect(thrown(() => declare(table(), ""))).toBeUndefined();
    });
  });

  it("createRouter without a table refuses as with an empty one", () => {
    expect(
      thrown(() => createRouter(undefined, { defaultRoute: "home" })),
    ).toStrictEqual(refusal("home"));
  });

  it("a `null` table is refused as a table, not taken for a missing one", () => {
    expect(() => createRouter(null as never)).toThrow(TypeError);
  });

  it("refuses before a guard factory of the table runs", () => {
    let ran = 0;
    const guarded: Route[] = [
      {
        name: "home",
        path: "/",
        canActivate: () => {
          ran++;

          return () => true;
        },
      },
    ];

    expect(
      thrown(() => createRouter(guarded, { defaultRoute: "ghost" })),
    ).toStrictEqual(refusal("ghost"));
    expect(ran).toBe(0);

    createRouter(guarded, { defaultRoute: "home" });

    expect(ran, "CONTROL — an admitted router runs it").toBe(1);
  });

  describe("judged where it is declared, and nowhere else", () => {
    it.each(REMOVALS)(
      "%s takes the route out, and navigateToDefault() rejects by its name",
      async (_door, take) => {
        const router = createRouter(table(), { defaultRoute: "home" });

        await router.start("/shop");
        take(getRoutesApi(router));

        await expect(router.navigateToDefault()).rejects.toMatchObject({
          code: "ROUTE_NOT_FOUND",
          routeName: "home",
        });
      },
    );

    it.each(REMOVALS)(
      "a clone is no declaration: after %s on its base it is built",
      async (_door, take) => {
        const base = createRouter(table(), { defaultRoute: "home" });

        take(getRoutesApi(base));

        const clone = cloneRouter(base);

        await clone.start("/shop");

        await expect(clone.navigateToDefault()).rejects.toMatchObject({
          code: "ROUTE_NOT_FOUND",
          routeName: "home",
        });
      },
    );

    it("CONTROL — a clone of a base that holds the route opens it", async () => {
      const clone = cloneRouter(
        createRouter(table(), { defaultRoute: "shop.cart" }),
      );

      await clone.start("/");
      const state = await clone.navigateToDefault();

      expect(state.name).toBe("shop.cart");
    });
  });

  describe("a route that arrives later is named by a callback", () => {
    it("is judged on each call, against the table of that moment", async () => {
      const router = createRouter(table(), { defaultRoute: () => "help" });

      await router.start("/shop");

      await expect(router.navigateToDefault()).rejects.toMatchObject({
        code: "ROUTE_NOT_FOUND",
        routeName: "help",
      });

      getRoutesApi(router).add({ name: "help", path: "/help" });
      const state = await router.navigateToDefault();

      expect(state.name).toBe("help");
    });

    it("follows a table that signing in swaps", async () => {
      const router = createRouter<{ user?: string }>(
        [
          { name: "home", path: "/" },
          { name: "login", path: "/login" },
        ],
        {
          defaultRoute: (getDependency) =>
            getDependency("user") === undefined ? "home" : "dashboard",
        },
      );

      await router.start("/login");
      const signedOut = await router.navigateToDefault();

      getDependenciesApi(router).set("user", "ada");
      getRoutesApi(router).replace([
        { name: "home", path: "/" },
        { name: "dashboard", path: "/dashboard" },
      ]);
      const signedIn = await router.navigateToDefault();

      expect([signedOut.name, signedIn.name]).toStrictEqual([
        "home",
        "dashboard",
      ]);
    });
  });
});
