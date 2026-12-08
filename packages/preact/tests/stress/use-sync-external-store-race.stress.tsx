// packages/preact/tests/stress/use-sync-external-store-race.stress.tsx

/**
 * Stress regression for the Preact `useSyncExternalStore` polyfill race.
 *
 * Preact has no native `useSyncExternalStore`. The polyfill in
 * `src/useSyncExternalStore.ts` reads `getSnapshot()` at render, then
 * defensively re-reads inside `useEffect` (line 34: `sync()` before
 * `subscribe(sync)`). The race: the store can mutate between the render
 * read and the effect read; without the in-effect `sync()`, the very first
 * commit would be stale for that one render only — silently desyncing
 * `useRouteNode` / `useRoute` / `useRouterTransition` consumers from the
 * router state.
 *
 * Closes §7.3 review item: "race-fix `sync()` (line 34) zero direct
 * regression — Удаление silently сломает but no test catches it."
 *
 * The test forces the race by mounting many subscribers in rapid succession
 * while a sequence of navigations rolls through. If the polyfill skips the
 * post-mount `sync()`, the assertions below catch a stale-snapshot commit.
 */

import { act, render, cleanup } from "@testing-library/preact";
import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { RouterProvider, useRouteNode } from "@real-router/preact";

import { createStressRouter } from "./helpers";

import type { Router } from "@real-router/core";
import type { FunctionComponent } from "preact";

describe("R — useSyncExternalStore polyfill race (§7.3)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(20);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
    cleanup();
  });

  it("late-mounted consumer commits with the post-navigation snapshot, not the pre-mount one", async () => {
    // The race window is: store mutates between `useState(getSnapshot)`
    // (render) and `useEffect` (commit). A sibling's layout effect runs in
    // that window and navigates. The node source is already live through
    // the early consumer, so the late consumer's subscribe does not catch it
    // up: only the polyfill's `sync()` before `subscribe()` does.
    let lastObservedName: string | null = null;

    const EarlyConsumer: FunctionComponent = () => {
      useRouteNode("");

      return null;
    };

    const LateConsumer: FunctionComponent = () => {
      const { route } = useRouteNode("");

      lastObservedName = route?.name ?? null;

      return <div data-testid="consumer">{route?.name}</div>;
    };

    const NavigateInLayoutEffect: FunctionComponent = () => {
      useLayoutEffect(() => {
        void router.navigate("route7");
      }, []);

      return null;
    };

    const Probe: FunctionComponent = () => {
      const [mounted, setMounted] = useState(false);

      useEffect(() => {
        // Mounting from an effect is the late mount this test is about.
        // eslint-disable-next-line @eslint-react/set-state-in-effect
        setMounted(true);
      }, []);

      return mounted ? (
        <>
          <LateConsumer />
          <NavigateInLayoutEffect />
        </>
      ) : null;
    };

    await act(async () => {
      await router.navigate("route5");
    });

    const { getByTestId } = render(
      <RouterProvider router={router}>
        <EarlyConsumer />
        <Probe />
      </RouterProvider>,
    );

    await act(async () => {});

    expect(router.getState()?.name).toBe("route7");
    expect(getByTestId("consumer").textContent).toBe("route7");
    expect(lastObservedName).toBe("route7");
  });

  it("rapid mount + navigate burst — 50 cycles, every commit reflects the current snapshot", async () => {
    // Concurrency pressure: 50 unmount/navigate/mount cycles. The router
    // moves while the node source has no listener, so EVERY mount must
    // reconcile with the current store snapshot — a stale read shows up as a
    // render of the previous route.
    const observedNames: string[] = [];

    const NodeConsumer: FunctionComponent = () => {
      // useRouteNode goes through `createRouteNodeSource` →
      // `useSyncExternalStore`. Same polyfill path.
      const result = useRouteNode("");

      observedNames.push(result.route?.name ?? "<none>");

      return <div />;
    };

    const Host: FunctionComponent<{ mounted: boolean }> = ({ mounted }) =>
      mounted ? <NodeConsumer /> : null;

    let view: ReturnType<typeof render> | null = null;

    // Alternate between two route pools — route 2i and 2i+1 — so every
    // navigate is guaranteed to land on a different route than the previous
    // one (avoids SAME_STATES rejection from the cached fast path).
    for (let i = 0; i < 50; i++) {
      const targetRoute = `route${1 + (i % 18)}`;

      view?.unmount();

      await act(async () => {
        await router.navigate(targetRoute);
      });

      const firstRender = observedNames.length;

      view = render(
        <RouterProvider router={router}>
          <Host mounted />
        </RouterProvider>,
      );

      // Every render of the freshly mounted NodeConsumer observes the route
      // that core just committed.
      expect(new Set(observedNames.slice(firstRender))).toStrictEqual(
        new Set([targetRoute]),
      );
    }

    view?.unmount();
  });

  it("Object.is bail-out: the mount-time sync of an unchanged snapshot does NOT re-render", async () => {
    // The polyfill's updater uses `Object.is`:
    //   setValue(prev => Object.is(prev, next) ? prev : next)
    // Its effect re-reads the snapshot before subscribing; at mount that is
    // the snapshot the render read, and the updater keeps it.
    let renderCount = 0;

    const Consumer: FunctionComponent = () => {
      renderCount++;
      useRouteNode("admin"); // inactive — same `undefined`-route snapshot

      return <div />;
    };

    render(
      <RouterProvider router={router}>
        <Consumer />
      </RouterProvider>,
    );

    await act(async () => {});

    expect(renderCount).toBe(1);

    // Navigate to routes OUTSIDE the "admin" subtree: no notification reaches
    // the consumer. Skip route0 (initial) to avoid SAME_STATES rejection.
    for (let i = 1; i <= 10; i++) {
      await act(async () => {
        await router.navigate(`route${i}`);
      });
    }

    expect(renderCount).toBe(1);
  });
});
