import { UNKNOWN_ROUTE } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import {
  describe,
  it,
  expect,
  afterEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";

import { createStressRouter, waitForTransitions, noop } from "./helpers";

import type { Router, Unsubscribe } from "@real-router/core";

let router: Router;
let unsubscribe: Unsubscribe;

const stateTargets = [
  { name: "users.view", params: { id: "1" }, path: "/users/view/1" },
  { name: "users.list", params: {}, path: "/users/list" },
];

describe("N1 — Navigate Event Storm", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterEach(() => {
    router.stop();
    unsubscribe();
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("1.1 — 50 rapid navigate events: each aborts the one before it, and only the last commits", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { mockNav } = result;

    await router.start();

    const commits: string[] = [];

    router.subscribe(({ route }) => {
      commits.push(route.path);
    });

    // The storm alternates two routes and ends on a third, so the last
    // event's target is one no other event carries.
    for (let i = 0; i < 49; i++) {
      mockNav.navigate(`http://localhost${stateTargets[i % 2].path}`);
    }

    mockNav.navigate("http://localhost/home");

    await waitForTransitions();

    // A navigation the next one aborted before its handler ran reaches the
    // router with an aborted signal, which commits nothing.
    expect(commits).toStrictEqual(["/home"]);
    expect(router.getState()?.name).toBe("home");
    expect(new URL(mockNav.currentUrl).pathname).toBe("/home");
  });

  it("1.2 — 50 navigate events held by 100ms async guards: the last one commits", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { mockNav } = result;

    await router.start();

    const slowGuard = () => () =>
      new Promise<boolean>((resolve) => {
        setTimeout(() => {
          resolve(true);
        }, 100);
      });

    getLifecycleApi(router).addActivateGuard("users.view", slowGuard);
    getLifecycleApi(router).addActivateGuard("users.list", slowGuard);

    // Every event lands on a held route; the last one's target is unique.
    for (let i = 0; i < 49; i++) {
      mockNav.navigate(`http://localhost${stateTargets[i % 2].path}`);
    }

    mockNav.navigate("http://localhost/users/view/2");

    await waitForTransitions(500);

    expect(router.getState()?.path).toBe("/users/view/2");
    expect(new URL(mockNav.currentUrl).pathname).toBe("/users/view/2");
  });

  it("1.3 — 200 alternating navigate events: the last one commits, not stuck", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { mockNav } = result;

    await router.start();

    for (let i = 0; i < 199; i++) {
      mockNav.navigate(`http://localhost${stateTargets[i % 2].path}`);
    }

    mockNav.navigate("http://localhost/home");

    await waitForTransitions(200);

    expect(router.getState()?.name).toBe("home");
    expect(new URL(mockNav.currentUrl).pathname).toBe("/home");

    await router.navigate("users.list");

    expect(router.getState()?.name).toBe("users.list");
    expect(new URL(mockNav.currentUrl).pathname).toBe("/users/list");
  });

  it("1.4 — 50 same-document navigations to an unknown URL with allowNotFound=true", async () => {
    const result = createStressRouter({ allowNotFound: true });

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { mockNav } = result;

    await router.start();

    const spy = vi.spyOn(router, "navigateToNotFound");

    // Same-document: a navigation that would load a new document for an
    // unknown URL is the browser's, not the router's (#2724).
    for (let i = 0; i < 50; i++) {
      mockNav.historyPushState("http://localhost/nonexistent");
    }

    await waitForTransitions();

    // navigateToNotFound() takes no signal, so each push lands, superseded
    // or not.
    expect(spy).toHaveBeenCalledTimes(50);

    // The router must actually land on the UNKNOWN_ROUTE state — not stay
    // stuck on the previous route or end up undefined. The spy alone proves
    // navigateToNotFound was invoked; this proves the state committed.
    const finalState = router.getState();

    expect(finalState).toBeDefined();
    expect(finalState!.name).toBe(UNKNOWN_ROUTE);
  });

  it("1.5 — 50 same-route navigate events: SAME_STATES keeps the state, and the next navigation derives its own metadata", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { mockNav } = result;

    await router.start();
    await router.navigate("home").catch(noop);

    const stateBefore = router.getState();

    for (let i = 0; i < 50; i++) {
      mockNav.navigate("http://localhost/home");
    }

    await waitForTransitions();

    expect(router.getState()).toStrictEqual(stateBefore);

    // Core refuses each of them before a transition starts, so the record
    // its handler staged reaches no later transition.
    await router.navigate("users.list");

    expect(router.getState()?.context.navigation).toStrictEqual({
      navigationType: "push",
      userInitiated: false,
      direction: "forward",
      sourceElement: null,
    });
  });

  it("1.6 — 50 same-document navigate events, allowNotFound=false: no silent fallback, errors surface, state pinned (#483)", async () => {
    const result = createStressRouter({ allowNotFound: false });

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { mockNav } = result;

    await router.start();

    const initialState = router.getState()!;
    const errorHook = vi.fn();

    router.usePlugin(() => ({ onTransitionError: errorHook }));

    const navigateDefaultSpy = vi.spyOn(router, "navigateToDefault");

    for (let i = 0; i < 50; i++) {
      mockNav
        .historyPushState("http://localhost/nonexistent")
        .finished.catch(() => undefined);
    }

    await waitForTransitions(200);

    // No silent fallback
    expect(navigateDefaultSpy).not.toHaveBeenCalled();

    // Every navigate event produced a ROUTE_NOT_FOUND error hook invocation
    expect(errorHook).toHaveBeenCalledTimes(50);

    // Router state pinned to initial, and the browser back on its entry:
    // each refused push inherits the origin of the one it cancelled (#2740).
    expect(router.getState()).toStrictEqual(initialState);
    expect(new URL(mockNav.currentUrl).pathname).toBe(initialState.path);
  });
});
