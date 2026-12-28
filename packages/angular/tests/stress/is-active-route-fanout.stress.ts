import { Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { injectIsActiveRoute } from "../../src/functions/injectIsActiveRoute";
import { provideRealRouter } from "../../src/providers";
import {
  MB,
  countLiveSubscriptions,
  createStressRouter,
  mountInEnvironment,
  takeHeapSnapshot,
} from "./helpers";

import type { Router } from "@real-router/core";

/**
 * Closes review §7.2 (MED gap) — `injectIsActiveRoute` fanout with 100
 * consumers subscribing to different `(routeName, params)` combos.
 *
 * The function goes through `createActiveSource`; with `params` it takes
 * the slow path, a cached `createActiveRouteSource` keyed by the route name,
 * `canonicalJson(params)`, `canonicalJson(search)` and the options → N
 * consumers of the same key
 * share one router subscription; N consumers of distinct keys allocate N
 * separate sources but each is independently torn down on DestroyRef.
 *
 * Scenarios:
 *   (a) 100 components × distinct params → 100 cached sources, all
 *       cleaned on TestBed teardown.
 *   (b) 100 components × same params → 1 cached source shared.
 *   (c) Rapid mount/unmount under 50 navigations → no listener leak,
 *       Signal values transition correctly per consumer.
 */
function readActive(host: HTMLElement): boolean[] {
  return Array.from(
    host.querySelectorAll("div"),
    (div) => div.textContent.trim() === "true",
  );
}

describe("injectIsActiveRoute fanout stress", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(20);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("(a) 100 distinct (routeName, params) consumers in one fixture — one subscription per key, all released", () => {
    @Component({
      template: `
        @for (i of items; track i) {
          <div>{{ isActive(i) }}</div>
        }
      `,
    })
    class FanoutHost {
      items = Array.from({ length: 100 }, (_, i) => i);
      private readonly signals = this.items.map((i) =>
        injectIsActiveRoute(
          `route${i % 20}`,
          // Distinct params per consumer to defeat the cache.
          { idx: String(i) },
        ),
      );

      isActive(i: number): boolean {
        return this.signals[i]();
      }
    }

    const live = countLiveSubscriptions(router);

    TestBed.configureTestingModule({
      imports: [FanoutHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(FanoutHost);

    const heapBefore = takeHeapSnapshot();

    fixture.detectChanges();

    const heapAfter = takeHeapSnapshot();

    // One cached source per distinct key, each with a router subscription of
    // its own, and the provider's; the consumers of route0 read `true`.
    expect(live()).toBe(101);
    expect(readActive(fixture.nativeElement as HTMLElement)).toStrictEqual(
      Array.from({ length: 100 }, (_, i) => i % 20 === 0),
    );
    // A throughput ceiling on mounting the 100 consumers, max(8–10× the
    // healthy maximum, 256 KB) over the whole stress suite (root CLAUDE.md).
    expect(heapAfter - heapBefore).toBeLessThan(4 * MB);

    fixture.destroy();

    expect(live()).toBe(1);

    TestBed.resetTestingModule();

    expect(live()).toBe(0);
  });

  it("(b) 100 consumers of the SAME (routeName, params) — cached source shared", async () => {
    @Component({
      template: `
        @for (i of items; track i) {
          <div>{{ isActive(i) }}</div>
        }
      `,
    })
    class SharedHost {
      items = Array.from({ length: 100 }, (_, i) => i);
      private readonly signals = this.items.map(() =>
        // SAME args → cached source reused 100×.
        injectIsActiveRoute("route5", { id: "5" }),
      );

      isActive(i: number): boolean {
        return this.signals[i]();
      }
    }

    const live = countLiveSubscriptions(router);

    TestBed.configureTestingModule({
      imports: [SharedHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(SharedHost);

    fixture.detectChanges();

    // The provider's and the one of the shared source.
    expect(live()).toBe(2);

    const divs: NodeListOf<HTMLDivElement> =
      fixture.nativeElement.querySelectorAll("div");

    // All 100 signals should be 'false' (current route is route0, not
    // route5). They share one router subscription via the cached source.
    for (const div of divs) {
      expect(div.textContent.trim()).toBe("false");
    }

    // Navigate to route5 — every signal updates to 'true'.
    await router.navigate("route5");
    fixture.detectChanges();

    for (const div of divs) {
      expect(div.textContent.trim()).toBe("true");
    }

    fixture.destroy();

    expect(live()).toBe(1);

    TestBed.resetTestingModule();

    expect(live()).toBe(0);
  }, 30_000);

  it("(c) 50 mount/unmount cycles × 50 consumers each — every cycle releases its subscriptions, signals read the route", () => {
    @Component({
      template: `
        @for (i of items; track i) {
          <div>{{ isActive(i) }}</div>
        }
      `,
    })
    class CycleHost {
      items = Array.from({ length: 50 }, (_, i) => i);
      private readonly signals = this.items.map((i) =>
        injectIsActiveRoute(`route${i % 20}`, { k: String(i) }),
      );

      isActive(i: number): boolean {
        return this.signals[i]();
      }
    }

    const live = countLiveSubscriptions(router);
    const heapBefore = takeHeapSnapshot();

    for (let cycle = 0; cycle < 50; cycle++) {
      const host = mountInEnvironment(CycleHost, [provideRealRouter(router)]);

      expect(live()).toBe(51);
      expect(readActive(host.element)).toStrictEqual(
        Array.from({ length: 50 }, (_, i) => i % 20 === 0),
      );

      host.destroy();
    }

    const heapAfter = takeHeapSnapshot();

    expect(live()).toBe(0);
    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md); the count above holds the release.
    expect(heapAfter - heapBefore).toBeLessThan(14 * MB);
  }, 60_000);

  it("(d) 100 fanout consumers × 5 navigations — exactly the consumers of the active route read 'true'", async () => {
    @Component({
      template: `
        @for (i of items; track i) {
          <div [attr.data-i]="i">{{ isActive(i) }}</div>
        }
      `,
    })
    class FanoutNav {
      // 20 consumers per routeN (0..4), all on the router's shared name
      // selector.
      items = Array.from({ length: 100 }, (_, i) => i);
      private readonly signals = this.items.map((i) =>
        injectIsActiveRoute(`route${i % 5}`),
      );

      isActive(i: number): boolean {
        return this.signals[i]();
      }
    }

    TestBed.configureTestingModule({
      imports: [FanoutNav],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(FanoutNav);

    fixture.detectChanges();

    // 5 navigations across route0..route4 in round-robin order. At each
    // step, all consumers targeting the active route render 'true', all
    // others 'false'. Use offset to ensure each iteration moves to a different route
    // (avoids SAME_STATES error on the first iteration since start was
    // at route0).
    for (let i = 1; i <= 5; i++) {
      const targetIndex = i % 5;
      const target = `route${targetIndex}`;

      if (router.getState()?.name !== target) {
        await router.navigate(target);
      }

      fixture.detectChanges();

      const divs: NodeListOf<HTMLDivElement> =
        fixture.nativeElement.querySelectorAll("div");

      let activeCount = 0;
      let inactiveCount = 0;

      for (const div of divs) {
        const idx = Number(div.dataset.i);
        const consumerRoute = idx % 5;
        const expected = consumerRoute === targetIndex ? "true" : "false";

        expect(div.textContent.trim()).toBe(expected);

        if (expected === "true") {
          activeCount += 1;
        } else {
          inactiveCount += 1;
        }
      }

      // Each routeN has exactly 20 consumers (100 / 5).
      expect(activeCount).toBe(20);
      expect(inactiveCount).toBe(80);
    }

    fixture.destroy();
  }, 30_000);
});
