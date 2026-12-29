import { Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { injectRoute } from "../../src/functions/injectRoute";
import { injectRouteNode } from "../../src/functions/injectRouteNode";
import { provideRealRouter } from "../../src/providers";
import {
  countLiveSubscriptions,
  createStressRouter,
  mountInEnvironment,
  takeHeapSnapshot,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";

describe("listener leak stress (Angular)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(20);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("10000 navigate cycles with stable component — listener count bounded", async () => {
    @Component({ template: "" })
    class Consumer {
      route = injectRouteNode("");
    }

    const live = countLiveSubscriptions(router);

    TestBed.configureTestingModule({
      imports: [Consumer],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(Consumer);

    fixture.detectChanges();

    // The provider and the consumer's node source.
    expect(live()).toBe(2);

    const routeNames = Array.from({ length: 20 }, (_, i) => `route${i}`);
    const navigateRoundRobin = async (navigations: number): Promise<void> => {
      for (let i = 0; i < navigations; i++) {
        const target = routeNames[i % routeNames.length];

        if (router.getState()?.name !== target) {
          await router.navigate(target);
        }
      }
    };

    // The warm-up pays the one-time costs of the path, so the reading holds
    // what the measured navigations keep.
    await navigateRoundRobin(1000);

    const heapBefore = takeHeapSnapshot();

    await navigateRoundRobin(10_000);

    const heapAfter = takeHeapSnapshot();

    expect(live()).toBe(2);
    // Catches a consumer that keeps every route it is handed, as a source
    // bridge pushing each snapshot into a list does. The line sits between
    // max(3× the healthy maximum, 256 KB) and a third of the delta with the
    // snapshots kept, both over the whole stress suite (root CLAUDE.md).
    expect(heapAfter - heapBefore).toBeLessThan(MB / 2);

    fixture.destroy();

    // The provider's.
    expect(live()).toBe(1);
  }, 120_000);

  it("500 inject cycles, each in an environment of its own — no listener accumulation", async () => {
    @Component({ template: "" })
    class Consumer {
      route = injectRoute();
    }

    const live = countLiveSubscriptions(router);
    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 500; i++) {
      const consumer = mountInEnvironment(Consumer, [
        provideRealRouter(router),
      ]);

      // The provider's, its ROUTE's and the consumer's sync-commit source.
      expect(live()).toBe(3);

      const target = `route${i % 20}`;

      if (router.getState()?.name !== target) {
        await router.navigate(target);
      }

      consumer.destroy();
    }

    const heapAfter = takeHeapSnapshot();

    expect(live()).toBe(0);
    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md); the count above holds the release.
    expect(heapAfter - heapBefore).toBeLessThan(10 * MB);
  }, 60_000);
});
