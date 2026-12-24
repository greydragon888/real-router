import { cleanup, render, screen } from "@solidjs/testing-library";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

// @ts-expect-error - link is used in JSX directives
// eslint-disable-next-line @typescript-eslint/no-unused-vars, sonarjs/unused-import
import { RouterProvider, link } from "@real-router/solid";

import {
  countAlive,
  createStressRouter,
  takeHeapSnapshot,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";

describe("link-directive stress tests", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(200);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("6.1: 100 use:link elements mount — all receive a11y attributes", () => {
    render(() => (
      <RouterProvider router={router}>
        {Array.from({ length: 100 }, (_, i) => (
          <div use:link={{ routeName: `route${i}` }} data-testid={`dlink-${i}`}>
            Link {i}
          </div>
        ))}
      </RouterProvider>
    ));

    for (let i = 0; i < 100; i++) {
      const element = screen.getByTestId(`dlink-${i}`);

      expect(element.getAttribute("role")).toBe("link");
      expect(element.getAttribute("tabindex")).toBe("0");
    }
  });

  // A detached element takes its click listeners with it, so the heap does not see
  // one that the directive forgot: a click after an unmount does, in
  // `link-directive.test.tsx`.
  it("6.2: mount/unmount 100 use:link elements × 50 cycles — bounded heap", () => {
    const cycle = (): void => {
      render(() => (
        <RouterProvider router={router}>
          {Array.from({ length: 100 }, (_, i) => (
            <div
              use:link={{ routeName: `route${i}` }}
              data-testid={`dlink-${i}`}
            >
              Link {i}
            </div>
          ))}
        </RouterProvider>
      ));

      cleanup();
    };

    // Warm-up: the path's one-off costs land before the first reading.
    // `cleanup()` disposes each cycle: Testing Library holds every container
    // until it runs.
    for (let i = 0; i < 50; i++) {
      cycle();
    }

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 50; i++) {
      cycle();
    }

    const heapAfter = takeHeapSnapshot();

    // Genuine heap guard: the router outlives the loop, and the threshold
    // sits between max(3× the healthy delta, 256 KB) and a third of the
    // delta with the signal bridge's unsubscribe removed.
    expect(heapAfter - heapBefore).toBeLessThan(1 * MB);
  });

  it("6.3: 100 use:link with activeClassName — correct active class after navigation", async () => {
    render(() => (
      <RouterProvider router={router}>
        {Array.from({ length: 100 }, (_, i) => (
          <div
            use:link={{
              routeName: `route${i}`,
              activeClassName: "active",
            }}
            data-testid={`dlink-${i}`}
          >
            Link {i}
          </div>
        ))}
      </RouterProvider>
    ));

    await router.navigate("route5");

    expect(screen.getByTestId("dlink-5")).toHaveClass("active");
    expect(screen.getByTestId("dlink-0")).not.toHaveClass("active");
    expect(document.querySelectorAll(".active")).toHaveLength(1);

    await router.navigate("route50");

    expect(screen.getByTestId("dlink-50")).toHaveClass("active");
    expect(screen.getByTestId("dlink-5")).not.toHaveClass("active");
    expect(document.querySelectorAll(".active")).toHaveLength(1);
  });

  // A link with an `onClick` waits for its turn in listeners on what is around it,
  // `document` among them.
  it("6.4: a click on each of 100 use:link elements — none stays after an unmount", async () => {
    render(() => (
      <RouterProvider router={router}>
        {Array.from({ length: 100 }, (_, i) => (
          <div
            use:link={{ routeName: "route0" }}
            onClick={() => {}}
            data-testid={`dlink-${i}`}
          />
        ))}
      </RouterProvider>
    ));

    const links = Array.from({ length: 100 }, (_, i) => {
      const element = screen.getByTestId(`dlink-${i}`);

      element.click();

      return new WeakRef(element);
    });

    cleanup();

    await expect(countAlive(links)).resolves.toBe(0);
  });
});
