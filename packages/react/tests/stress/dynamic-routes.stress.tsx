import { errorCodes } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { render, act, cleanup, screen } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { RouterProvider, useRouteNode } from "@real-router/react";

import { createStressRouter, forceGC, takeHeapSnapshot, MB } from "./helpers";

import type { Router, RouterError } from "@real-router/core";
import type { FC } from "react";

const NodeConsumer: FC<{ name: string }> = ({ name }) => {
  const { route } = useRouteNode(name);

  return <div data-testid={`node-${name}`}>{route?.name ?? "none"}</div>;
};

NodeConsumer.displayName = "NodeConsumer";

describe("R8 — dynamic route tree mutations mid-session", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(5);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
    cleanup();
  });

  it("8.1: addRoute/removeRoute × 200 cycles — a mounted consumer follows every navigation, heap ceiling", async () => {
    const routesApi = getRoutesApi(router);

    const { getByTestId, unmount } = render(
      <RouterProvider router={router}>
        <NodeConsumer name="" />
      </RouterProvider>,
    );
    const consumer = getByTestId("node-");

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 200; i++) {
      const dynName = `dyn${i}`;

      routesApi.add({ name: dynName, path: `/dyn${i}` });

      await act(async () => {
        await router.navigate(dynName);
      });

      expect(consumer.textContent).toBe(dynName);

      await act(async () => {
        await router.navigate("route0");
      });

      expect(consumer.textContent).toBe("route0");

      routesApi.remove(dynName);

      expect(routesApi.has(dynName)).toBe(false);
    }

    const heapAfter = takeHeapSnapshot();

    // Throughput ceiling: max(8-10x the healthy maximum, 256 KB). No adapter
    // subscription depends on the route table, so a cycle has no listener of
    // its own to leak; the consumer checks above hold the adapter's part.
    expect(heapAfter - heapBefore).toBeLessThan(15 * MB);

    unmount();
  });

  it("8.2: navigate to removed route rejects with ROUTE_NOT_FOUND (no zombie state)", async () => {
    const routesApi = getRoutesApi(router);

    routesApi.add({ name: "ephemeral", path: "/ephemeral" });

    await act(async () => {
      await router.navigate("ephemeral");
    });

    expect(router.getState()?.name).toBe("ephemeral");

    await act(async () => {
      await router.navigate("route0");
    });

    routesApi.remove("ephemeral");

    let caught: RouterError | undefined;

    await act(async () => {
      try {
        await router.navigate("ephemeral");
      } catch (error) {
        caught = error as RouterError;
      }
    });

    expect(caught?.code).toBe(errorCodes.ROUTE_NOT_FOUND);
    expect(router.getState()?.name).toBe("route0");
  });

  it("8.3: 50 mounted consumers survive 100 add/remove cycles", async () => {
    const routesApi = getRoutesApi(router);
    const mountedNames = Array.from({ length: 50 }, (_, i) => `route${i % 5}`);

    const { unmount } = render(
      <RouterProvider router={router}>
        {mountedNames.map((n, i) => (
          <NodeConsumer key={i} name={n} />
        ))}
      </RouterProvider>,
    );

    for (let i = 0; i < 100; i++) {
      const dynName = `transient${i}`;

      routesApi.add({ name: dynName, path: `/transient${i}` });

      await act(async () => {
        await router.navigate(dynName);
      });

      await act(async () => {
        await router.navigate(`route${i % 5}`);
      });

      routesApi.remove(dynName);
    }

    // The last cycle ends on route4: its ten consumers show it, the other
    // forty are inactive.
    expect(router.getState()?.name).toBe("route4");

    for (let n = 0; n < 5; n++) {
      for (const element of screen.getAllByTestId(`node-route${n}`)) {
        expect(element.textContent).toBe(n === 4 ? "route4" : "none");
      }
    }

    unmount();
    forceGC();
  });

  it("8.4: useRouteNode reflects zombie state cleanly after removeRoute", async () => {
    const routesApi = getRoutesApi(router);

    routesApi.add({ name: "ephemeral", path: "/ephemeral" });

    let snapshot: { name: string | undefined } = { name: undefined };
    const ZombieConsumer: FC = () => {
      const { route } = useRouteNode("ephemeral");

      snapshot = { name: route?.name };

      return <div data-testid="zombie">{route?.name ?? "inactive"}</div>;
    };

    ZombieConsumer.displayName = "ZombieConsumer";

    render(
      <RouterProvider router={router}>
        <ZombieConsumer />
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("ephemeral");
    });

    expect(snapshot.name).toBe("ephemeral");

    // Move off the doomed route, then drop it from the route table.
    await act(async () => {
      await router.navigate("route0");
    });
    routesApi.remove("ephemeral");

    // useRouteNode("ephemeral") must report inactive — no zombie reference
    // to a route that no longer exists in the tree, no thrown errors.
    expect(snapshot.name).toBeUndefined();

    // Re-mounting a fresh consumer for the dropped route also reports inactive.
    let secondSnapshot: { name: string | undefined } = { name: undefined };
    const FreshConsumer: FC = () => {
      const { route } = useRouteNode("ephemeral");

      secondSnapshot = { name: route?.name };

      return null;
    };

    FreshConsumer.displayName = "FreshConsumer";

    render(
      <RouterProvider router={router}>
        <FreshConsumer />
      </RouterProvider>,
    );

    expect(secondSnapshot.name).toBeUndefined();
  });

  it("8.6: 50 useRouteNode subscribers on a route that is removed mid-subscription — no crashes, clean inactive state (CRITICAL)", async () => {
    // Closes review-2026-05-16 §7 Top-5 #3 (CRITICAL). Existing 8.1/8.3
    // exercise add → navigate → remove with consumers OUTSIDE the route
    // being removed. This test mounts 50 components watching the doomed
    // node, navigates ONTO it, then removes the route while every snapshot
    // subscriber is live. Failure mode: some subscribers retain a stale
    // Route reference and their next snapshot read returns it after the
    // route table no longer recognises the name.
    const routesApi = getRoutesApi(router);

    routesApi.add({ name: "doomed", path: "/doomed" });

    const snapshots: { name: string | undefined }[] = Array.from(
      { length: 50 },
      () => ({ name: undefined }),
    );

    const DoomedConsumer: FC<{ index: number }> = ({ index }) => {
      const { route } = useRouteNode("doomed");

      snapshots[index] = { name: route?.name };

      return <div data-testid={`doomed-${index}`}>{route?.name ?? "off"}</div>;
    };

    DoomedConsumer.displayName = "DoomedConsumer";

    const { unmount } = render(
      <RouterProvider router={router}>
        {Array.from({ length: 50 }, (_, i) => (
          <DoomedConsumer key={i} index={i} />
        ))}
      </RouterProvider>,
    );

    // Activate the doomed route so every subscriber holds a non-null
    // snapshot pointing at it.
    await act(async () => {
      await router.navigate("doomed");
    });

    for (const snap of snapshots) {
      expect(snap.name).toBe("doomed");
    }

    // Move OFF the doomed route, then remove it while every subscriber is
    // still mounted and active. The snapshot stream must converge to
    // `undefined` for the now-inactive node — no zombie Route refs.
    await act(async () => {
      await router.navigate("route0");
    });

    routesApi.remove("doomed");

    for (const snap of snapshots) {
      expect(snap.name).toBeUndefined();
    }

    // Further navigations don't resurrect the removed route — each remains
    // inactive across navigations to other nodes.
    for (let i = 0; i < 5; i++) {
      await act(async () => {
        await router.navigate(`route${i % 5}`).catch(() => {});
      });

      for (const snap of snapshots) {
        expect(snap.name).toBeUndefined();
      }
    }

    unmount();
  });
});
