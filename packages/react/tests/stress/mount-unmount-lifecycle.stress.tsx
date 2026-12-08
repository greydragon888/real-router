import { getLifecycleApi } from "@real-router/core/api";
import {
  render,
  act,
  cleanup,
  fireEvent,
  screen,
} from "@testing-library/react";
import { StrictMode, useState, useRef, useEffect } from "react";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import {
  RouterProvider,
  useRouteNode,
  useRoute,
  useRouterTransition,
  Link,
} from "@real-router/react";

import {
  countLiveSubscriptions,
  createStressRouter,
  takeHeapSnapshot,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";
import type { FC } from "react";

const makeRenderCountingConsumer = (
  renderCounts: number[],
  i: number,
  displayName: string,
): FC => {
  const C: FC = () => {
    renderCounts[i]++;
    useRouteNode(`route${i}`);

    return <div />;
  };

  C.displayName = displayName;

  return C;
};

const makeNodeConsumers = (count: number, prefix: string): FC[] =>
  Array.from({ length: count }, (_, i) => {
    const C: FC = () => {
      const { route } = useRouteNode(`route${i}`);

      return <div data-testid={`${prefix}${i}`}>{route?.name ?? ""}</div>;
    };

    C.displayName = `${prefix}${i}`;

    return C;
  });

describe("R3 — mount/unmount subscription lifecycle", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(50);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
    cleanup();
  });

  // The heap loops call cleanup(), not unmount(): the testing library holds
  // every container it rendered until cleanup(), and the reading would carry
  // them.

  it("3.1: mount/unmount useRouteNode × 200 cycles — no errors, bounded heap", () => {
    const NodeConsumer: FC = () => {
      useRouteNode("route0");

      return <div />;
    };
    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 200; i++) {
      render(
        <RouterProvider router={router}>
          <NodeConsumer />
        </RouterProvider>,
      );
      cleanup();
    }

    const heapAfter = takeHeapSnapshot();

    // Throughput ceiling: max(8-10x the healthy maximum, 256 KB). A listener
    // the node source keeps after unmount moves this reading by a few KB a
    // cycle, below it; the router-subscription count of 3.4 holds that.
    expect(heapAfter - heapBefore).toBeLessThan(16 * MB);
  });

  it("3.2: mount/unmount useRoute × 200 cycles — no errors, bounded heap", () => {
    const RouteConsumer: FC = () => {
      useRoute();

      return <div />;
    };
    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 200; i++) {
      render(
        <RouterProvider router={router}>
          <RouteConsumer />
        </RouterProvider>,
      );
      cleanup();
    }

    const heapAfter = takeHeapSnapshot();

    // Throughput ceiling: max(8-10x the healthy maximum, 256 KB). A provider
    // that keeps its router subscription after unmount moves this reading by
    // a few KB a cycle, below it; the counts of 3.8 and 12.2 hold that.
    expect(heapAfter - heapBefore).toBeLessThan(2.5 * MB);
  });

  it("3.3: 50 components mount → navigate × 10 → unmount → remount → navigate × 10", async () => {
    const consumers = Array.from({ length: 50 }, (_, i) => {
      const Consumer: FC = () => {
        const { route } = useRouteNode(`route${i}`);

        return <div data-testid={`consumer-${i}`}>{route?.name ?? ""}</div>;
      };

      Consumer.displayName = `Consumer${i}`;

      return Consumer;
    });
    const tree = (
      <RouterProvider router={router}>
        {consumers.map((Consumer, i) => (
          <Consumer key={i} />
        ))}
      </RouterProvider>
    );
    // Only the consumer of the active route shows it.
    const expectOnlyActive = (active: number): void => {
      for (let i = 0; i < 50; i++) {
        expect(screen.getByTestId(`consumer-${i}`).textContent).toBe(
          i === active ? `route${i}` : "",
        );
      }
    };

    const { unmount } = render(tree);

    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await router.navigate(`route${i + 1}`);
      });
    }

    expectOnlyActive(10);

    unmount();
    render(tree);

    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await router.navigate(`route${i % 10}`);
      });
    }

    expectOnlyActive(9);
  });

  it("3.4: conditional toggle 20 useRouteNode × 100 — hidden consumers release their router subscriptions", () => {
    const toggleRef: { current: (() => void) | null } = { current: null };

    const consumers = makeNodeConsumers(20, "ToggleConsumer");

    const Toggle: FC = () => {
      const [show, setShow] = useState(true);

      toggleRef.current = () => {
        setShow((s) => !s);
      };

      return show ? (
        <>
          {consumers.map((Consumer, i) => (
            <Consumer key={i} />
          ))}
        </>
      ) : null;
    };

    const live = countLiveSubscriptions(router);

    render(
      <RouterProvider router={router}>
        <Toggle />
      </RouterProvider>,
    );

    const shown = live();

    for (let i = 0; i < 100; i++) {
      act(() => {
        toggleRef.current?.();
      });
    }

    // Each of the 20 nodes holds one router subscription (#467), and hiding
    // its consumer releases it.
    expect(live()).toBe(shown);

    act(() => {
      toggleRef.current?.();
    });

    expect(live()).toBe(shown - 20);
  });

  it("3.5: React StrictMode double mount + navigation — each consumer renders only for its node's enter and leave", async () => {
    const renderCounts: number[] = Array.from({ length: 10 }, () => 0);

    const consumers = Array.from({ length: 10 }, (_, i) =>
      makeRenderCountingConsumer(renderCounts, i, `StrictConsumer${i}`),
    );

    render(
      <StrictMode>
        <RouterProvider router={router}>
          {consumers.map((Consumer, i) => (
            <Consumer key={i} />
          ))}
        </RouterProvider>
      </StrictMode>,
    );

    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await router.navigate(`route${i + 1}`);
      });
    }

    // StrictMode renders each pass twice: the mount, then one pass per enter
    // and per leave of the consumer's node. route0 is active at mount, so its
    // consumer only leaves.
    renderCounts.forEach((count, i) => {
      expect(count).toBe(i === 0 ? 4 : 6);
    });
  });

  it("3.6: router stop/restart while 50 components mounted — components receive post-restart navigations", async () => {
    const renderCounts: number[] = Array.from({ length: 50 }, () => 0);

    const consumers = Array.from({ length: 50 }, (_, i) =>
      makeRenderCountingConsumer(renderCounts, i, `RestartConsumer${i}`),
    );

    render(
      <RouterProvider router={router}>
        {consumers.map((Consumer, i) => (
          <Consumer key={i} />
        ))}
      </RouterProvider>,
    );

    for (let i = 0; i < 5; i++) {
      await act(async () => {
        await router.navigate(`route${i + 1}`);
      });
    }

    const countsAfterFirstPhase = [...renderCounts];

    router.stop();

    await act(async () => {
      await router.start("/route0");
    });

    for (let i = 0; i < 5; i++) {
      await act(async () => {
        await router.navigate(`route${i + 1}`);
      });
    }

    renderCounts.forEach((count, i) => {
      expect(count).toBeGreaterThanOrEqual(countsAfterFirstPhase[i]);
    });

    const totalAfter = renderCounts.reduce((a, b) => a + b, 0);
    const totalBefore = countsAfterFirstPhase.reduce((a, b) => a + b, 0);

    expect(totalAfter).toBeGreaterThan(totalBefore);
  });

  it("3.7: dynamic nodeName rapid switch × 100 on 20 components — every consumer follows its current nodeName", async () => {
    const nodeNameRef: { current: (name: string) => void } = {
      current: () => {},
    };

    const NodeConsumer: FC<{ nodeName: string }> = ({ nodeName }) => {
      const { route } = useRouteNode(nodeName);

      return <div data-node={nodeName} data-route={route?.name ?? ""} />;
    };

    const Parent: FC = () => {
      const [nodeNames, setNodeNames] = useState<string[]>(
        Array.from({ length: 20 }, (_, i) => `route${i}`),
      );

      nodeNameRef.current = (name: string) => {
        setNodeNames(Array.from({ length: 20 }, () => name));
      };

      return (
        <RouterProvider router={router}>
          {nodeNames.map((name, i) => (
            <NodeConsumer key={i} nodeName={name} />
          ))}
        </RouterProvider>
      );
    };

    const { container } = render(<Parent />);

    for (let i = 0; i < 100; i++) {
      act(() => {
        nodeNameRef.current(`route${i % 10}`);
      });
    }

    const finalName = `route${99 % 10}`;

    await act(async () => {
      await router.navigate(finalName);
    });

    // All 20 watch the final node now, so all 20 see it activate.
    expect(
      container.querySelectorAll(
        `[data-node="${finalName}"][data-route="${finalName}"]`,
      ),
    ).toHaveLength(20);
  });

  it("3.8: mount/unmount Link × 200 cycles — no router subscription survives, Link navigates after cycles", async () => {
    const live = countLiveSubscriptions(router);

    for (let i = 0; i < 200; i++) {
      const { unmount } = render(
        <RouterProvider router={router}>
          <Link routeName="route0">L</Link>
        </RouterProvider>,
      );

      unmount();
    }

    expect(live()).toBe(0);

    const { getByText } = render(
      <RouterProvider router={router}>
        <Link routeName="route1" activeClassName="active">
          go
        </Link>
      </RouterProvider>,
    );

    const link = getByText("go");

    await act(async () => {
      fireEvent.click(link);
    });

    expect(router.getState()?.name).toBe("route1");
    expect(link).toHaveClass("active");
  });

  it("3.9: mount/unmount useRouterTransition × 200 cycles — the router's transitions still reach a consumer", async () => {
    const TransitionConsumer: FC = () => {
      useRouterTransition();

      return <div />;
    };

    for (let i = 0; i < 200; i++) {
      const { unmount } = render(
        <RouterProvider router={router}>
          <TransitionConsumer />
        </RouterProvider>,
      );

      unmount();
    }

    let resolveGuard!: (allowed: boolean) => void;

    getLifecycleApi(router).addActivateGuard(
      "route1",
      () => () =>
        new Promise<boolean>((resolve) => {
          resolveGuard = resolve;
        }),
    );

    let transition = { isTransitioning: false };

    const TransitionChecker: FC = () => {
      transition = useRouterTransition();

      return null;
    };

    render(
      <RouterProvider router={router}>
        <TransitionChecker />
      </RouterProvider>,
    );

    let navigation!: Promise<unknown>;

    await act(async () => {
      navigation = router.navigate("route1");
    });

    expect(transition.isTransitioning).toBe(true);

    await act(async () => {
      resolveGuard(true);
      await navigation;
    });

    expect(transition.isTransitioning).toBe(false);
    expect(router.getState()?.name).toBe("route1");
  });

  it("3.10: rapid start/stop cycling × 100 with mounted components — consumers follow the navigation after the cycles", async () => {
    const localRouter = createStressRouter(10);

    await localRouter.start("/route0");

    const consumers = makeNodeConsumers(10, "StartStopConsumer");

    const { getByTestId, unmount } = render(
      <RouterProvider router={localRouter}>
        {consumers.map((Consumer, i) => (
          <Consumer key={i} />
        ))}
      </RouterProvider>,
    );

    for (let i = 0; i < 100; i++) {
      await act(async () => {
        localRouter.stop();
      });

      await act(async () => {
        await localRouter.start("/route0");
      });
    }

    await act(async () => {
      await localRouter.navigate("route1");
    });

    expect(getByTestId("StartStopConsumer1").textContent).toBe("route1");
    expect(getByTestId("StartStopConsumer0").textContent).toBe("");

    unmount();
    localRouter.stop();
  });

  it("3.11: navigate during unmount — no unhandled rejections", async () => {
    const NavigateOnUnmount: FC = () => {
      const routerRef = useRef(router);

      useEffect(() => {
        return () => {
          void routerRef.current.navigate("route1");
        };
      }, []);

      useRouteNode("route0");

      return <div />;
    };

    const { unmount } = render(
      <RouterProvider router={router}>
        <NavigateOnUnmount />
      </RouterProvider>,
    );

    unmount();

    await new Promise<void>((resolve) => {
      setTimeout(resolve, 50);
    });

    // The cleanup's navigation committed. It discards the promise without a
    // handler, so a rejection would fail the run through vitest's own handler.
    expect(router.getState()?.name).toBe("route1");
  });

  it("3.11b: 50 mount/unmount cycles with concurrent navigate — no leaks, no rejections", async () => {
    const NavigateOnUnmount: FC<{ target: string }> = ({ target }) => {
      const routerRef = useRef(router);
      const targetRef = useRef(target);

      targetRef.current = target;

      useEffect(() => {
        return () => {
          // Fire-and-forget navigate from cleanup — must not crash or leak.
          void routerRef.current.navigate(targetRef.current).catch(() => {});
        };
      }, []);

      useRouteNode("");

      return <div />;
    };

    const runCycle = async (cycle: number): Promise<void> => {
      const target = `route${(cycle % 10) + 1}`;

      render(
        <RouterProvider router={router}>
          <NavigateOnUnmount target={target} />
        </RouterProvider>,
      );

      // Kick off a concurrent navigate BEFORE unmount — reproduces the race
      // between in-flight transition and RouterProvider teardown.
      const concurrent = router.navigate(`route${cycle % 5}`).catch(() => {});

      cleanup();

      await concurrent;
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 5);
      });
    };

    // Warm-up: the first cycles pay the one-time costs of these paths, which
    // a run of this test alone would otherwise read.
    for (let cycle = 0; cycle < 10; cycle++) {
      await runCycle(cycle);
    }

    const heapBefore = takeHeapSnapshot();

    for (let cycle = 0; cycle < 50; cycle++) {
      await runCycle(cycle);
    }

    const heapAfter = takeHeapSnapshot();

    // Throughput ceiling: max(8-10x the healthy maximum, 256 KB), the maximum
    // taken from this test run alone, which reads more than the whole suite.
    // A listener kept after unmount stays below it at 50 cycles.
    expect(heapAfter - heapBefore).toBeLessThan(3 * MB);
  });

  it("3.12: 10000 navigate cycles on single mounted tree — bounded heap growth", async () => {
    const consumers = makeNodeConsumers(20, "HeapConsumer");

    const { unmount } = render(
      <RouterProvider router={router}>
        {consumers.map((Consumer, i) => (
          <Consumer key={i} />
        ))}
      </RouterProvider>,
    );

    // Warm up + baseline after initial allocations settle.
    for (let i = 0; i < 100; i++) {
      await act(async () => {
        await router.navigate(`route${(i % 10) + 1}`);
      });
    }

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 10_000; i++) {
      await act(async () => {
        await router.navigate(`route${(i % 10) + 1}`);
      });
    }

    const heapAfter = takeHeapSnapshot();

    // Throughput ceiling: max(8-10x the healthy maximum, 256 KB). A source
    // that kept every snapshot it published stays below it at this N, and the
    // N that would catch it does not fit the suite's runtime.
    expect(heapAfter - heapBefore).toBeLessThan(7.5 * MB);
    expect(router.getState()).toBeDefined();

    unmount();
  });

  it("3.13: 200 router instances disposed — the node and transition caches release their routers", async () => {
    // The consumer reaches the per-router caches of useRouteNode and
    // useRouterTransition. A cache that held its router keeps every router of
    // the loop reachable.
    const FullCacheConsumer: FC = () => {
      useRouteNode("route0");
      useRoute();
      useRouterTransition();

      return <div />;
    };

    FullCacheConsumer.displayName = "FullCacheConsumer";

    const runCycle = async (): Promise<void> => {
      const localRouter = createStressRouter(10);

      await localRouter.start("/route0");

      render(
        <RouterProvider router={localRouter}>
          <FullCacheConsumer />
          <FullCacheConsumer />
          <FullCacheConsumer />
        </RouterProvider>,
      );

      await act(async () => {
        await localRouter.navigate("route1");
      });

      cleanup();
      localRouter.stop();
    };

    // Warm-up: the first cycles pay the one-time costs of these paths, which
    // a run of this test alone would otherwise read.
    for (let i = 0; i < 100; i++) {
      await runCycle();
    }

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 200; i++) {
      await runCycle();
    }

    const heapAfter = takeHeapSnapshot();

    // Catches a cache that holds its router. The threshold sits inside
    // [max(3x the healthy maximum, 256 KB); that leak's reading / 3].
    expect(heapAfter - heapBefore).toBeLessThan(1 * MB);

    // Sanity: a fresh router still works after the burst.
    const finalRouter = createStressRouter(10);

    await finalRouter.start("/route0");

    const { unmount } = render(
      <RouterProvider router={finalRouter}>
        <FullCacheConsumer />
      </RouterProvider>,
    );

    await act(async () => {
      await finalRouter.navigate("route1");
    });

    expect(finalRouter.getState()?.name).toBe("route1");

    unmount();
    finalRouter.stop();
  });
});
