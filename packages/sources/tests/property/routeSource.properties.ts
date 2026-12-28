import { fc, test } from "@fast-check/vitest";
import { createRouter, errorCodes, UNKNOWN_ROUTE } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";
import { describe, expect, it, vi } from "vitest";

import {
  createLiveRouteNodeSource,
  createRouteNodeSource,
  createRouteSource,
} from "../../src";
import {
  avoidsSameStateNavigations,
  createStartedRouter,
  arbNavigation,
  arbNavigationSeq,
  arbNodeName,
  arbListenerCount,
  arbDestroyCount,
  executeNavigations,
  NUM_RUNS,
  ROUTES,
} from "./helpers";

import type { RouteNodeSnapshot } from "../../src";
import type { NavigationAction } from "./helpers";
import type { NavigationOptions, Router, State } from "@real-router/core";

// ===

describe("snapshot tracking", () => {
  test.prop([arbNavigation], { numRuns: NUM_RUNS.async })(
    "initial snapshot reflects router.getState() at source creation time",
    async (nav) => {
      fc.pre(nav.name !== "home");

      const router = await createStartedRouter();

      await router.navigate(nav.name, nav.params, nav.search);

      const source = createRouteSource(router);

      expect(source.getSnapshot()).toStrictEqual({
        route: router.getState(),
        previousRoute: undefined,
      });

      router.stop();
    },
  );

  test.prop([arbNavigation], { numRuns: NUM_RUNS.async })(
    "getSnapshot().route.name equals navigated route name",
    async (nav) => {
      fc.pre(nav.name !== "home");

      const router = await createStartedRouter();
      const source = createRouteSource(router);
      const unsub = source.subscribe(vi.fn());

      await router.navigate(nav.name, nav.params, nav.search);

      expect(source.getSnapshot().route?.name).toBe(nav.name);

      unsub();
      router.stop();
    },
  );

  test.prop([arbNavigation, arbNavigation], { numRuns: NUM_RUNS.async })(
    "previousRoute after A→B equals A route name",
    async (navA, navB) => {
      fc.pre(navA.name !== "home" && navA.name !== navB.name);

      const router = await createStartedRouter();
      const source = createRouteSource(router);
      const unsub = source.subscribe(vi.fn());

      await router.navigate(navA.name, navA.params, navA.search);
      await router.navigate(navB.name, navB.params, navB.search);

      expect(source.getSnapshot().previousRoute?.name).toBe(navA.name);

      unsub();
      router.stop();
    },
  );

  test.prop([arbNavigation, arbNavigation, arbNavigation], {
    numRuns: NUM_RUNS.async,
  })(
    "after A→B→C snapshot has route C and previousRoute B",
    async (navA, navB, navC) => {
      fc.pre(
        navA.name !== "home" &&
          navA.name !== navB.name &&
          navB.name !== navC.name,
      );

      const router = await createStartedRouter();
      const source = createRouteSource(router);
      const unsub = source.subscribe(vi.fn());

      await router.navigate(navA.name, navA.params, navA.search);
      await router.navigate(navB.name, navB.params, navB.search);
      await router.navigate(navC.name, navC.params, navC.search);

      const snapshot = source.getSnapshot();

      expect(snapshot.route?.name).toBe(navC.name);
      expect(snapshot.previousRoute?.name).toBe(navB.name);

      unsub();
      router.stop();
    },
  );

  test.prop([arbNavigation, fc.integer({ min: 2, max: 10 })], {
    numRuns: NUM_RUNS.async,
  })(
    "getSnapshot() returns same object reference without intervening navigation",
    async (nav, n) => {
      fc.pre(nav.name !== "home");

      const router = await createStartedRouter();
      const source = createRouteSource(router);
      const unsub = source.subscribe(vi.fn());

      await router.navigate(nav.name, nav.params, nav.search);

      const first = source.getSnapshot();

      for (let i = 1; i < n; i++) {
        expect(source.getSnapshot()).toBe(first);
      }

      unsub();
      router.stop();
    },
  );

  test.prop([arbNavigation], { numRuns: NUM_RUNS.async })(
    "destructured subscribe, getSnapshot, destroy work without this context",
    async (nav) => {
      fc.pre(nav.name !== "home");

      const router = await createStartedRouter();
      const { subscribe, getSnapshot, destroy } = createRouteSource(router);

      const listener = vi.fn();
      const unsub = subscribe(listener);

      await router.navigate(nav.name, nav.params, nav.search);

      expect(getSnapshot().route?.name).toBe(nav.name);

      unsub();
      destroy();
      router.stop();
    },
  );
});

