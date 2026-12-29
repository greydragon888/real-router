import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createLiveRouteNodeSource,
  createLiveRouteSource,
  createRouteNodeSource,
  createRouteSource,
} from "../../src";

import type { RouteNodeSnapshot, RouterSource } from "../../src";
import type {
  Route,
  Router,
  SearchParams,
  State,
  SubscribeFn,
} from "@real-router/core";

// The router calls its listeners in the order they subscribed, and a component
// that an earlier one creates reads a source that is still to hear of the
// navigation (#2946). A live source answers with the snapshot it is about to
// tell, so the component starts with the route it is shown for, and the change
// that follows is none for it. The sources without `Live` in their names stay
// with what they told last.

const ROUTES: Route[] = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [
      { name: "view", path: "/:id" },
      { name: "list", path: "/list/all" },
    ],
  },
];

const HOME: Route = { name: "home", path: "/" };
const ITEM: Route = { name: "item", path: "/items/:id" };
const TABBED: Route = {
  name: "item",
  path: "/items/:id?tab",
  encodeParams: ({ params }) => ({ params, search: {} }),
};

// The URL of the page stays, and `after` makes another state of it.
const TABLES: readonly {
  difference: string;
  before: Route;
  search?: SearchParams;
  after: Route;
}[] = [
  { difference: "name", before: ITEM, after: { ...ITEM, name: "card" } },
  {
    difference: "path",
    before: ITEM,
    after: {
      ...ITEM,
      encodeParams: ({ search }) => ({ params: { id: "A" }, search }),
      decodeParams: ({ search }) => ({ params: { id: "a" }, search }),
    },
  },
  {
    difference: "search, off the URL",
    before: TABBED,
    search: { tab: "reviews" },
    after: TABBED,
  },
];

