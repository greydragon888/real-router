import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createRouteNodeSource, createRouteSource } from "../../src";
import { publishUrlHash, withHash } from "../helpers";

import type { RouterSource, RouteSnapshot } from "../../src";
import type { Route, Router, State } from "@real-router/core";

// A new state at the path already shown is still a new state: a not-found page
// for a URL whose record is gone, a renamed route, a search key the route keeps
// off its URL, another `context`. A source with listeners shows the state the
// router committed — the very object `router.getState()` returns, as a source
// without listeners does (#2909). The one commit it keeps back is the not-found
// page over itself.

const ROUTES: Route[] = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [
      { name: "me", path: "/me" },
      { name: "view", path: "/:id" },
    ],
  },
  {
    name: "list",
    path: "/list?page&ref",
    // Keeps `ref` in the state and off the URL.
    encodeParams: ({ params, search: { ref: _hidden, ...search } }) => ({
      params,
      search,
    }),
  },
];

const RENAMED_ROUTE: Route[] = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

const RENAMED_PARAM: Route[] = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "view", path: "/:userId" }],
  },
];

const openUser = (router: Router): Promise<State> =>
  router.navigate("users.view", { id: "999" });

const openList = (router: Router): Promise<State> =>
  router.navigate("list", {}, { page: 2, ref: "a" });

interface Door {
  readonly door: string;
  readonly open: (router: Router) => Promise<State>;
  readonly commit: (router: Router) => unknown;
}

const DOORS: Door[] = [
  {
    door: "navigateToNotFound() from the page",
    open: openUser,
    commit: (router) => router.navigateToNotFound(),
  },
  {
    door: "replace() that renames the route",
    open: openUser,
    commit: (router) => {
      getRoutesApi(router).replace(RENAMED_ROUTE);
    },
  },
  {
    door: "replace() that renames the route's param",
    open: openUser,
    commit: (router) => {
      getRoutesApi(router).replace(RENAMED_PARAM);
    },
  },
  {
    door: "replace() with the same routes",
    open: openUser,
    commit: (router) => {
      getRoutesApi(router).replace(ROUTES);
    },
  },
  {
    door: "force onto another route of the same URL",
    open: (router) => router.navigate("users.view", { id: "me" }),
    commit: (router) =>
      router.navigate("users.me", {}, undefined, { force: true }),
  },
  {
    door: "force with another value of a search key the URL leaves out",
    open: openList,
    commit: (router) =>
      router.navigate("list", {}, { page: 2, ref: "c" }, { force: true }),
  },
  {
    door: "force onto the page shown",
    open: openUser,
    commit: (router) =>
      router.navigate("users.view", { id: "999" }, undefined, { force: true }),
  },
  {
    door: "reload of the page shown",
    open: openUser,
    commit: (router) =>
      router.navigate("users.view", { id: "999" }, undefined, { reload: true }),
  },
  {
    door: "a history entry of the same URL, as a URL plugin restores one",
    open: async (router) => {
      const entry = await openList(router);

      await router.navigate("list", {}, { page: 2, ref: "c" }, { force: true });

      return entry;
    },
    commit: (router) => {
      const entry = getPluginApi(router).buildNavigationState(
        "list",
        {},
        { page: 2, ref: "a" },
      )!;

      return getPluginApi(router).navigateToState(entry, { force: true });
    },
  },
  {
    door: "stop() and start() at the same URL",
    open: openUser,
    commit: (router) => {
      router.stop();

      return router.start("/users/999");
    },
  },
];

const SOURCES: [string, (router: Router) => RouterSource<RouteSnapshot>][] = [
  ["createRouteSource", createRouteSource],
  ["createRouteNodeSource('')", (router) => createRouteNodeSource(router, "")],
];

const namesOf = ({ route, previousRoute }: RouteSnapshot) => [
  route?.name,
  previousRoute?.name,
];