// ===

// Doors that bring a router to a new state, most of them at the path already
// shown.
const DOORS: Readonly<
  Record<string, (router: Router, nav: NavigationAction) => unknown>
> = {
  navigate: (router, nav) => router.navigate(nav.name, nav.params, nav.search),
  navigateToDefault: (router) => router.navigateToDefault({ force: true }),
  force: (router) => repeatPage(router, { force: true }),
  reload: (router) => repeatPage(router, { reload: true }),
  "navigateToNotFound()": (router) => router.navigateToNotFound(),
  "navigateToNotFound(path)": (router, nav) =>
    router.navigateToNotFound(`/gone/${nav.name}`),
  "reload of an address of no route": (router, nav) =>
    getPluginApi(router)
      .readPath(`/gone/${nav.name}`)
      .navigate({ reload: true }),
  "navigateToState with force": (router, nav) =>
    getPluginApi(router).navigateToState(
      getPluginApi(router).buildNavigationState(
        nav.name,
        nav.params,
        nav.search,
      )!,
      { force: true },
    ),
  "readPath() and navigate()": (router, nav) =>
    getPluginApi(router)
      .readPath(router.buildPath(nav.name, nav.params, nav.search))
      .navigate({ force: true }),
  "replace()": (router) => {
    getRoutesApi(router).replace(ROUTES);
  },
  "stop() and start()": (router) => {
    const { path } = router.getState()!;

    router.stop();

    return router.start(path);
  },
};

function repeatPage(router: Router, options: NavigationOptions): unknown {
  const { name, params, search } = router.getState()!;

  return router.navigate(name, params, search, options);
}

// A page the router already shows, and a repeat of the not-found page, which is
// no route.
const REFUSALS = new Set<unknown>([
  errorCodes.SAME_STATES,
  errorCodes.ROUTE_NOT_FOUND,
]);

// The one commit a connected source keeps back.
const isNotFoundAgain = (shown: State | undefined, next: State): boolean =>
  next.name === UNKNOWN_ROUTE &&
  next.transition.reload !== true &&
  shown?.name === next.name &&
  shown.path === next.path;

const createDoorsRouter = (): Router =>
  createRouter(ROUTES, {
    allowNotFound: true,
    defaultRoute: "admin.settings",
  });

const arbSteps = fc.array(
  fc.tuple(fc.constantFrom(...Object.keys(DOORS)), arbNavigation),
  { minLength: 1, maxLength: 12 },
);

const takeStep = async (
  router: Router,
  [door, nav]: [string, NavigationAction],
): Promise<void> => {
  try {
    await DOORS[door](router, nav);
  } catch (error) {
    if (!REFUSALS.has((error as { code?: unknown }).code)) {
      throw error;
    }
  }
};

describe("a connected source shows what the router announced (#2946)", () => {
  // The property reads a refusal as "nothing announced", so a door that never
  // opens would leave it green.
  it.each(Object.keys(DOORS))("%s announces a state", async (door) => {
    const router = createDoorsRouter();

    await router.start("/");

    const listener = vi.fn();

    router.subscribe(listener);
    await DOORS[door](router, { name: "users", params: {}, search: {} });

    expect(listener).toHaveBeenCalledTimes(1);

    router.dispose();
  });

  test.prop([fc.constantFrom("/", "/nowhere"), arbSteps], {
    numRuns: NUM_RUNS.standard,
  })(
    "from before start() the route source and the root node show each announced state, except the not-found page announced again",
    async (firstPath, steps) => {
      const router = createDoorsRouter();
      let shown: RouteNodeSnapshot = {
        route: undefined,
        previousRoute: undefined,
      };
      let notifications = 0;

      router.subscribe(({ route, previousRoute }) => {
        if (!isNotFoundAgain(shown.route, route)) {
          shown = { route, previousRoute };
          notifications += 1;
        }
      });

      const sources = [
        createRouteSource(router),
        createRouteNodeSource(router, ""),
      ].map((source) => {
        const listener = vi.fn();

        source.subscribe(listener);

        return { source, listener };
      });

      const compare = (): void => {
        const { name, params, search, path } = router.getState()!;

        for (const { source, listener } of sources) {
          const { route, previousRoute } = source.getSnapshot();

          expect(listener).toHaveBeenCalledTimes(notifications);
          expect(route).toBe(shown.route);
          expect(route).toMatchObject({ name, params, search, path });
          expect(previousRoute).toBe(shown.previousRoute);
        }
      };

      await router.start(firstPath);
      compare();

      for (const step of steps) {
        await takeStep(router, step);
        compare();
      }

      router.dispose();
    },
  );

  test.prop([arbNodeName, arbSteps], { numRuns: NUM_RUNS.standard })(
    "a listener ahead of a node source reads what it told last, and of its live twin what it then tells, a replace() that changes nothing aside",
    async (node, steps) => {
      const router = createDoorsRouter();

      await router.start("/");

      const source = createRouteNodeSource(router, node);
      const live = createLiveRouteNodeSource(router, node);
      const ahead = vi.fn(source.getSnapshot);
      const liveAhead = vi.fn(live.getSnapshot);
      const told = vi.fn(source.getSnapshot);

      router.subscribe(() => {
        ahead();
        liveAhead();
      });
      source.subscribe(told);

      for (const step of steps) {
        const shown = source.getSnapshot();
        const before = router.getState()!;

        ahead.mockClear();
        liveAhead.mockClear();
        told.mockClear();
        await takeStep(router, step);

        const next = told.mock.results.at(0)?.value ?? shown;
        const now = router.getState()!;
        const changesNothing =
          now.transition === before.transition &&
          now.path === before.path &&
          router.areStatesEqual(now, before, false);

        for (const { value } of ahead.mock.results) {
          expect(value).toBe(shown);
        }
        for (const { value } of liveAhead.mock.results) {
          expect(value).toBe(changesNothing ? shown : next);
        }

        expect(source.getSnapshot()).toBe(next);
        expect(live.getSnapshot()).toBe(next);
      }

      router.dispose();
    },
  );
});

