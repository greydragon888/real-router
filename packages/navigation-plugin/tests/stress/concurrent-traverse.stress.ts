import { UNKNOWN_ROUTE, errorCodes } from "@real-router/core";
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

/**
 * Holds every activation of `users.list` for a few milliseconds. Without it a
 * `traverseToLast("users.list")` completes inside its own call, and a navigate
 * issued after it never overlaps it (#2754).
 */
function holdTraverseTarget(): void {
  getLifecycleApi(router).addActivateGuard(
    "users.list",
    () => () =>
      new Promise<boolean>((resolve) => {
        setTimeout(() => {
          resolve(true);
        }, 5);
      }),
  );
}

describe("N13 — concurrent traverseToLast", () => {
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

  it("N13.1: two concurrent traverseToLast calls — the second supersedes the held first, and the browser lands on the second's entry", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { mockNav } = result;

    await router.start();
    await router.navigate("users.list");
    await router.navigate("users.view", { id: "1" });
    await router.navigate("home");
    await router.navigate("users.view", { id: "2" });
    holdTraverseTarget();

    // Entries: index, users.list, users.view/1, home, users.view/2 (current).
    const a = router
      .traverseToLast("users.list")
      .catch((error: unknown) => error);
    // The last users.view entry other than the page shown: users.view/1.
    const b = router.traverseToLast("users.view");

    await expect(b).resolves.toMatchObject({
      name: "users.view",
      params: { id: "1" },
    });
    await expect(a).resolves.toMatchObject({
      code: errorCodes.TRANSITION_CANCELLED,
    });

    await waitForTransitions();

    expect(router.getState()?.path).toBe("/users/view/1");
    expect(mockNav.entries()).toHaveLength(5);
    expect(mockNav.currentEntry?.index).toBe(2);
    expect(new URL(mockNav.currentUrl).pathname).toBe("/users/view/1");
  });

  it("N13.2: traverseToLast vs concurrent router.navigate — the traverse record does not leak across transitions", async () => {
    // Race scenario: traverseToLast stages its record — the entry to traverse
    // to — and calls router.navigate internally. While that transition is in
    // flight, a concurrent router.navigate supersedes it. If the second
    // transition consumed the first one's record, onTransitionSuccess would
    // call browser.traverseTo(stale-key) for it and push the browser history
    // into an inconsistent state — URL matches the first traversal target
    // while the router state matches the second navigate.
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { mockNav } = result;

    await router.start();

    // Build a deep history so traverseToLast has multiple candidates.
    await router.navigate("users.list");
    await router.navigate("users.view", { id: "1" });
    await router.navigate("users.list");
    await router.navigate("users.view", { id: "2" });
    await router.navigate("home");
    holdTraverseTarget();

    for (let cycle = 0; cycle < 30; cycle++) {
      // traverseToLast("users.list") and navigate("users.view", ...) race.
      // One wins, the other is cancelled or superseded.
      const traverseP = router
        .traverseToLast("users.list")
        .catch((error: unknown) => error);
      const navigateP = router
        .navigate("users.view", { id: `race-${cycle}` })
        .catch((error: unknown) => error);

      await Promise.allSettled([traverseP, navigateP]);
      await waitForTransitions();

      // The two overlapped: the navigate superseded the held traverse.
      await expect(traverseP).resolves.toMatchObject({
        code: errorCodes.TRANSITION_CANCELLED,
      });

      // Consistency invariant: the URL in the browser history must match the
      // router's current state. If the traverse record leaked, the browser
      // would be on the traverseTo target while the router is on the
      // navigate target.
      expect(router.getState()?.path).toBe(`/users/view/race-${cycle}`);
      expect(new URL(mockNav.currentUrl).pathname).toBe(
        `/users/view/race-${cycle}`,
      );

      // Reset to a deep history for the next race. Races may leave the
      // router on any of the target routes, so catch SAME_STATES.
      await router.navigate("users.list").catch(noop);
      await router.navigate("users.view", { id: `reset-${cycle}` }).catch(noop);
      await router.navigate("home").catch(noop);
    }

    // After 30 race cycles, router must still be responsive and not stuck.
    await router.navigate("users.list").catch(noop);
    await router.navigate("home").catch(noop);

    expect(router.getState()?.name).toBe("home");
  });

  it("N13.3: a not-found commit supersedes a pending traverseToLast — the traverse's entry reaches no write", async () => {
    // navigateToNotFound() commits without starting a transition, so the
    // plugin's success hook hears no start for it: it must not take the
    // record of the traverse it superseded — the entry to traverse to —
    // nor may a later navigation (#2754).
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { browser, mockNav } = result;

    await router.start();
    await router.navigate("users.list");
    await router.navigate("home");
    await router.navigate("users.view", { id: "1" });
    holdTraverseTarget();

    const traverseSpy = vi.spyOn(browser, "traverseTo");
    const traverseP = router
      .traverseToLast("users.list")
      .catch((error: unknown) => error);

    router.navigateToNotFound("/missing");

    await expect(traverseP).resolves.toMatchObject({
      code: errorCodes.TRANSITION_CANCELLED,
    });

    await waitForTransitions();

    expect(router.getState()?.name).toBe(UNKNOWN_ROUTE);
    // A not-found commit keeps the URL the browser shows.
    expect(new URL(mockNav.currentUrl).pathname).toBe("/users/view/1");
    expect(traverseSpy).not.toHaveBeenCalled();

    const navigateSpy = vi.spyOn(browser, "navigate");

    await router.navigate("home");

    expect(router.getState()?.name).toBe("home");
    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(traverseSpy).not.toHaveBeenCalled();
  });
});
