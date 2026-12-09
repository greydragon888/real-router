import { errorCodes } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";

import {
  createStressRouter,
  expectedStressError,
  makePopstateState,
  waitForTransitions,
  stormStates,
  noop,
} from "./helpers";

import type { Router, Unsubscribe } from "@real-router/core";

let router: Router;
let unsubscribe: Unsubscribe;

describe("B1 — Popstate Storm", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  beforeEach(() => {
    globalThis.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    router.stop();
    unsubscribe();
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("1.1 — 50 rapid-fire sync popstate events: final state = last event, intermediates skipped", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { dispatchPopstate } = result;

    await router.start();

    const transitions: string[] = [];

    router.subscribe(({ route }) => {
      transitions.push(route.name);
    });

    for (const s of stormStates(50)) {
      dispatchPopstate(s);
    }

    await waitForTransitions();

    // The first event commits; the rest queue behind it, and the queue keeps
    // only the last one, whose `id` no other event carries.
    expect(router.getState()).toMatchObject({
      name: "users.view",
      params: { id: "49" },
      path: "/users/view/49",
    });
    expect(transitions).toStrictEqual(["users.list", "users.view"]);
  });

  it("1.2 — 50 popstate events with 100ms async guards: only first and last transition", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { dispatchPopstate } = result;

    await router.start();

    const slowGuard = () => () =>
      new Promise<boolean>((resolve) => {
        setTimeout(() => {
          resolve(true);
        }, 100);
      });

    getLifecycleApi(router).addActivateGuard("users.view", slowGuard);
    getLifecycleApi(router).addActivateGuard("users.list", slowGuard);

    const transitions: string[] = [];

    router.subscribe(({ route }) => {
      transitions.push(route.name);
    });

    for (const s of stormStates(50)) {
      dispatchPopstate(s);
    }

    await waitForTransitions(500);

    expect(transitions).toStrictEqual(["users.list", "users.view"]);
    expect(router.getState()?.params).toStrictEqual({ id: "49" });
  });

  it("1.3 — 200 alternating popstate events: final state correct, not stuck", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { dispatchPopstate } = result;

    await router.start();

    for (const s of stormStates(200)) {
      dispatchPopstate(s);
    }

    await waitForTransitions(200);

    expect(router.getState()).toMatchObject({
      name: "users.view",
      params: { id: "199" },
    });
    expect(router.isActive()).toBe(true);

    await router.navigate("home").catch(expectedStressError);

    expect(router.getState()?.name).toBe("home");
  });

  it("1.4 — 50 null-state events with allowNotFound=true: storm collapses to a single navigateToNotFound (#1448)", async () => {
    const result = createStressRouter({ allowNotFound: true });

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { dispatchPopstate } = result;

    // Start on a matched route ("/" → index). Set the non-matching path AFTER
    // start so browser.getLocation() returns it on the null-state popstate storm.
    await router.start();
    globalThis.history.replaceState({}, "", "/nonexistent");

    const spy = vi.spyOn(router, "navigateToNotFound");

    for (let i = 0; i < 50; i++) {
      dispatchPopstate(null);
    }

    await waitForTransitions();

    // Same-state short-circuit (#1448): the first popstate commits UNKNOWN_ROUTE
    // for /nonexistent; every following identical popstate is a no-op — parity
    // with the matched-route SAME_STATES suppression. Without it the spy fires
    // ~50 times (navigateToNotFound is synchronous, so the deferred-popstate
    // queue never engages for a not-found storm).
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("/nonexistent");
  });

  it("1.5 — 50 same-state popstate events: SAME_STATES suppressed, state stable", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { dispatchPopstate } = result;

    await router.start();
    await router.navigate("home").catch(expectedStressError);

    const homeState = makePopstateState("home", {}, "/home");
    const stateBefore = router.getState();

    for (let i = 0; i < 50; i++) {
      dispatchPopstate(homeState);
    }

    await waitForTransitions();

    expect(router.getState()?.name).toBe("home");
    expect(router.getState()).toStrictEqual(stateBefore);
  });

  it("1.6 — 50 null-state events, allowNotFound=false: no silent fallback, errors surface, URL rolls back (#483)", async () => {
    globalThis.history.replaceState({}, "", "/");

    const result = createStressRouter({ allowNotFound: false });

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { browser, dispatchPopstate } = result;

    await router.start();

    const initialState = router.getState()!;
    const errorHook = vi.fn();

    router.usePlugin(() => ({ onTransitionError: errorHook }));

    const navigateDefaultSpy = vi.spyOn(router, "navigateToDefault");
    const replaceStateSpy = vi.spyOn(browser, "replaceState");

    // Each event lands on the unmatched URL: a rollback restores the router's
    // URL, so the loop writes the unmatched entry again before each event.
    for (let i = 0; i < 50; i++) {
      globalThis.history.replaceState({}, "", "/nonexistent");
      dispatchPopstate(null);
    }

    await waitForTransitions(200);

    // No silent fallback
    expect(navigateDefaultSpy).not.toHaveBeenCalled();

    // Every popstate produced a ROUTE_NOT_FOUND error + URL rollback: the
    // strict branch awaits nothing, so no event queues behind another.
    expect(
      errorHook.mock.calls.map((call) => (call[2] as { code?: string }).code),
    ).toStrictEqual(
      Array.from({ length: 50 }, () => errorCodes.ROUTE_NOT_FOUND),
    );
    expect(replaceStateSpy).toHaveBeenCalledTimes(50);
    expect(globalThis.location.pathname).toBe(initialState.path);

    // Router state is pinned to what it was before the storm — no drift
    expect(router.getState()).toStrictEqual(initialState);
  });
});
