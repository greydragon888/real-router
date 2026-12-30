/**
 * A spy that the app has switched off keeps no page: the provider lives on, and
 * holds what it needs for the next spy.
 */
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h, ref } from "vue";

import { RouterProvider } from "@real-router/vue";

import { createTestRouterWithADefaultRouter } from "../helpers";
import { countAlive } from "./helpers";

import type { ScrollSpyOptions } from "../../src/dom-utils";
import type { Router } from "@real-router/core";

const PAGES = ["home", "about", "users"];

// jsdom has none. The spy finds its box in the next frame, and needs no report. A
// mock would keep the page: it records its calls.
class SilentObserver {
  public observe(): void {
    /* no-op */
  }

  public unobserve(): void {
    /* no-op */
  }

  public disconnect(): void {
    /* no-op */
  }
}

const pageNow = (): HTMLElement | null => document.querySelector("main");

const nextFrame = (): Promise<unknown> =>
  new Promise((resolve) => {
    requestAnimationFrame(resolve);
  });

const spyOn = (page: string): ScrollSpyOptions => ({
  selector: page === "home" ? "h2" : "",
  scrollContainer: pageNow,
});

describe("a spy that the app has switched off", () => {
  let router: Router;

  beforeEach(async () => {
    vi.stubGlobal("IntersectionObserver", SilentObserver);
    router = createTestRouterWithADefaultRouter();
    await router.start();
  });

  afterEach(() => {
    router.stop();
    vi.unstubAllGlobals();
  });

  it("leaves the page that it has watched to the garbage collector", async () => {
    // The wrapper keeps the element that it is mounted with.
    const page = ref("none yet");
    const wrapper = mount(
      () =>
        h(
          RouterProvider,
          { router, scrollSpy: spyOn(page.value) },
          {
            default: () =>
              h("main", { key: page.value }, h("h2", { id: page.value })),
          },
        ),
      { attachTo: document.body },
    );
    const pages: WeakRef<object>[] = [];

    for (const next of PAGES) {
      page.value = next;
      await nextFrame();
      pages.push(new WeakRef(pageNow()!));
    }

    // The last one is on the screen.
    await expect(countAlive(pages)).resolves.toBe(1);

    wrapper.unmount();
  });
});
