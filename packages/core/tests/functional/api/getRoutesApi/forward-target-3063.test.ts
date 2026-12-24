import { describe, expect, it } from "vitest";

import { constants, createRouter } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";

import type { Route } from "@real-router/core";
import type { RoutesApi } from "@real-router/core/api";

/**
 * A static `forwardTo` names a route of the table, and every registration door
 * refuses one that does not (#3063).
 *
 * ⚑ The refusal belongs at registration because an accepted one fails only when
 * its source is read, and the doors that read it disagree: `navigate` says the
 * SOURCE does not exist, `start` lands on the 404 page, and `matchPath` hands
 * out a state named after a route `has()` denies.
 *
 * ⚠ A callback is not judged here. What it returns is known once the chain
 * resolves, and a missing name is refused there.
 */

type Router = ReturnType<typeof createRouter>;

const refusal = (target: string, source: string): Error =>
  new Error(
    `[router] forwardTo target "${target}" does not exist for route "${source}"`,
  );

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }

  return undefined;
}

/**
 * `old` already forwards, and `locked` holds a definition guard that refuses, so
 * a door that writes before it refuses is caught losing one of the two.
 */
const table = (): Route[] => [
  { name: "home", path: "/" },
  { name: "old", path: "/old", forwardTo: "home", label: "before" },
  { name: "locked", path: "/locked", canActivate: () => () => false },
  { name: "p", path: "/p", children: [{ name: "kid", path: "/kid" }] },
];

interface Door {
  readonly door: string;
  /** The full name of the route the door gives a forward to. */
  readonly source: string;
  readonly register: (routes: RoutesApi, forwardTo: string) => void;
}

const DOORS: readonly Door[] = [
  {
    door: "add",
    source: "r",
    register: (routes, forwardTo) => {
      routes.add({ name: "r", path: "/r", forwardTo });
    },
  },
  {
    door: "add under { parent }",
    source: "p.r",
    register: (routes, forwardTo) => {
      routes.add({ name: "r", path: "/r", forwardTo }, { parent: "p" });
    },
  },
  {
    door: "replace",
    source: "r",
    register: (routes, forwardTo) => {
      routes.replace([
        { name: "home", path: "/" },
        { name: "r", path: "/r", forwardTo },
      ]);
    },
  },
  {
    door: "update",
    source: "old",
    register: (routes, forwardTo) => {
      routes.update("old", {
        forwardTo,
        defaultParams: { tab: "new" },
        label: "after",
      } as never);
    },
  },
];

const forwardOf = (router: Router, name: string): string =>
  getPluginApi(router).forwardState(name, {}).name;