describe("a connected source shows the state the router committed (#2946)", () => {
  let router: Router;

  afterEach(() => {
    router.dispose();
  });

  describe.each(DOORS)("$door", ({ open, commit }) => {
    it.each(SOURCES)("%s", async (_name, make) => {
      router = createRouter(ROUTES, { allowNotFound: true });
      await router.start("/");

      const source = make(router);
      const listener = vi.fn();

      source.subscribe(listener);
      await open(router);

      const shown = router.getState();

      listener.mockClear();
      await commit(router);

      const committed = router.getState();

      // The door committed, and at the path already shown.
      expect(committed).not.toBe(shown);
      expect(committed?.path).toBe(shown?.path);

      expect(source.getSnapshot().route).toBe(committed);
      expect(listener).toHaveBeenCalledTimes(1);
    });
  });

  it.each(SOURCES)(
    "%s that lost its listeners reads the state committed at the path it showed",
    async (_name, make) => {
      router = createRouter(ROUTES, { allowNotFound: true });
      await router.start("/users/999");

      const source = make(router);

      source.subscribe(() => {})();
      router.navigateToNotFound();

      expect(source.getSnapshot().route).toBe(router.getState());
    },
  );

  it.each(SOURCES)(
    "%s subscribed before start() shows the not-found page that start() opens",
    async (_name, make) => {
      router = createRouter(ROUTES, { allowNotFound: true });

      const source = make(router);
      const listener = vi.fn();

      source.subscribe(listener);
      await router.start("/nowhere");

      expect(source.getSnapshot().route).toBe(router.getState());
      expect(router.getState()?.name).toBe(UNKNOWN_ROUTE);
      expect(listener).toHaveBeenCalledTimes(1);
    },
  );

  // The router announces the outer navigation to every listener before the
  // state its `replace()` committed meanwhile.
  it.each(SOURCES)(
    "%s shows each announced state in turn when a listener ahead of it replaces the routes",
    async (_name, make) => {
      router = createRouter(ROUTES, { allowNotFound: true });
      await router.start("/");

      const stop = router.subscribe(() => {
        stop();
        getRoutesApi(router).replace(RENAMED_ROUTE);
      });
      const source = make(router);
      const seen: unknown[] = [];

      source.subscribe(() => {
        seen.push(namesOf(source.getSnapshot()));
      });
      await openUser(router);

      expect(seen).toStrictEqual([
        ["users.view", "home"],
        ["users.profile", "users.view"],
      ]);
    },
  );

  it.each(SOURCES)(
    "%s keeps the announced pair for a listener that leaves inside its notification",
    async (_name, make) => {
      router = createRouter(ROUTES, { allowNotFound: true });
      await router.start("/");

      const source = make(router);
      const seen: unknown[] = [];
      const leave = source.subscribe(() => {
        leave();
        seen.push(namesOf(source.getSnapshot()));
      });

      await openUser(router);
      await router.navigate("home");

      expect(seen).toStrictEqual([["users.view", "home"]]);
    },
  );

  // A listener ahead of the source shows the next page: the page that goes
  // leaves the source, the page that comes connects it again, and the source
  // catches up with a state whose announcement is still on its way to it.
  describe.each<{ next: string; commit: () => unknown }>([
    { next: "a page", commit: () => openUser(router) },
    {
      next: "a not-found page",
      commit: () => router.navigateToNotFound("/nowhere"),
    },
  ])("$next shown ahead of its announcement", ({ commit }) => {
    it.each(SOURCES)(
      "%s takes the previousRoute the announcement brings",
      async (_name, make) => {
        router = createRouter(ROUTES, { allowNotFound: true });

        const home = await router.start("/");
        const source = make(router);
        const seen: unknown[] = [];
        const join = () =>
          source.subscribe(() => {
            seen.push(source.getSnapshot());
          });

        router.subscribe(() => {
          leave();
          leave = join();
        });

        let leave = join();

        await commit();

        const route = router.getState();

        expect(seen).toStrictEqual([
          { route, previousRoute: undefined },
          { route, previousRoute: home },
        ]);
        expect(source.getSnapshot()).toBe(seen[1]);
      },
    );
  });

  describe("the not-found page shown", () => {
    const missing = "/users/999";

    const openNotFound = async (
      make: (typeof SOURCES)[number][1],
      at: string,
    ) => {
      router = createRouter(ROUTES, { allowNotFound: true });
      publishUrlHash(router);
      await router.start("/");

      const source = make(router);
      const listener = vi.fn();

      source.subscribe(listener);
      router.navigateToNotFound(at);
      listener.mockClear();

      return { source, listener, shown: source.getSnapshot() };
    };

    // A component that stays mounted under the page may call the door on each
    // render: a new state for each call would render it without end.
    describe.each<{ door: string; commit: () => unknown }>([
      {
        door: "navigateToNotFound()",
        commit: () => router.navigateToNotFound(),
      },
      {
        door: "replace() with routes that leave its address out",
        commit: () => {
          getRoutesApi(router).replace([{ name: "home", path: "/" }]);
        },
      },
    ])("stays as it is when $door commits it again", ({ commit }) => {
      it.each(SOURCES)("%s", async (_name, make) => {
        const { source, listener, shown } = await openNotFound(make, missing);

        commit();

        expect(router.getState()).not.toBe(shown.route);
        expect(router.getState()).toMatchObject({
          name: UNKNOWN_ROUTE,
          path: missing,
        });

        expect(source.getSnapshot()).toBe(shown);
        expect(listener).not.toHaveBeenCalled();
      });
    });

    describe.each<{ next: string; at: string; commit: () => unknown }>([
      {
        next: "the not-found page of another path",
        at: missing,
        commit: () => router.navigateToNotFound("/users/1000"),
      },
      {
        next: "a route's page at the same path",
        at: missing,
        commit: () =>
          router.navigate("users.view", { id: "999" }, undefined, {
            force: true,
          }),
      },
      {
        next: "another #hash of its URL",
        at: "/nowhere",
        commit: () =>
          getPluginApi(router)
            .readPath("/nowhere")
            .navigate(withHash("b", { force: true })),
      },
      {
        next: "its own reload",
        at: "/nowhere",
        commit: () =>
          getPluginApi(router).readPath("/nowhere").navigate({ reload: true }),
      },
    ])("gives way to $next", ({ at, commit }) => {
      it.each(SOURCES)("%s", async (_name, make) => {
        const { source, listener, shown } = await openNotFound(make, at);

        await commit();

        expect(source.getSnapshot().route).toBe(router.getState());
        expect(source.getSnapshot().route).not.toBe(shown.route);
        expect(listener).toHaveBeenCalledTimes(1);
      });
    });
  });

  it("createRouteNodeSource of the page's node leaves it for the not-found page", async () => {
    router = createRouter(ROUTES, { allowNotFound: true });
    await router.start("/users/999");

    const source = createRouteNodeSource(router, "users");

    source.subscribe(() => {});

    expect(source.getSnapshot().route).toBe(router.getState());

    router.navigateToNotFound();

    expect(source.getSnapshot().route).toBeUndefined();
    expect(source.getSnapshot().previousRoute?.name).toBe("users.view");
  });
});
