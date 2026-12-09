/**
 * Stress tests for `createViewTransitions` + `router.stop()` mid-VT (§7.2 #9, MED).
 *
 * Closes the §7.2 #9 review item: "viewTransitions=true + mid-transition
 * router.stop() — document.startViewTransition async; stop mid-transition
 * оставит dangling promise."
 *
 * Counterpart: `packages/preact/tests/stress/view-transitions-stop.stress.tsx`.
 *
 * Core concern: when `router.stop()` is called while a View Transition is
 * in progress (after `startViewTransition` called but before the animation
 * resolves), the abort handler inside `createViewTransitions` must:
 *   - call `skipTransition()` to terminate the in-flight VT animation;
 *   - resolve `resolveLeave()` so the router can proceed with teardown;
 *   - resolve the `deferred` promise (via `resolveAndClear`) so the VT's
 *     updateCallback return value settles.
 *
 * JSDOM has no native `document.startViewTransition` — every test installs
 * a controllable stub via `Object.defineProperty`.
 */

import { errorCodes } from "@real-router/core";
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

import { RouterProvider } from "../../src/RouterProvider";
import { createStressRouter } from "./helpers";

import type { Router } from "@real-router/core";

// ---------------------------------------------------------------------------
// VT stubs
// ---------------------------------------------------------------------------

interface DelayedVTStub {
  skipTransitionSpy: ReturnType<typeof vi.fn>;
  /** Invoke the pending startViewTransition callback (simulates the browser entering updateCallback). */
  triggerCallback: () => Promise<void>;
}

/**
 * Stubs `startViewTransition` so the updateCallback fires only when
 * `triggerCallback` is called.
 */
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

/**
 * Stubs `startViewTransition` so the updateCallback fires synchronously
 * (the normal fast path).
 */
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

/** The code a settled navigation rejected with, or "resolved". */
function outcomeOf(navigation: Promise<unknown>): Promise<unknown> {
  return navigation.then(
    () => "resolved",
    (error: unknown) => (error as { code?: unknown }).code,
  );
}

function mountVTProvider(router: Router): ReturnType<typeof mount> {
  return mount(
    defineComponent({
      setup: () => () =>
        h(
          RouterProvider,
          { router, viewTransitions: true },
          { default: () => h("div") },
        ),
    }),
  );
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe("§7.2 #9 — viewTransitions + router.stop() mid-VT (Vue)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(5);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
    Reflect.deleteProperty(document, "startViewTransition");
    vi.restoreAllMocks();
  });

  it("9.1: stop() fires before VT updateCallback — skipTransition called, the navigation settles cancelled", async () => {
    // Delayed stub: `startViewTransition` is called but the browser-side
    // updateCallback has not yet been invoked. This is the worst-case
    // timing: the router is blocked inside the leave Promise waiting for
    // resolveLeave, and the VT is waiting for the updateCallback.
    const { skipTransitionSpy } = stubDelayedVT();
    const wrapper = mountVTProvider(router);

    // Fire navigate but do NOT await — VT starts (startViewTransition
    // called), router waits for resolveLeave inside subscribeLeave.
    const navPromise = router.navigate("route1");

    // Stop the router. This aborts the ongoing navigation signal.
    // The abort handler inside createViewTransitions fires:
    //   resolveAndClear() → deferred resolves
    //   skipTransition()  → VT animation skipped
    //   resolveLeave()    → outer leave Promise resolves → router unblocks
    router.stop();

    // A navigation that never settled would hold the test to its timeout.
    await expect(navPromise).rejects.toMatchObject({
      code: errorCodes.TRANSITION_CANCELLED,
    });

    // skipTransition MUST have been called — otherwise the in-flight VT
    // animation keeps running until the browser's 4-second timeout.
    expect(skipTransitionSpy).toHaveBeenCalledTimes(1);

    wrapper.unmount();
  });

  it("9.2: 30 rapid navigate+stop() pairs — every navigation settles cancelled, every view transition is skipped", async () => {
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

      const wrapper = mountVTProvider(localRouter);

      // Kick off navigation (VT begins), then immediately stop.
      const nav = localRouter.navigate("route1");

      localRouter.stop();

      // A navigation that never settled would hold the test to its timeout.
      outcomes.push(await outcomeOf(nav));
      skipsBeforeUnmount.push(
        skipTransitionSpy.mock.calls.length - skipsBefore,
      );

      wrapper.unmount();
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

  it("9.3: unmount after stop() calls vt.destroy() — no error, later navigations start no view transition", async () => {
    const { startSpy } = stubImmediateVT();

    const wrapper = mountVTProvider(router);

    await router.navigate("route1");

    expect(startSpy).toHaveBeenCalledTimes(1);

    // Stop the router (may fire abort for any pending leave subscription).
    router.stop();

    // Unmount triggers the watch cleanup → vt.destroy() is called.
    expect(() => {
      wrapper.unmount();
    }).not.toThrow();

    // destroy() detached the integration from the router.
    await router.start("/route0");
    await router.navigate("route2");

    expect(startSpy).toHaveBeenCalledTimes(1);
  });

  it("9.4: stop() + unmount after VT completes normally — no throw, later navigations start no view transition", async () => {
    const { startSpy } = stubImmediateVT();

    const wrapper = mountVTProvider(router);

    // Let the navigation complete, including the task that settles the view
    // transition: destroy() then runs with no transition in flight.
    await router.navigate("route1");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(() => {
      router.stop();
      wrapper.unmount();
    }).not.toThrow();

    await router.start("/route0");
    await router.navigate("route2");

    expect(startSpy).toHaveBeenCalledTimes(1);
  });

  it("9.5: 50 rapid navigations + stop mid-sequence — no zombie promises", async () => {
    // Sustained burst with stop() in the middle. After stop, late VT
    // callbacks must not throw or update FSM.
    stubImmediateVT();

    const wrapper = mountVTProvider(router);

    const pendings: Promise<unknown>[] = [];

    for (let i = 0; i < 25; i++) {
      pendings.push(outcomeOf(router.navigate(`route${i % 4}`)));
    }

    router.stop();

    for (let i = 0; i < 25; i++) {
      pendings.push(outcomeOf(router.navigate(`route${i % 4}`)));
    }

    // A navigation that never settled would hold the test to its timeout.
    const outcomes = await Promise.all(pendings);

    // Each navigation to route1..route3 is superseded by the next call, one
    // to route0 finds the router already there, and stop() turns the rest
    // away: no navigation is left pending or commits late.
    expect(outcomes).toStrictEqual([
      ...Array.from({ length: 25 }, (_, i) =>
        i % 4 === 0 ? errorCodes.SAME_STATES : errorCodes.TRANSITION_CANCELLED,
      ),
      ...Array.from({ length: 25 }, () => errorCodes.ROUTER_NOT_STARTED),
    ]);

    expect(() => {
      wrapper.unmount();
    }).not.toThrow();
  });
});
