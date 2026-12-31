/* eslint-disable @typescript-eslint/no-extraneous-class -- the host component of a test is an empty class with a decorator */
import { Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { createRouter } from "@real-router/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NavigationAnnouncer, provideRealRouter } from "@real-router/angular";

import type { Router } from "@real-router/core";

function announcer(): Element | null {
  return document.querySelector("[data-real-router-announcer]");
}

@Component({
  template: `<navigation-announcer />
    <h1>About us</h1>`,
  imports: [NavigationAnnouncer],
})
class TestHost {}

/**
 * The page `start()` opens is the page load, and the announcer leaves it
 * out. The page a link opens after a `start()` that showed none is a navigation,
 * and is announced (#3364). The whole matrix is React's
 * `RouterProvider.a11y-initial-load.test.tsx`.
 */
describe("NavigationAnnouncer — the page load is the page start() opens (#3364)", () => {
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
    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    TestBed.createComponent(TestHost).detectChanges();
    vi.advanceTimersByTime(100);
    await router.start("/");

    const atStart = announcer()?.textContent;

    await router.navigate("about");
    // The heading was there before the page: it is taken for its own half a second later.
    vi.advanceTimersByTime(500);

    expect([atStart, announcer()?.textContent]).toStrictEqual([
      "",
      "Navigated to About us",
    ]);
  });

  it.each(["/members", "/nowhere"])(
    "announces the page a link opens after start() has failed at %s, and its heading takes the focus",
    async (address) => {
      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      TestBed.createComponent(TestHost).detectChanges();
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
