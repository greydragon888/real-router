import { createRouter } from "@real-router/core";
import { render, cleanup } from "@testing-library/preact";
import { describe, it, expect, afterEach } from "vitest";

import { RouterProvider, useRoute, useRouteNode } from "@real-router/preact";

import { takeHeapSnapshot, MB } from "./helpers";

import type { FunctionComponent } from "preact";

/**
 * Audit section 7, scenario #7: one shared configuration / factory setup
 * reused to create N independent router instances. All N are mounted via
 * RouterProvider, consumed by hooks, then disposed. Heap must remain bounded.
 *
 * This catches regressions where source factories or WeakMap caches retain
 * references to disposed routers.
 */
describe("preact — factory reuse: 300 router instances, all disposed", () => {
  afterEach(() => {
    cleanup();
  });

  it("300 RouterProvider mount/unmount cycles with fresh routers — no router is kept", async () => {
    const makeRoutes = () => [
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
      {
        name: "users",
        path: "/users",
        children: [{ name: "view", path: "/:id" }],
      },
    ];

    const Consumer: FunctionComponent = () => {
      useRoute();
      useRouteNode("users");

      return <div />;
    };

    const cycle = async (): Promise<void> => {
      const router = createRouter(makeRoutes(), { defaultRoute: "home" });

      // Awaited: a start still pending at the reading keeps its router in the
      // microtask queue, healthy or not.
      await router.start("/");

      render(
        <RouterProvider router={router}>
          <Consumer />
        </RouterProvider>,
      );

      // cleanup(), not unmount(): the testing library holds every container it
      // rendered until cleanup, and the reading would hold them too.
      cleanup();
      router.stop();
    };

    // The first cycles pay one-time costs that the reading must not carry.
    for (let i = 0; i < 10; i++) {
      await cycle();
    }

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 300; i++) {
      await cycle();
    }

    const heapAfter = takeHeapSnapshot();

    // Catches a router kept after its tree unmounts and it stops, as a cache
    // that holds its router key strongly does. The line sits between max(3×
    // the healthy maximum, 256 KB) and a third of the delta with every router
    // kept, both over the whole stress suite (root CLAUDE.md).
    expect(heapAfter - heapBefore).toBeLessThan(2.7 * MB);
  });

  it("source hooks per-router: no cross-instance state bleed", async () => {
    const routerA = createRouter(
      [
        { name: "home", path: "/" },
        { name: "a", path: "/a" },
      ],
      { defaultRoute: "home" },
    );
    const routerB = createRouter(
      [
        { name: "home", path: "/" },
        { name: "b", path: "/b" },
      ],
      { defaultRoute: "home" },
    );

    await routerA.start("/");
    await routerB.start("/");

    let lastFromA = "";
    let lastFromB = "";

    const ProbeA: FunctionComponent = () => {
      const { route } = useRoute();

      lastFromA = route.name;

      return null;
    };

    const ProbeB: FunctionComponent = () => {
      const { route } = useRoute();

      lastFromB = route.name;

      return null;
    };

    const { unmount: unmountA } = render(
      <RouterProvider router={routerA}>
        <ProbeA />
      </RouterProvider>,
    );
    const { unmount: unmountB } = render(
      <RouterProvider router={routerB}>
        <ProbeB />
      </RouterProvider>,
    );

    await routerA.navigate("a");
    await routerB.navigate("b");

    // Each probe sees its own router's route — no cross-instance bleed.
    expect(lastFromA).toBe("a");
    expect(lastFromB).toBe("b");

    unmountA();
    unmountB();
    routerA.stop();
    routerB.stop();
  });
});
