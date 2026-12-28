import {
  Component,
  createComponent,
  createEnvironmentInjector,
  EnvironmentInjector,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { getTransitionSource } from "@real-router/sources";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { RouteView } from "../../src/components/RouteView";
import { injectRoute } from "../../src/functions/injectRoute";
import { injectRouteNode } from "../../src/functions/injectRouteNode";
import { injectRouterTransition } from "../../src/functions/injectRouterTransition";
import { provideRealRouter } from "../../src/providers";
import {
  countLiveSubscriptions,
  createStressRouter,
  mountInEnvironment,
  takeHeapSnapshot,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";

describe("mount/unmount subscription lifecycle (Angular)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(50);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("mount/unmount injectRouteNode × 200 — every cycle releases its router subscription", () => {
    @Component({ template: "" })
    class NodeConsumer {
      route = injectRouteNode("route0");
    }

    const live = countLiveSubscriptions(router);
    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 200; i++) {
      const consumer = mountInEnvironment(NodeConsumer, [
        provideRealRouter(router),
      ]);

      // The provider and the consumer's node source.
      expect(live()).toBe(2);

      consumer.destroy();
    }

    const heapAfter = takeHeapSnapshot();

    expect(live()).toBe(0);
    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md); the count above holds the release.
    expect(heapAfter - heapBefore).toBeLessThan(14 * MB);
  });

  it("mount/unmount injectRoute × 200 — every cycle releases its router subscriptions", () => {
    @Component({ template: "" })
    class RouteConsumer {
      route = injectRoute();
    }

    const live = countLiveSubscriptions(router);
    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 200; i++) {
      const consumer = mountInEnvironment(RouteConsumer, [
        provideRealRouter(router),
      ]);

      // The provider's, its ROUTE's and the consumer's sync-commit source.
      expect(live()).toBe(3);

      consumer.destroy();
    }

    const heapAfter = takeHeapSnapshot();

    expect(live()).toBe(0);
    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md); the count above holds the release.
    expect(heapAfter - heapBefore).toBeLessThan(3.5 * MB);
  });

  it("mount/unmount injectRouterTransition × 200 — every cycle releases its transition subscription", () => {
    @Component({ template: "" })
    class TransitionConsumer {
      transition = injectRouterTransition();
    }

    const live = countLiveSubscriptions(getTransitionSource(router));
    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 200; i++) {
      const consumer = mountInEnvironment(TransitionConsumer, [
        provideRealRouter(router),
      ]);

      expect(live()).toBe(1);

      consumer.destroy();
    }

    const heapAfter = takeHeapSnapshot();

    expect(live()).toBe(0);
    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md); the count above holds the release.
    expect(heapAfter - heapBefore).toBeLessThan(2 * MB);
  });

  // The application stays, as it does when a view nested in a page comes and
  // goes with it.
  it("mount/unmount route-view × 2000 in one application — nothing keeps a view that is gone", () => {
    const live = countLiveSubscriptions(router);
    const environmentInjector = createEnvironmentInjector(
      [provideRealRouter(router)],
      TestBed.inject(EnvironmentInjector),
    );
    const mounted = new Set<number>();
    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 2000; i++) {
      const view = createComponent(RouteView, { environmentInjector });

      view.changeDetectorRef.detectChanges();
      mounted.add(live());
      view.destroy();
    }

    const heapAfter = takeHeapSnapshot();

    // The provider's and the source of the view; the first of them stays.
    expect([...mounted]).toStrictEqual([2]);
    expect(live()).toBe(1);
    // Catches a destroyed view that the provider's set of outlets keeps. The
    // line sits between max(3× the healthy maximum, 256 KB) and a third of the
    // delta with that leak in, over the whole stress suite (root CLAUDE.md).
    expect(heapAfter - heapBefore).toBeLessThan(7 * MB);

    environmentInjector.destroy();

    expect(live()).toBe(0);
  });

  it("50 components mount → navigate x10 → unmount → remount → navigate x10", async () => {
    @Component({ template: "" })
    class Consumer {
      route = injectRouteNode("");
    }

    TestBed.configureTestingModule({
      imports: [Consumer],
      providers: [provideRealRouter(router)],
    });
    const fixtures = Array.from({ length: 50 }, () =>
      TestBed.createComponent(Consumer),
    );

    fixtures.forEach((f) => {
      f.detectChanges();
    });

    for (let i = 0; i < 10; i++) {
      await router.navigate(`route${i + 1}`);
    }

    const finalNameBeforeUnmount =
      fixtures[0].componentInstance.route.routeState().route?.name;

    expect(finalNameBeforeUnmount).toBe("route10");

    fixtures.forEach((f) => {
      f.destroy();
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [Consumer],
      providers: [provideRealRouter(router)],
    });
    const fixtures2 = Array.from({ length: 50 }, () =>
      TestBed.createComponent(Consumer),
    );

    fixtures2.forEach((f) => {
      f.detectChanges();
    });

    await router.navigate("route5");

    expect(fixtures2[0].componentInstance.route.routeState().route?.name).toBe(
      "route5",
    );
    expect(fixtures2[49].componentInstance.route.routeState().route?.name).toBe(
      "route5",
    );

    fixtures2.forEach((f) => {
      f.destroy();
    });
  });

  it("router stop/restart while components mounted — signals update post-restart", async () => {
    @Component({ template: "" })
    class RestartConsumer {
      route = injectRouteNode("");
    }

    TestBed.configureTestingModule({
      imports: [RestartConsumer],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(RestartConsumer);

    fixture.detectChanges();

    await router.navigate("route1");

    expect(fixture.componentInstance.route.routeState().route?.name).toBe(
      "route1",
    );

    router.stop();
    await router.start("/route0");

    await router.navigate("route2");

    expect(fixture.componentInstance.route.routeState().route?.name).toBe(
      "route2",
    );

    fixture.destroy();
  });
});
