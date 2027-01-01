/**
 * A provider that goes on with another router keeps no page of the one before it,
 * which a spy has watched.
 */
import { render } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider } from "@real-router/preact";

import { createTestRouterWithADefaultRouter } from "../helpers";
import { countAlive } from "./helpers";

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
    const draw = (page: string) => (
      <RouterProvider
        {...(page === "home"
          ? { router: watched, scrollSpy }
          : { router: other })}
      >
        <main key={page}>
          <h2 id={page} />
        </main>
      </RouterProvider>
    );
    const { rerender } = render(<></>);
    const pages: WeakRef<object>[] = [];

    for (const page of PAGES) {
      rerender(draw(page));
      pages.push(new WeakRef(pageNow()!));
    }

    // The last one is on the screen.
    await expect(countAlive(pages)).resolves.toBe(1);
  });
});
