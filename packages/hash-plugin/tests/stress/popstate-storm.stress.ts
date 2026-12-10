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
  makePopstateState,
  waitForTransitions,
  stormStates,
  noop,
} from "./helpers";

import type { Router, Unsubscribe } from "@real-router/core";

let router: Router;
let unsubscribe: Unsubscribe;

describe("Popstate Storm (Hash)", () => {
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

  it("50 rapid-fire sync popstate events: final state = last event, intermediates skipped", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { dispatchPopstate } = result;

    await router.start();

    const commits: string[] = [];

    router.subscribe(({ route }) => {
      commits.push(route.path);
    });

    for (const s of stormStates(50)) {
      dispatchPopstate(s);
    }

    await waitForTransitions();

    // The first event runs; the 49 behind it queue, and only the last of them
    // replays.
    expect(commits).toStrictEqual(["/users/list", "/users/view/49"]);
    expect(router.getState()).toMatchObject({
      name: "users.view",
      params: { id: "49" },
    });
  });

  it("50 popstate events with 100ms async guards: only first and last transition", async () => {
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

    const commits: string[] = [];

    router.subscribe(({ route }) => {
      commits.push(route.path);
    });

    for (const s of stormStates(50)) {
      dispatchPopstate(s);
    }

    await waitForTransitions(500);

    expect(commits).toStrictEqual(["/users/list", "/users/view/49"]);
  });

  it("200 alternating popstate events: final state correct, not stuck", async () => {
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

    // Not stuck: the handler takes the next popstate.
    dispatchPopstate(makePopstateState("home", {}, "/home"));
    await waitForTransitions();

    expect(router.getState()?.name).toBe("home");
  });

  it("50 null-state events with allowNotFound=true: navigateToNotFound called", async () => {
    const result = createStressRouter({ allowNotFound: true });

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { dispatchPopstate } = result;

    await router.start();

    // Set a non-matching hash AFTER start so browser.getLocation() returns it on null-state popstate
    globalThis.history.replaceState({}, "", "/#/nonexistent");

    const spy = vi.spyOn(router, "navigateToNotFound");

    for (let i = 0; i < 50; i++) {
      dispatchPopstate(null);
    }

    await waitForTransitions();

    // Same-state short-circuit (#1448) collapses the 50-event storm into a
    // SINGLE not-found navigation: after the first commit the router sits at
    // UNKNOWN_ROUTE for this path, so every following identical popstate is a
    // no-op — parity with the matched-route SAME_STATES suppression. The count
    // is the real invariant here: without the short-circuit the spy fires ~50
    // times (navigateToNotFound is synchronous, so the deferred-popstate queue
    // never engages for a not-found storm).
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("/nonexistent");
  });

  it("50 same-state popstate events: SAME_STATES suppressed, state stable", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { dispatchPopstate } = result;

    await router.start();
    await router.navigate("home");

    const homeState = makePopstateState("home", {}, "/home");
    const stateBefore = router.getState();
    const commits: string[] = [];

    router.subscribe(({ route }) => {
      commits.push(route.name);
    });

    for (let i = 0; i < 50; i++) {
      dispatchPopstate(homeState);
    }

    await waitForTransitions();

    // Every event resolves to the committed state, so none commits.
    expect(commits).toStrictEqual([]);
    expect(router.getState()).toBe(stateBefore);
  });
});
