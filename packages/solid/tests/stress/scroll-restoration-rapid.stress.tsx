import { render } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";

import { RouterProvider } from "@real-router/solid";

import {
  countLiveListeners,
  countLiveSubscriptions,
  createStressRouter,
  takeHeapSnapshot,
  forceGC,
  MB,
} from "./helpers";

/**
 * §7.2 audit scenario #10 — `scrollRestoration + rapid pushState`.
 *
 * Concern: scrollRestoration writes scroll position to `sessionStorage`
 * keyed by `(name, canonicalJson(params))` and reads on transitions. The
 * read is scheduled via `requestAnimationFrame` to wait for layout commit.
 * Under rapid navigation, multiple rAF callbacks could queue and race —
 * the wrong scroll position might land on the wrong route.
 *
 * Test approach: drive 200 rapid `router.navigate` calls with
 * `scrollRestoration: { mode: "restore" }`. rAF is stubbed to fire
 * synchronously (no real layout); the stress dimension is "does the
 * subscription/teardown survive without leaking listeners or storage
 * writes".
 */
// Plain-object `sessionStorage` mock — the real global is not spyable under
// vitest+jsdom, so the write-count spy below would observe nothing. Why, in full:
// IMPLEMENTATION_NOTES.md § "Adapter scroll tests mock `sessionStorage`".
function createMockStorage(): Storage {
  const store = new Map<string, string>();

  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe("S1 — scrollRestoration + rapid pushState (§7.2 #10)", () => {
  beforeEach(() => {
    vi.stubGlobal("sessionStorage", createMockStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    // Restore default history.scrollRestoration set by jsdom.
    history.scrollRestoration = "auto";
  });

  it("S1.1: 200 rapid navigations with scrollRestoration — one write per location, unmount releases every listener", async () => {
    // Synchronous rAF — simulates instant layout commit so scroll-write
    // attempts fire deterministically during the stress loop.
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });

    const router = createStressRouter(20);

    await router.start("/route0");

    const routerSubscriptions = countLiveSubscriptions(router);
    const pagehideListeners = countLiveListeners(globalThis, "pagehide");
    const popstateListeners = countLiveListeners(globalThis, "popstate");
    const { unmount } = render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    // The provider's three — the shared active-name selector it holds from
    // mount, its route source and its delivery listener — and the scroll
    // restoration.
    expect(routerSubscriptions()).toBe(4);
    expect(pagehideListeners()).toBe(1);
    expect(popstateListeners()).toBe(1);

    // Spied on the mock global installed in `beforeEach`.
    const setItemSpy = vi.spyOn(sessionStorage, "setItem");

    const heapBefore = takeHeapSnapshot();
    const ITERATIONS = 200;

    for (let i = 0; i < ITERATIONS; i++) {
      const target = `route${i % 19}`;

      await router.navigate(target).catch(() => {});
    }

    forceGC();

    const heapAfter = takeHeapSnapshot();
    const heapDelta = heapAfter - heapBefore;

    // Each of the 19 routes is left at scroll position 0, and a position
    // equal to the stored one is not written again.
    expect(setItemSpy).toHaveBeenCalledTimes(19);

    // Throughput guard, not a leak detector: the ceiling is
    // max(8–10× the healthy delta, 256 KB).
    expect(heapDelta).toBeLessThan(3 * MB);

    setItemSpy.mockRestore();

    unmount();

    expect(routerSubscriptions()).toBe(0);
    expect(pagehideListeners()).toBe(0);
    expect(popstateListeners()).toBe(0);

    router.stop();
  }, 60_000);

  // §7.2 audit scenario G4 — pagehide listener leak when router.stop()
  // is called WITHOUT unmounting the RouterProvider first.
  //
  // `createScrollRestoration` registers `addEventListener("pagehide", …)`
  // on `globalThis`. Destroy unregisters it, but the helper's destroy
  // path is only invoked via the provider's `onCleanup` (component
  // unmount). If a consumer calls `router.stop()` without unmount,
  // the pagehide listener is orphaned on window for the rest of the
  // page lifetime — invisible to users but compounding in micro-frontend
  // shells that swap routers without tearing down the React/Solid tree.
  it("S2 — N router.stop() without unmount → pagehide listeners growth (documented leak)", async () => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });

    const pagehideListeners = countLiveListeners(globalThis, "pagehide");
    const ITERATIONS = 20;
    const cleanupHandles: (() => void)[] = [];

    for (let i = 0; i < ITERATIONS; i++) {
      const router = createStressRouter(5);

      await router.start("/route0");

      const { unmount } = render(() => (
        <RouterProvider router={router} scrollRestoration={{}}>
          <div />
        </RouterProvider>
      ));

      // ANTI-PATTERN: stop router without unmounting the provider.
      // pagehide listener stays attached to globalThis until either
      // the unmount fires (which we delay) OR the test cleanup runs.
      router.stop();
      cleanupHandles.push(unmount);
    }

    // Document the leak: one pagehide listener per provider stays while
    // the providers stay mounted. This is the captured behaviour — a
    // future fix that ties listener cleanup to router lifecycle (instead
    // of only provider unmount) would flip this assertion.
    expect(pagehideListeners()).toBe(ITERATIONS);

    // Now cleanup all providers — listeners should drain.
    for (const unmount of cleanupHandles) {
      unmount();
    }

    // After unmount, every pagehide listener must be released.
    expect(pagehideListeners()).toBe(0);
  }, 60_000);

  // audit-2026-05-17 §7 P1 #4 — rapid back/forward via popstate. The
  // S1 test exercises sequential `router.navigate(...)` calls (which
  // dispatch via the FSM directly); browser-driven back/forward uses
  // the `popstate` event path with different timing — popstate may
  // arrive before rAF commits. Without a browser-plugin in the
  // scroll-restore loop we cannot reach `popstate` end-to-end, so this
  // variant simulates the burst by emitting alternating navigations
  // (forward/back/forward/back via traverse-style navigation through
  // the same routes) and asserts the cache key set stays
  // well-formed — no `undefined` segments, no duplicate entries.
  it("S3 — 50 rapid alternating navigations — sessionStorage keys stay well-formed", async () => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });

    const router = createStressRouter(8);

    await router.start("/route0");

    const { unmount } = render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    // 50 alternating navigations stress the capture path with rapid
    // route flips (a-b-a-b-a-b...). The leave-event listener writes
    // the previous route's scroll position to sessionStorage for each
    // flip; the post-rAF restore reads back. A regression where the
    // key gets corrupted under burst (e.g. `keyOf` reading a stale
    // state, a key derived from the bags instead of the path) shows as keys
    // containing `undefined`.
    for (let i = 0; i < 50; i++) {
      const target = i % 2 === 0 ? "route1" : "route2";

      Object.defineProperty(globalThis, "scrollY", {
        value: i * 13,
        configurable: true,
      });

      await router.navigate(target).catch(() => {});
    }

    // Inspect the sessionStorage state directly.
    const raw = sessionStorage.getItem("real-router:scroll");

    expect(raw).not.toBeNull();

    const stored = JSON.parse(raw!) as Record<string, number>;
    const keys = Object.keys(stored);

    expect(keys.length).toBeGreaterThan(0);

    // Lock the key shape: the printed location, `state.path` (#1923). No
    // `undefined` or `null` segments; every key is a path (the alternating
    // burst touches route1 and route2 specifically, plus the initial route0
    // captured on the first leave).
    for (const key of keys) {
      expect(key).not.toContain("undefined");
      expect(key).not.toContain("null");
      expect(key).toMatch(/^\/route\d+$/);
    }

    unmount();
    router.stop();
  }, 60_000);
});
