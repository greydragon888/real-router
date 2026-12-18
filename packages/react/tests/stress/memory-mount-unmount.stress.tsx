import { createRouter } from "@real-router/core";
import { render, act, cleanup, configure } from "@testing-library/react";
import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";

import {
  RouterProvider,
  useRouteNode,
  useRouterTransition,
  RouterErrorBoundary,
} from "@real-router/react";

import { createStressRouter, forceGC, getHeapUsedBytes } from "./helpers";

import type { Router, Route } from "@real-router/core";
import type { FC, ReactNode } from "react";

const originalWrite = process.stdout.write.bind(process.stdout);

function logBaseline(
  pattern: string,
  iterations: number,
  deltaBytes: number,
  notes = "",
): void {
  const deltaKb = (deltaBytes / 1024).toFixed(1);
  const perIter = iterations > 0 ? (deltaBytes / iterations).toFixed(0) : "n/a";
  const line = `[memory-baseline] react/${pattern} iters=${iterations} delta=${deltaKb}KB per-iter=${perIter}B ${notes}\n`;

  originalWrite(line);
}

function stabilizeHeap(): number {
  forceGC();
  forceGC();

  return getHeapUsedBytes();
}

describe("memory-mount-unmount baseline", () => {
  let router: Router;

  beforeAll(() => {
    // Setup.ts устанавливает reactStrictMode: true — это даёт двойной mount/unmount
    // и сильно искажает абсолютные цифры. Для чистого замера изолируем тесты.
    configure({ reactStrictMode: false });
  });

  beforeEach(async () => {
    router = createStressRouter(10);
    await router.start("/route0");
  });

  afterEach(() => {
    cleanup();
    router.stop();
  });

  afterAll(() => {
    configure({ reactStrictMode: true });
  });

  it("Pattern A: useRouterTransition × 1000 mount/unmount", () => {
    const TransitionConsumer: FC = () => {
      useRouterTransition();

      return null;
    };

    const mountOnce = (): ReturnType<typeof render> =>
      render(
        <RouterProvider router={router}>
          <TransitionConsumer />
        </RouterProvider>,
      );

    // cleanup(), not unmount(): the testing library holds every container it
    // rendered until cleanup(), and the reading would carry them.
    mountOnce();
    cleanup();

    const before = stabilizeHeap();

    const iterations = 1000;

    for (let i = 0; i < iterations; i++) {
      mountOnce();
      cleanup();
    }

    const after = stabilizeHeap();
    const delta = after - before;

    logBaseline("transition-1000", iterations, delta);

    // Throughput ceiling: max(8-10x the healthy maximum, 256 KB). A listener
    // the transition source keeps after unmount moves this reading by a few KB
    // a cycle, below it, and the source is eager, so no router-subscription
    // count sees it either; "does not notify subscribers after unsubscribe" in
    // tests/functional/createTransitionSource.test.ts of @real-router/sources
    // holds the listener contract.
    expect(delta).toBeLessThan(14 * 1024 * 1024);
  });

  it("Pattern B: useRouteNode × 100 + 50 navigations", async () => {
    const NodeConsumer: FC<{ nodeName: string }> = ({ nodeName }) => {
      useRouteNode(nodeName);

      return null;
    };

    const mountTree = (): ReturnType<typeof render> =>
      render(
        <RouterProvider router={router}>
          {Array.from({ length: 100 }, (_, i) => (
            <NodeConsumer key={i} nodeName="users" />
          ))}
        </RouterProvider>,
      );

    const routes = ["users.list", "route1", "users.view", "route2"];

    {
      const w = mountTree();

      w.unmount();
    }

    const before = stabilizeHeap();

    const trees: ReturnType<typeof render>[] = [];

    for (let i = 0; i < 10; i++) {
      trees.push(mountTree());
    }

    for (let i = 0; i < 50; i++) {
      await act(async () => {
        await router.navigate(routes[i % routes.length], { id: String(i) });
      });
    }

    for (const t of trees) {
      t.unmount();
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
    // tests/functional/useRouteNode.test.tsx holds the sharing.
    expect(delta).toBeLessThan(20 * 1024 * 1024);
  });

  it("Pattern C: 500 RouterErrorBoundary with fresh routers", async () => {
    const makeRoutes = (): Route[] => [
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
    ];

    const ErrorConsumer: FC = () => (
      <RouterErrorBoundary
        fallback={(): ReactNode => <div />}
        onError={(): void => {}}
      >
        <div />
      </RouterErrorBoundary>
    );

    const iterations = 500;

    const warmRouter = createRouter(makeRoutes(), { defaultRoute: "home" });

    await warmRouter.start("/");

    render(
      <RouterProvider router={warmRouter}>
        <ErrorConsumer />
      </RouterProvider>,
    );
    cleanup();
    warmRouter.stop();

    const before = stabilizeHeap();

    for (let i = 0; i < iterations; i++) {
      const r = createRouter(makeRoutes(), { defaultRoute: "home" });

      await r.start("/");

      render(
        <RouterProvider router={r}>
          <ErrorConsumer />
        </RouterProvider>,
      );
      // cleanup(), not unmount(): the testing library holds every container it
      // rendered until cleanup, and through it the router the tree was given.
      cleanup();
      r.stop();
    }

    const after = stabilizeHeap();
    const delta = after - before;

    logBaseline("errorboundary-500-fresh-routers", iterations, delta);

    // Catches a router kept after its tree unmounts and it stops, as a cache
    // that holds its router key strongly does. The line sits between max(3×
    // the healthy maximum, 256 KB) and a third of the delta with every router
    // kept, both over the whole stress suite (root CLAUDE.md).
    expect(delta).toBeLessThan(7800 * iterations);
  });
});
