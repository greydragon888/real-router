import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createRouteExitGate } from "../../src";

import type {
  RouteExitContext,
  RouteExitGate,
  UseRouteExitOptions,
} from "../../src";
import type { Router, State } from "@real-router/core";

// The router leaves a route before the framework has shown it, with the page before
// still on the screen (#3484). `show()` stands for the framework.

type Handler = (context: RouteExitContext) => void | Promise<void>;

const ROUTES = [
  { name: "a", path: "/a" },
  { name: "b", path: "/b" },
  { name: "c", path: "/c" },
  { name: "item", path: "/item/:id" },
  {
    name: "users",
    path: "/users",
    children: [
      { name: "list", path: "/list" },
      { name: "view", path: "/view" },
    ],
  },
];

/** Waits for what does not come, as for an animation that has played. */
const forever = () => new Promise<void>(() => {});

const settled = () => new Promise((resolve) => setTimeout(resolve));

describe("createRouteExitGate", () => {
  let router: Router;
  let heard: string[];
  let shown: State | undefined;
  let gate: RouteExitGate;

  beforeEach(async () => {
    heard = [];
    router = createRouter(ROUTES);
    await router.start("/a");
    show();
  });

  afterEach(() => {
    router.stop();
  });

  const on = () => router.getState()?.name;

  const show = (): void => {
    shown = router.getState();
  };

  const go = (name: string) => router.navigate(name);

  const takeAway: [way: string, call: () => void][] = [
    [
      "replace()",
      () => {
        getRoutesApi(router).replace(ROUTES.slice(1));
      },
    ],
    [
      "navigateToNotFound()",
      () => {
        router.navigateToNotFound();
      },
    ],
  ];

  /** A component on the page of a view that shows it for the routes of `section`. */
  const mount = (
    handler: Handler = () => {},
    {
      section = "a",
      ...options
    }: { section?: string } & UseRouteExitOptions = {},
  ): void => {
    gate = createRouteExitGate(
      (context) => {
        heard.push(`${context.route.name} to ${context.nextRoute.name}`);

        return handler(context);
      },
      {
        shown: () => shown,
        keeps: ({ name }) => `${name}.`.startsWith(section && `${section}.`),
      },
      options,
    );
    router.subscribeLeave(gate.onLeave);
  };

  describe("before the next route is shown", () => {
    it("a page hears its own exit alone", async () => {
      mount();
      await go("b");
      await go("c");

      expect(heard).toStrictEqual(["a to b"]);
    });

    it("a page hears that the router comes back to it, and its next exit", async () => {
      mount();
      await go("b");
      await go("a");
      await go("c");
      await go("b");

      expect(heard).toStrictEqual(["a to b", "b to a", "a to c"]);
    });

    it("a way back that the router has given up was none", async () => {
      mount(({ nextRoute }) =>
        nextRoute.name === "a" ? forever() : undefined,
      );
      await go("b");
      go("a").catch(() => {});
      await go("c");

      expect(heard).toStrictEqual(["a to b", "b to a"]);
    });

    it("a component around the views hears each exit", async () => {
      mount(undefined, { section: "" });
      await go("b");
      await go("c");

      expect(heard).toStrictEqual(["a to b", "b to c"]);
    });

    it.each(takeAway)(
      "a page whose route %s has taken away hears the exit after it alone",
      async (_, call) => {
        mount();
        call();
        await go("b");
        await go("c");

        expect(heard).toStrictEqual(["@@router/UNKNOWN_ROUTE to b"]);
      },
    );

    it("a layout hears what happens in it, and then its own exit", async () => {
      await go("users.list");
      show();
      mount(undefined, { section: "users" });
      await go("users.view");
      router.navigateToNotFound();
      await go("b");
      await go("c");

      expect(heard).toStrictEqual([
        "users.list to users.view",
        "@@router/UNKNOWN_ROUTE to b",
      ]);
    });

    it("an exit that the router has given up was none", async () => {
      const controller = new AbortController();

      mount(({ nextRoute }) => {
        if (nextRoute.name === "b") {
          controller.abort();
        }
      });

      await expect(
        router.navigate("b", {}, {}, { signal: controller.signal }),
      ).rejects.toThrow();

      router.navigateToNotFound();
      await go("c");

      expect(heard).toStrictEqual(["a to b", "@@router/UNKNOWN_ROUTE to c"]);
    });

    it.each([
      [true, "none", ["item to c"]],
      [false, "one", ["item to item", "item to c"]],
    ])(
      "with skipSameRoute %s an exit to the same route was %s",
      async (skipSameRoute, _was, exits) => {
        await router.navigate("item", { id: "1" });
        show();
        mount(undefined, { section: "", skipSameRoute });
        await router.navigate("item", { id: "2" });
        await go("c");

        expect(heard).toStrictEqual(exits);
      },
    );
  });

  it("a page that is on the screen for a route of another one hears the exit from it", async () => {
    mount();
    await go("b");
    show();
    await go("c");

    expect(heard).toStrictEqual(["a to b", "b to c"]);
  });

  it("a page hears each exit where nobody says what is shown", async () => {
    shown = undefined;
    mount();
    await go("b");
    await go("c");

    expect(heard).toStrictEqual(["a to b", "b to c"]);
  });

  describe("the router waits for the handler of a component that has gone", () => {
    it.each<[string, () => void]>([
      ["of the route that is shown", () => {}],
      [
        "of a 404 that has been opened once more",
        () => {
          router.navigateToNotFound();
          show();
          router.navigateToNotFound();
        },
      ],
      [
        "where nobody says what is shown",
        () => {
          shown = undefined;
        },
      ],
    ])("%s", async (_, begin) => {
      let isDone = (): void => {};

      begin();
      mount(
        () =>
          new Promise((resolve) => {
            isDone = resolve;
          }),
      );
      void go("b");
      gate.release();
      await settled();

      expect(on()).not.toBe("b");

      isDone();
      await settled();

      expect(on()).toBe("b");
    });
  });

  // It is under a condition of the application, say: no view has told that it goes.
  describe("of a route that is not shown yet, the router waits for the handler", () => {
    beforeEach(async () => {
      await go("b");
    });

    it("until it is done", async () => {
      let isDone = (): void => {};

      mount(
        () =>
          new Promise((resolve) => {
            isDone = resolve;
          }),
      );
      void go("c");
      await settled();

      expect(on()).toBe("b");

      isDone();
      await settled();

      expect(on()).toBe("c");
    });

    it("until the component goes", async () => {
      mount(forever);
      void go("c");
      await settled();

      expect(on()).toBe("b");

      gate.release();
      await settled();

      expect(on()).toBe("c");
    });

    it("until the component goes, and the handler takes it away itself", async () => {
      mount(() => {
        gate.release();

        return forever();
      });
      void go("c");
      await settled();

      expect(on()).toBe("c");
      expect(heard).toStrictEqual(["b to c"]);
    });

    it("not at all when it returns no promise", async () => {
      mount(() => 1 as never);
      void go("c");

      expect(on()).toBe("c");
      expect(heard).toStrictEqual(["b to c"]);
    });

    it("and its error refuses the navigation", async () => {
      const error = new Error("not saved");

      mount(() => Promise.reject(error));

      const isThere = go("c");

      gate.release();

      await expect(isThere).rejects.toBe(error);
      expect(on()).toBe("b");
    });

    it("and an error after the component has gone goes nowhere", async () => {
      const onUnhandled = vi.fn();
      let fail = (): void => {};

      process.on("unhandledRejection", onUnhandled);
      mount(
        () =>
          new Promise((_, reject) => {
            fail = () => {
              reject(new Error("not saved"));
            };
          }),
      );

      const isThere = go("c");

      gate.release();
      await isThere;
      fail();
      await settled();
      process.off("unhandledRejection", onUnhandled);

      expect(on()).toBe("c");
      expect(heard).toStrictEqual(["b to c"]);
      expect(onUnhandled).not.toHaveBeenCalled();
    });
  });
});
