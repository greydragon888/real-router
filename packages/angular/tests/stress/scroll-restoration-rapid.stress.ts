import { Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { provideRealRouter } from "../../src/providers";
import {
  MB,
  countLiveListeners,
  countLiveSubscriptions,
  createStressRouter,
  mountInEnvironment,
  takeHeapSnapshot,
} from "./helpers";

import type { Router } from "@real-router/core";

@Component({ template: "" })
class Host {
  readonly mounted = true;
}

/**
 * Runs every animation frame at once, so each navigation's scroll settles
 * before the next one starts and the next leave captures its position — the
 * capture is skipped while a frame is pending. jsdom implements no
 * `scrollTo`.
 */
function settleFramesSynchronously(): void {
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback): number => {
    cb(0);

    return 0;
  });
  vi.stubGlobal("scrollTo", () => {});
}

/**
 * Closes review §7.1 #10 (HIGH gap) — `scrollRestoration` stress with rapid
 * pushState. The utility:
 *   - subscribes to every router transition
 *   - writes positions to sessionStorage (write-through cache) on leave
 *   - reads positions back on back/traverse navigations
 *
 * The original audit flagged "quota-related leaks" and "1000 navigations +
 * capture/restore" as the missing scenarios. We verify:
 *
 *   1. 1000 sequential navigations under `mode: "restore"` — sessionStorage
 *      holds one position per route.
 *   2. Rapid mount/unmount of the provider — each unmount must restore
 *      `history.scrollRestoration` and remove the pagehide listener.
 *   3. pagehide event after destroy — handler is unregistered, no leak.
 */
describe("scrollRestoration stress — rapid pushState", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(50);
    await router.start("/route0");
    try {
      sessionStorage.clear();
    } catch {
      // The host's sessionStorage may throw (quota, security); ignore it.
    }
  });

  afterEach(() => {
    router.stop();
    vi.unstubAllGlobals();
    try {
      sessionStorage.clear();
    } catch {
      // ignore
    }
  });

  it("1000 sequential navigations with restore mode — sessionStorage holds one position per route", async () => {
    settleFramesSynchronously();
    TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        provideRealRouter(router, {
          scrollRestoration: { mode: "restore" },
        }),
      ],
    });
    const fixture = TestBed.createComponent(Host);

    fixture.detectChanges();

    const routeNames = Array.from({ length: 50 }, (_, i) => `route${i}`);

    for (let i = 0; i < 1000; i++) {
      const target = routeNames[i % routeNames.length];

      if (router.getState()?.name !== target) {
        await router.navigate(target);
      }
    }

    // Every leave captured its position, keyed by `name:canonicalParams`, so
    // the 50 routes leave 50 keys however often they were visited. The map
    // is bounded by the keys, not by the navigations, which leaves a heap
    // reading here nothing to discriminate.
    const parsed = JSON.parse(
      sessionStorage.getItem("real-router:scroll") ?? "{}",
    ) as Record<string, number>;

    expect(Object.keys(parsed)).toHaveLength(50);

    fixture.destroy();
  }, 90_000);

  it("100 mount/unmount cycles — each teardown restores history.scrollRestoration and removes its listeners", () => {
    // Set explicitly: a utility left alive by an earlier test would keep
    // "manual", and a restore to it would pass unseen.
    history.scrollRestoration = "auto";

    const pagehide = countLiveListeners(globalThis, "pagehide");
    const live = countLiveSubscriptions(router);
    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 100; i++) {
      const host = mountInEnvironment(Host, [
        provideRealRouter(router, {
          scrollRestoration: { mode: "restore" },
        }),
      ]);

      expect(history.scrollRestoration).toBe("manual");
      expect(pagehide()).toBe(1);
      // The provider's and the utility's.
      expect(live()).toBe(2);

      // Destroying the environment runs the utility's DestroyRef teardown.
      host.destroy();

      expect(history.scrollRestoration).toBe("auto");
    }

    const heapAfter = takeHeapSnapshot();

    expect(pagehide()).toBe(0);
    expect(live()).toBe(0);
    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md); the counts above hold the release.
    expect(heapAfter - heapBefore).toBeLessThan(6 * MB);
  });

  it("pagehide event after destroy is a no-op (no exception, no sessionStorage write)", () => {
    TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        provideRealRouter(router, {
          scrollRestoration: { mode: "restore" },
        }),
      ],
    });
    const fixture = TestBed.createComponent(Host);

    fixture.detectChanges();
    fixture.destroy();

    // Tear down the EnvironmentInjector — DestroyRef hooks fire here, the
    // utility unregisters its pagehide handler. fixture.destroy() alone is
    // not enough for environment-level providers.
    TestBed.resetTestingModule();

    // Capture sessionStorage state after teardown.
    const before = sessionStorage.getItem("real-router:scroll");

    // Dispatch pagehide — if the listener wasn't removed, it would write
    // to sessionStorage. The utility unregisters its handler in destroy(),
    // so the storage must remain unchanged.
    globalThis.dispatchEvent(
      new PageTransitionEvent("pagehide", { persisted: false }),
    );

    const after = sessionStorage.getItem("real-router:scroll");

    expect(after).toBe(before);
  });

  it("200 navigations under mode='top' — leave positions are still stored, one per route", async () => {
    // mode: "top" scrolls every entry to the top, and still captures each
    // leave position for back/traverse.
    settleFramesSynchronously();
    TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        provideRealRouter(router, { scrollRestoration: { mode: "top" } }),
      ],
    });
    const fixture = TestBed.createComponent(Host);

    fixture.detectChanges();

    const routeNames = Array.from({ length: 50 }, (_, i) => `route${i}`);

    for (let i = 0; i < 200; i++) {
      const target = routeNames[i % routeNames.length];

      if (router.getState()?.name !== target) {
        await router.navigate(target);
      }
    }

    const parsed = JSON.parse(
      sessionStorage.getItem("real-router:scroll") ?? "{}",
    ) as Record<string, number>;

    expect(Object.keys(parsed)).toHaveLength(50);

    fixture.destroy();
  }, 60_000);

  it("mode='native' — pagehide listener and sessionStorage are not touched", () => {
    sessionStorage.setItem("real-router:scroll", "{}");

    TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        provideRealRouter(router, { scrollRestoration: { mode: "native" } }),
      ],
    });
    const fixture = TestBed.createComponent(Host);

    fixture.detectChanges();

    // Native mode = no subscribe, no pagehide listener. Dispatch pagehide
    // — sessionStorage must stay verbatim at our seed.
    globalThis.dispatchEvent(
      new PageTransitionEvent("pagehide", { persisted: false }),
    );

    expect(sessionStorage.getItem("real-router:scroll")).toBe("{}");

    fixture.destroy();
  });
});
