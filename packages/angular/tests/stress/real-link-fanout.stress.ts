import { Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RealLink } from "../../src/directives/RealLink";
import { RealLinkActive } from "../../src/directives/RealLinkActive";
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
 * Closes review §7.1 #17 (HIGH gap) + #13 (MED gap) — RealLink /
 * RealLinkActive directive stress.
 *
 * The JIT-mode caveat (CLAUDE.md "Coverage Ceiling") restricts signal-input
 * bindings: with `<a [realLink]="value">` templates Angular throws NG0303
 * because the JIT compiler does not recognize signal-based `input()` as a
 * bindable property. We work around this by using **static templates** —
 * directives operate on their default inputs (`routeName=""` etc.), which
 * exercises:
 *
 *   - `applyLinkA11y` mass-mount overhead
 *   - subscription lifecycle (`createActiveRouteSource` subscribe + destroy)
 *   - click handler swallowed-rejection path
 *   - DestroyRef teardown ordering when many instances unmount in one cycle
 *
 * What's NOT covered (AOT-only, documented limitation): routeName changing
 * mid-flight, hash-aware active state with a bound signal input.
 */
describe("RealLink / RealLinkActive directive fanout stress", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(20);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("(a) 100 <a realLink> elements + 100 navigations — bounded heap, all subscribed/cleaned", async () => {
    @Component({
      imports: [RealLink],
      template: `
        @for (i of items; track i) {
          <a realLink>Link {{ i }}</a>
        }
      `,
    })
    class LinkGrid {
      items = Array.from({ length: 100 }, (_, i) => i);
    }

    const live = countLiveSubscriptions(router);

    TestBed.configureTestingModule({
      imports: [LinkGrid],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(LinkGrid);

    fixture.detectChanges();

    // The 100 links share one cached source and its router subscription. The
    // provider has one of its own.
    expect(live()).toBe(2);

    const heapBefore = takeHeapSnapshot();
    const routeNames = Array.from({ length: 20 }, (_, i) => `route${i}`);

    for (let i = 0; i < 100; i++) {
      const target = routeNames[i % routeNames.length];

      if (router.getState()?.name !== target) {
        await router.navigate(target);
      }
    }

    const heapAfter = takeHeapSnapshot();

    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md); the count holds the subscription.
    expect(heapAfter - heapBefore).toBeLessThan(MB / 4);

    fixture.destroy();

    expect(live()).toBe(1);

    TestBed.resetTestingModule();

    expect(live()).toBe(0);
  }, 60_000);

  it("(b) 50 mount/unmount cycles with 50 anchors each — applyLinkA11y skip on <a> + clean teardown", () => {
    @Component({
      imports: [RealLink],
      template: `
        @for (i of items; track i) {
          <a realLink>Link {{ i }}</a>
        }
      `,
    })
    class LinkGrid {
      items = Array.from({ length: 50 }, (_, i) => i);
    }

    const live = countLiveSubscriptions(router);
    const mountOnce = (): void => {
      const grid = mountInEnvironment(LinkGrid, [provideRealRouter(router)]);
      const anchors = grid.element.querySelectorAll("a");

      expect(anchors).toHaveLength(50);
      // The 50 links share one cached source and its router subscription. The
      // provider has one of its own.
      expect(live()).toBe(2);

      // applyLinkA11y is invoked by RealLinkActive, NOT RealLink. RealLink
      // operates on a native <a> so role/tabindex must remain absent here —
      // this pins the directive's no-op behaviour against accidental cross-
      // contamination with RealLinkActive's a11y stamping.
      for (const a of anchors) {
        expect(a.hasAttribute("role")).toBe(false);
        expect(a.hasAttribute("tabindex")).toBe(false);
      }

      grid.destroy();
    };

    // The warm-up pays the one-time costs of the path, so the reading holds
    // what the measured cycles keep.
    for (let cycle = 0; cycle < 10; cycle++) {
      mountOnce();
    }

    const heapBefore = takeHeapSnapshot();

    for (let cycle = 0; cycle < 50; cycle++) {
      mountOnce();
    }

    const heapAfter = takeHeapSnapshot();

    expect(live()).toBe(0);
    // Catches a RealLink kept after its view is destroyed, as a module-level
    // list of subscribers keeps one. The line sits between max(3× the healthy
    // maximum, 256 KB) and a third of the delta with every directive kept,
    // both over the whole stress suite (root CLAUDE.md).
    expect(heapAfter - heapBefore).toBeLessThan(4.5 * MB);
  }, 60_000);

  it("(c) RealLinkActive on 100 <div> elements — applyLinkA11y stamps role/tabindex, idempotent across CD", () => {
    @Component({
      imports: [RealLinkActive],
      template: `
        @for (i of items; track i) {
          <div realLinkActive>Item {{ i }}</div>
        }
      `,
    })
    class ActiveGrid {
      items = Array.from({ length: 100 }, (_, i) => i);
    }

    TestBed.configureTestingModule({
      imports: [ActiveGrid],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(ActiveGrid);

    fixture.detectChanges();

    const divs: NodeListOf<HTMLDivElement> =
      fixture.nativeElement.querySelectorAll("div");

    expect(divs).toHaveLength(100);

    // applyLinkA11y stamps role + tabindex on injectable tags. 100 divs
    // → 100 stamped elements.
    for (const div of divs) {
      expect(div.getAttribute("role")).toBe("link");
      expect(div.getAttribute("tabindex")).toBe("0");
    }

    // Trigger 10 change detection cycles — directive's lifecycle hooks
    // must not re-stamp or overwrite (applyLinkA11y uses hasAttribute
    // guard).
    for (let i = 0; i < 10; i++) {
      fixture.detectChanges();
    }

    for (const div of divs) {
      expect(div.getAttribute("role")).toBe("link");
      expect(div.getAttribute("tabindex")).toBe("0");
    }

    fixture.destroy();
  });

  it("(d) Concurrent click handlers — 50 rapid clicks via dispatchEvent each reach router.navigate", async () => {
    @Component({
      imports: [RealLink],
      template: `
        @for (i of items; track i) {
          <a realLink>Link {{ i }}</a>
        }
      `,
    })
    class LinkGrid {
      items = Array.from({ length: 50 }, (_, i) => i);
    }

    TestBed.configureTestingModule({
      imports: [LinkGrid],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(LinkGrid);

    fixture.detectChanges();

    const anchors: NodeListOf<HTMLAnchorElement> =
      fixture.nativeElement.querySelectorAll("a");

    const navigateSpy = vi.spyOn(router, "navigate");

    // Dispatch 50 click events synchronously. Each anchor calls
    // router.navigate("") which rejects (empty routeName → buildPath
    // throws); the router hands no navigate rejection to the platform as
    // unhandled.
    for (const a of anchors) {
      const event = new MouseEvent("click", {
        button: 0,
        bubbles: true,
        cancelable: true,
      });

      a.dispatchEvent(event);
    }

    // Let the rejected navigations settle.
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Every click reached router.navigate.
    expect(navigateSpy).toHaveBeenCalledTimes(50);

    fixture.destroy();
  });

  it("(e) 100 RealLinkActive divs × 50 navigations — class toggle stays consistent, no leak", async () => {
    @Component({
      imports: [RealLinkActive],
      template: `
        @for (i of items; track i) {
          <div realLinkActive>Item {{ i }}</div>
        }
      `,
    })
    class ActiveGrid {
      items = Array.from({ length: 100 }, (_, i) => i);
    }

    const live = countLiveSubscriptions(router);

    TestBed.configureTestingModule({
      imports: [ActiveGrid],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(ActiveGrid);

    fixture.detectChanges();

    // The 100 directives share one cached source and its router subscription.
    // The provider has one of its own.
    expect(live()).toBe(2);

    const divs: NodeListOf<HTMLDivElement> =
      fixture.nativeElement.querySelectorAll("div");

    const heapBefore = takeHeapSnapshot();
    const routeNames = Array.from({ length: 20 }, (_, i) => `route${i}`);

    for (let i = 0; i < 50; i++) {
      const target = routeNames[i % routeNames.length];

      if (router.getState()?.name !== target) {
        await router.navigate(target);
      }
    }

    // realLinkActive is "" by default → updateClass early-returns → no
    // classes stamped. Locks the contract that a non-existent active
    // class name produces zero class side-effects.
    for (const div of divs) {
      expect(div.className).toBe("");
    }

    const heapAfter = takeHeapSnapshot();

    expect(live()).toBe(2);
    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md); the count holds the subscription.
    expect(heapAfter - heapBefore).toBeLessThan(MB / 4);

    fixture.destroy();

    expect(live()).toBe(1);

    TestBed.resetTestingModule();

    expect(live()).toBe(0);
  }, 60_000);
});
