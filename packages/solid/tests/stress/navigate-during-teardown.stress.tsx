import { render } from "@solidjs/testing-library";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { RouterProvider, useRouteNode, Link } from "@real-router/solid";

import { countLiveSubscriptions, createStressRouter } from "./helpers";

import type { Router } from "@real-router/core";
import type { JSX } from "solid-js";

// Scenario S2 from audit section 7.2: a navigation fires concurrently with
// component teardown. A teardown that races a navigation must still release
// every router subscription, so no update reaches a disposed tree.
describe("T1 — navigate during teardown", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(50);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  function Consumer(props: { readonly index: number }): JSX.Element {
    const routeState = useRouteNode(`route${props.index % 10}`);

    return (
      <div>
        {routeState().route?.name ?? "idle"}
        <Link routeName={`route${props.index % 10}`}>L</Link>
      </div>
    );
  }

  it("T1 — navigate fires during unmount — every subscription is released", async () => {
    const live = countLiveSubscriptions(router);
    const { unmount } = render(() => (
      <RouterProvider router={router}>
        {Array.from({ length: 20 }, (_, i) => (
          <Consumer index={i} />
        ))}
      </RouterProvider>
    ));

    // The provider's three — the shared active-name selector it holds from
    // mount, which the Links' names also subscribe, its route source and its
    // delivery listener — and one cached node source per name.
    expect(live()).toBe(13);

    const navPromise = router.navigate("route5");

    unmount();

    expect(live()).toBe(0);

    await navPromise.catch(() => {});
    await router.navigate("route7").catch(() => {});

    expect(live()).toBe(0);
    expect(router.getState()?.name).toBe("route7");
  });

  // audit-2026-05-17 §7 P2 #2 — promote T1 from 1-iter check to 100-iter
  // stress. The original case proves "no zombie setState on a single
  // race"; this variant exercises 100 mount + navigate + unmount cycles
  // to surface any per-cycle leak (e.g. a per-iteration subscriber that
  // teardown forgets to drop).
  it("T1.2 — 100 mount + navigate + unmount cycles — every cycle releases its subscriptions", async () => {
    const live = countLiveSubscriptions(router);
    const mounted: number[] = [];
    const released: number[] = [];

    for (let i = 0; i < 100; i++) {
      const { unmount } = render(() => (
        <RouterProvider router={router}>
          <Consumer index={i} />
          <Consumer index={i + 1} />
        </RouterProvider>
      ));

      mounted.push(live());

      const target = `route${i % 50}`;
      const navPromise = router.navigate(target);

      // Unmount BEFORE the navigation settles. This is the "racing
      // teardown" path that should still drain cleanly.
      unmount();
      await navPromise.catch(() => {});

      released.push(live());
    }

    // The provider's three — the shared active-name selector it holds from
    // mount, which the Links' names also subscribe, its route source and its
    // delivery listener — and the two consumers' node sources.
    expect(mounted).toStrictEqual(Array.from({ length: 100 }, () => 5));
    expect(released).toStrictEqual(Array.from({ length: 100 }, () => 0));

    // Sanity: router still responds after the burst.
    await router.navigate("route3").catch(() => {});

    expect(router.getState()?.name).toBe("route3");
  }, 60_000);
});
