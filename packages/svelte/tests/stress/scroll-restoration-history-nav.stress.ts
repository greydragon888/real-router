// Programmatic `router.navigate(...)` is not the only way in: users navigate
// back/forward through `history.back()` / `history.forward()`, which reach the
// router as `popstate` through browser-plugin. With scroll restoration on,
// every traversal must land on the location the browser shows, and
// `history.scrollRestoration` must stay "manual" — a flip would hand restoring
// back to the browser.

import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { render } from "@testing-library/svelte";
import { flushSync, tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import RouterProviderScrollTest from "../helpers/RouterProviderScrollTest.svelte";
import { MB, forceGC, getHeapUsedBytes } from "./helpers";

import type { Router } from "@real-router/core";

// jsdom traverses history in a task of its own, and a traversal may land a
// task later than the one that asked for it. Wait until the URL reaches
// `path`, then let the router process the popstate on microtasks.
async function waitForTraversal(path: string): Promise<void> {
  for (let i = 0; i < 50 && location.pathname !== path; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }

  await tick();
  flushSync();
}

describe("Stress: scroll restoration + history.back/forward", () => {
  let router: Router;
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    sessionStorage.clear();
    history.scrollRestoration = "auto";
    // jsdom runs a requestAnimationFrame callback a frame later — stub it so
    // the scroll-restore utility's rAF-batched restore path runs synchronously.
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });

    router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "page1", path: "/page1" },
        { name: "page2", path: "/page2" },
        { name: "page3", path: "/page3" },
        { name: "page4", path: "/page4" },
      ],
      { defaultRoute: "home" },
    );
    router.usePlugin(browserPluginFactory());
    await router.start("/");
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    try {
      router.stop();
    } catch {
      // already stopped
    }
    sessionStorage.clear();
    history.scrollRestoration = "auto";
    vi.unstubAllGlobals();
    consoleError.mockRestore();
  });

  it("history.back/forward × 50 cycles — bounded heap, history.scrollRestoration stays 'manual'", async () => {
    forceGC();
    const baseline = getHeapUsedBytes();

    render(RouterProviderScrollTest, {
      props: { router, scrollRestoration: { mode: "restore" } },
    });
    flushSync();

    expect(history.scrollRestoration).toBe("manual");

    // Pre-populate history with a chain of 5 navigations so back/forward
    // has somewhere to go.
    for (const name of ["page1", "page2", "page3", "page4"]) {
      await router.navigate(name).catch(() => undefined);
      await tick();
      flushSync();
    }

    // 50 cycles of back-then-forward exercises both popstate directions
    // through the FSM. Each direction triggers either capture (on leave)
    // or restore (on enter); listeners must not accumulate.
    for (let cycle = 0; cycle < 50; cycle++) {
      history.back();
      await waitForTraversal("/page3");

      expect(location.pathname).toBe("/page3");
      expect(router.getState()?.path).toBe("/page3");

      history.forward();
      await waitForTraversal("/page4");

      expect(location.pathname).toBe("/page4");
      expect(router.getState()?.path).toBe("/page4");
    }

    forceGC();
    const finalHeap = getHeapUsedBytes();

    // Throughput guard: one live RouterProvider over 100 popstate
    // navigations, and a per-navigation closure left on the live router is too
    // small for the reading to resolve at this count. The bound is max(8–10×
    // the healthy maximum, 256 KB) over the whole stress suite (root
    // CLAUDE.md).
    expect(finalHeap - baseline).toBeLessThan(10 * MB);
    // Mode must NOT flip back to "auto" mid-session — popstate handlers in
    // browser-plugin must not toggle it.
    expect(history.scrollRestoration).toBe("manual");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("rapid 20 back/forward bursts with no settle between — RouterProvider stays stable", async () => {
    render(RouterProviderScrollTest, {
      props: { router, scrollRestoration: { mode: "restore" } },
    });
    flushSync();

    // Build history.
    for (const name of ["page1", "page2", "page3"]) {
      await router.navigate(name).catch(() => undefined);
      await tick();
      flushSync();
    }

    // Fire 20 history operations without awaiting between: jsdom queues each
    // traversal, and the router processes them one after another.
    for (let i = 0; i < 20; i++) {
      if (i % 2 === 0) {
        history.back();
      } else {
        history.forward();
      }
    }

    // Single deep drain to absorb the burst.
    for (let i = 0; i < 30; i++) {
      await Promise.resolve();
    }

    await tick();
    flushSync();
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Where the burst ends is jsdom's order of traversals; what the router
    // owes is to settle on the location the browser shows.
    expect(router.getState()?.path).toBe(location.pathname);
    // history mode must not have flipped under burst — manual override
    // must survive a sequence of synthetic popstate events.
    expect(history.scrollRestoration).toBe("manual");
    expect(consoleError).not.toHaveBeenCalled();
  });
});
