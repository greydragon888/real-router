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

import { browserPluginFactory } from "@real-router/browser-plugin";

import {
  createCountingBrowser,
  createStressRouter,
  expectedStressError,
  makePopstateState,
  waitForTransitions,
  noop,
  routeConfig,
} from "./helpers";

describe("B5: Browser plugin lifecycle churn", () => {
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

  it("B5.1: 100 start/stop cycles — one popstate listener while started, 0 after each stop", async () => {
    const { router, unsubscribe, livePopstateListeners } = createStressRouter();

    for (let i = 0; i < 100; i++) {
      await router.start();

      // Control arm: the count sees the plugin's listener while it is live.
      expect(livePopstateListeners()).toBe(1);

      router.stop();

      expect(livePopstateListeners()).toBe(0);
    }

    unsubscribe();
  });

  it("B5.2: 50 cycles: start → navigate×5 → stop — each start reads the URL, state and URL agree before each stop", async () => {
    const { router, unsubscribe } = createStressRouter();

    for (let i = 0; i < 50; i++) {
      // Neither the default route nor where the previous cycle ended.
      globalThis.history.replaceState({}, "", "/users/list");
      await router.start();

      expect(router.getState()?.name).toBe("users.list");

      await router.navigate("home").catch(expectedStressError);
      await router.navigate("users.list").catch(expectedStressError);
      await router.navigate("home").catch(expectedStressError);
      await router.navigate("users.list").catch(expectedStressError);
      await router.navigate("home").catch(expectedStressError);

      expect(router.getState()?.name).toBe("home");
      expect(globalThis.location.pathname).toBe("/home");

      router.stop();
    }

    expect(router.isActive()).toBe(false);

    unsubscribe();
  });

  it("B5.3: HMR simulation — shared factory reused 20× — one popstate listener while a router runs, 0 after each stop", async () => {
    const { browser, livePopstateListeners } = createCountingBrowser();
    const factory = browserPluginFactory({}, browser);

    for (let i = 0; i < 20; i++) {
      const r = createRouter(routeConfig, { defaultRoute: "home" });

      r.usePlugin(factory);
      await r.start();
      await r.navigate("users.list").catch(expectedStressError);

      // Control arm: the count sees the plugin's listener while it is live.
      expect(livePopstateListeners()).toBe(1);

      r.stop();

      expect(livePopstateListeners()).toBe(0);
    }
  });

  it("B5.4: popstate storm×10 in flight → stop → start → clean popstate — the queued event does not carry over", async () => {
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

  it("B5.5: 50 cycles — create + plugin + start + navigate + dispose — each cycle writes its URL and leaves no popstate listener", async () => {
    for (let i = 0; i < 50; i++) {
      globalThis.history.replaceState({}, "", "/");

      const { router, unsubscribe, livePopstateListeners } =
        createStressRouter();

      await router.start();
      await router.navigate("users.list").catch(expectedStressError);

      expect(livePopstateListeners()).toBe(1);
      expect(globalThis.location.pathname).toBe("/users/list");

      router.stop();
      unsubscribe();

      expect(livePopstateListeners()).toBe(0);
    }
  });
});
