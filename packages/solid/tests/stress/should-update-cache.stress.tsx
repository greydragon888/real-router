import { render } from "@solidjs/testing-library";
import { createEffect } from "solid-js";
import { describe, it, expect } from "vitest";

import { RouterProvider, useRouteNode } from "@real-router/solid";

import { countLiveSubscriptions, createStressRouter, forceGC } from "./helpers";

describe("S6 — shouldUpdateCache growth (Solid)", () => {
  it("S6.1: 200 unique useRouteNode(name) — a navigation re-runs only the nodes it leaves and enters", async () => {
    const router = createStressRouter(200);

    await router.start("/route0");

    const effectCounts: number[] = Array.from({ length: 200 }, () => 0);

    function Sub(props: { index: number }) {
      const routeState = useRouteNode(`route${props.index}`);

      createEffect(
        () => routeState(),
        () => {
          effectCounts[props.index]++;
        },
      );

      return null;
    }

    render(() => (
      <RouterProvider router={router}>
        {Array.from({ length: 200 }, (_, i) => (
          <Sub index={i} />
        ))}
      </RouterProvider>
    ));

    expect(effectCounts).toStrictEqual(Array.from({ length: 200 }, () => 1));

    await router.navigate("route1");
    await router.navigate("route100");

    expect(router.getState()?.name).toBe("route100");

    // route0 was left once, route1 entered and left, route100 entered.
    const expected = Array.from({ length: 200 }, () => 1);

    expected[0] = 2;
    expected[1] = 3;
    expected[100] = 2;

    expect(effectCounts).toStrictEqual(expected);

    router.stop();
  });

  it("S6.2: same nodeName × 100 components — cache hit, consistent signal state", async () => {
    const router = createStressRouter(10);

    await router.start("/route0");

    const live = countLiveSubscriptions(router);
    const routeCaptures: (string | undefined)[] = Array.from(
      { length: 100 },
      () => undefined,
    );

    function Sub(props: { index: number }) {
      const routeState = useRouteNode("users");

      createEffect(
        () => routeState().route?.name,
        (value) => {
          routeCaptures[props.index] = value;
        },
      );

      return null;
    }

    render(() => (
      <RouterProvider router={router}>
        {Array.from({ length: 100 }, (_, i) => (
          <Sub index={i} />
        ))}
      </RouterProvider>
    ));

    // The provider's route source and the ONE cached "users" node source all
    // 100 components share.
    expect(live()).toBe(2);

    await router.navigate("users.list");

    expect(routeCaptures).toStrictEqual(
      Array.from({ length: 100 }, () => "users.list"),
    );

    await router.navigate("route1");

    expect(routeCaptures).toStrictEqual(
      Array.from({ length: 100 }, () => undefined),
    );

    router.stop();
  });

  it("S6.3: router stop + GC → new router works independently", async () => {
    const router = createStressRouter(50);

    await router.start("/route0");

    function Sub(props: { index: number }) {
      useRouteNode(`route${props.index}`);

      return null;
    }

    const { unmount } = render(() => (
      <RouterProvider router={router}>
        {Array.from({ length: 50 }, (_, i) => (
          <Sub index={i} />
        ))}
      </RouterProvider>
    ));

    unmount();
    router.stop();
    forceGC();

    const router2 = createStressRouter(50);

    await router2.start("/route0");

    let effectCount = 0;

    function NewConsumer() {
      const routeState = useRouteNode("route0");

      createEffect(
        () => routeState(),
        () => {
          effectCount++;
        },
      );

      return null;
    }

    render(() => (
      <RouterProvider router={router2}>
        <NewConsumer />
      </RouterProvider>
    ));

    expect(effectCount).toBe(1);

    // Leaving route0 reaches the new router's node source.
    await router2.navigate("route1");

    expect(effectCount).toBe(2);

    router2.stop();
  });

  it("S6.4: 2 routers × 50 nodeNames — isolated signal caches, no cross-talk", async () => {
    const router1 = createStressRouter(50);
    const router2 = createStressRouter(50);

    await router1.start("/route0");
    await router2.start("/route0");

    let r1Effects = 0;
    let r2Effects = 0;

    function R1Sub(props: { index: number }) {
      const routeState = useRouteNode(`route${props.index}`);

      createEffect(
        () => routeState(),
        () => {
          r1Effects++;
        },
      );

      return null;
    }

    function R2Sub(props: { index: number }) {
      const routeState = useRouteNode(`route${props.index}`);

      createEffect(
        () => routeState(),
        () => {
          r2Effects++;
        },
      );

      return null;
    }

    render(() => (
      <>
        <RouterProvider router={router1}>
          {Array.from({ length: 50 }, (_, i) => (
            <R1Sub index={i} />
          ))}
        </RouterProvider>
        <RouterProvider router={router2}>
          {Array.from({ length: 50 }, (_, i) => (
            <R2Sub index={i} />
          ))}
        </RouterProvider>
      </>
    ));

    const r1After = r1Effects;
    const r2After = r2Effects;

    await router1.navigate("route1");

    // route0 left, route1 entered — on router1 only.
    expect(r1Effects - r1After).toBe(2);
    expect(r2Effects - r2After).toBe(0);

    const r1Before2 = r1Effects;
    const r2Before2 = r2Effects;

    await router2.navigate("route1");

    expect(r2Effects - r2Before2).toBe(2);
    expect(r1Effects - r1Before2).toBe(0);

    router1.stop();
    router2.stop();
  });
});
