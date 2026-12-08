import { createRouteNodeSource } from "@real-router/sources";
import { render, act, cleanup } from "@testing-library/preact";
import { useState } from "preact/hooks";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { RouterProvider, useRouteNode, useRoute } from "@real-router/preact";

import {
  countLiveSubscriptions,
  createStressRouter,
  navigateSequentially,
  roundRobinRoutes,
  takeHeapSnapshot,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";
import type { FunctionComponent } from "preact";

const DUPLICATE_LITERAL = 5;
const OUTSIDE_ROUTES = ["route0", "route1", "route2", "route3", "route4"];
const USERS_LIST_ROUTE = "users.list";

const makeCountingConsumer = (
  renderCounts: number[],
  i: number,
  prefix: string,
): FunctionComponent => {
  const C: FunctionComponent = () => {
    useRouteNode(`route${i}`);
    renderCounts[i]++;

    return <div />;
  };

  C.displayName = `${prefix}${i}`;

  return C;
};

describe("subscription-fanout stress tests", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(50);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
    cleanup();
  });

  it("1.1: 50 useRouteNode on different nodes + 100 navigations — each re-renders only when its node is navigated to", async () => {
    const renderCounts: number[] = Array.from({ length: 50 }, () => 0);

    const subscribers = Array.from({ length: 50 }, (_, i) =>
      makeCountingConsumer(renderCounts, i, "Sub"),
    );

    render(
      <RouterProvider router={router}>
        {subscribers.map((Sub, i) => (
          <Sub key={i} />
        ))}
      </RouterProvider>,
    );

    const countsAfterMount = [...renderCounts];

    await act(async () => {
      await router.navigate(USERS_LIST_ROUTE);
    });

    const routeNames = Array.from({ length: 50 }, (_, i) => `route${i}`);
    const sequence = roundRobinRoutes(routeNames, 100);

    await navigateSequentially(
      router,
      sequence.map((name) => ({ name })),
    );

    // A consumer renders when its node turns active and when it turns
    // inactive: twice per round of the sequence. route0 also left the start
    // state for users.list, and route49 stays active at the end.
    const deltas = renderCounts.map((count, i) => count - countsAfterMount[i]);
    const expected = deltas.map(() => 4);

    expected[0] = 5;
    expected[49] = 3;

    expect(deltas).toStrictEqual(expected);
  });

  it("1.2: 20 useRoute + 30 useRouteNode('') consumers + 100 navigations — each re-renders on every navigation", async () => {
    await act(async () => {
      await router.navigate(USERS_LIST_ROUTE);
    });

    let routeRenders = 0;
    let rootNodeRenders = 0;

    const RouteConsumer: FunctionComponent = () => {
      useRoute();
      routeRenders++;

      return <div />;
    };

    const RootNodeConsumer: FunctionComponent = () => {
      useRouteNode("");
      rootNodeRenders++;

      return <div />;
    };

    render(
      <RouterProvider router={router}>
        {Array.from({ length: 20 }, (_, i) => (
          <RouteConsumer key={`r-${i}`} />
        ))}
        {Array.from({ length: 30 }, (_, i) => (
          <RootNodeConsumer key={`n-${i}`} />
        ))}
      </RouterProvider>,
    );

    const routeAfterMount = routeRenders;
    const rootAfterMount = rootNodeRenders;

    const routeNames = Array.from({ length: 10 }, (_, i) => `route${i}`);
    const sequence = roundRobinRoutes(routeNames, 100);

    await navigateSequentially(
      router,
      sequence.map((name) => ({ name })),
    );

    expect(routeRenders - routeAfterMount).toBe(20 * 100);
    expect(rootNodeRenders - rootAfterMount).toBe(30 * 100);
  });

  it("1.3: 50 useRouteNode('users') + 50 inside users + 50 outside — renders only during users navigations", async () => {
    let usersRenders = 0;

    const subscribers = Array.from({ length: 50 }, (_, i) => {
      const Sub: FunctionComponent = () => {
        useRouteNode("users");
        usersRenders++;

        return <div />;
      };

      Sub.displayName = `UsersSub${i}`;

      return Sub;
    });

    render(
      <RouterProvider router={router}>
        {subscribers.map((Sub, i) => (
          <Sub key={i} />
        ))}
      </RouterProvider>,
    );

    const rendersAfterMount = usersRenders;

    const usersRoutes = [
      { name: USERS_LIST_ROUTE },
      { name: "users.view", params: { id: "1" } },
      { name: "users.edit", params: { id: "1" } },
      { name: USERS_LIST_ROUTE },
      { name: "users.view", params: { id: "2" } },
    ];

    for (let i = 0; i < 10; i++) {
      for (const r of usersRoutes) {
        await act(async () => {
          await router.navigate(r.name, r.params);
        });
      }
    }

    const usersNavigationRenders = usersRenders - rendersAfterMount;

    expect(usersNavigationRenders).toBe(50 * 50);

    const outsideRoutes = roundRobinRoutes(OUTSIDE_ROUTES, 50);

    const rendersBeforeOutside = usersRenders;

    await navigateSequentially(
      router,
      outsideRoutes.map((name) => ({ name })),
    );
    const rendersAfterOutside = usersRenders - rendersBeforeOutside;

    expect(rendersAfterOutside).toBe(50);
  });

  it("1.4: mount/unmount 10 components concurrently with navigation — hidden consumers keep no router subscription", async () => {
    let errorThrown: unknown = null;
    const live = countLiveSubscriptions(router);

    const NodeComp: FunctionComponent<{ name: string }> = ({ name }) => {
      useRouteNode(name);

      return <div />;
    };

    const Toggle: FunctionComponent = () => {
      const [show, setShow] = useState(true);

      return (
        <div>
          <button
            data-testid="toggle"
            onClick={() => {
              setShow((s) => !s);
            }}
          >
            toggle
          </button>
          {show &&
            Array.from({ length: 10 }, (_, i) => (
              <NodeComp key={i} name={`route${i % DUPLICATE_LITERAL}`} />
            ))}
        </div>
      );
    };

    const { getByTestId } = render(
      <RouterProvider router={router}>
        <Toggle />
      </RouterProvider>,
    );

    const toggle = getByTestId("toggle");

    try {
      for (let i = 0; i < 10; i++) {
        await act(async () => {
          toggle.click();
          await router.navigate(`route${(i % DUPLICATE_LITERAL) + 1}`);
        });
      }
    } catch (error) {
      errorThrown = error;
    }

    expect(errorThrown).toBeNull();

    // Ten toggles leave the consumers shown: the provider's route source and
    // one node source per distinct name (route0..route4) hold a subscription.
    expect(live()).toBe(1 + DUPLICATE_LITERAL);

    await act(() => {
      toggle.click();
    });

    // Hidden, the node sources lost their last listener and let go.
    expect(live()).toBe(1);
  });

  it("10000 navigate cycles — subscriptions do not accumulate", async () => {
    const renderCounts: number[] = Array.from({ length: 10 }, () => 0);
    const live = countLiveSubscriptions(router);

    const consumers = Array.from({ length: 10 }, (_, i) =>
      makeCountingConsumer(renderCounts, i, "MemLeakConsumer"),
    );
    // The hooks read the same cached node sources.
    const sourceLive = Array.from({ length: 10 }, (_, i) =>
      countLiveSubscriptions(createRouteNodeSource(router, `route${i}`)),
    );
    const oneListenerEach = Array.from({ length: 10 }, () => 1);

    render(
      <RouterProvider router={router}>
        {consumers.map((Consumer, i) => (
          <Consumer key={i} />
        ))}
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("users.list");
    });

    // The provider's route source and one node source per consumer.
    expect(live()).toBe(11);
    expect(sourceLive.map((count) => count())).toStrictEqual(oneListenerEach);

    const routeNames = Array.from({ length: 10 }, (_, i) => `route${i}`);
    const sequence = roundRobinRoutes(routeNames, 10_000);

    const heapBefore = takeHeapSnapshot();

    await navigateSequentially(
      router,
      sequence.map((name) => ({ name })),
    );

    const heapAfter = takeHeapSnapshot();

    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md). The subscription counts and the
    // render counts below hold the claim.
    expect(heapAfter - heapBefore).toBeLessThan(4.5 * MB);

    expect(live()).toBe(11);
    expect(sourceLive.map((count) => count())).toStrictEqual(oneListenerEach);

    // A consumer renders at mount, then once on each entry to its route and
    // once on each exit: route0 also left the start state for users.list,
    // and route9 stays active at the end.
    const expected = renderCounts.map(() => 2001);

    expected[0] = 2002;
    expected[9] = 2000;

    expect(renderCounts).toStrictEqual(expected);

    expect(router.getState()?.name).toBe("route9");
  });

  it("1.5: dynamic nodeName changes 100 times — each switch shows the route of the current nodeName", async () => {
    // route1 sits outside "users": the root node shows it and the users node
    // shows none, so every switch changes what the consumer renders.
    await act(async () => {
      await router.navigate("route1");
    });

    const DynamicNode: FunctionComponent<{ nodeName: string }> = ({
      nodeName,
    }) => {
      const { route } = useRouteNode(nodeName);

      return <div data-testid="dynamic">{route?.name ?? "none"}</div>;
    };

    const Wrapper: FunctionComponent = () => {
      const [name, setName] = useState("users");

      return (
        <div>
          <button
            data-testid="change"
            onClick={() => {
              setName((n) => (n === "users" ? "" : "users"));
            }}
          >
            change
          </button>
          <DynamicNode nodeName={name} />
        </div>
      );
    };

    const { getByTestId } = render(
      <RouterProvider router={router}>
        <Wrapper />
      </RouterProvider>,
    );

    const changeButton = getByTestId("change");

    expect(getByTestId("dynamic").textContent).toBe("none");

    for (let i = 1; i <= 100; i++) {
      await act(() => {
        changeButton.click();
      });

      expect(getByTestId("dynamic").textContent).toBe(
        i % 2 === 1 ? "route1" : "none",
      );
    }

    await act(async () => {
      await router.navigate("users.view", { id: "1" });
    });

    expect(getByTestId("dynamic").textContent).toBe("users.view");
  });
});