describe("a static forwardTo names a route of the table (#3063)", () => {
  it("covers every door that takes a route after construction", () => {
    // Anti-vacuum: an emptied table registers no cell and passes silently.
    expect(DOORS).toHaveLength(4);
  });

  it("createRouter refuses a target the table lacks, and names both routes", () => {
    expect(
      thrown(() =>
        createRouter([
          { name: "home", path: "/" },
          { name: "src", path: "/src", forwardTo: "tgt-typo" },
        ]),
      ),
    ).toStrictEqual(refusal("tgt-typo", "src"));
  });

  describe.each(DOORS)("$door", ({ source, register }) => {
    it("refuses a target the table lacks, and names both routes", () => {
      const routes = getRoutesApi(createRouter(table()));

      expect(
        thrown(() => {
          register(routes, "ghost");
        }),
      ).toStrictEqual(refusal("ghost", source));
    });

    it("CONTROL — admits a target the table holds, and the forward resolves", () => {
      const router = createRouter(table());

      register(getRoutesApi(router), "home");

      expect(forwardOf(router, source)).toBe("home");
    });

    it("a refusal leaves the table, its forwards and its guards as they were", async () => {
      const router = createRouter(table());
      const routes = getRoutesApi(router);
      const heard: string[] = [];

      await router.start("/p/kid");

      routes.subscribeChanges(({ op }) => {
        heard.push(op);
      });

      const read = (): unknown =>
        ["home", "old", "locked", "p", "r"].map((name) => routes.get(name));
      const before = read();
      const stateBefore = router.getState();

      expect(
        thrown(() => {
          register(routes, "ghost");
        }),
      ).toBeInstanceOf(Error);

      expect(read()).toStrictEqual(before);
      expect(getPluginApi(router).getRouteConfig("old")).toStrictEqual({
        label: "before",
      });
      expect(router.canNavigateTo("locked")).toBe(false);
      expect(forwardOf(router, "old")).toBe("home");
      expect(router.getState()).toBe(stateBefore);
      expect(heard).toStrictEqual([]);
    });
  });

  it("finds a target the same batch declares later, at any depth", () => {
    const router = createRouter([
      { name: "early", path: "/early", forwardTo: "late.deep" },
      {
        name: "late",
        path: "/late",
        children: [{ name: "deep", path: "/deep" }],
      },
    ]);

    getRoutesApi(router).add(
      [
        { name: "a", path: "/a", forwardTo: "late.b" },
        { name: "b", path: "/b" },
      ],
      { parent: "late" },
    );

    expect(forwardOf(router, "early")).toBe("late.deep");
    expect(forwardOf(router, "late.a")).toBe("late.b");
  });

  it("a child named by its short name is missing: a target is a full name", () => {
    expect(
      thrown(() =>
        createRouter([
          {
            name: "settings",
            path: "/settings",
            forwardTo: "general",
            children: [{ name: "general", path: "/general" }],
          },
        ]),
      ),
    ).toStrictEqual(refusal("general", "settings"));
  });

  it("names the hop whose target is missing, not the route that leads to it", () => {
    expect(
      thrown(() =>
        createRouter([
          { name: "a", path: "/a", forwardTo: "b" },
          { name: "b", path: "/b", forwardTo: "ghost" },
        ]),
      ),
    ).toStrictEqual(refusal("ghost", "b"));
  });

  it("replace: a target only the discarded table holds is missing from the new one", () => {
    const routes = getRoutesApi(createRouter(table()));

    expect(
      thrown(() => {
        routes.replace([{ name: "r", path: "/r", forwardTo: "p.kid" }]);
      }),
    ).toStrictEqual(refusal("p.kid", "r"));
  });

  it("the name of the 404 state is no route of the table", () => {
    expect(
      thrown(() =>
        createRouter(
          [{ name: "gone", path: "/gone", forwardTo: constants.UNKNOWN_ROUTE }],
          { allowNotFound: true },
        ),
      ),
    ).toStrictEqual(refusal(constants.UNKNOWN_ROUTE, "gone"));
  });

  it("update of a route the table lacks stays a no-op, whatever its target", () => {
    const routes = getRoutesApi(createRouter(table()));

    expect(() => {
      routes.update("nope", { forwardTo: "ghost" });
    }).not.toThrow();
    expect(routes.has("nope")).toBe(false);
  });

  describe("a target that arrives later", () => {
    const board: Route = { name: "board", path: "/board" };

    it("the forward goes in with an update, once the target is there", () => {
      const router = createRouter([{ name: "admin", path: "/admin" }]);
      const routes = getRoutesApi(router);

      routes.add(board, { parent: "admin" });
      routes.update("admin", { forwardTo: "admin.board" });

      expect(forwardOf(router, "admin")).toBe("admin.board");
    });

    it("or it is a callback, which is judged when the chain resolves", () => {
      const router = createRouter([
        { name: "admin", path: "/admin", forwardTo: () => "admin.board" },
      ]);

      expect(thrown(() => forwardOf(router, "admin"))).toStrictEqual(
        new Error('[router] Route "admin.board" does not exist'),
      );

      getRoutesApi(router).add(board, { parent: "admin" });

      expect(forwardOf(router, "admin")).toBe("admin.board");
    });
  });
});
