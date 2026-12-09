import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  afterAll,
} from "vitest";

import {
  createStressRouter,
  expectedStressError,
  makePopstateState,
  waitForTransitions,
  noop,
} from "./helpers";

import type { StressRouterResult } from "./helpers";
import type { Router } from "@real-router/core";

describe("B3 — Popstate/Navigate Interleave Stress", () => {
  let router: Router;
  let dispatchPopstate: StressRouterResult["dispatchPopstate"];
  let unsubscribe: StressRouterResult["unsubscribe"];

  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  beforeEach(async () => {
    globalThis.history.replaceState({}, "", "/");

    const result = createStressRouter();

    ({ router, dispatchPopstate, unsubscribe } = result);
    await router.start();
  });

  afterEach(() => {
    router.stop();
    unsubscribe();
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("3.1 — popstate then navigate: 100 pairs, final state consistent and URL valid", async () => {
    for (let i = 0; i < 100; i++) {
      const state = makePopstateState(
        "users.view",
        { id: String(i) },
        `/users/view/${i}`,
      );

      dispatchPopstate(state);
      router.navigate("users.list").catch(expectedStressError);
    }

    await waitForTransitions();

    const finalState = router.getState();

    expect(finalState).toBeDefined();
    // URL ↔ state parity: the browser URL must reflect the settled router state,
    // not merely "be a valid path". A regression where the URL push/replace lags
    // behind (or races ahead of) the final transition would leave location and
    // state desynced — the original `/^\//` check could not detect that.
    expect(globalThis.location.pathname).toBe(finalState!.path);
  });

  it("3.2 — navigate then popstate: 100 pairs, the last popstate lands, no stuck transitions", async () => {
    for (let i = 0; i < 100; i++) {
      router.navigate("users.list").catch(expectedStressError);

      const state = makePopstateState("home", {}, "/home");

      dispatchPopstate(state);
    }

    await waitForTransitions();

    // The first popstate holds the handler while the loop runs; the queue
    // keeps the last one, which lands after the last navigate.
    expect(router.getState()?.name).toBe("home");
    expect(globalThis.location.pathname).toBe("/home");
    expect((globalThis.history.state as { name?: unknown }).name).toBe("home");
  });

  it("3.3 — alternating popstate/navigate × 50: the last popstate lands, URL and state agree, no stuck transitions", async () => {
    for (let i = 0; i < 50; i++) {
      const popState1 = makePopstateState(
        "users.view",
        { id: String(i) },
        `/users/view/${i}`,
      );

      dispatchPopstate(popState1);
      router.navigate("users.list").catch(expectedStressError);

      const popState2 = makePopstateState("home", {}, "/home");

      dispatchPopstate(popState2);
      router
        .navigate("users.view", { id: String(i) })
        .catch(expectedStressError);
    }

    await waitForTransitions();

    // The queue keeps the last `home` popstate, which lands after the last
    // navigate to `users.view`.
    expect(router.getState()?.name).toBe("home");
    expect(globalThis.location.pathname).toBe("/home");
  });

  it("3.4 — fire-and-forget navigate + popstate × 50: no unhandled rejections, the last popstate lands with URL and history.state in agreement", async () => {
    for (let i = 0; i < 50; i++) {
      const routeName = i % 2 === 0 ? "users.list" : "home";
      const targetName = i % 3 === 1 ? "users.view" : "home";
      const params: Record<string, string> =
        i % 3 === 1 ? { id: String(i) } : {};
      const path = i % 3 === 1 ? `/users/view/${i}` : "/home";
      const popState = makePopstateState(targetName, params, path);

      router.navigate(routeName).catch(expectedStressError);
      dispatchPopstate(popState);
    }

    await waitForTransitions();

    // The last popstate (`users.view` 49) differs from the last navigate
    // (`home`), and lands after it.
    expect(router.getState()).toMatchObject({
      name: "users.view",
      params: { id: "49" },
    });
    expect(globalThis.location.pathname).toBe("/users/view/49");
    expect(globalThis.history.state).toMatchObject({
      name: "users.view",
      params: { id: "49" },
      path: "/users/view/49",
    });
  });
});
