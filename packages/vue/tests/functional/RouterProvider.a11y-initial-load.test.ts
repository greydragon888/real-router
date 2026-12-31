import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { mount } from "@vue/test-utils";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { h, reactive } from "vue";

import { RouterProvider } from "@real-router/vue";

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
    mount(RouterProvider, {
      props: { router, announceNavigation: true },
      slots: { default: () => h("div") },
    });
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
      const wrapper = mount(RouterProvider, {
        attachTo: document.body,
        props: { router, announceNavigation: true },
        slots: { default: () => h("h1", "About us") },
      });

      onTestFinished(() => {
        wrapper.unmount();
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

  // A router in `reactive()`, a Pinia store's included, reaches the provider as
  // a `Proxy`, and core tells nothing of the start of one.
  it("takes a router stored in reactive(), and says nothing of the page its start() opens", async () => {
    const store = reactive({ router }) as { router: Router };

    getPluginApi(router).addInterceptor("start", async (next, path) => {
      await Promise.resolve();

      return next(path);
    });

    const started = router.start("/");

    mount(RouterProvider, {
      props: { router: store.router, announceNavigation: true },
      slots: { default: () => h("div") },
    });
    vi.advanceTimersByTime(100);
    await started;

    const atStart = announcer()?.textContent;

    await router.navigate("about");

    expect([atStart, announcer()?.textContent]).toStrictEqual([
      "",
      "Navigated to about",
    ]);
  });

  it("leaves a router stored in reactive() no listener once unmounted", () => {
    const LIMIT = 5;
    const store = reactive({
      router: createRouter([{ name: "home", path: "/" }], {
        limits: { maxListeners: LIMIT },
      }),
    }) as { router: Router };

    const remount = (): void => {
      for (let round = 0; round <= LIMIT; round++) {
        mount(RouterProvider, {
          props: { router: store.router, announceNavigation: true },
          slots: { default: () => h("div") },
        }).unmount();
      }
    };

    expect(remount).not.toThrow();
  });
});
