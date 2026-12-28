// useRouteEnter / useRouteExit under volume.
//
// useRouteExit wraps `router.subscribeLeave`; useRouteEnter runs a `$effect`
// over `useRoute()`. What volume can break:
//
//   - useRouteExit: the handler's promise must reach the router, so a
//     superseded navigation's handler sees its signal aborted and the last one
//     does not.
//   - useRouteEnter: the skip-initial and same-route guards under bursts.
//   - Both: one call per navigation that enters or leaves, and none from a
//     component that is gone.

import { cleanup, render } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import RouteEnterTest from "../helpers/RouteEnterTest.svelte";
import RouteExitTest from "../helpers/RouteExitTest.svelte";
import { MB, createStressRouter, forceGC, getHeapUsedBytes } from "./helpers";

import type { Router } from "@real-router/core";

describe("Stress: useRouteExit", () => {
  let router: Router;
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    router = createStressRouter(10);
    await router.start("/route0");
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    try {
      router.stop();
    } catch {
      // already stopped
    }
    consoleError.mockRestore();
  });

  it("100 rapid navs — handler called once per cross-route transition, no orphan work", async () => {
    const handlerCalls: string[] = [];
    const handler = vi.fn(({ route, nextRoute }) => {
      handlerCalls.push(`${route.name}→${nextRoute.name}`);
    });

    render(RouteExitTest, { props: { router, handler } });

    for (let i = 0; i < 100; i++) {
      const target = `route${(i + 1) % 10}`;

      await router.navigate(target).catch(() => undefined);
      flushSync();
    }

    // 100 cross-route navigations → handler fires 100 times (the helper
    // skipSameRoute=true is the default, but every iteration switches route).
    expect(handler).toHaveBeenCalledTimes(100);

    // Every call has a distinct `from → to` pair where from !== to.
    handlerCalls.forEach((entry) => {
      const [from, to] = entry.split("→", 2);

      expect(from).not.toBe(to);
    });

    expect(consoleError).not.toHaveBeenCalled();
  });

  it("100 mount/unmount cycles — bounded heap, no listener leak", async () => {
    // One counter for every mounted handler: a handler left subscribed by an
    // unmounted component would count each later navigation again.
    let calls = 0;
    const handler = (): void => {
      calls++;
    };
    let i = 0;
    const cycle = async (): Promise<void> => {
      const { unmount } = render(RouteExitTest, { props: { router, handler } });

      await router.navigate(`route${i++ % 10}`).catch(() => undefined);
      flushSync();

      unmount();
      // The testing library holds every container until cleanup(), and the
      // reading would hold them too.
      cleanup();
    };

    // The first cycles pay the path's one-off costs, which no later cycle
    // repeats. They end on route9.
    for (let w = 0; w < 20; w++) {
      await cycle();
    }

    calls = 0;
    i = 0;
    forceGC();
    const baseline = getHeapUsedBytes();

    for (let n = 0; n < 100; n++) {
      await cycle();
    }

    forceGC();
    const finalHeap = getHeapUsedBytes();

    // From route9, route0…route9 ten times over: each navigation leaves a
    // route, and only the handler mounted for it runs.
    expect(calls).toBe(100);

    // Throughput guard: the router lives across the loop, but a forgotten
    // unsubscribe leaves a listener too small for the reading to resolve at
    // this count. The count above holds the release, and so does
    // tests/functional/useRouteExit.test.ts. The bound is max(8–10× the
    // healthy maximum, 256 KB) over the whole stress suite (root CLAUDE.md).
    expect(finalHeap - baseline).toBeLessThan(3.5 * MB);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("async handler under rapid nav: a superseded navigation's handler sees its signal aborted", async () => {
    // The handler's promise blocks each navigation, so every navigate() below
    // supersedes the one before it while its handler is still running.
    const seenAborted: boolean[] = [];
    const handler = vi.fn(async ({ signal }) => {
      await Promise.resolve();
      seenAborted.push(signal.aborted);
    });

    render(RouteExitTest, { props: { router, handler } });

    const promises: Promise<unknown>[] = [];

    for (let i = 0; i < 30; i++) {
      promises.push(
        router.navigate(`route${(i + 1) % 10}`).catch(() => undefined),
      );
    }

    await Promise.all(promises);
    flushSync();

    // Nothing commits before the burst ends, so the three navigations to
    // route0 hit SAME_STATES against the committed route0 and reach no handler.
    // The other 27 each call it once; all but the last are superseded by the
    // time their handler resumes, and the last one commits.
    expect(handler).toHaveBeenCalledTimes(27);
    expect(seenAborted).toStrictEqual([
      ...Array.from({ length: 26 }, () => true),
      false,
    ]);
    expect(router.getState()?.name).toBe("route9");
    expect(consoleError).not.toHaveBeenCalled();
  });
});

