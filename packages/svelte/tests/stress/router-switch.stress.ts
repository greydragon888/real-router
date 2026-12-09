import { createRouter } from "@real-router/core";
import { render } from "@testing-library/svelte";
import { tick } from "svelte";
import { describe, it, expect } from "vitest";

import RouterSwitchHarness from "./components/RouterSwitchHarness.svelte";
import { forceGC, MB, takeHeapSnapshot } from "./helpers";

import type { Router } from "@real-router/core";

// HMR / test-harness scenario: the same component tree is reused across
// router identities. The supported pattern is
// `{#key router}<RouterProvider {router}>...</RouterProvider>{/key}`, which
// destroys the inner subtree on identity change and rebinds child contexts
// (setContext fires once per script run). Switching the router N times must
// leave nothing of the routers it left, and the child must follow the router
// it was given.

function makeRouter(prefix: string): Router {
  return createRouter(
    [
      { name: "home", path: "/" },
      { name: `${prefix}-a`, path: `/${prefix}-a` },
      { name: `${prefix}-b`, path: `/${prefix}-b` },
    ],
    { defaultRoute: "home" },
  );
}

// RouterSwitchHarness renders one `useRouteNode("")` consumer, which prints
// the route name.
function childText(container: HTMLElement): string | null | undefined {
  return container.querySelector("div")?.textContent;
}

describe("Stress: dynamic router switch in RouterProvider", () => {
  it("15.1 400 router-prop swaps via {#key router} — no router it left stays reachable, the child follows each one", async () => {
    // Every router declares the same routes, as a reloaded module does: the
    // swaps change the router's identity, not the app's route vocabulary.
    const initial = makeRouter("r");

    await initial.start("/");

    const mounted = render(RouterSwitchHarness, {
      props: { router: initial },
    });

    await tick();

    let current = initial;
    let swaps = 0;
    const swap = async (): Promise<void> => {
      swaps++;

      const next = makeRouter("r");
      // Alternate the target, so a child still reading the router it left
      // shows the other route.
      const target = swaps % 2 === 0 ? "r-a" : "r-b";

      await next.start("/");

      // `rerender` swaps the prop on the existing root component instance —
      // {#key router} reacts to identity change and rebuilds the subtree.
      await mounted.rerender({ router: next });
      await tick();

      // Stop the previous router once the {#key} block has dropped its
      // subtree, and keep no reference to it: a router that stays reachable
      // only through the adapter is what the reading below can see.
      current.stop();
      current = next;

      await next.navigate(target);
      await tick();

      expect(childText(mounted.container)).toBe(target);
    };

    // The first swaps pay the path's one-off costs, which no later swap
    // repeats.
    for (let i = 0; i < 100; i++) {
      await swap();
    }

    forceGC();
    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 400; i++) {
      await swap();
    }

    forceGC();
    const heapAfter = takeHeapSnapshot();

    // Genuine-linear guard: each swap drops a router, and a per-router cache
    // keyed strongly keeps every one of them reachable. The threshold lies
    // inside [max(3× the healthy maximum, 256 KB); that leak / 3], both
    // measured over the whole stress suite (root CLAUDE.md).
    expect(heapAfter - heapBefore).toBeLessThan(3 * MB);

    mounted.unmount();
    current.stop();
  });

  it("15.2 cyclic A → B → A swap preserves both routers' independent state", async () => {
    const routerA = makeRouter("a");
    const routerB = makeRouter("b");

    await routerA.start("/");
    await routerB.start("/");

    const result = render(RouterSwitchHarness, { props: { router: routerA } });

    await tick();

    await routerA.navigate("a-a");
    await tick();

    expect(routerA.getState()?.name).toBe("a-a");
    expect(childText(result.container)).toBe("a-a");

    await result.rerender({ router: routerB });
    await tick();

    expect(childText(result.container)).toBe("home");

    await routerB.navigate("b-b");
    await tick();

    expect(routerB.getState()?.name).toBe("b-b");
    expect(childText(result.container)).toBe("b-b");

    // Switching back must not corrupt routerA — its internal state must
    // still reflect the last navigation it performed before the switch, and
    // the rebuilt child must read it.
    await result.rerender({ router: routerA });
    await tick();

    expect(routerA.getState()?.name).toBe("a-a");
    expect(routerB.getState()?.name).toBe("b-b");
    expect(childText(result.container)).toBe("a-a");

    result.unmount();
    routerA.stop();
    routerB.stop();
  });
});
