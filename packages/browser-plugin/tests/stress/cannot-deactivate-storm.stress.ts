import { getLifecycleApi, getRoutesApi } from "@real-router/core/api";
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
  makePopstateState,
  waitForTransitions,
  noop,
} from "./helpers";

import type { StressRouterResult } from "./helpers";
import type { Router } from "@real-router/core";

describe("B4 — Cannot Deactivate Storm", () => {
  let router: Router;
  let browser: StressRouterResult["browser"];
  let dispatchPopstate: StressRouterResult["dispatchPopstate"];
  let unsubscribe: StressRouterResult["unsubscribe"];

  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  beforeEach(async () => {
    globalThis.history.replaceState({}, "", "/");

    const result = createStressRouter({ forceDeactivate: false });

    ({ router, browser, dispatchPopstate, unsubscribe } = result);
    await router.start();
    await router.navigate("users.list");
  });

  afterEach(() => {
    router.stop();
    unsubscribe();
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("4.1 — 50 popstate blocked by canDeactivate=false: RouterError ignored, router state unchanged", async () => {
    getLifecycleApi(router).addDeactivateGuard("users.list", () => () => false);

    for (let i = 0; i < 50; i++) {
      dispatchPopstate(makePopstateState("home", {}, "/home"));
    }

    await waitForTransitions();

    expect(router.getState()?.name).toBe("users.list");
  });

  it("4.2 — alternating allow/block guard × 50 popstate: no stuck transitions", async () => {
    let counter = 0;

    // The route definition's guard: it survives the leave, where an external
    // one (`addDeactivateGuard`) is dropped after its first allowed departure.
    getRoutesApi(router).update("users.list", {
      canDeactivate: () => () => counter++ % 2 === 0,
    });

    router.subscribe(noop);

    // One event per task, so each reaches the guard on its own instead of
    // queueing behind the first.
    for (let i = 0; i < 50; i++) {
      const targetName = i % 2 === 0 ? "home" : "users.list";
      const path = i % 2 === 0 ? "/home" : "/users/list";
      const popState = makePopstateState(targetName, {}, path);

      dispatchPopstate(popState);
      await waitForTransitions(0);
    }

    // Every 4 events: home (allowed) → users.list → home (blocked) →
    // users.list (same state); the guard runs on each departure from
    // users.list — 2 per 4 events, plus the allowed one of events 48–49.
    expect(counter).toBe(25);
    expect(router.getState()?.name).toBe("users.list");
  });

  it("4.3 — a throwing leave listener (TypeError) × 50 popstate: the URL is rewritten once per processed event", async () => {
    const replaceStateSpy = vi.spyOn(browser, "replaceState");

    // ⚑ A REAL failure, not a stubbed door: a leave listener that throws makes
    // every navigation of the storm reject with what it threw.
    router.subscribeLeave(() => {
      throw new TypeError("Guard throws");
    });

    for (let i = 0; i < 50; i++) {
      dispatchPopstate(makePopstateState("home", {}, "/home"));
    }

    await waitForTransitions();

    // The first event and the last, which the queue keeps, each roll back.
    expect(replaceStateSpy).toHaveBeenCalledTimes(2);
  });

  it("4.4 — a rewrite that throws × 20: a line of the plugin's for each, no unhandled exceptions", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(noop);

    // ⚑ A REAL failure, not a stubbed door: a leave listener that throws makes
    // every navigation of the storm reject with what it threw.
    router.subscribeLeave(() => {
      throw new TypeError("Navigate throws");
    });
    // ⚑ `router.buildPath` is no longer on the recovery path (#2250): the
    // rollback prefixes the committed state's own `path` instead of rebuilding
    // it from the name, so the route table is out of the recovery entirely.
    // The history write is what is left that can throw — and under a storm it
    // must keep throwing without an unhandled rejection escaping.
    vi.spyOn(browser, "replaceState").mockImplementation(() => {
      throw new Error("ReplaceState throws");
    });

    for (let i = 0; i < 20; i++) {
      dispatchPopstate(makePopstateState("home", {}, "/home"));
    }

    await waitForTransitions();

    // The first event and the last, which the queue keeps: core's line for the
    // navigation, then the plugin's for the write.
    expect(
      consoleSpy.mock.calls.map(([line, error]) => [
        line,
        (error as Error).message,
      ]),
    ).toStrictEqual([
      ["[router] Unexpected navigation error", "Navigate throws"],
      ["[browser-plugin] Critical error in onPopState", "ReplaceState throws"],
      ["[router] Unexpected navigation error", "Navigate throws"],
      ["[browser-plugin] Critical error in onPopState", "ReplaceState throws"],
    ]);

    consoleSpy.mockRestore();
  });
});