describe("lazy-connection", () => {
  test.prop([arbNavigation], { numRuns: NUM_RUNS.standard })(
    "no router subscription before first source.subscribe()",
    async (nav) => {
      fc.pre(nav.name !== "home");

      const router = await createStartedRouter();

      await router.navigate(nav.name, nav.params, nav.search);

      const spy = vi.spyOn(router, "subscribe");

      createRouteSource(router);

      expect(spy).not.toHaveBeenCalled();

      router.stop();
    },
  );

  test.prop([arbListenerCount], { numRuns: NUM_RUNS.standard })(
    "router subscription removed after last listener unsubscribes",
    async (n) => {
      const router = await createStartedRouter();
      const source = createRouteSource(router);
      const listeners = Array.from({ length: n }, () => vi.fn());
      const unsubs = listeners.map((l) => source.subscribe(l));

      for (const unsub of unsubs) {
        unsub();
      }

      await router.navigate("admin.settings");

      for (const l of listeners) {
        expect(l).not.toHaveBeenCalled();
      }

      router.stop();
    },
  );

  test.prop([arbListenerCount], { numRuns: NUM_RUNS.standard })(
    "re-subscribing after full unsub creates a new router subscription",
    async (n) => {
      const router = await createStartedRouter();
      const spy = vi.spyOn(router, "subscribe");
      const source = createRouteSource(router);

      const unsubs = Array.from({ length: n }, () => source.subscribe(vi.fn()));

      for (const unsub of unsubs) {
        unsub();
      }

      const unsub2 = source.subscribe(vi.fn());

      expect(spy).toHaveBeenCalledTimes(2);

      unsub2();
      router.stop();
    },
  );

  test.prop([arbListenerCount], { numRuns: NUM_RUNS.standard })(
    "N simultaneous listeners produce exactly one router.subscribe call",
    async (n) => {
      const router = await createStartedRouter();
      const spy = vi.spyOn(router, "subscribe");
      const source = createRouteSource(router);

      const unsubs = Array.from({ length: n }, () => source.subscribe(vi.fn()));

      expect(spy).toHaveBeenCalledTimes(1);

      for (const unsub of unsubs) {
        unsub();
      }

      router.stop();
    },
  );

  test.prop([fc.integer({ min: 2, max: 5 })], { numRuns: NUM_RUNS.standard })(
    "removing one of N listeners does not disconnect router subscription",
    async (n) => {
      const router = await createStartedRouter();
      const source = createRouteSource(router);
      const listeners = Array.from({ length: n }, () => vi.fn());
      const unsubs = listeners.map((l) => source.subscribe(l));

      unsubs[0]();

      await router.navigate("admin.settings");

      for (const l of listeners.slice(1)) {
        expect(l).toHaveBeenCalledTimes(1);
      }

      for (const unsub of unsubs.slice(1)) {
        unsub();
      }

      router.stop();
    },
  );

  test.prop([fc.integer({ min: 1, max: 5 })], { numRuns: NUM_RUNS.standard })(
    "K subscribe/unsubscribe cycles produce zero leaked subscriptions",
    async (k) => {
      const router = await createStartedRouter();
      const spy = vi.spyOn(router, "subscribe");
      const source = createRouteSource(router);

      for (let i = 0; i < k; i++) {
        const unsub = source.subscribe(vi.fn());

        unsub();
      }

      expect(spy).toHaveBeenCalledTimes(k);

      router.stop();
    },
  );

  test.prop([fc.integer({ min: 2, max: 5 })], { numRuns: NUM_RUNS.standard })(
    "double-unsubscribe is safe and does not affect remaining listeners",
    async (n) => {
      const router = await createStartedRouter();
      const source = createRouteSource(router);
      const listeners = Array.from({ length: n }, () => vi.fn());
      const unsubs = listeners.map((l) => source.subscribe(l));

      unsubs[0]();
      unsubs[0]();

      await router.navigate("admin.settings");

      for (const l of listeners.slice(1)) {
        expect(l).toHaveBeenCalledTimes(1);
      }

      for (const unsub of unsubs.slice(1)) {
        unsub();
      }

      router.stop();
    },
  );
});

