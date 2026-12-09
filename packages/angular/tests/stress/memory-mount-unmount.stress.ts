/* eslint-disable @typescript-eslint/no-extraneous-class -- Angular test hosts use empty classes with @Component decorators */
import {
  Component,
  createComponent,
  createEnvironmentInjector,
  EnvironmentInjector,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { createRouter } from "@real-router/core";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { RouterErrorBoundary } from "../../src/components/RouterErrorBoundary";
import { injectRouteNode } from "../../src/functions/injectRouteNode";
import { injectRouterTransition } from "../../src/functions/injectRouterTransition";
import { provideRealRouter } from "../../src/providers";
import { createStressRouter, forceGC, getHeapUsedBytes } from "./helpers";

import type { Router, Route } from "@real-router/core";

const originalWrite = process.stdout.write.bind(process.stdout);

function logBaseline(
  pattern: string,
  iterations: number,
  deltaBytes: number,
  notes = "",
): void {
  const deltaKb = (deltaBytes / 1024).toFixed(1);
  const perIter = iterations > 0 ? (deltaBytes / iterations).toFixed(0) : "n/a";
  const line = `[memory-baseline] angular/${pattern} iters=${iterations} delta=${deltaKb}KB per-iter=${perIter}B ${notes}\n`;

  originalWrite(line);
}

function stabilizeHeap(): number {
  forceGC();
  forceGC();

  return getHeapUsedBytes();
}

describe("memory-mount-unmount baseline", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(10);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("Pattern A: injectRouterTransition × 4000 mount/unmount", () => {
    @Component({ template: "" })
    class TransitionConsumer {
      transition = injectRouterTransition();
    }

    // One environment for the whole loop, outside TestBed's module: TestBed
    // keeps every fixture it creates until the module resets, and the reading
    // would carry all of them.
    const environment = createEnvironmentInjector(
      [provideRealRouter(router)],
      TestBed.inject(EnvironmentInjector),
    );
    const mountOnce = (): void => {
      const consumer = createComponent(TransitionConsumer, {
        environmentInjector: environment,
      });

      consumer.changeDetectorRef.detectChanges();
      consumer.destroy();
    };
    const iterations = 4000;

    // The warm-up pays the one-time costs of the path, so the reading holds
    // when the test runs alone too.
    for (let i = 0; i < iterations; i++) {
      mountOnce();
    }

    const before = stabilizeHeap();

    for (let i = 0; i < iterations; i++) {
      mountOnce();
    }

    const after = stabilizeHeap();
    const delta = after - before;

    environment.destroy();
    logBaseline("transition-4000", iterations, delta);

    // Catches a consumer whose transition-source listener outlives its
    // unmount, as `sourceToSignal` without its unsubscribe leaves one, and a
    // consumer kept after it unmounts. The line sits between max(3× the
    // healthy maximum, 256 KB) and a third of the delta with the listener
    // kept, both over the whole stress suite (root CLAUDE.md).
    expect(delta).toBeLessThan(128 * iterations);
  });

  it("Pattern B: injectRouteNode × 100 + 50 navigations", async () => {
    @Component({ template: "" })
    class NodeConsumer {
      route = injectRouteNode("users");
    }

    // One TestBed module for the whole test: a module per mount adds a trace
    // of every module TestBed is configured with to the reading.
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [NodeConsumer],
      providers: [provideRealRouter(router)],
    });

    const mountN = (
      count: number,
    ): ReturnType<typeof TestBed.createComponent<NodeConsumer>>[] => {
      const fixtures: ReturnType<
        typeof TestBed.createComponent<NodeConsumer>
      >[] = [];

      for (let i = 0; i < count; i++) {
        const f = TestBed.createComponent(NodeConsumer);

        f.detectChanges();
        fixtures.push(f);
      }

      return fixtures;
    };

    const routes = ["users.list", "route1", "users.view", "route2"];

    {
      const f = mountN(1);

      for (const x of f) {
        x.destroy();
      }
    }

    const before = stabilizeHeap();

    const allFixtures: ReturnType<
      typeof TestBed.createComponent<NodeConsumer>
    >[] = [];

    for (let t = 0; t < 10; t++) {
      const fixtures = mountN(100);

      allFixtures.push(...fixtures);
    }

    for (let i = 0; i < 50; i++) {
      await router.navigate(routes[i % routes.length], { id: String(i) });
    }

    for (const f of allFixtures) {
      f.destroy();
    }

    const after = stabilizeHeap();
    const delta = after - before;

    logBaseline(
      "routenode-100x10-nav-50",
      10 * 100,
      delta,
      "(10 trees × 100 consumers)",
    );

    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md). It cannot see a source built per
    // consumer: that source unsubscribes at unmount and is collected before
    // the reading. The router subscription count in
    // tests/functional/inject-functions.test.ts holds the sharing.
    expect(delta).toBeLessThan(85_000 * 10 * 100);
  });

  it("Pattern C: 1500 RouterErrorBoundary with fresh routers", async () => {
    const makeRoutes = (): Route[] => [
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
    ];

    @Component({
      template: `<router-error-boundary><span>c</span></router-error-boundary>`,
      imports: [RouterErrorBoundary],
    })
    class Host {}

    // 1500 rather than the 500 of the other adapters: this reading carries an
    // offset from the rest of the suite, which the kept routers must outgrow
    // by the rule the bound below follows.
    const iterations = 1500;
    // An environment of its own per router, not a TestBed module: TestBed keeps
    // a trace of every module it is configured with.
    const root = TestBed.inject(EnvironmentInjector);

    const before = stabilizeHeap();

    for (let i = 0; i < iterations; i++) {
      const r = createRouter(makeRoutes(), { defaultRoute: "home" });

      await r.start("/");

      const environment = createEnvironmentInjector(
        [provideRealRouter(r)],
        root,
      );
      const host = createComponent(Host, { environmentInjector: environment });

      host.changeDetectorRef.detectChanges();
      host.destroy();
      environment.destroy();
      r.stop();
    }

    const after = stabilizeHeap();
    const delta = after - before;

    logBaseline("errorboundary-1500-fresh-routers", iterations, delta);

    // Catches a router kept after its tree unmounts and it stops, as a cache
    // that holds its router key strongly does. The line sits between max(3×
    // the healthy maximum, 256 KB) and a third of the delta with every router
    // kept, both over the whole stress suite (root CLAUDE.md).
    expect(delta).toBeLessThan(7900 * iterations);
  });
});
