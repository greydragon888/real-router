import { Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { describe, it, expect } from "vitest";

import { injectRoute } from "../../src/functions/injectRoute";
import { provideRealRouter } from "../../src/providers";
import { createStressRouter, takeHeapSnapshot, MB } from "./helpers";

describe("factory reuse with N distinct routers (Angular)", () => {
  it("200 different createRouter instances — each disposed+dropped independently", async () => {
    @Component({ template: "" })
    class Consumer {
      route = injectRoute();
    }

    const ITERATIONS = 200;
    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < ITERATIONS; i++) {
      const router = createStressRouter(5);

      await router.start("/route0");

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [Consumer],
        providers: [provideRealRouter(router)],
      });

      const fixture = TestBed.createComponent(Consumer);

      fixture.detectChanges();

      expect(fixture.componentInstance.route.routeState().route.name).toBe(
        "route0",
      );

      // Destroy the fixture and dispose the router inside the loop, so no
      // router is reachable from the test at the reading.
      fixture.destroy();
      router.dispose();
    }

    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md). The TestBed module of each cycle
    // dominates the reading, and a registry keeping every router stays under
    // it; memory-mount-unmount Pattern C catches a kept router.
    const heapAfter = takeHeapSnapshot();

    expect(heapAfter - heapBefore).toBeLessThan(40 * MB);
  }, 60_000);

  it("100 routers running concurrently — independent state transitions", async () => {
    const routers = Array.from({ length: 100 }, () => createStressRouter(5));

    await Promise.all(routers.map((r, i) => r.start(`/route${(i % 4) + 1}`)));

    await Promise.all(
      routers.map(async (r, i) => {
        const target = `route${i % 5}`;

        if (r.getState()?.name !== target) {
          await r.navigate(target);
        }
      }),
    );

    for (const [i, router] of routers.entries()) {
      expect(router.getState()?.name).toBe(`route${i % 5}`);
    }

    for (const router of routers) {
      router.stop();
    }
  }, 60_000);
});
