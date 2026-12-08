// packages/preact/tests/stress/view-transitions-stop.stress.tsx

/**
 * Stress tests for `createViewTransitions` + `router.stop()` mid-VT.
 *
 * Closes §7.2 #9 (M20): "viewTransitions=true + mid-transition router.stop()
 * — document.startViewTransition async; stop mid-transition оставит dangling
 * promise. Hard-to-reproduce live bug."
 *
 * Core concern: when router.stop() is called while a View Transition is in
 * progress (after startViewTransition called but before the animation resolves),
 * the abort handler in createViewTransitions must:
 *   - call skipTransition() to terminate the in-flight VT animation;
 *   - resolve resolveLeave() so the router can proceed with teardown;
 *   - resolve the `deferred` promise (via resolveAndClear) so the VT's
 *     updateCallback return value settles.
 *
 * All three stubs below use jsdom's configurable `document.startViewTransition`
 * property. Tests run in pool:"forks" (see vitest.config.stress.mts), so each
 * test gets an isolated jsdom document.
 */

import { errorCodes } from "@real-router/core";
import { act, cleanup, render } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider } from "@real-router/preact";

import { createStressRouter } from "./helpers";

import type { Router } from "@real-router/core";

// ---------------------------------------------------------------------------
// VT stubs
// ---------------------------------------------------------------------------

interface DelayedVTStub {
  skipTransitionSpy: ReturnType<typeof vi.fn>;
  /** Invoke the pending startViewTransition callback (simulates browser entering updateCallback). */
  triggerCallback: () => Promise<void>;
}

/** Stubs startViewTransition so the updateCallback fires only when `triggerCallback` is called. */
function stubDelayedVT(): DelayedVTStub {
  let pendingCallback: (() => void | Promise<void>) | null = null;
  const skipTransitionSpy = vi.fn();

  Object.defineProperty(document, "startViewTransition", {
    value: vi.fn((cb: () => void | Promise<void>) => {
      pendingCallback = cb;

      return { skipTransition: skipTransitionSpy };
    }),
    writable: true,
    configurable: true,
  });

  return {
    skipTransitionSpy,
    triggerCallback: async () => {
      if (pendingCallback) {
        await pendingCallback();
        pendingCallback = null;
      }
    },
  };
}

interface ImmediateVTStub {
  startSpy: ReturnType<typeof vi.fn>;
  skipTransitionSpy: ReturnType<typeof vi.fn>;
}

