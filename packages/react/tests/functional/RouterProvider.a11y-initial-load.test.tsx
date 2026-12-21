import { createRouter } from "@real-router/core";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider } from "@real-router/react";

import type { Router } from "@real-router/core";

/**
 * The announcer leaves out the initial page load: the commit of `start()`, the
 * one with no previous route, of a router that had committed nothing when the
 * provider mounted. The canonical mount order is `await router.start()`, then
 * render; the CONTROL mounts the provider before `start()`. A `start()` after
 * `stop()` changes the page with no load, and is announced.
 */

const ROUTES = [
  { name: "home", path: "/" },
  { name: "about", path: "/about" },
  { name: "contact", path: "/contact" },
];

function announced(): string | null | undefined {
  return document.querySelector("[data-real-router-announcer]")?.textContent;
}

function mount(router: Router): void {
  render(
    <RouterProvider router={router} announceNavigation>
      <div />
    </RouterProvider>,
  );
}

/** Past the Safari-ready window. */
function ready(): void {
  act(() => {
    vi.advanceTimersByTime(100);
  });
}

describe("RouterProvider announceNavigation — the initial page load is the start() commit", () => {
  let router: Router;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });
    router = createRouter(ROUTES);
  });

  afterEach(() => {
    router.stop();
    document.title = "";
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("a provider mounted after start() announces the first navigation it sees", async () => {
    await router.start("/");
    mount(router);
    ready();
    document.title = "About";
    await act(async () => {
      await router.navigate("about");
    });

    expect(announced()).toBe("Navigated to About");
  });

  it("CONTROL — a provider mounted before start() leaves out the start() commit and announces the next", async () => {
    mount(router);
    ready();
    document.title = "Home";
    await act(async () => {
      await router.start("/");
    });

    const atStart = announced();

    document.title = "About";
    await act(async () => {
      await router.navigate("about");
    });

    expect({ atStart, next: announced() }).toStrictEqual({
      atStart: "",
      next: "Navigated to About",
    });
  });

  const mountLater = (): void => undefined;

  it.each([
    ["after", mountLater, mount],
    ["before", mount, mountLater],
  ] as const)(
    "a provider mounted %s start() announces the start() of a restart",
    async (_, beforeStart, afterStart) => {
      beforeStart(router);

      await act(async () => {
        await router.start("/");
      });

      afterStart(router);

      ready();
      document.title = "About";
      await act(async () => {
        await router.navigate("about");
      });
      router.stop();
      document.title = "Contact";
      await act(async () => {
        await router.start("/contact");
      });

      expect(announced()).toBe("Navigated to Contact");
    },
  );
});
