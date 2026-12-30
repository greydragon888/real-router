/**
 * A spy that the app has switched off keeps no page: the provider lives on, and
 * holds what it needs for the next spy.
 */
import { render } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestRouterWithADefaultRouter } from "../helpers";
import SpiedPage from "./components/SpiedPage.svelte";
import { countAlive } from "./helpers";

import type { ScrollSpyOptions } from "../../src/dom-utils";
import type { Router } from "@real-router/core";

const PAGES = ["home", "about", "users"];

// jsdom has none. The spy finds its box as it is made, and needs no report. A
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
    const props = (page: string) => ({ router, page, scrollSpy: spyOn(page) });
    const { rerender } = render(SpiedPage, { props: props(PAGES[0]) });
    const pages: WeakRef<object>[] = [];

    for (const page of PAGES) {
      await rerender(props(page));
      pages.push(new WeakRef(pageNow()!));
    }

    // The last one is on the screen.
    await expect(countAlive(pages)).resolves.toBe(1);
  });
});
