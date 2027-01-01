/**
 * A provider that goes on with another router keeps no page of the one before it,
 * which a spy has watched.
 */
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h, ref } from "vue";

import { RouterProvider } from "@real-router/vue";

import { createTestRouterWithADefaultRouter } from "../helpers";
import { countAlive } from "./helpers";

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

const scrollSpy = { selector: "h2", scrollContainer: pageNow };

describe("a provider that goes on with another router", () => {
  let watched: Router;
  let other: Router;

  beforeEach(async () => {
    vi.stubGlobal("IntersectionObserver", SilentObserver);
    watched = createTestRouterWithADefaultRouter();
    other = createTestRouterWithADefaultRouter();
    await watched.start();
    await other.start();
  });

  afterEach(() => {
    watched.stop();
    other.stop();
    vi.unstubAllGlobals();
  });

  it("leaves the page that a spy has watched to the garbage collector", async () => {
    // The wrapper keeps the element that it is mounted with.
    const page = ref("none yet");
    const wrapper = mount(
      () =>
        h(
          RouterProvider,
          page.value === "home"
            ? { router: watched, scrollSpy }
            : { router: other },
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