/** Stubs startViewTransition so the updateCallback fires synchronously (normal fast path). */
function stubImmediateVT(): ImmediateVTStub {
  const skipTransitionSpy = vi.fn();
  const startSpy = vi.fn((cb: () => void | Promise<void>) => {
    void cb();

    return { skipTransition: skipTransitionSpy };
  });

  Object.defineProperty(document, "startViewTransition", {
    value: startSpy,
    writable: true,
    configurable: true,
  });

  return { startSpy, skipTransitionSpy };
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe("R — viewTransitions + router.stop() mid-VT (§7.2 #9, M20)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(5);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
    Reflect.deleteProperty(document, "startViewTransition");
    vi.restoreAllMocks();
    cleanup();
  });

  // -----------------------------------------------------------------------
  // 1. Delayed callback path — the most dangerous scenario
  // -----------------------------------------------------------------------

  it("stop() fires before VT updateCallback — skipTransition called, leave resolves (no orphan)", async () => {
    // Delayed stub: startViewTransition is called but the browser-side
    // updateCallback has not yet been invoked. This is the worst-case
    // timing: the router is blocked inside the leave Promise waiting for
    // resolveLeave, and the VT is waiting for the updateCallback.

    const { skipTransitionSpy } = stubDelayedVT();

    render(
      <RouterProvider router={router} viewTransitions>
        <div />
      </RouterProvider>,
    );

    // Fire navigate but do NOT await — VT starts (startViewTransition
    // called), router is waiting for resolveLeave inside subscribeLeave.
    const navPromise = router.navigate("route1");

    // Stop the router. This aborts the ongoing navigation signal.
    // The abort handler inside createViewTransitions fires:
    //   resolveAndClear() → deferred resolves
    //   skipTransition()  → VT animation skipped
    //   resolveLeave()    → outer leave Promise resolves → router unblocks
    router.stop();

    // Drain the event loop — abort handler fires synchronously on signal
    // abort, but the setTimeout(0) in the subscribe handler adds a task.
    await act(async () => {
      await navPromise.catch(() => {
        // Navigation rejected after stop — expected.
      });
    });

    // skipTransition MUST have been called — otherwise the in-flight VT
    // animation keeps running until a 4-second browser timeout.
    expect(skipTransitionSpy).toHaveBeenCalled();
  });

  // -----------------------------------------------------------------------
  // 2. Stress: N rapid navigate + stop() pairs
  // -----------------------------------------------------------------------

  it("30 rapid navigate+stop() pairs — every navigation settles cancelled, every view transition is skipped", async () => {
    // Immediate-callback stub: simulates the browser calling updateCallback
    // synchronously (fastest resolution path).
    const { startSpy, skipTransitionSpy } = stubImmediateVT();

    const CYCLES = 30;
    const outcomes: unknown[] = [];
    const skipsBeforeUnmount: number[] = [];

    for (let i = 0; i < CYCLES; i++) {
      const skipsBefore = skipTransitionSpy.mock.calls.length;
      const localRouter = createStressRouter(3);

      await localRouter.start("/route0");

      render(
        <RouterProvider router={localRouter} viewTransitions>
          <div />
        </RouterProvider>,
      );

      // Kick off navigation (VT begins), then immediately stop.
      const nav = localRouter.navigate("route1");

      localRouter.stop();

      // A navigation that never settled would hold the test to its timeout.
      await act(async () => {
        outcomes.push(
          await nav.then(
            () => "resolved",
            (error: unknown) => (error as { code?: unknown }).code,
          ),
        );
      });

      skipsBeforeUnmount.push(
        skipTransitionSpy.mock.calls.length - skipsBefore,
      );

      cleanup();
    }

    // stop() lands while each view transition is open: it cancels the
    // navigation and skips the transition before anything unmounts.
    expect(outcomes).toStrictEqual(
      Array.from({ length: CYCLES }, () => errorCodes.TRANSITION_CANCELLED),
    );
    expect(startSpy).toHaveBeenCalledTimes(CYCLES);
    expect(skipsBeforeUnmount).toStrictEqual(
      Array.from({ length: CYCLES }, () => 1),
    );
  });

  // -----------------------------------------------------------------------
  // 3. destroy() via unmount after stop() is idempotent
  // -----------------------------------------------------------------------

  it("unmount after stop() calls vt.destroy() — no error, later navigations start no view transition", async () => {
    const { startSpy } = stubImmediateVT();

    const { unmount } = render(
      <RouterProvider router={router} viewTransitions>
        <div />
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("route1");
    });

    expect(startSpy).toHaveBeenCalledTimes(1);

    // Stop the router (may fire abort for any pending leave subscription).
    router.stop();

    // Unmount triggers the useEffect cleanup → vt.destroy() is called.
    expect(() => {
      unmount();
    }).not.toThrow();

    // destroy() detached the integration from the router.
    await router.start("/route0");
    await router.navigate("route2");

    expect(startSpy).toHaveBeenCalledTimes(1);
  });

  // -----------------------------------------------------------------------
  // 4. unmount + stop() after a completed VT
  // -----------------------------------------------------------------------

  it("unmount + stop() after VT completes normally — no throw, later navigations start no view transition", async () => {
    const { startSpy } = stubImmediateVT();

    const { unmount } = render(
      <RouterProvider router={router} viewTransitions>
        <div />
      </RouterProvider>,
    );

    // Let the navigation complete, including the task that settles the view
    // transition: destroy() then runs with no transition in flight.
    await act(async () => {
      await router.navigate("route1");
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(() => {
      unmount();
      router.stop();
    }).not.toThrow();

    await router.start("/route0");
    await router.navigate("route2");

    expect(startSpy).toHaveBeenCalledTimes(1);
  });
});
