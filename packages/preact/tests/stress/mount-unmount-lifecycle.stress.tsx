import { getLifecycleApi } from "@real-router/core/api";
import { render, act, cleanup, fireEvent } from "@testing-library/preact";
import { useState, useRef } from "preact/hooks";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import {
  RouterProvider,
  useRouteNode,
  useRoute,
  useRouterTransition,
  Link,
} from "@real-router/preact";

import {
  countLiveSubscriptions,
  createStressRouter,
  takeHeapSnapshot,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";
import type { FunctionComponent } from "preact";

const makeRenderCountingConsumer = (
  renderCounts: number[],
  i: number,
  displayName: string,
): FunctionComponent => {
  const C: FunctionComponent = () => {
    renderCounts[i]++;
    useRouteNode(`route${i}`);

    return <div />;
  };

  C.displayName = displayName;

  return C;
};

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

  it("3.1: mount/unmount useRouteNode x 2000 cycles — no listener is kept", () => {
    const NodeConsumer: FunctionComponent = () => {
      useRouteNode("route0");

      return <div />;
    };

    const cycle = (): void => {
      render(
        <RouterProvider router={router}>
          <NodeConsumer />
        </RouterProvider>,
      );

      // cleanup(), not unmount(): the testing library holds every container it
      // rendered until cleanup, and the reading would hold them too.
      cleanup();
    };

    // The first cycles pay one-time costs that the reading must not carry.
    for (let i = 0; i < 10; i++) {
      cycle();
    }

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 2000; i++) {
      cycle();
    }

    const heapAfter = takeHeapSnapshot();

    // Catches a store listener kept after its consumer unmounts. The line
    // sits between max(3× the healthy maximum, 256 KB) and a third of the
    // delta with that leak, both over the whole stress suite (root CLAUDE.md).
    expect(heapAfter - heapBefore).toBeLessThan(2.75 * MB);
  });

  it("3.2: mount/unmount useRoute x 2000 cycles — no listener is kept", () => {
    const RouteConsumer: FunctionComponent = () => {
      useRoute();

      return <div />;
    };

    const cycle = (): void => {
      render(
        <RouterProvider router={router}>
          <RouteConsumer />
        </RouterProvider>,
      );

      // cleanup(), not unmount(): the testing library holds every container it
      // rendered until cleanup, and the reading would hold them too.
      cleanup();
    };

    // The first cycles pay one-time costs that the reading must not carry.
    for (let i = 0; i < 10; i++) {
      cycle();
    }

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 2000; i++) {
      cycle();
    }

    const heapAfter = takeHeapSnapshot();

    // Catches a listener kept after its consumer unmounts, in the store or on
    // the router. The line sits between max(3× the healthy maximum, 256 KB)
    // and a third of the delta with that leak, both over the whole stress
    // suite (root CLAUDE.md).
    expect(heapAfter - heapBefore).toBeLessThan(0.5 * MB);
  });

  it("3.3: 50 components mount -> navigate x 10 -> unmount -> remount -> navigate x 10", async () => {
    const renderCounts: number[] = Array.from({ length: 50 }, () => 0);

    const consumers = Array.from({ length: 50 }, (_, i) => {
      const Consumer: FunctionComponent = () => {
        const mountedRef = useRef(false);

        mountedRef.current = true;
        renderCounts[i]++;
        useRouteNode(`route${i}`);

        return <div />;
      };

      Consumer.displayName = `Consumer${i}`;

      return Consumer;
    });

    const { unmount } = render(
      <RouterProvider router={router}>
        {consumers.map((Consumer, i) => (
          <Consumer key={i} />
        ))}
      </RouterProvider>,
    );

    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await router.navigate(`route${i + 1}`);
      });
    }

    const countsAfterFirstCycle = [...renderCounts];

    countsAfterFirstCycle.forEach((count) => {
      expect(count).toBeGreaterThan(0);
    });

    unmount();

    renderCounts.fill(0);
    const { unmount: unmount2 } = render(
      <RouterProvider router={router}>
        {consumers.map((Consumer, i) => (
          <Consumer key={i} />
        ))}
      </RouterProvider>,
    );

    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await router.navigate(`route${i % 10}`);
      });
    }

    renderCounts.forEach((count) => {
      expect(count).toBeGreaterThan(0);
    });

    unmount2();
  });

  it("3.4: conditional toggle 20 useRouteNode x 100 — hidden consumers keep no router subscription", async () => {
    const toggleRef: { current: (() => void) | null } = { current: null };
    const live = countLiveSubscriptions(router);

    const consumers = Array.from({ length: 20 }, (_, i) => {
      const Consumer: FunctionComponent = () => {
        useRouteNode(`route${i}`);

        return <div />;
      };

      Consumer.displayName = `ToggleConsumer${i}`;

      return Consumer;
    });

    const Toggle: FunctionComponent = () => {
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

    render(
      <RouterProvider router={router}>
        <Toggle />
      </RouterProvider>,
    );

    // The provider's route source holds one subscription; shown, each
    // consumer's node source holds one more.
    expect(live()).toBe(21);

    for (let i = 1; i <= 100; i++) {
      await act(() => {
        toggleRef.current?.();
      });

      expect(live()).toBe(i % 2 === 1 ? 1 : 21);
    }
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

  it("3.6b: rapid stop/start cycles with mounted consumers — listeners track current router instance only", async () => {
    const renderCounts: number[] = Array.from({ length: 20 }, () => 0);
    const live = countLiveSubscriptions(router);

    const consumers = Array.from({ length: 20 }, (_, i) =>
      makeRenderCountingConsumer(renderCounts, i, `OverlapConsumer${i}`),
    );

    render(
      <RouterProvider router={router}>
        {consumers.map((Consumer, i) => (
          <Consumer key={i} />
        ))}
      </RouterProvider>,
    );

    for (let cycle = 0; cycle < 50; cycle++) {
      router.stop();
      await act(async () => {
        await router.start("/route0");
      });
    }

    // The cycles add no subscription: the provider's route source and one
    // node source per consumer.
    expect(live()).toBe(21);

    renderCounts.fill(0);

    await act(async () => {
      await router.navigate("route1");
    });

    // route0's consumer turns inactive and route1's turns active.
    expect(renderCounts.reduce((a, b) => a + b, 0)).toBe(2);
    expect(renderCounts[0]).toBe(1);
    expect(renderCounts[1]).toBe(1);
    expect(router.getState()?.name).toBe("route1");
  });

  it("3.7: dynamic nodeName rapid switch x 100 on 20 components — every consumer follows its last nodeName", async () => {
    const nodeNameRef: { current: (name: string) => void } = {
      current: () => {},
    };

    const NodeConsumer: FunctionComponent<{ nodeName: string }> = ({
      nodeName,
    }) => {
      const { route } = useRouteNode(nodeName);

      return <div data-node={nodeName}>{route?.name ?? "none"}</div>;
    };

    const Parent: FunctionComponent = () => {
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
      await act(() => {
        nodeNameRef.current(`route${i % 10}`);
      });
    }

    const finalName = `route${99 % 10}`;

    // Navigating to the last node shows it through every consumer's hook,
    // not only through the prop each consumer was given.
    await act(async () => {
      await router.navigate(finalName);
    });

    const nodes = container.querySelectorAll(`[data-node="${finalName}"]`);

    expect(nodes).toHaveLength(20);
    expect([...nodes].map((node) => node.textContent)).toStrictEqual(
      Array.from({ length: 20 }, () => finalName),
    );
  });

  it("3.8: mount/unmount Link x 200 cycles — the cycles leave no subscription, a Link navigates after them", async () => {
    const live = countLiveSubscriptions(router);

    for (let i = 0; i < 200; i++) {
      render(
        <RouterProvider router={router}>
          <Link routeName="route0">L</Link>
        </RouterProvider>,
      );

      cleanup();
    }

    expect(live()).toBe(0);

    const { getByText } = render(
      <RouterProvider router={router}>
        <Link routeName="route1">go</Link>
      </RouterProvider>,
    );

    const link = getByText("go");

    expect(link).not.toHaveClass("active");

    await act(async () => {
      fireEvent.click(link);
    });

    expect(router.getState()?.name).toBe("route1");
    expect(link).toHaveClass("active");
  });

  it("3.10: navigate during component unmount — no errors, router state consistent", async () => {
    let errorThrown: unknown = null;

    const consumers = Array.from({ length: 20 }, (_, i) => {
      const Consumer: FunctionComponent = () => {
        useRouteNode(`route${i % 10}`);

        return <div />;
      };

      Consumer.displayName = `TeardownConsumer${i}`;

      return Consumer;
    });

    const mountConsumers = () =>
      render(
        <RouterProvider router={router}>
          {consumers.map((Consumer, i) => (
            <Consumer key={i} />
          ))}
        </RouterProvider>,
      );

    let { unmount } = mountConsumers();

    try {
      for (let i = 0; i < 50; i++) {
        unmount();
        void router.navigate(`route${i % 10}`);
        ({ unmount } = mountConsumers());

        await act(async () => {
          await Promise.resolve();
          await Promise.resolve();
        });
      }
    } catch (error) {
      errorThrown = error;
    }

    expect(errorThrown).toBeNull();
    expect(router.getState()).toBeDefined();

    let lastRoute: string | null = null;

    const UpdateConsumer: FunctionComponent = () => {
      const { route } = useRouteNode("");

      lastRoute = route?.name ?? null;

      return <div />;
    };

    unmount();

    render(
      <RouterProvider router={router}>
        <UpdateConsumer />
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("route1");
    });

    expect(lastRoute).toBe("route1");
  });

  it("3.9: mount/unmount useRouterTransition x 200 cycles — the cycled router still reports its transitions", async () => {
    const TransitionConsumer: FunctionComponent = () => {
      useRouterTransition();

      return <div />;
    };

    for (let i = 0; i < 200; i++) {
      render(
        <RouterProvider router={router}>
          <TransitionConsumer />
        </RouterProvider>,
      );

      cleanup();
    }

    // A pending guard holds the transition open, so the consumer can see it.
    let allow!: (allowed: boolean) => void;

    getLifecycleApi(router).addActivateGuard(
      "route2",
      () => () =>
        new Promise<boolean>((resolve) => {
          allow = resolve;
        }),
    );

    let isTransitioning: boolean | null = null;

    const TransitionChecker: FunctionComponent = () => {
      isTransitioning = useRouterTransition().isTransitioning;

      return <div />;
    };

    render(
      <RouterProvider router={router}>
        <TransitionChecker />
      </RouterProvider>,
    );

    expect(isTransitioning).toBe(false);

    let navigation!: Promise<unknown>;

    await act(async () => {
      navigation = router.navigate("route2");
    });

    expect(isTransitioning).toBe(true);

    await act(async () => {
      allow(true);
      await navigation;
    });

    expect(isTransitioning).toBe(false);
    expect(router.getState()?.name).toBe("route2");
  });
});
