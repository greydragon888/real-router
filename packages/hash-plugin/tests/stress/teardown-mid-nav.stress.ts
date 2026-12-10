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

import {
  createCountingBrowser,
  createStressRouter,
  makePopstateState,
  noop,
  routeConfig,
  waitForTransitions,
} from "./helpers";

import type { Router, Unsubscribe } from "@real-router/core";

const NO_LISTENERS = { popstate: 0, hashchange: 0 };
const ONE_EACH = { popstate: 1, hashchange: 1 };

describe("Teardown Mid-Navigation (Hash)", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  beforeEach(() => {
    globalThis.history.replaceState({}, "", "/");
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("teardown races popstate storm: the traversal in flight lands, the events queued behind it do not replay, no listener stays", async () => {
    const { router, dispatchPopstate, unsubscribe, liveListeners } =
      createStressRouter();

    await router.start();

    // Holds the first traversal open, so the teardown finds the rest of the
    // storm queued behind it.
    getLifecycleApi(router).addActivateGuard(
      "users.view",
      () => () =>
        new Promise<boolean>((resolve) => {
          setTimeout(() => {
            resolve(true);
          }, 20);
        }),
    );

    dispatchPopstate(
      makePopstateState("users.view", { id: "1" }, "/users/view/1"),
    );

    for (let i = 0; i < 19; i++) {
      dispatchPopstate(makePopstateState("users.list", {}, "/users/list"));
    }

    // Control arm: the count sees the plugin's listeners while it runs.
    expect(liveListeners()).toStrictEqual(ONE_EACH);

    unsubscribe();

    expect(liveListeners()).toStrictEqual(NO_LISTENERS);

    await waitForTransitions();

    // The router outlives the plugin, so the traversal in flight commits; the
    // queued `users.list` would replay after it.
    expect(router.getState()).toMatchObject({
      name: "users.view",
      params: { id: "1" },
    });

    router.stop();
  });

  it("1000 navigate cycles: exactly one popstate and one hashchange listener active", async () => {
    const { router, unsubscribe, liveListeners } = createStressRouter();

    await router.start();

    for (let i = 0; i < 1000; i++) {
      await router.navigate(i % 2 === 0 ? "home" : "users.list");
    }

    expect(liveListeners()).toStrictEqual(ONE_EACH);

    router.stop();
    unsubscribe();
  });

  it("HMR-style factory reuse across 100 routers: only the last router's listeners remain", async () => {
    const { browser, liveListeners } = createCountingBrowser();
    const factory = hashPluginFactory({}, browser);
    const routers: { router: Router; unsubscribe: Unsubscribe }[] = [];

    for (let i = 0; i < 100; i++) {
      const router = createRouter(routeConfig, { defaultRoute: "home" });

      routers.push({ router, unsubscribe: router.usePlugin(factory) });
      await router.start();

      // Each start displaces the listeners of the router started before it.
      expect(liveListeners()).toStrictEqual(ONE_EACH);
    }

    // Disposing a displaced router leaves the last router's listeners alone.
    for (const { router, unsubscribe } of routers.slice(0, -1)) {
      unsubscribe();
      router.stop();

      expect(liveListeners()).toStrictEqual(ONE_EACH);
    }

    for (const { router, unsubscribe } of routers.slice(-1)) {
      unsubscribe();
      router.stop();
    }

    expect(liveListeners()).toStrictEqual(NO_LISTENERS);
  });

  it("replaceHistoryState called during an active transition: URL updates do not corrupt state (M3)", async () => {
    const { router, browser, unsubscribe } = createStressRouter();

    await router.start();

    const replaceSpy = vi.spyOn(browser, "replaceState");

    // Slow guard keeps transition in-flight during replaceHistoryState.
    getLifecycleApi(router).addActivateGuard(
      "users.view",
      () => () =>
        new Promise<boolean>((resolve) => {
          setTimeout(() => {
            resolve(true);
          }, 30);
        }),
    );

    const pending = router.navigate("users.view", { id: "1" });

    // Mid-flight: rewrite history state for a different route.
    router.replaceHistoryState("home");

    await pending;
    await waitForTransitions(50);

    // The mid-flight call writes the record it names; the transition's own
    // write is a push that lands after it.
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(replaceSpy.mock.calls[0]?.[0]).toMatchObject({
      name: "home",
      params: {},
      path: "/home",
    });
    expect(replaceSpy.mock.calls[0]?.[1]).toBe("#/home");
    expect(router.getState()?.name).toBe("users.view");
    expect(globalThis.location.hash).toBe("#/users/view/1");
    expect(globalThis.history.state).toMatchObject({
      name: "users.view",
      params: { id: "1" },
      path: "/users/view/1",
    });

    replaceSpy.mockRestore();
    router.stop();
    unsubscribe();
  });
});