// ===

describe("subscribe order (listener added before onFirstSubscribe)", () => {
  test.prop([arbListenerCount], { numRuns: NUM_RUNS.standard })(
    "first listener is registered BEFORE onFirstSubscribe runs (no missed notifications)",
    async (extraListeners) => {
      // Drive the BaseSource invariant: a listener added before onFirstSubscribe
      // must observe any updateSnapshot that onFirstSubscribe triggers. This
      // test exercises the INITIAL-snapshot path — the source is created after
      // the nav, so the first subscribe seeds the connection without changing
      // the snapshot. The catch-up path (where the first subscribe DOES
      // updateSnapshot and the just-added listener must catch it) is covered
      // by the "reconnect reconcile (#765)" describe.
      const router = await createStartedRouter();

      // Prime the router to a non-initial state so reconnect has something
      // distinct to reconcile against.
      await router.navigate("users.list");

      const source = createRouteSource(router);
      const unsubs: (() => void)[] = [];

      for (let i = 0; i < extraListeners; i++) {
        unsubs.push(source.subscribe(() => {}));
      }

      // After all listeners subscribe, every getSnapshot() must reflect the
      // current router state — the first subscribe seeds the router connection
      // and any subsequent listener sees the same snapshot.
      expect(source.getSnapshot().route?.name).toBe("users.list");

      for (const u of unsubs) {
        u();
      }

      router.stop();
    },
  );

  test.prop([arbNavigation], { numRuns: NUM_RUNS.async })(
    "subscribe → navigate → unsubscribe → subscribe: post-reconnect listener receives next nav",
    async (nav) => {
      fc.pre(nav.name !== "home" && nav.name !== "admin.dashboard");

      const router = await createStartedRouter();
      const source = createRouteSource(router);

      const unsub1 = source.subscribe(vi.fn());

      await router.navigate(nav.name, nav.params, nav.search);

      unsub1();

      const listener2 = vi.fn();
      const unsub2 = source.subscribe(listener2);

      await router.navigate("admin.dashboard");

      // The re-subscribed listener must see the post-reconnect navigation.
      expect(listener2).toHaveBeenCalledTimes(1);

      unsub2();
      router.stop();
    },
  );
});

// ===

describe("reconnect reconcile (#765)", () => {
  test.prop([arbNavigation], { numRuns: NUM_RUNS.async })(
    "navigation while disconnected (zero subscribers) is reconciled on re-subscribe",
    async (nav) => {
      fc.pre(nav.name !== "home" && nav.name !== "admin.dashboard");

      const router = await createStartedRouter();
      const source = createRouteSource(router);

      // Connect, observe a navigation, then fully unsubscribe → disconnect.
      const unsub1 = source.subscribe(vi.fn());

      await router.navigate("admin.dashboard");

      expect(source.getSnapshot().route?.name).toBe("admin.dashboard");

      unsub1();

      // Navigation while the source has ZERO subscribers — the disconnected
      // source never sees it (BUG #765: stale snapshot survives reconnect).
      await router.navigate(nav.name, nav.params, nav.search);

      // Re-subscribe (Activity show / RouteView remount). onFirstSubscribe must
      // reconcile the snapshot with the current router state, not replay the
      // pre-disconnect snapshot.
      const listener2 = vi.fn();
      const unsub2 = source.subscribe(listener2);

      expect(source.getSnapshot().route?.name).toBe(nav.name);
      expect(source.getSnapshot().route?.name).toBe(router.getState()?.name);
      // `previousRoute` resets to undefined on a catch-up reconcile — it is a
      // snap to current state, not an observed navigation.
      expect(source.getSnapshot().previousRoute).toBeUndefined();
      // BaseSource registers the listener BEFORE onFirstSubscribe, so the
      // reconcile's updateSnapshot reaches the just-added listener.
      expect(listener2).toHaveBeenCalled();

      unsub2();
      router.stop();
    },
  );
});

