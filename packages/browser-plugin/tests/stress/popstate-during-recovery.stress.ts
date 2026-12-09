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

import {
  createStressRouter,
  makePopstateState,
  noop,
  waitForTransitions,
} from "./helpers";

/**
 * B7.7 — popstate arriving during CANNOT_DEACTIVATE recovery
 *
 * When `forceDeactivate: false` and a `canDeactivate` guard rejects a
 * popstate-triggered navigation it cannot travel back from (#2740), the
 * plugin's `rollbackUrlToCurrentState` calls `browser.replaceState`. Some
 * browsers emit `popstate` while the
 * URL is being rewritten mid-recovery. This file confirms that such a
 * nested popstate either (a) re-enters the deferred queue via the
 * `isTransitioning` flag, or (b) is already observed as benign because
 * `replaceState` by spec does not fire `popstate` — but the plugin must
 * remain alive and responsive either way.
 *
 * Invariants:
 *   1. Router state stays pinned to the pre-rejection value.
 *   2. No crash, no `console.error` beyond the documented recovery log.
 *   3. A fresh popstate after the storm still reaches the guard.
 */
describe("B7.7 — popstate during CANNOT_DEACTIVATE recovery", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
  });

  beforeEach(() => {
    globalThis.history.replaceState({}, "", "/");
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("deferred queue absorbs popstate bursts arriving during recovery rollback", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(noop);
    const { router, browser, dispatchPopstate, unsubscribe } =
      createStressRouter({
        forceDeactivate: false,
      });

    try {
      await router.start();
      await router.navigate("users.list");

      const pinnedState = router.getState()!;

      expect(pinnedState.name).toBe("users.list");

      // Block deactivation of users.list — every popstate away from it
      // will be rejected by the guard.
      getLifecycleApi(router).addDeactivateGuard(
        "users.list",
        () => () => false,
      );

      const replaceStateSpy = vi.spyOn(browser, "replaceState");

      // Interleave: for every "back" popstate we dispatch a follow-up
      // popstate immediately after — simulating the browser firing a
      // second event while recovery is still in progress.
      for (let i = 0; i < 50; i++) {
        dispatchPopstate(makePopstateState("home", {}, "/home"));
        dispatchPopstate(makePopstateState("index", {}, "/"));
      }

      await waitForTransitions(200);

      // State must stay pinned on users.list — no guard bypass, no leak.
      expect(router.getState()).toStrictEqual(pinnedState);

      // Recovery writes replaceState once per rejected transition: the first
      // event's, and the last one's, which the queue keeps.
      expect(replaceStateSpy).toHaveBeenCalledTimes(2);

      // No wedged `isTransitioning` flag: a fresh popstate still reaches the
      // guard, which rejects it, and its recovery writes once more.
      dispatchPopstate(makePopstateState("home", {}, "/home"));
      await waitForTransitions();

      expect(replaceStateSpy).toHaveBeenCalledTimes(3);
      expect(router.getState()).toStrictEqual(pinnedState);

      // Plugin-specific critical logs (`Critical error in onPopState` /
      // `Failed to recover`) must NOT fire — CANNOT_DEACTIVATE is a
      // RouterError, rollback path handles it silently. Core may still
      // log `Unexpected navigation error` at its own level; we filter
      // those out and only fail on browser-plugin's own loud paths.
      const pluginCriticalCalls = errorSpy.mock.calls.filter(
        ([msg]) =>
          typeof msg === "string" &&
          (msg.includes("Critical error in onPopState") ||
            msg.includes("Failed to recover")),
      );

      expect(pluginCriticalCalls).toHaveLength(0);
    } finally {
      router.stop();
      unsubscribe();
      errorSpy.mockRestore();
    }
  });
});