describe("Stress: useRouteEnter", () => {
  let router: Router;
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    router = createStressRouter(10);
    await router.start("/route0");
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    try {
      router.stop();
    } catch {
      // already stopped
    }
    consoleError.mockRestore();
  });

  it("100 distinct route navigations — handler fires exactly 100 times", async () => {
    const handler = vi.fn();

    render(RouteEnterTest, { props: { router, handler } });

    // Initial mount on /route0 — skip-initial guard suppresses this.
    flushSync();

    for (let i = 0; i < 100; i++) {
      const target = `route${(i + 1) % 10}`;

      await router.navigate(target).catch(() => undefined);
      flushSync();
    }

    expect(handler).toHaveBeenCalledTimes(100);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("100 mount/unmount cycles — bounded heap, no $effect leak", async () => {
    // One counter for every mounted handler: an effect that outlived its
    // component would count each later navigation again.
    let calls = 0;
    const handler = (): void => {
      calls++;
    };
    let i = 0;
    const cycle = async (): Promise<void> => {
      const { unmount } = render(RouteEnterTest, {
        props: { router, handler },
      });

      flushSync();
      await router.navigate(`route${i++ % 10}`).catch(() => undefined);
      flushSync();
      unmount();
      // The testing library holds every container until cleanup(), and the
      // reading would hold them too.
      cleanup();
    };

    // The first cycles pay the path's one-off costs, which no later cycle
    // repeats. They end on route9.
    for (let w = 0; w < 20; w++) {
      await cycle();
    }

    calls = 0;
    i = 0;
    forceGC();
    const baseline = getHeapUsedBytes();

    for (let n = 0; n < 100; n++) {
      await cycle();
    }

    forceGC();
    const finalHeap = getHeapUsedBytes();

    // A fresh provider knows no previous route, so a mount fires nothing; the
    // one navigation of each cycle enters a new route.
    expect(calls).toBe(100);

    // Throughput guard: the router lives across the loop, but what a cycle
    // could leave on it is too small for the reading to resolve at this count.
    // tests/functional/useRouteNode.test.ts holds the release in
    // `createReactiveSource`, which the route comes through. The bound is
    // max(8–10× the healthy maximum, 256 KB) over the whole stress suite (root
    // CLAUDE.md).
    expect(finalHeap - baseline).toBeLessThan(1.125 * MB);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("same-route nav burst with skipSameRoute=true (default) — handler does NOT fire", async () => {
    const handler = vi.fn();

    render(RouteEnterTest, { props: { router, handler } });
    flushSync();

    // First nav to a different route — handler fires once.
    await router.navigate("route1").catch(() => undefined);
    flushSync();

    expect(handler).toHaveBeenCalledTimes(1);

    handler.mockClear();

    // 50 query-only navigations: each commits a new location of route1, so
    // the effect re-runs on a transition from route1 to route1.
    for (let i = 0; i < 50; i++) {
      await router
        .navigate("route1", {}, { q: String(i) })
        .catch(() => undefined);
      flushSync();
    }

    expect(router.getState()?.search).toStrictEqual({ q: "49" });
    expect(handler).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("50 round-trip mounts — one call per entry, no double-fire", async () => {
    const handlerCounts: number[] = [];
    let i = 0;
    const cycle = async (): Promise<void> => {
      let calls = 0;
      const { unmount } = render(RouteEnterTest, {
        props: {
          router,
          handler: () => {
            calls++;
          },
        },
      });

      flushSync();
      await router.navigate(`route${(i + 1) % 10}`).catch(() => undefined);
      flushSync();
      await router.navigate(`route${i % 10}`).catch(() => undefined);
      flushSync();

      handlerCounts.push(calls);
      unmount();
      // The testing library holds every container until cleanup(), and the
      // reading would hold them too.
      cleanup();
      i++;
    };

    // The first cycles pay the path's one-off costs, which no later cycle
    // repeats. Cycle i goes to route<i + 1> and back to route<i>.
    for (let w = 0; w < 10; w++) {
      await cycle();
    }

    handlerCounts.length = 0;
    forceGC();
    const baseline = getHeapUsedBytes();

    for (let n = 0; n < 50; n++) {
      await cycle();
    }

    forceGC();
    const finalHeap = getHeapUsedBytes();

    // Each mount is followed by two navigations that enter a new route, and
    // the mount itself fires nothing.
    expect(handlerCounts).toStrictEqual(Array.from({ length: 50 }, () => 2));

    // Throughput guard, as for the cycles above. The bound is max(8–10× the
    // healthy maximum, 256 KB) over the whole stress suite (root CLAUDE.md).
    expect(finalHeap - baseline).toBeLessThan(1 * MB);
    expect(consoleError).not.toHaveBeenCalled();
  });
});
