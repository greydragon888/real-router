import { cleanup, render } from "@solidjs/testing-library";
import { createSignal, Show } from "solid-js";
import { describe, it, expect } from "vitest";

import { RouterProvider, useRouteNode } from "@real-router/solid";

import {
  countAlive,
  countLiveSubscriptions,
  createStressRouter,
  takeSettledHeapSnapshot,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";

/**
 * Scenario HMR1 from audit-2026-05-17 §7 (P0 gap): dev-experience leak.
 *
 * Vite HMR re-evaluates the module that constructs the `router` instance,
 * producing a new `Router` on every module update. The Solid app keeps the
 * outer `RouterProvider` mounted, but the consumer's signal swap forces
 * Solid's `<Show keyed>` (or `<Switch>` / `<Index>`) to dispose the old
 * Provider subtree and mount a fresh one against the new router.
 *
 * The contract under test:
 *   - Every outgoing router is released to GC once `<Show keyed>` disposes
 *     its subtree (HMR1.1).
 *   - Every outgoing router keeps no subscription, and the current one keeps
 *     exactly the subtree's (HMR1.2).
 *
 * The leak this test guards against: a per-router source factory that
 * keeps a strong reference to the router via a long-lived closure (e.g. a
 * cached subscriber that the disposal path missed). One such leak
 * compounds across HMR cycles into a multi-MB retention growth that never
 * shows up in production but quietly kills the dev experience after a
 * day of editing.
 */

describe("HMR1 — router prop swap stress (audit-2026-05-17 §7 P0)", () => {
  it("HMR1.1 — 200 router swaps via <Show keyed> — every outgoing router is released, heap within its throughput ceiling", async () => {
    const [router, setRouter] = createSignal<Router>(createStressRouter(3));

    await router().start("/route0");

    render(() => (
      <Show keyed when={router()}>
        {(r) => (
          <RouterProvider router={r}>
            <Consumer />
          </RouterProvider>
        )}
      </Show>
    ));

    const heapBefore = await takeSettledHeapSnapshot();
    const outgoing: WeakRef<Router>[] = [];

    for (let i = 0; i < 200; i++) {
      // Stop the outgoing router synchronously so its subscribers
      // unwind before the swap, mirroring Vite HMR's typical
      // dispose path (consumer's `if (import.meta.hot) hot.dispose(...)`).
      router().stop();
      outgoing.push(new WeakRef(router()));

      const next = createStressRouter(3);

      await next.start("/route0");

      // Setting the signal forces <Show keyed> to dispose the previous
      // Provider subtree and mount a new one against `next`.
      setRouter(next);

      await next.navigate("users.list");
    }

    const heapAfter = await takeSettledHeapSnapshot();

    // The current router stays mounted; the outgoing ones are referenced by
    // nothing but these WeakRefs.
    await expect(countAlive(outgoing)).resolves.toBe(0);

    // Throughput guard, not a leak detector: the count above holds the
    // release. The ceiling is max(8–10× the healthy delta, 256 KB).
    expect(heapAfter - heapBefore).toBeLessThan(10 * MB);

    cleanup();
    router().stop();
  }, 120_000);

  it("HMR1.2 — 50 swaps + active navigation between swaps — no subscription left on outgoing routers", async () => {
    // After each swap, the previous router must have ZERO live subscribers:
    // `router.stop()` does not remove them, so this hinges on `<Show keyed>`
    // disposing the subtree.
    const subscriptions = new Map<Router, () => number>();
    const make = (): Router => {
      const router = createStressRouter(3);

      subscriptions.set(router, countLiveSubscriptions(router));

      return router;
    };
    const first = make();

    await first.start("/route0");

    const [current, setCurrent] = createSignal<Router>(first);

    render(() => (
      <Show keyed when={current()}>
        {(r) => (
          <RouterProvider router={r}>
            <Consumer />
            <Consumer />
            <Consumer />
          </RouterProvider>
        )}
      </Show>
    ));

    const outgoingCounts: number[] = [];
    const currentCounts: number[] = [];

    for (let i = 0; i < 50; i++) {
      const prev = current();

      prev.stop();

      const next = make();

      await next.start("/route0");
      setCurrent(next);

      await next.navigate("users.list");

      outgoingCounts.push(subscriptions.get(prev)!());
      currentCounts.push(subscriptions.get(next)!());
    }

    expect(outgoingCounts).toStrictEqual(Array.from({ length: 50 }, () => 0));
    // The provider's three — the shared active-name selector it holds from
    // mount, its route source and its delivery listener — and the one cached
    // "users" node source the three consumers share.
    expect(currentCounts).toStrictEqual(Array.from({ length: 50 }, () => 4));

    cleanup();
    current().stop();
  }, 120_000);
});

function Consumer() {
  useRouteNode("users");

  return <div />;
}
