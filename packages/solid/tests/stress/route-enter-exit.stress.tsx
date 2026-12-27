import { cleanup, render } from "@solidjs/testing-library";
import { flush, createSignal, Show } from "solid-js";
import { describe, it, expect, vi } from "vitest";

import {
  RouterProvider,
  useRouteEnter,
  useRouteExit,
} from "@real-router/solid";

import {
  countLiveSubscriptions,
  createStressRouter,
  takeHeapSnapshot,
  forceGC,
  KB,
  MB,
} from "./helpers";

import type { JSX } from "@solidjs/web";

/**
 * §7.2 audit scenario #16 — `useRouteEnter`/`useRouteExit` under stress.
 *
 * Both hooks wrap router events with the shared guards of
 * `@real-router/sources`. Under 100+ rapid navigations they must:
 *   1. Fire the handler on every cross-route navigation.
 *   2. Skip it on same-route navigations (`skipSameRoute` defaults to true).
 *   3. Release their `subscribeLeave` listener on unmount.
 */
function ProbeEnterExit(props: {
  readonly onEnter: () => void;
  readonly onExit: () => void;
}): JSX.Element {
  useRouteEnter(props.onEnter);
  useRouteExit(props.onExit);

  return <div />;
}

describe("E1 — useRouteEnter/useRouteExit under stress (§7.2 #16)", () => {
  it("E1.1: 150 cross-route navigations — enter+exit fire on each, heap within its throughput ceiling", async () => {
    const router = createStressRouter(20);

    await router.start("/route0");

    const enterSpy = vi.fn();
    const exitSpy = vi.fn();

    render(() => (
      <RouterProvider router={router}>
        <ProbeEnterExit onEnter={enterSpy} onExit={exitSpy} />
      </RouterProvider>
    ));

    const heapBefore = takeHeapSnapshot();
    const ITERATIONS = 150;

    // Build a sequence that alternates routes — every nav is cross-route.
    for (let i = 0; i < ITERATIONS; i++) {
      const target = `route${(i + 1) % 19}`;

      await router.navigate(target);
    }

    forceGC();
    const heapAfter = takeHeapSnapshot();

    // Both handlers must have fired exactly ITERATIONS times (no missed
    // events, no double-fires, no skipped same-route — every step IS
    // cross-route by construction).
    expect(enterSpy).toHaveBeenCalledTimes(ITERATIONS);
    expect(exitSpy).toHaveBeenCalledTimes(ITERATIONS);

    // Throughput guard, not a leak detector: the spies record every call by
    // design. The ceiling is max(8–10× the healthy delta, 256 KB).
    expect(heapAfter - heapBefore).toBeLessThan(4.5 * MB);

    router.stop();
  }, 60_000);

  it("E1.2: 100 same-route navigations — both handlers SKIP (skipSameRoute default)", async () => {
    const router = createStressRouter(5);

    await router.start("/route0");
    await router.navigate("users.view", { id: "1" });

    const enterSpy = vi.fn();
    const exitSpy = vi.fn();

    render(() => (
      <RouterProvider router={router}>
        <ProbeEnterExit onEnter={enterSpy} onExit={exitSpy} />
      </RouterProvider>
    ));

    // Each navigation changes the params, so the route snapshot changes and
    // both guards decide on it; only the route name stays the same. A
    // provider mounted after the last navigation has no previous route, so
    // the mount itself fires nothing.
    for (let i = 0; i < 100; i++) {
      await router.navigate("users.view", { id: String(i + 2) });
    }

    expect(enterSpy).toHaveBeenCalledTimes(0);
    expect(exitSpy).toHaveBeenCalledTimes(0);

    router.stop();
  }, 60_000);

  it("E1.3: 1000 mount/unmount cycles — every unmount releases the leave listener, bounded heap", async () => {
    const router = createStressRouter(5);

    await router.start("/route0");

    const enterSpy = vi.fn();
    const exitSpy = vi.fn();
    const leaveListeners = countLiveSubscriptions(router, "subscribeLeave");
    const cycle = (): void => {
      render(() => (
        <RouterProvider router={router}>
          <ProbeEnterExit onEnter={enterSpy} onExit={exitSpy} />
        </RouterProvider>
      ));

      expect(leaveListeners()).toBe(1);

      cleanup();

      expect(leaveListeners()).toBe(0);
    };

    // Warm-up: the path's one-off costs land before the first reading.
    // `cleanup()` disposes each cycle: Testing Library holds every container
    // until it runs.
    for (let i = 0; i < 1000; i++) {
      cycle();
    }

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 1000; i++) {
      cycle();
    }

    const heapAfter = takeHeapSnapshot();

    // After all components unmounted, a cross-route navigation reaches
    // neither handler.
    await router.navigate("route1");

    expect(enterSpy).toHaveBeenCalledTimes(0);
    expect(exitSpy).toHaveBeenCalledTimes(0);

    // Genuine heap guard: the router outlives the loop, and the threshold
    // sits between max(3× the healthy delta, 256 KB) and a third of the
    // delta with the signal bridge's unsubscribe removed.
    expect(heapAfter - heapBefore).toBeLessThan(650 * KB);

    router.stop();
  }, 60_000);
});

// §7.2 audit scenario G12 — useRouteEnter remount race.
//
// Each `useRouteEnter` call owns a fresh enter gate, so a component that
// remounts under a provider that has seen a navigation fires its handler
// again for the same route: a remount reads as an entry. This is a
// documented hazard for analytics consumers; the test pins it.
describe("E2 — useRouteEnter remount race (§7.2 G12)", () => {
  it("E2.1: remount after navigation re-fires handler — N remounts → N handler calls", async () => {
    const router = createStressRouter(5);

    await router.start("/route0");

    const enterSpy = vi.fn();
    const [shown, setShown] = createSignal(false);

    render(() => (
      <RouterProvider router={router}>
        <Show when={shown()}>
          <ProbeEnterExit onEnter={enterSpy} onExit={() => undefined} />
        </Show>
      </RouterProvider>
    ));

    // A real navigation, so the provider's snapshot carries `previousRoute`
    // and the route a `transition.from`.
    await router.navigate("route1");

    const ITERATIONS = 30;

    for (let i = 0; i < ITERATIONS; i++) {
      setShown(true);
      flush();
      setShown(false);
      flush();
    }

    expect(enterSpy).toHaveBeenCalledTimes(ITERATIONS);

    router.stop();
  }, 60_000);
});
