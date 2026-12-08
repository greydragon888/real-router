import { browserPluginFactory } from "@real-router/browser-plugin";
import { getLifecycleApi } from "@real-router/core/api";
import {
  render,
  act,
  screen,
  cleanup,
  fireEvent,
} from "@testing-library/preact";
import { useState } from "preact/hooks";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

import { RouterProvider, Link } from "@real-router/preact";

import { createStressRouter, navigateSequentially } from "./helpers";

import type { Router } from "@real-router/core";
import type { MockInstance } from "vitest";

const deepParams = (i: number): Record<string, string> => ({
  id: String(i),
  a: "1",
  b: "2",
  c: "3",
  d: "4",
  e: "5",
  f: "6",
  g: "7",
  h: "8",
  j: "9",
});

const renderLinks = (router: Router, count: number): void => {
  render(
    <RouterProvider router={router}>
      {Array.from({ length: count }, (_, i) => (
        <Link
          key={i}
          routeName={`route${i}`}
          activeClassName="active"
          data-testid={`link-${i}`}
        >
          {`Link ${i}`}
        </Link>
      ))}
    </RouterProvider>,
  );
};

/** Link renders per route name, read from the calls of `router.buildUrl`. */
const rendersByRoute = (buildUrl: MockInstance): Record<string, number> => {
  const counts: Record<string, number> = {};

  for (const call of buildUrl.mock.calls) {
    const name = String(call[0]);

    counts[name] = (counts[name] ?? 0) + 1;
  }

  return counts;
};

describe("link-mass-rendering stress tests", () => {
  let router: Router;
  // A Link prints its href through router.buildUrl, which the URL plugin
  // provides, on every render and nowhere else: the calls count Link renders.
  let buildUrl: MockInstance;

  beforeEach(async () => {
    router = createStressRouter(500);
    router.usePlugin(browserPluginFactory());
    await router.start("/route0");
    buildUrl = vi.spyOn(router, "buildUrl");
  });

  afterEach(() => {
    router.stop();
    cleanup();
  });

  it("2.1: 500 Links mount — exactly 500 renders, no render loops", async () => {
    renderLinks(router, 500);

    await act(async () => {});

    expect(buildUrl).toHaveBeenCalledTimes(500);
    expect(Math.max(...Object.values(rendersByRoute(buildUrl)))).toBe(1);
  });

  it("2.2: 500 Links to different routes + navigate to one — only the 2 Links whose active state flips re-render", async () => {
    renderLinks(router, 500);
    buildUrl.mockClear();

    await act(async () => {
      await router.navigate("route5");
    });

    expect(rendersByRoute(buildUrl)).toStrictEqual({ route0: 1, route5: 1 });
    expect(screen.getByTestId("link-5")).toHaveClass("active");
    expect(screen.getByTestId("link-0")).not.toHaveClass("active");
    expect(document.querySelectorAll(".active")).toHaveLength(1);
  });

  it("2.3: 500 Links + 50 navigations round-robin — a Link re-renders only when its active state flips", async () => {
    renderLinks(router, 500);
    buildUrl.mockClear();

    await act(async () => {
      await router.navigate("users.list");
    });

    const routeNames = Array.from({ length: 50 }, (_, i) => `route${i}`);

    await navigateSequentially(
      router,
      routeNames.map((name) => ({ name })),
    );

    // route0 turns inactive for users.list, active again, then inactive;
    // route1..route48 turn active and inactive; route49 stays active.
    const expected: Record<string, number> = { route0: 3, route49: 1 };

    for (let i = 1; i < 49; i++) {
      expected[`route${i}`] = 2;
    }

    expect(rendersByRoute(buildUrl)).toStrictEqual(expected);
    expect(screen.getByTestId("link-49")).toHaveClass("active");
    expect(document.querySelectorAll(".active")).toHaveLength(1);
  });

  it("2.5: 200 Links with deep routeParams + navigation — correct active state", async () => {
    render(
      <RouterProvider router={router}>
        {Array.from({ length: 200 }, (_, i) => (
          <Link
            key={i}
            routeName={`route${i}`}
            routeParams={deepParams(i)}
            activeClassName="active"
            data-testid={`link-${i}`}
          >
            Link {i}
          </Link>
        ))}
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("route10");
    });

    expect(screen.getByTestId("link-10")).toHaveClass("active");
    expect(screen.getByTestId("link-0")).not.toHaveClass("active");
    expect(document.querySelectorAll(".active")).toHaveLength(1);

    await act(async () => {
      await router.navigate("route50");
    });

    expect(screen.getByTestId("link-50")).toHaveClass("active");
    expect(screen.getByTestId("link-10")).not.toHaveClass("active");
    expect(document.querySelectorAll(".active")).toHaveLength(1);
  });

  it("2.6: 50 rapid clicks across two guarded Links without await — every cancelled navigation is handled, the last click wins", async () => {
    // Pending guards hold each navigation open, so every click cancels the
    // one before it and that navigation's promise rejects. A Link that let
    // the rejection through would leave it unhandled.
    const lifecycle = getLifecycleApi(router);
    const pending: ((allowed: boolean) => void)[] = [];

    for (const name of ["route5", "route6"]) {
      lifecycle.addActivateGuard(
        name,
        () => () =>
          new Promise<boolean>((resolve) => {
            pending.push(resolve);
          }),
      );
    }

    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };

    process.on("unhandledRejection", onUnhandled);

    try {
      render(
        <RouterProvider router={router}>
          <Link routeName="route5" data-testid="link-5">
            5
          </Link>
          <Link routeName="route6" data-testid="link-6">
            6
          </Link>
        </RouterProvider>,
      );

      const links = [
        screen.getByTestId("link-5"),
        screen.getByTestId("link-6"),
      ];

      for (let i = 0; i < 50; i++) {
        fireEvent.click(links[i % 2]);
      }

      expect(pending).toHaveLength(50);

      await act(async () => {
        pending[49](true);
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(unhandled).toStrictEqual([]);
      expect(router.getState()?.name).toBe("route6");
      expect(links[1]).toHaveClass("active");
      expect(links[0]).not.toHaveClass("active");
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("2.7: 20 Links with dynamic routeName changing 100 times — the active class follows each Link's current routeName", async () => {
    const Parent = () => {
      const [routeIndex, setRouteIndex] = useState(0);

      return (
        <div>
          <button
            data-testid="change"
            onClick={() => {
              setRouteIndex((i) => (i + 1) % 50);
            }}
          >
            change
          </button>
          {Array.from({ length: 20 }, (_, i) => (
            <Link
              key={i}
              routeName={`route${(routeIndex + i) % 50}`}
              activeClassName="active"
              data-testid={`link-${i}`}
            >
              Link {i}
            </Link>
          ))}
        </div>
      );
    };

    render(
      <RouterProvider router={router}>
        <Parent />
      </RouterProvider>,
    );

    const changeButton = screen.getByTestId("change");
    const activeLinks = (): boolean[] =>
      Array.from({ length: 20 }, (_, i) =>
        screen.getByTestId(`link-${i}`).classList.contains("active"),
      );

    // The router stays on route0: after the i-th change, link-k points at
    // route((i + k) % 50), and only the one pointing at route0 is active.
    for (let i = 1; i <= 100; i++) {
      await act(() => {
        changeButton.click();
      });

      expect(activeLinks()).toStrictEqual(
        Array.from({ length: 20 }, (_, k) => (i + k) % 50 === 0),
      );
    }
  });
});
