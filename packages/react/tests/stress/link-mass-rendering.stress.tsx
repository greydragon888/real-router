import { browserPluginFactory } from "@real-router/browser-plugin";
import {
  render,
  act,
  screen,
  cleanup,
  fireEvent,
} from "@testing-library/react";
import { Profiler, useState } from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

import { RouterProvider, Link } from "@real-router/react";

import { createStressRouter, navigateSequentially } from "./helpers";

import type { Router } from "@real-router/core";
import type { FC } from "react";

// Counts the commits of each Link. The Profiler reports a commit when
// something under it rendered; the wrapper does not re-render on navigation,
// so after the mount commit only the Link's own updates count.
const makeActiveWrappers = (linkCommits: number[], count: number): FC[] =>
  Array.from({ length: count }, (_, i) => {
    const W: FC = () => (
      <Profiler
        id={`link-${i}`}
        onRender={() => {
          linkCommits[i]++;
        }}
      >
        <Link
          routeName={`route${i}`}
          activeClassName="active"
          data-testid={`link-${i}`}
        >
          Link {i}
        </Link>
      </Profiler>
    );

    W.displayName = `W${i}`;

    return W;
  });

const sum = (counts: number[]): number => counts.reduce((s, c) => s + c, 0);

describe("link-mass-rendering stress tests", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(500);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
    cleanup();
  });

  it("2.1: 500 Links mount — one commit each, no render loops", () => {
    const linkCommits: number[] = Array.from({ length: 500 }, () => 0);
    const wrappers = makeActiveWrappers(linkCommits, 500);

    render(
      <RouterProvider router={router}>
        {wrappers.map((W, i) => (
          <W key={i} />
        ))}
      </RouterProvider>,
    );

    expect(sum(linkCommits)).toBe(500);
    expect(Math.max(...linkCommits)).toBe(1);
  });

  it("2.2: 500 Links to different routes + navigate to one — only the 2 Links whose active state flips re-render", async () => {
    const linkCommits: number[] = Array.from({ length: 500 }, () => 0);

    const wrappers = makeActiveWrappers(linkCommits, 500);

    render(
      <RouterProvider router={router}>
        {wrappers.map((W, i) => (
          <W key={i} />
        ))}
      </RouterProvider>,
    );

    expect(sum(linkCommits)).toBe(500);

    await act(async () => {
      await router.navigate("route5");
    });

    // link-0 leaves the active state and link-5 enters it.
    expect(sum(linkCommits)).toBe(502);
    expect(linkCommits[0]).toBe(2);
    expect(linkCommits[5]).toBe(2);

    expect(screen.getByTestId("link-5")).toHaveClass("active");
    expect(screen.getByTestId("link-0")).not.toHaveClass("active");
    expect(document.querySelectorAll(".active")).toHaveLength(1);
  });

  it("2.3: 500 Links + 50 navigations round-robin — a Link re-renders only when its active state flips", async () => {
    const linkCommits: number[] = Array.from({ length: 500 }, () => 0);

    const wrappers = makeActiveWrappers(linkCommits, 500);

    render(
      <RouterProvider router={router}>
        {wrappers.map((W, i) => (
          <W key={i} />
        ))}
      </RouterProvider>,
    );

    expect(sum(linkCommits)).toBe(500);

    await act(async () => {
      await router.navigate("users.list");
    });

    const routeNames = Array.from({ length: 50 }, (_, i) => `route${i}`);

    await navigateSequentially(
      router,
      routeNames.map((name) => ({ name })),
    );

    // users.list deactivates link-0, then each of the 50 navigations
    // activates one Link and deactivates the one before it: 100 flips. link-0
    // flips three times; the 450 Links past route49 never do.
    expect(sum(linkCommits)).toBe(500 + 100);
    expect(Math.max(...linkCommits)).toBe(4);
    expect(linkCommits.slice(50).every((commits) => commits === 1)).toBe(true);

    expect(screen.getByTestId("link-49")).toHaveClass("active");
    expect(document.querySelectorAll(".active")).toHaveLength(1);
  });

  it("2.4: 200 Links with inline routeParams + parent re-render × 10 — the comparator keeps every Link from re-rendering", async () => {
    // A Link prints its href through router.buildUrl, which a URL plugin
    // provides, on every render: the calls count Link renders, and a parent
    // re-render a Link bails out of adds none. The children are one string:
    // `Link {i}` is an array, a new one on every render, and the comparator
    // compares children by reference.
    // This test runs its own router, with the URL plugin; afterEach stops it.
    router.stop();
    router = createStressRouter(200);
    router.usePlugin(browserPluginFactory());
    await router.start("/route0");

    const buildUrl = vi.spyOn(router, "buildUrl");

    const Parent: FC = () => {
      const [, forceUpdate] = useState(0);
      const [className, setClassName] = useState<string>();

      return (
        <div>
          <button
            data-testid="trigger"
            onClick={() => {
              forceUpdate((c) => c + 1);
            }}
          >
            trigger
          </button>
          <button
            data-testid="restyle"
            onClick={() => {
              setClassName("restyled");
            }}
          >
            restyle
          </button>
          {Array.from({ length: 200 }, (_, i) => (
            <Link
              key={i}
              routeName={`route${i}`}
              routeParams={{ id: String(i) }}
              className={className}
              data-testid={`link-${i}`}
            >
              {`Link ${i}`}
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

    // StrictMode runs each render twice.
    expect(buildUrl).toHaveBeenCalledTimes(200 * 2);

    const trigger = screen.getByTestId("trigger");

    for (let i = 0; i < 10; i++) {
      act(() => {
        trigger.click();
      });
    }

    // Each inline routeParams is a new object with the same values.
    expect(buildUrl).toHaveBeenCalledTimes(200 * 2);

    // Control: a prop the comparator honors re-renders every Link, and the
    // count sees it.
    act(() => {
      screen.getByTestId("restyle").click();
    });

    expect(buildUrl).toHaveBeenCalledTimes(200 * 2 * 2);
  });

  it("2.5: 200 Links with deep routeParams + navigation — areLinkPropsEqual correctly compares", async () => {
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

  it("2.6: 50 rapid Link clicks without await — 0 unhandled rejections, final route is correct", async () => {
    render(
      <RouterProvider router={router}>
        <Link routeName="route5" activeClassName="active" data-testid="link">
          Link
        </Link>
      </RouterProvider>,
    );

    const link = screen.getByTestId("link");

    for (let i = 0; i < 50; i++) {
      fireEvent.click(link);
    }

    await act(async () => {});

    expect(link).toHaveClass("active");
  });

  it("2.7: 20 Links with dynamic routeName changing 99 times — the active state follows the current routeName", () => {
    const Parent: FC = () => {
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

    for (let i = 0; i < 99; i++) {
      act(() => {
        changeButton.click();
      });
    }

    // routeIndex 49: link-1 points at route0, the active route, and no other
    // Link does.
    expect(screen.getByTestId("link-1")).toHaveClass("active");
    expect(document.querySelectorAll(".active")).toHaveLength(1);
  });

  it("2.8: 2000 Links mount + one navigation — bounded fanout, no O(N²) regression", async () => {
    const LINK_COUNT = 2000;

    const linkCommits: number[] = Array.from({ length: LINK_COUNT }, () => 0);
    const wrappers = makeActiveWrappers(linkCommits, LINK_COUNT);

    render(
      <RouterProvider router={router}>
        {wrappers.map((W, i) => (
          <W key={i} />
        ))}
      </RouterProvider>,
    );

    const afterMount = sum(linkCommits);

    const t0 = performance.now();

    await navigateSequentially(router, [{ name: "route1" }]);

    const elapsed = performance.now() - t0;

    // One navigation re-renders the Link that left the active state and the
    // one that entered it.
    expect(sum(linkCommits) - afterMount).toBe(2);
    expect(linkCommits[0]).toBe(2);
    expect(linkCommits[1]).toBe(2);

    // Soft bound: 2000 Link fanout + one navigate must stay under 5s even on slow CI.
    expect(elapsed).toBeLessThan(5000);
  });
});
