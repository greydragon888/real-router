import { getTransitionSource } from "@real-router/sources";
import { cleanup, render } from "@solidjs/testing-library";
import { createSignal, createEffect } from "solid-js";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import {
  RouterProvider,
  useRouteNode,
  useRoute,
  useRouterTransition,
  Link,
} from "@real-router/solid";

import {
  countLiveSubscriptions,
  createStressRouter,
  takeHeapSnapshot,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";
import type { JSX } from "solid-js";

describe("R3 — mount/unmount subscription lifecycle", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(50);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  // Genuine heap guards: the router outlives the loop, so a cycle that keeps
  // its bridge subscribed keeps the bridge and its signal reachable. The
  // threshold sits between max(3× the healthy delta, 256 KB) and a third of
  // the delta with the signal bridge's unsubscribe removed. `cleanup()`
  // disposes each cycle: Testing Library holds every container until it runs.
  // The warm-up pays the path's one-off costs before the first reading.
  it("3.1: mount/unmount useRouteNode × 1000 cycles — bounded heap", () => {
    const cycle = (): void => {
      render(() => (
        <RouterProvider router={router}>
          <NodeConsumer />
        </RouterProvider>
      ));
      cleanup();
    };

    for (let i = 0; i < 1000; i++) {
      cycle();
    }

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 1000; i++) {
      cycle();
    }

    const heapAfter = takeHeapSnapshot();

    expect(heapAfter - heapBefore).toBeLessThan(1 * MB);
  });

  it("3.2: mount/unmount useRoute × 1000 cycles — bounded heap", () => {
    const cycle = (): void => {
      render(() => (
        <RouterProvider router={router}>
          <RouteConsumer />
        </RouterProvider>
      ));
      cleanup();
    };

    for (let i = 0; i < 1000; i++) {
      cycle();
    }

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 1000; i++) {
      cycle();
    }

    const heapAfter = takeHeapSnapshot();

    expect(heapAfter - heapBefore).toBeLessThan(1 * MB);
  });

  it("3.3: 50 components mount -> navigate × 10 -> unmount -> remount -> navigate × 10 — each unmount releases every subscription", async () => {
    const live = countLiveSubscriptions(router);

    const mount = () =>
      render(() => (
        <RouterProvider router={router}>
          {Array.from({ length: 50 }, (_, i) => (
            <IndexedNodeConsumer index={i} />
          ))}
        </RouterProvider>
      ));

    const { unmount } = mount();

    // The provider's three — the shared active-name selector it holds from
    // mount, its route source and its delivery listener — and one cached node
    // source per name.
    expect(live()).toBe(53);

    for (let i = 0; i < 10; i++) {
      await router.navigate(`route${i + 1}`);
    }

    unmount();

    expect(live()).toBe(0);

    const { unmount: unmount2 } = mount();

    expect(live()).toBe(53);

    for (let i = 0; i < 10; i++) {
      await router.navigate(`route${i % 10}`);
    }

    unmount2();

    expect(live()).toBe(0);
  });

  it("3.4: conditional toggle 20 useRouteNode × 100 — every hide releases the node subscriptions", () => {
    const live = countLiveSubscriptions(router);
    const [show, setShow] = createSignal(true);

    render(() => (
      <RouterProvider router={router}>
        {show() ? (
          <>
            {Array.from({ length: 20 }, (_, i) => (
              <IndexedNodeConsumer index={i} />
            ))}
          </>
        ) : null}
      </RouterProvider>
    ));

    // The provider's three stay; each shown name adds its node source.
    expect(live()).toBe(23);

    const counts: number[] = [];

    for (let i = 0; i < 100; i++) {
      setShow((s) => !s);
      counts.push(live());
    }

    expect(counts).toStrictEqual(
      Array.from({ length: 100 }, (_, i) => (i % 2 === 0 ? 3 : 23)),
    );
  });

  it("3.6: router stop/restart under a mounted consumer — its signal updates after restart", async () => {
    let lastSeenRoute: string | undefined;

    function RootConsumer() {
      const routeState = useRouteNode("");

      createEffect(() => {
        lastSeenRoute = routeState().route?.name;
      });

      return <div>{routeState().route?.name ?? "none"}</div>;
    }

    render(() => (
      <RouterProvider router={router}>
        <RootConsumer />
      </RouterProvider>
    ));

    for (let i = 0; i < 5; i++) {
      await router.navigate(`route${i + 1}`);
    }

    expect(lastSeenRoute).toBe("route5");

    router.stop();

    await router.start("/route0");

    // A target the signal has not shown before the stop.
    for (let i = 0; i < 4; i++) {
      await router.navigate(`route${i + 6}`);
    }

    expect(router.getState()?.name).toBe("route9");
    expect(lastSeenRoute).toBe("route9");
  });

  it("3.8: mount/unmount Link × 200 cycles — every cycle releases the provider's subscriptions, Link works after cycles", async () => {
    const live = countLiveSubscriptions(router);

    for (let i = 0; i < 200; i++) {
      render(() => (
        <RouterProvider router={router}>
          <Link routeName="route0">L</Link>
        </RouterProvider>
      ));

      // The provider's three: the shared active-name selector it holds from
      // mount, which the default-options Link's name also subscribes through
      // the provider's routeSelector, its route source and its delivery
      // listener. The Link subscribes nothing of its own.
      expect(live()).toBe(3);

      cleanup();
    }

    expect(live()).toBe(0);

    const renderResult = render(() => (
      <RouterProvider router={router}>
        <Link routeName="route1">go</Link>
      </RouterProvider>
    ));

    const link = renderResult.getByText("go");

    expect(link).not.toHaveClass("active");

    await router.navigate("route1");

    expect(link).toHaveClass("active");
  });

  it("3.9: mount/unmount useRouterTransition × 200 cycles — every cycle releases its transition listener", () => {
    const routerSubscriptions = countLiveSubscriptions(router);
    const transitionListeners = countLiveSubscriptions(
      getTransitionSource(router),
    );

    for (let i = 0; i < 200; i++) {
      render(() => (
        <RouterProvider router={router}>
          <TransitionConsumer />
        </RouterProvider>
      ));

      expect(transitionListeners()).toBe(1);

      cleanup();
    }

    expect(transitionListeners()).toBe(0);
    expect(routerSubscriptions()).toBe(0);
  });
});

function NodeConsumer(): JSX.Element {
  useRouteNode("route0");

  return <div />;
}

function IndexedNodeConsumer(props: { readonly index: number }): JSX.Element {
  useRouteNode(`route${props.index}`);

  return <div />;
}

function RouteConsumer(): JSX.Element {
  useRoute();

  return <div />;
}

function TransitionConsumer(): JSX.Element {
  useRouterTransition();

  return <div />;
}
