// Closes review §7.1 #10 (MED): scrollRestoration + rapid pushState.
//
// `createScrollRestoration` captures scroll position before each leave
// transition (keyed by the printed location, `state.path`) and restores on enter.
// Risk: 100+ navigations in quick succession could (a) leak per-route
// snapshots in sessionStorage, (b) overflow the per-call subscription cost,
// (c) thrash history.scrollRestoration mode flips.
//
// Stress: 100 rapid navigations with mode="restore"; bounded heap; no
// uncaught errors; history.scrollRestoration stays "manual" throughout.

import { cleanup, render } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import RouterProviderScrollTest from "../helpers/RouterProviderScrollTest.svelte";
import { MB, createStressRouter, forceGC, getHeapUsedBytes } from "./helpers";

import type { Router } from "@real-router/core";

describe("Stress: scrollRestoration + rapid pushState", () => {
  let router: Router;
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    sessionStorage.clear();
    history.scrollRestoration = "auto";
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });
    // Route surface: 20 routes for round-robin.
    router = createStressRouter(20);
    await router.start("/route0");
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    try {
      router.stop();
    } catch {
      // tests may stop manually
    }
    sessionStorage.clear();
    history.scrollRestoration = "auto";
    vi.unstubAllGlobals();
    consoleError.mockRestore();
  });

  it("100 rapid navs with mode='restore' — bounded heap, history.scrollRestoration stable", async () => {
    forceGC();
    const baseline = getHeapUsedBytes();

    render(RouterProviderScrollTest, {
      props: { router, scrollRestoration: { mode: "restore" } },
    });
    flushSync();

    expect(history.scrollRestoration).toBe("manual");

    for (let i = 0; i < 100; i++) {
      const target = `route${i % 20}`;

      await router.navigate(target).catch(() => undefined);
      flushSync();
    }

    forceGC();
    const finalHeap = getHeapUsedBytes();

    // Throughput guard: one live RouterProvider over 100 navigations, and a
    // per-navigation closure left on the live router is too small for the
    // reading to resolve at this count. The bound is max(8–10× the healthy
    // maximum, 256 KB) over the whole stress suite (root CLAUDE.md).
    expect(finalHeap - baseline).toBeLessThan(7 * MB);
    // history mode must not flip during rapid navigation.
    expect(history.scrollRestoration).toBe("manual");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("50 mount/unmount cycles with scrollRestoration — bounded heap, mode flips back to 'auto'", async () => {
    let i = 0;
    const cycle = async (): Promise<void> => {
      const { unmount } = render(RouterProviderScrollTest, {
        props: { router, scrollRestoration: { mode: "restore" } },
      });

      flushSync();

      expect(history.scrollRestoration).toBe("manual");

      // Couple of navigations per mount.
      await router.navigate(`route${i % 20}`).catch(() => undefined);
      flushSync();
      await router.navigate(`route${(i + 1) % 20}`).catch(() => undefined);
      flushSync();
      i++;

      unmount();
      // The testing library holds every container until cleanup(), and the
      // reading would hold them too.
      cleanup();

      expect(history.scrollRestoration).toBe("auto");
    };

    // The first cycles pay the path's one-off costs, which no later cycle
    // repeats.
    for (let w = 0; w < 10; w++) {
      await cycle();
    }

    forceGC();
    const baseline = getHeapUsedBytes();

    for (let n = 0; n < 50; n++) {
      await cycle();
    }

    forceGC();
    const finalHeap = getHeapUsedBytes();

    // Throughput guard: the router lives across the loop, but a utility left
    // subscribed leaves closures too small for the reading to resolve at this
    // count. The in-loop mode checks hold the teardown, and so does
    // tests/functional/RouterProvider.scroll.test.ts. The bound is max(8–10×
    // the healthy maximum, 256 KB) over the whole stress suite (root
    // CLAUDE.md).
    expect(finalHeap - baseline).toBeLessThan(3 * MB);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("100 navigations over 20 routes — one stored position per printed location, the last it was left at", async () => {
    render(RouterProviderScrollTest, {
      props: { router, scrollRestoration: { mode: "restore" } },
    });
    flushSync();

    for (let i = 0; i < 100; i++) {
      const target = `route${i % 20}`;

      await router.navigate(target).catch(() => undefined);
      flushSync();
      // The page scrolls after each navigation; the next one captures it.
      Object.defineProperty(globalThis, "scrollY", {
        value: i * 10,
        writable: true,
        configurable: true,
      });
    }

    // route<k> is last left on navigation k + 81, which reads the position
    // set after navigation k + 80; route19, live at the end, was last left
    // on navigation 80. The store is keyed by location, so 100 navigations
    // over 20 routes leave 20 entries.
    const expected: Record<string, number> = {};

    for (let k = 0; k < 19; k++) {
      expected[`/route${k}`] = (k + 80) * 10;
    }

    expected["/route19"] = 790;

    expect(
      JSON.parse(sessionStorage.getItem("real-router:scroll") ?? "{}"),
    ).toStrictEqual(expected);
    expect(consoleError).not.toHaveBeenCalled();
  });
});
