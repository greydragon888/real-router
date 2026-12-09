import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import ManyLinks from "./components/ManyLinks.svelte";
import { createStressRouter, renderWithRouter } from "./helpers";

import type { Router } from "@real-router/core";

describe("Stress: teardown race", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(8);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("11.1 Click 8 Links and unmount in the same task — every click reaches router.navigate", async () => {
    // Each of the 8 distinct Links must drive exactly one router.navigate
    // call. A rejection none of them catches would still not surface: core
    // marks every navigate() promise handled (#721).
    const navigateSpy = vi.spyOn(router, "navigate");

    const { container, unmount } = renderWithRouter(router, ManyLinks, {
      count: 8,
    });

    const links = container.querySelectorAll("a");

    expect(links).toHaveLength(8);

    // Fire all clicks then unmount in the same task — handlers may complete
    // mid-teardown.
    for (const link of links) {
      const evt = new MouseEvent("click", { bubbles: true, cancelable: true });

      link.dispatchEvent(evt);
    }

    unmount();

    // Drain microtasks so any pending router.navigate().catch(...) chain settles.
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }

    // The race was real: every one of the 8 Link click handlers reached
    // router.navigate (SAME_STATES dedup happens INSIDE navigate, so even the
    // current-route Link still calls it). A listener-loss or a handler that
    // never wired up would drop the count below 8.
    expect(navigateSpy).toHaveBeenCalledTimes(8);
    // Without guards each navigation commits inside its click, so the last
    // Link clicked wins.
    expect(router.getState()?.name).toBe("route7");

    navigateSpy.mockRestore();
  });

  it("11.2 50 cycles of mount → click → unmount — every click reaches router.navigate", async () => {
    const navigateSpy = vi.spyOn(router, "navigate");

    for (let i = 0; i < 50; i++) {
      const { container, unmount } = renderWithRouter(router, ManyLinks, {
        count: 8,
      });

      const firstLink = container.querySelector("a");

      expect(firstLink).not.toBeNull();

      firstLink!.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );

      unmount();

      await Promise.resolve();
    }

    // Every click reached router.navigate.
    expect(navigateSpy).toHaveBeenCalledTimes(50);
  });

  // Covers review gap #2: programmatic router.navigate() racing with unmount.
  // A queued microtask dispatches navigate() into a RouterProvider that is
  // tearing down. The pending promise must not surface as an unhandled
  // rejection in the adapter — it is caught inside Link / createLinkAction,
  // but programmatic callers also need the router itself to stay consistent.
  it("11.3 200 cycles of a programmatic router.navigate() racing an unmount — every navigation commits", async () => {
    for (let i = 0; i < 200; i++) {
      const { unmount } = renderWithRouter(router, ManyLinks, { count: 4 });

      const target = `route${i % 8}`;

      // Kick a programmatic navigation on the next microtask tick and unmount
      // immediately. The transition may resolve after the component tree is
      // gone; the adapter must tolerate this.
      const pending = Promise.resolve().then(() =>
        router.navigate(target).catch(() => {}),
      );

      unmount();

      await pending;
      await Promise.resolve();

      // The router follows its own navigation, whatever the tree did.
      expect(router.getState()?.name).toBe(target);
    }
  });
});
