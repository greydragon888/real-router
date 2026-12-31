import { createRouter } from "@real-router/core";
import { render } from "@testing-library/svelte";
import { flushSync } from "svelte";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

import RouterProviderAnnounceTest from "../helpers/RouterProviderAnnounceTest.svelte";

import type { Router } from "@real-router/core";

function announcer(): Element | null {
  return document.querySelector("[data-real-router-announcer]");
}

/**
 * The page `start()` opens is the page load, and the announcer leaves it
 * out. The page a link opens after a `start()` that showed none is a navigation,
 * and is announced (#3364). The whole matrix is React's
 * `RouterProvider.a11y-initial-load.test.tsx`.
 */
describe("RouterProvider announceNavigation — the page load is the page start() opens (#3364)", () => {
  let router: Router;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });
    router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "about", path: "/about" },
        { name: "members", path: "/members", canActivate: () => () => false },
      ],
      { allowNotFound: false },
    );
  });

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    announcer()?.remove();
  });

  it("says nothing of the page start() opens, and announces the next", async () => {
    render(RouterProviderAnnounceTest, {
      props: { router, announceNavigation: true },
    });
    flushSync();
    vi.advanceTimersByTime(100);
    await router.start("/");

    const atStart = announcer()?.textContent;

    await router.navigate("about");

    expect([atStart, announcer()?.textContent]).toStrictEqual([
      "",
      "Navigated to about",
    ]);
  });

  it.each(["/members", "/nowhere"])(
    "announces the page a link opens after start() has failed at %s, and its heading takes the focus",
    async (address) => {
      render(RouterProviderAnnounceTest, {
        props: { router, announceNavigation: true },
      });
      flushSync();

      const heading = document.createElement("h1");

      heading.textContent = "About us";
      document.body.append(heading);
      onTestFinished(() => {
        heading.remove();
      });
      vi.advanceTimersByTime(100);
      await router.start(address).catch(() => undefined);
      await router.navigate("about");
      // The heading was there before the page: it is taken for its own half a second later.
      vi.advanceTimersByTime(500);

      expect([
        announcer()?.textContent,
        document.activeElement?.outerHTML,
      ]).toStrictEqual([
        "Navigated to About us",
        `<h1 tabindex="-1">About us</h1>`,
      ]);
    },
  );
});
