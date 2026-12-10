import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import {
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";

import { hashPluginFactory } from "@real-router/hash-plugin";

import { createSafeBrowser } from "../../src/browser-env";
import { buildHashLocation, createHashPrefixRegex } from "../../src/hash-utils";
import {
  createCountingBrowser,
  createStressRouter,
  makePopstateState,
  waitForTransitions,
  noop,
  routeConfig,
} from "./helpers";

describe("Hash Plugin Lifecycle Churn", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  beforeEach(() => {
    globalThis.history.replaceState({}, "", "/");
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("100 start/stop cycles: one popstate and one hashchange listener while started, none after each stop", async () => {
    const { router, unsubscribe, liveListeners } = createStressRouter();

    for (let i = 0; i < 100; i++) {
      await router.start();

      // Control arm: the count sees the plugin's listeners while it runs.
      expect(liveListeners()).toStrictEqual({ popstate: 1, hashchange: 1 });

      router.stop();

      expect(liveListeners()).toStrictEqual({ popstate: 0, hashchange: 0 });
    }

    unsubscribe();
  });

  it("50 cycles: start -> navigate x5 -> stop: each start reads the URL, state and URL agree before each stop", async () => {
    const { router, unsubscribe } = createStressRouter();

    for (let i = 0; i < 50; i++) {
      // Neither the default route nor where the previous cycle ended.
      globalThis.history.replaceState({}, "", "/#/users/list");
      await router.start();

      expect(router.getState()?.name).toBe("users.list");

      await router.navigate("home");
      await router.navigate("users.list");
      await router.navigate("home");
      await router.navigate("users.list");
      await router.navigate("home");

      expect(router.getState()?.name).toBe("home");
      expect(globalThis.location.hash).toBe("#/home");

      router.stop();
    }

    expect(router.isActive()).toBe(false);

    unsubscribe();
  });

  it("HMR simulation: shared factory reused 20x: one listener of each kind while a router runs, none after each stop", async () => {
    const { browser, liveListeners } = createCountingBrowser();
    const factory = hashPluginFactory({}, browser);

    for (let i = 0; i < 20; i++) {
      globalThis.history.replaceState({}, "", "/");

      const r = createRouter(routeConfig, { defaultRoute: "home" });

      r.usePlugin(factory);
      await r.start();
      await r.navigate("users.list");

      // Control arm: the count sees the plugin's listeners while it runs.
      expect(liveListeners()).toStrictEqual({ popstate: 1, hashchange: 1 });

      r.stop();

      expect(liveListeners()).toStrictEqual({ popstate: 0, hashchange: 0 });
    }
  });

  it("50 full create+plugin+start+navigate+dispose cycles: each cycle writes its URL, disposing the plugin releases its listeners", async () => {
    for (let i = 0; i < 50; i++) {
      globalThis.history.replaceState({}, "", "/");

      const { router, unsubscribe, liveListeners } = createStressRouter();

      await router.start();
      await router.navigate("users.list");

      expect(liveListeners()).toStrictEqual({ popstate: 1, hashchange: 1 });
      expect(globalThis.location.hash).toBe("#/users/list");

      // Disposed while the router runs, so the teardown alone releases them.
      unsubscribe();

      expect(liveListeners()).toStrictEqual({ popstate: 0, hashchange: 0 });

      router.stop();
    }
  });

  it("start -> popstate storm x10 in flight -> stop -> start -> clean popstate: the queued event does not carry over", async () => {
    const { router, dispatchPopstate, unsubscribe } = createStressRouter();

    await router.start();

    // Holds the storm's first transition open, so stop() finds the other
    // nine queued behind it.
    getLifecycleApi(router).addActivateGuard(
      "users.list",
      () => () =>
        new Promise<boolean>((resolve) => {
          setTimeout(() => {
            resolve(true);
          }, 20);
        }),
    );

    for (let i = 0; i < 10; i++) {
      dispatchPopstate(makePopstateState("users.list", {}, "/users/list"));
    }

    router.stop();
    await router.start();

    const commits: string[] = [];

    router.subscribe(({ route }) => {
      commits.push(route.name);
    });

    // The stopped transition settles here; a kept queue would replay now.
    await waitForTransitions();

    dispatchPopstate(makePopstateState("home", {}, "/home"));
    await waitForTransitions();

    expect(commits).toStrictEqual(["home"]);

    router.stop();
    unsubscribe();
  });
});

/**
 * Factory pool: concurrently-live routers (last-wins popstate) — #758.
 *
 * `SharedFactoryState` is allocated once per `hashPluginFactory(...)` call and
 * shared across every router that consumes that factory. Each `onStart` removes
 * the previous instance's popstate listener before installing its own, so when
 * two routers from the same factory are live at the same time only the
 * LAST-started one tracks `popstate`; the earlier one silently desyncs.
 *
 * This is documented design (the pool pattern assumes sequential router
 * lifetimes). The leak tests above assert net-zero listeners but never check
 * which router a popstate reaches — this locks the last-wins contract.
 */
describe("Hash factory pool: only the last concurrently-live router tracks popstate", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  beforeEach(() => {
    globalThis.history.replaceState({}, "", "/");
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("routes a popstate to the last-started router; the earlier one does not react", async () => {
    const prefixRegex = createHashPrefixRegex("");
    const safeBrowser = createSafeBrowser(
      () =>
        buildHashLocation(
          globalThis.location.hash,
          globalThis.location.search,
          prefixRegex,
        ),
      "hash-plugin-pool",
    );
    const browser = {
      ...safeBrowser,
      pushState: (state: unknown, url: string) => {
        safeBrowser.pushState(state, url);
      },
      replaceState: (state: unknown, url: string) => {
        safeBrowser.replaceState(state, url);
      },
    };

    const factory = hashPluginFactory({}, browser);

    const r1 = createRouter(routeConfig, {
      defaultRoute: "home",
      allowNotFound: true,
    });
    const r2 = createRouter(routeConfig, {
      defaultRoute: "home",
      allowNotFound: true,
    });
    const unsub1 = r1.usePlugin(factory);
    const unsub2 = r2.usePlugin(factory);

    await r1.start();
    // r2.start() removes r1's popstate listener and installs its own (last-wins).
    await r2.start();

    const r1Before = r1.getState()?.name;

    globalThis.history.replaceState({}, "", "/#/users/view/5");
    globalThis.dispatchEvent(
      new PopStateEvent("popstate", {
        state: makePopstateState("users.view", { id: "5" }, "/users/view/5"),
      }),
    );

    await waitForTransitions();

    // Only the last-started router reacts; the earlier one silently desyncs.
    expect(r2.getState()?.name).toBe("users.view");
    expect(r2.getState()?.params).toMatchObject({ id: "5" });
    expect(r1.getState()?.name).toBe(r1Before);

    unsub1();
    r1.stop();
    unsub2();
    r2.stop();
  });
});