describe("destroy", () => {
  test.prop([arbNavigation, arbNavigation], { numRuns: NUM_RUNS.async })(
    "destroy() removes router subscription",
    async (navA, navB) => {
      fc.pre(navA.name !== "home" && navA.name !== navB.name);

      const router = await createStartedRouter();
      const source = createRouteSource(router);
      const listener = vi.fn();

      source.subscribe(listener);

      await router.navigate(navA.name, navA.params, navA.search);
      source.destroy();
      await router.navigate(navB.name, navB.params, navB.search);

      expect(listener).toHaveBeenCalledTimes(1);

      router.stop();
    },
  );

  test.prop([arbNavigation, fc.integer({ min: 2, max: 10 })], {
    numRuns: NUM_RUNS.async,
  })(
    "1 pre-destroy nav → destroy → N post-destroy navs: listener still called exactly once",
    async (preDestroyNav, postDestroyCount) => {
      fc.pre(preDestroyNav.name !== "home" && preDestroyNav.name !== "users");

      const router = await createStartedRouter();
      const source = createRouteSource(router);
      const listener = vi.fn();

      source.subscribe(listener);

      // Single pre-destroy navigation — exactly one listener call.
      await router.navigate(
        preDestroyNav.name,
        preDestroyNav.params,
        preDestroyNav.search,
      );

      expect(listener).toHaveBeenCalledTimes(1);

      source.destroy();

      // N post-destroy navigations — listener count must stay at 1.
      const targets = ["users.list", "admin.dashboard", "search"];

      for (let i = 0; i < postDestroyCount; i++) {
        await router
          .navigate(targets[i % targets.length], {}, { q: "x", page: "1" })
          .catch(() => {});
      }

      expect(listener).toHaveBeenCalledTimes(1);

      router.stop();
    },
  );

  test.prop([arbNavigation, arbDestroyCount], { numRuns: NUM_RUNS.async })(
    "destroy() is idempotent — N calls are safe and remove the subscription",
    async (nav, n) => {
      fc.pre(nav.name !== "home" && nav.name !== "admin.settings");

      const router = await createStartedRouter();
      const source = createRouteSource(router);
      const listener = vi.fn();

      source.subscribe(listener);

      await router.navigate(nav.name, nav.params, nav.search);

      for (let i = 0; i < n; i++) {
        source.destroy();
      }

      await router.navigate("admin.settings");

      expect(listener).toHaveBeenCalledTimes(1);

      router.stop();
    },
  );

  test.prop([arbNavigationSeq], { numRuns: NUM_RUNS.async })(
    "getSnapshot() after destroy returns last snapshot before destroy",
    async (navigations) => {
      fc.pre(avoidsSameStateNavigations(navigations));

      const router = await createStartedRouter();
      const source = createRouteSource(router);
      const unsub = source.subscribe(vi.fn());

      await executeNavigations(router, navigations);

      const lastSnapshot = source.getSnapshot();

      unsub();
      source.destroy();

      expect(source.getSnapshot()).toBe(lastSnapshot);

      router.stop();
    },
  );

  test.prop([arbNavigationSeq, arbNavigation], { numRuns: NUM_RUNS.async })(
    "subscribe() after destroy returns no-op unsubscribe, listener not called",
    async (navigations, postDestroyNav) => {
      fc.pre(
        avoidsSameStateNavigations(navigations) &&
          postDestroyNav.name !== "home",
      );

      const router = await createStartedRouter();
      const source = createRouteSource(router);

      source.subscribe(vi.fn());

      await executeNavigations(router, navigations);

      source.destroy();

      const listener = vi.fn();
      const unsub = source.subscribe(listener);

      await router
        .navigate(
          postDestroyNav.name,
          postDestroyNav.params,
          postDestroyNav.search,
        )
        .catch(() => {});

      expect(listener).not.toHaveBeenCalled();

      unsub();
      router.stop();
    },
  );
});
