import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  RouterProvider,
  useRoute,
  useRouteNode,
  useRouterTransition,
} from "@real-router/react";

import { createStressRouter, takeHeapSnapshot, MB } from "./helpers";

import type { FC } from "react";

/**
 * R12 — Factory reuse stress (review-2026-05-16 §7 Top-5 #1, HIGH).
 *
 * Sister suite to 3.13 (200 *fresh* routers disposed). All cached factories
 * in `@real-router/sources` (createRouteNodeSource / getTransitionSource /
 * getErrorSource / createDismissableError / createActiveRouteSource) key
 * their WeakMap by `Router`. 3.13 exercises GC release; this suite reuses ONE
 * router across N mount cycles, so the listener Sets inside the cached
 * sources must shrink back to 0 on every unmount cycle.
 *
 * Failure mode this protects against: BaseSource#listeners keeps an entry per
 * mount that survives unmount. A lazy source then never releases its router
 * subscription, which the router-subscription count of
 * tests/functional/useRouteNode.test.tsx catches; the heap lines here are
 * throughput ceilings.
 */
describe("R12 — factory reuse on single router × N mounts", () => {
  afterEach(() => {
    cleanup();
  });

  it("12.1: 100 mount/unmount cycles on ONE router — bounded heap growth", async () => {
    const router = createStressRouter(20);

    await router.start("/route0");

    const FullConsumer: FC = () => {
      useRoute();
      useRouteNode("");
      useRouteNode("route0");
      useRouterTransition();

      return null;
    };

    FullConsumer.displayName = "FullConsumer";

    // Warm-up: trigger lazy module init paths so initial allocations don't
    // pollute the heap delta. One mount/unmount + one navigation is enough.
    {
      render(
        <RouterProvider router={router}>
          <FullConsumer />
        </RouterProvider>,
      );

      await act(async () => {
        await router.navigate("route1");
      });
      cleanup();
    }

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 100; i++) {
      render(
        <RouterProvider router={router}>
          <FullConsumer />
          <FullConsumer />
          <FullConsumer />
        </RouterProvider>,
      );

      // Navigate inside the cycle so subscribers actually run their listener
      // path — pure mount/unmount could short-circuit before reaching the
      // subscription set in some adapters. `.catch` swallows SAME_STATES when
      // a cycle target happens to equal the current route.
      await act(async () => {
        await router.navigate(`route${(i % 19) + 1}`).catch(() => {});
      });

      // cleanup(), not unmount(): the testing library holds every container
      // it rendered until cleanup(), and the reading would carry them.
      cleanup();
    }

    const heapAfter = takeHeapSnapshot();

    // Throughput ceiling: max(8-10x the healthy maximum, 256 KB). A listener
    // the cached sources keep after unmount moves this reading by a few KB a
    // cycle, below it; the router-subscription count of
    // tests/functional/useRouteNode.test.tsx holds that.
    expect(heapAfter - heapBefore).toBeLessThan(12 * MB);

    // Sanity: a final mount on the same router still routes correctly.
    const { getByTestId, unmount } = render(
      <RouterProvider router={router}>
        <ProbeName />
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("route2");
    });

    expect(getByTestId("name").textContent).toBe("route2");

    unmount();
    router.stop();
  });

  it("12.2: 200 mount/unmount cycles on ONE router with navigations — bounded heap growth", async () => {
    const router = createStressRouter(10);

    await router.start("/route0");

    const runCycle = async (i: number): Promise<void> => {
      render(
        <RouterProvider router={router}>
          <ProbeName />
        </RouterProvider>,
      );

      // A committed navigation makes the subscribers run their listener path.
      if (i % 10 === 0) {
        await act(async () => {
          await router.navigate(`route${(i % 9) + 1}`).catch(() => {});
        });
      }

      // cleanup(), not unmount(): the testing library holds every container
      // it rendered until cleanup(), and the reading would carry them.
      cleanup();
    };

    // Warm-up: the first cycles pay the one-time costs of these paths, which
    // a run of this test alone would otherwise read.
    for (let i = 0; i < 10; i++) {
      await runCycle(i);
    }

    const heapBaseline = takeHeapSnapshot();

    for (let i = 0; i < 200; i++) {
      await runCycle(i);
    }

    const heapFinal = takeHeapSnapshot();

    // Throughput ceiling: max(8-10x the healthy maximum, 256 KB). A listener
    // or router subscription kept after unmount moves this reading by a few KB
    // a cycle, below it; the router-subscription count of
    // tests/functional/useRouteNode.test.tsx holds that.
    expect(heapFinal - heapBaseline).toBeLessThan(4 * MB);

    // Final sanity: router is still functional after the burst.
    const finalRender = render(
      <RouterProvider router={router}>
        <ProbeName />
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("route5");
    });

    expect(finalRender.getByTestId("name").textContent).toBe("route5");

    finalRender.unmount();
    router.stop();
  });
});

const ProbeName: FC = () => {
  const { route } = useRoute();

  return <div data-testid="name">{route.name}</div>;
};

ProbeName.displayName = "ProbeName";
