import { browserPluginFactory } from "@real-router/browser-plugin";
import { fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, Show } from "solid-js";
import { describe, it, expect } from "vitest";

import { Link, RouterProvider } from "@real-router/solid";

import {
  countLiveSubscriptions,
  createStressRouter,
  takeHeapSnapshot,
  forceGC,
  MB,
} from "./helpers";

/**
 * §7.3 audit scenario #20 — `<Link hash>` rapid hash changes (#532).
 *
 * Concern: `navigateWithHash` (shared/dom-utils) auto-bypasses
 * core's `SAME_STATES` on same-route + different-hash by setting
 * `force: true, hashChange: true`. Under rapid clicks on multiple
 * `<Link hash="X">` instances pointing at the SAME route, the helper
 * must continue to produce valid navigation calls without:
 *   - leaking subscribeLeave listeners
 *   - corrupting `state.context.url.hash` mid-burst
 *   - blowing up memory through retained transition snapshots
 *
 * 100+ rapid hash-only navigations is the workload that the `tab-style UI`
 * use case (e.g. Settings/Profile/Billing tabs) would generate when a user
 * mashes through them quickly.
 */
describe("LH1 — Link hash rapid changes (§7.3 #20, #532)", () => {
  it("LH1.1: 200 hash-only clicks across 4 tab Links — every nav lands, the last tab is the only active one", async () => {
    const router = createStressRouter(2);

    // browser-plugin populates `state.context.url.hash` — required for
    // hash-aware semantics under test.
    router.usePlugin(browserPluginFactory());
    await router.start("/route0");

    // 4 Links, all pointing at the same routeName but with different hash
    // fragments. Clicking through them quickly is the canonical tab-style
    // UX that #532 introduced.
    render(() => (
      <RouterProvider router={router}>
        <Link routeName="route0" hash="overview" data-testid="t-overview">
          Overview
        </Link>
        <Link routeName="route0" hash="profile" data-testid="t-profile">
          Profile
        </Link>
        <Link routeName="route0" hash="account" data-testid="t-account">
          Account
        </Link>
        <Link routeName="route0" hash="billing" data-testid="t-billing">
          Billing
        </Link>
      </RouterProvider>
    ));

    const tabs = [
      screen.getByTestId("t-overview"),
      screen.getByTestId("t-profile"),
      screen.getByTestId("t-account"),
      screen.getByTestId("t-billing"),
    ];
    const expectedHashes = ["overview", "profile", "account", "billing"];

    const heapBefore = takeHeapSnapshot();
    const CLICKS = 200;

    for (let i = 0; i < CLICKS; i++) {
      fireEvent.click(tabs[i % 4]);
    }

    // Drain async navigate chains.
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }

    // Final state must be `route0` (same route, just hash variations).
    expect(router.getState()?.name).toBe("route0");

    // Final hash matches the LAST clicked tab. Hash is read from
    // `state.context.url` (claimed by browser-plugin under jsdom).
    const finalHash = (
      router.getState()?.context as { url?: { hash?: string } } | undefined
    )?.url?.hash;

    expect(finalHash).toBe(expectedHashes[(CLICKS - 1) % 4]);

    // Hash-aware active state: only the tab of the last click is active.
    expect(tabs[(CLICKS - 1) % 4]).toHaveClass("active");
    expect(document.querySelectorAll(".active")).toHaveLength(1);

    // Router still navigable to a sibling route — proves FSM not locked
    // by 200 force-flagged same-route hash navs.
    await router.navigate("route1");

    expect(router.getState()?.name).toBe("route1");

    forceGC();

    const heapAfter = takeHeapSnapshot();

    // Throughput guard, not a leak detector: every click pushes a history
    // entry jsdom keeps. The ceiling is max(8–10× the healthy delta,
    // 256 KB).
    expect(heapAfter - heapBefore).toBeLessThan(9 * MB);

    router.stop();
  }, 60_000);

  it("LH1.2: 150 rapid hash navigations past a hash Link — href stays captured, active state follows the hash", async () => {
    const router = createStressRouter(2);

    // browser-plugin populates `state.context.url.hash` — required for
    // hash-aware semantics under test.
    router.usePlugin(browserPluginFactory());
    await router.start("/route0");

    // Direct `router.navigate(..., { hash, force: true })` driver — this
    // is the imperative equivalent of clicking a Link with reactive `hash`
    // prop (which the Link slow path captures at init anyway, so we
    // exercise the lower layer directly here).
    render(() => (
      <RouterProvider router={router}>
        <Link routeName="route0" hash="initial" data-testid="link">
          Tab
        </Link>
      </RouterProvider>
    ));

    const heapBefore = takeHeapSnapshot();
    const HASHES = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"] as const;

    for (let i = 0; i < 150; i++) {
      const hash = HASHES[i % HASHES.length];

      await router.navigate("route0", {}, undefined, {
        hash,
        force: true,
        hashChange: true,
      });
    }

    // Final hash = last in sequence.
    const finalHash = (
      router.getState()?.context as { url?: { hash?: string } } | undefined
    )?.url?.hash;

    expect(finalHash).toBe(HASHES[(150 - 1) % HASHES.length]);

    // Link href is captured at init (hash="initial") and not reactive
    // to the navigation hash changes — locks the slow-path gotcha.
    const link = screen.getByTestId("link");

    expect(link.getAttribute("href")).toContain("#initial");

    forceGC();

    const heapAfter = takeHeapSnapshot();

    // The route matches, the hash does not.
    expect(link).not.toHaveClass("active");

    // Control arm: the Link's own hash makes it active.
    await router.navigate("route0", {}, undefined, {
      hash: "initial",
      force: true,
      hashChange: true,
    });

    expect(link).toHaveClass("active");

    // Throughput guard, not a leak detector: the ceiling is
    // max(8–10× the healthy delta, 256 KB).
    expect(heapAfter - heapBefore).toBeLessThan(1 * MB);

    router.stop();
  }, 60_000);

  // §7.2 audit scenario G6 — Link hash dynamic via `<Show keyed>` cache
  // growth in createActiveRouteSource.
  //
  // The documented workaround for dynamic hash on <Link> is to force a
  // remount via `<Show keyed when={hash()}>`. Each remount creates a
  // fresh Link instance, which (on the slow path) creates a fresh
  // `createActiveRouteSource(router, name, params, search, { hash, ... })`
  // cache entry. The cache key includes the hash → 100+ unique hashes
  // produce 100+ cache entries in the router's one Map, whose key spells
  // the route name, both channels and the options.
  //
  // Concern: under heavy tab-UI flipping, the per-router Map inside
  // createActiveRouteSource grows linearly without bound — WeakMap
  // releases the router reference on GC, but the inner Map never evicts
  // a key. This stress test pins the actual heap behaviour.
  it("LH2 — dynamic Link hash via <Show keyed> + 100 flips → each remount releases its source, heap within its throughput ceiling", async () => {
    const router = createStressRouter(5);

    await router.start("/route0");

    const live = countLiveSubscriptions(router);

    // Each new hash forces Solid to throw away the inner subtree and create
    // a fresh `<Link>` — which on the slow path allocates a new
    // createActiveRouteSource cache entry keyed by `(name, params, search, opts)`.
    const [hash, setHash] = createSignal("tab0");

    render(() => (
      <RouterProvider router={router}>
        <Show keyed when={hash()}>
          {(hash) => (
            <Link
              routeName="route0"
              hash={hash}
              activeClassName="active"
              data-testid="link"
            >
              Tab {hash}
            </Link>
          )}
        </Show>
      </RouterProvider>
    ));

    const heapBefore = takeHeapSnapshot();
    const ITERATIONS = 100;
    const counts: number[] = [];

    for (let i = 1; i <= ITERATIONS; i++) {
      // Unique hash each iteration → unique cache entry.
      setHash(`tab${i}`);
      counts.push(live());
    }

    forceGC();
    const heapAfter = takeHeapSnapshot();

    // The provider's three — the shared active-name selector it holds from
    // mount, its route source and its delivery listener — and the mounted
    // Link's active source: a remount releases the source of the Link it
    // replaces.
    expect(counts).toStrictEqual(Array.from({ length: ITERATIONS }, () => 4));

    const link = screen.getByTestId("link");

    expect(link.textContent).toBe(`Tab tab${ITERATIONS}`);
    expect(link.getAttribute("href")).toContain(`#tab${ITERATIONS}`);
    // Without a URL plugin the state carries no hash, and a non-empty
    // `hash` never matches.
    expect(link).not.toHaveClass("active");

    // Throughput guard, not a leak detector: the source cache keeps an entry
    // per hash by design. The ceiling is max(8–10× the healthy delta,
    // 256 KB).
    expect(heapAfter - heapBefore).toBeLessThan(2.5 * MB);

    router.stop();
  }, 60_000);
});