describe("a connected source read ahead of its turn (#2946)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter(ROUTES, { allowNotFound: true });
    await router.start("/");
  });

  afterEach(() => {
    router.dispose();
  });

  // The snapshots of `source` read by a listener ahead of it, and the ones its
  // own listener is told.
  const watch = (
    source: RouterSource<RouteNodeSnapshot>,
    before?: () => void,
  ) => {
    const ahead: RouteNodeSnapshot[] = [];
    const told: RouteNodeSnapshot[] = [];

    router.subscribe(() => {
      before?.();
      ahead.push(source.getSnapshot());
    });
    source.subscribe(() => {
      told.push(source.getSnapshot());
    });

    return { source, ahead, told };
  };

  const watchNode = (node: string, before?: () => void) =>
    watch(createLiveRouteNodeSource(router, node), before);

  it.each<{
    name: string;
    create: (router: Router) => RouterSource<RouteNodeSnapshot>;
  }>([
    { name: "createRouteSource", create: createRouteSource },
    {
      name: "createRouteNodeSource",
      create: (owner) => createRouteNodeSource(owner, ""),
    },
  ])("$name answers with what it told last", async ({ create }) => {
    const { source, ahead, told } = watch(create(router));
    const shown = source.getSnapshot();

    await router.navigate("users.view", { id: "1" });

    expect(ahead).toHaveLength(1);
    expect(ahead[0]).toBe(shown);
    expect(told).toHaveLength(1);
    expect(told[0]?.route).toBe(router.getState());
  });

  it.each<{
    name: string;
    commit: string;
    create: (router: Router) => RouterSource<RouteNodeSnapshot>;
    move: () => unknown;
  }>(
    [
      {
        name: "createLiveRouteNodeSource",
        create: (owner: Router) => createLiveRouteNodeSource(owner, ""),
      },
      { name: "createLiveRouteSource", create: createLiveRouteSource },
    ].flatMap((factory) => [
      {
        ...factory,
        commit: "a navigation",
        move: () => router.navigate("users.view", { id: "1" }),
      },
      {
        ...factory,
        commit: "a not-found page",
        move: () => router.navigateToNotFound("/nowhere"),
      },
    ]),
  )(
    "$name answers for $commit with the object it then tells",
    async ({ create, move }) => {
      const { source, ahead, told } = watch(create(router));
      const home = router.getState();

      await move();

      expect(ahead).toStrictEqual([
        { route: router.getState(), previousRoute: home },
      ]);
      expect(told).toHaveLength(1);
      expect(told[0]).toBe(ahead[0]);
      expect(source.getSnapshot()).toBe(ahead[0]);
    },
  );

  it("answers for the page the router has left with no route", async () => {
    await router.navigate("users.view", { id: "1" });

    const { source, ahead, told } = watchNode("users");
    const user = router.getState();

    router.navigateToNotFound();

    expect(ahead).toStrictEqual([{ route: undefined, previousRoute: user }]);
    expect(told[0]).toBe(ahead[0]);
    expect(source.getSnapshot()).toBe(ahead[0]);
  });

  it("keeps its snapshot for a navigation outside the node", async () => {
    const { source, ahead, told } = watchNode("users.list");
    const shown = source.getSnapshot();

    await router.navigate("users.view", { id: "1" });

    expect(ahead).toHaveLength(1);
    expect(ahead[0]).toBe(shown);
    expect(told).toStrictEqual([]);
  });

  it("keeps the not-found page it shows when that page is committed again", () => {
    router.navigateToNotFound("/nowhere");

    const { source, ahead, told } = watchNode("");
    const shown = source.getSnapshot();

    router.navigateToNotFound("/nowhere");

    expect(ahead).toHaveLength(1);
    expect(ahead[0]).toBe(shown);
    expect(told).toStrictEqual([]);
  });

  it("keeps its snapshot when a listener ahead of it stops the router", async () => {
    const { source, ahead, told } = watchNode("", () => {
      router.stop();
    });
    const shown = source.getSnapshot();

    await router.navigate("users.view", { id: "1" });

    expect(ahead[0]).toBe(shown);
    expect(told).toHaveLength(1);
    expect(told[0]?.route?.name).toBe("users.view");
  });

  // Core announces no commit that is equal to the state it announced.
  it.each<{
    place: string;
    watchWith: (commit: () => void) => ReturnType<typeof watch>;
  }>([
    {
      place: "ahead of the source",
      watchWith: (commit) => watchNode("", commit),
    },
    {
      place: "behind the source",
      watchWith: (commit) => {
        const result = watchNode("");

        router.subscribe(commit);

        return result;
      },
    },
  ])(
    "stays with the state it was told when a listener $place commits an equal one",
    async ({ watchWith }) => {
      const { source, told } = watchWith(() => {
        getRoutesApi(router).replace(ROUTES);
      });

      await router.navigate("users.view", { id: "1" });

      expect(told).toHaveLength(1);
      expect(told[0]?.route).not.toBe(router.getState());
      expect(source.getSnapshot()).toBe(told[0]);
    },
  );

  // Core announces such a commit after the one under way.
  it.each(
    TABLES.flatMap((table) => [
      { ...table, place: "ahead of the source" },
      { ...table, place: "behind the source" },
    ]),
  )(
    "answers for the page that a listener $place gives another $difference",
    async ({ before, search, after, place }) => {
      const owner = createRouter([HOME, before]);

      await owner.start("/");

      const source = createLiveRouteNodeSource(owner, "");
      const read: { snapshot: RouteNodeSnapshot; state: unknown }[] = [];
      const steps = [
        () => {
          const unsubscribe = owner.subscribe(() => {
            unsubscribe();
            getRoutesApi(owner).replace([HOME, after]);
          });
        },
        () => source.subscribe(() => {}),
      ];

      for (const subscribe of place.startsWith("ahead")
        ? steps
        : steps.toReversed()) {
        subscribe();
      }

      owner.subscribe(() => {
        read.push({ snapshot: source.getSnapshot(), state: owner.getState() });
      });

      await owner.navigate("item", { id: "a" }, search);

      expect(read).toHaveLength(2);
      expect(read[0]?.snapshot.route).toBe(read[0]?.state);
      expect(read[1]?.snapshot).toBe(read[0]?.snapshot);

      owner.dispose();
    },
  );

  it("keeps the snapshot it had when it connects", async () => {
    await router.navigate("users.view", { id: "1" });

    const source = createLiveRouteNodeSource(router, "users");
    const shown = source.getSnapshot();

    source.subscribe(() => {});

    expect(source.getSnapshot()).toBe(shown);
  });

  // The router calls the listeners it had when it began to announce.
  it("keeps the snapshot it caught up with when it connects during an announcement", async () => {
    const source = createLiveRouteNodeSource(router, "users");
    const listener = vi.fn();
    const seen: RouteNodeSnapshot[] = [];

    router.subscribe(() => {
      source.subscribe(listener);
      seen.push(source.getSnapshot());
    });
    await router.navigate("users.view", { id: "1" });

    expect(seen).toStrictEqual([
      { route: router.getState(), previousRoute: undefined },
    ]);
    expect(source.getSnapshot()).toBe(seen[0]);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("the live sources and the router's listeners (#2946)", () => {
  it("shares one source of a node with createRouteNodeSource", async () => {
    const router = createRouter(ROUTES);

    await router.start("/");

    const subscribe = vi.spyOn(router, "subscribe");
    const live = createLiveRouteNodeSource(router, "users");
    const source = createRouteNodeSource(router, "users");

    expect(createLiveRouteNodeSource(router, "users")).toBe(live);

    live.subscribe(() => {});
    source.subscribe(() => {});

    expect(subscribe).toHaveBeenCalledTimes(1);

    // A no-op: the other readers of the node go on.
    live.destroy();
    await router.navigate("users.view", { id: "1" });

    expect(source.getSnapshot().route).toBe(router.getState());

    router.dispose();
  });

  it("gives a route source of its own to each call", async () => {
    const router = createRouter(ROUTES);

    await router.start("/");

    const subscribe = vi.spyOn(router, "subscribe");
    const sources = [
      createLiveRouteSource(router),
      createLiveRouteSource(router),
    ];

    for (const source of sources) {
      source.subscribe(() => {});
    }

    expect(subscribe).toHaveBeenCalledTimes(2);

    router.dispose();
  });
});

// The test of a component may give it a router of a few methods. The sources
// ask no more of it than `createRouteSource` and `createRouteNodeSource` do.
describe("the live sources of a router double (#2946)", () => {
  interface RouterDouble {
    getState: () => State;
    subscribe: Router["subscribe"];
    shouldUpdateNode?: Router["shouldUpdateNode"];
  }

  const stateOf = (name: string): State =>
    ({ name, params: {}, search: {}, path: `/${name}` }) as unknown as State;

  const doubleOf = (methods: RouterDouble): Router =>
    methods as unknown as Router;

  it("the route source asks for getState and subscribe alone", () => {
    const shown = stateOf("home");
    const source = createLiveRouteSource(
      doubleOf({ getState: () => shown, subscribe: () => () => {} }),
    );

    source.subscribe(() => {});

    expect(source.getSnapshot()).toStrictEqual({
      route: shown,
      previousRoute: undefined,
    });
  });

  describe.each([
    {
      kind: "route",
      build: (methods: RouterDouble) =>
        createLiveRouteSource(doubleOf(methods)),
    },
    {
      kind: "node",
      build: (methods: RouterDouble) =>
        createLiveRouteNodeSource(
          doubleOf({ ...methods, shouldUpdateNode: () => () => true }),
          "",
        ),
    },
  ])("the $kind source", ({ build }) => {
    it("keeps its snapshot while getState builds a state for each call", () => {
      const source = build({
        getState: () => stateOf("home"),
        subscribe: () => () => {},
      });

      source.subscribe(() => {});

      const shown = source.getSnapshot();

      expect(shown.route?.name).toBe("home");
      expect(source.getSnapshot()).toBe(shown);
    });

    it("tells the route that the test announces, whatever getState answers", () => {
      const home = stateOf("home");
      const users = stateOf("users");
      let announce: SubscribeFn = () => {};
      const listener = vi.fn();
      const source = build({
        getState: () => home,
        subscribe: (heard) => {
          announce = heard;

          return () => {};
        },
      });

      source.subscribe(listener);
      announce({ route: users, previousRoute: home });

      expect(listener).toHaveBeenCalledTimes(1);
      expect(source.getSnapshot()).toStrictEqual({
        route: users,
        previousRoute: home,
      });
    });
  });
});
