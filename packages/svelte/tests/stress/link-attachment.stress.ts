import { cleanup } from "@testing-library/svelte";
import { tick } from "svelte";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import ManyLinkAttachments from "./components/ManyLinkAttachments.svelte";
import StressLinkAttachment from "./components/StressLinkAttachment.svelte";
import {
  createStressRouter,
  renderWithRouter,
  takeHeapSnapshot,
  MB,
} from "./helpers";

import type { Router } from "@real-router/core";

describe("attached link stress tests (Svelte)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(50);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("4.1: 50 links mount — all receive a11y attributes", async () => {
    const { container, unmount } = renderWithRouter(
      router,
      ManyLinkAttachments,
      {
        count: 50,
      },
    );

    await tick();

    for (let i = 0; i < 50; i++) {
      const element = container.querySelector(`[data-testid='attached-${i}']`);

      expect(element).not.toBeNull();
      expect(element?.getAttribute("role")).toBe("link");
      expect(element?.getAttribute("tabindex")).toBe("0");
    }

    unmount();
  });

  it("4.2: mount/unmount 50 links × 50 cycles — bounded heap, cleanup", async () => {
    const cycle = async (): Promise<void> => {
      const { unmount } = renderWithRouter(router, ManyLinkAttachments, {
        count: 50,
      });

      unmount();
      // The testing library holds every container until cleanup(), and the
      // reading would hold them too.
      cleanup();
      // Svelte schedules a microtask per unmount, and each one holds that
      // cycle's update batch until the queue drains.
      await Promise.resolve();
    };

    // The first cycles pay the path's one-off costs, which no later cycle
    // repeats.
    for (let i = 0; i < 5; i++) {
      await cycle();
    }

    const heapBefore = takeHeapSnapshot();

    for (let cycleIndex = 0; cycleIndex < 50; cycleIndex++) {
      await cycle();
    }

    const heapAfter = takeHeapSnapshot();

    // Genuine-linear guard: the router lives across the loop, so a link
    // delegation that keeps the nodes it registered keeps every cycle's 50
    // nodes reachable. The threshold lies inside [max(3× the healthy maximum,
    // 256 KB); that leak / 3], both measured over the whole stress suite (root
    // CLAUDE.md).
    expect(heapAfter - heapBefore).toBeLessThan(1.75 * MB);
  });

  it("4.3: a click navigates correctly after mass mount", async () => {
    const { container, unmount } = renderWithRouter(
      router,
      ManyLinkAttachments,
      {
        count: 50,
      },
    );

    await tick();

    const element5 = container.querySelector("[data-testid='attached-5']");

    expect(element5).not.toBeNull();
    expect(element5).toBeInstanceOf(HTMLElement);

    (element5 as HTMLElement).click();

    await tick();

    expect(router.getState()?.name).toBe("route5");

    const element10 = container.querySelector("[data-testid='attached-10']");

    expect(element10).not.toBeNull();
    expect(element10).toBeInstanceOf(HTMLElement);

    (element10 as HTMLElement).click();

    await tick();

    expect(router.getState()?.name).toBe("route10");

    unmount();
  });

  it("4.4: one link whose params change 50 times — a click navigates to the latest ones", async () => {
    const { container, rerender, unmount } = renderWithRouter(
      router,
      StressLinkAttachment,
      { routeName: "route0", testId: "dynamic-link" },
    );

    await tick();

    const element = container.querySelector<HTMLElement>(
      "[data-testid='dynamic-link']",
    );

    for (let i = 0; i < 50; i++) {
      await rerender({
        routeName: `route${(i % 49) + 1}`,
        testId: "dynamic-link",
      });
    }

    // The same node took every change.
    expect(container.querySelector("[data-testid='dynamic-link']")).toBe(
      element,
    );

    element?.click();
    await tick();

    // The last update named route<(49 % 49) + 1>.
    expect(router.getState()?.name).toBe("route1");

    unmount();
  });

  it("4.5: 4000 clicks on one link — an event leaves nothing behind, bounded heap", async () => {
    const { container, unmount } = renderWithRouter(
      router,
      ManyLinkAttachments,
      {
        count: 1,
      },
    );
    const element = container.querySelector("[data-testid='attached-0']")!;
    const inside = document.createElement("span");
    // The link points at the route the router shows, so no click opens a page. What
    // the link keeps of an event goes with it, also when a handler inside the link
    // stops it in a way that the link does not see, and its turn never comes.
    const click4000Times = async (): Promise<void> => {
      for (let i = 0; i < 2000; i++) {
        for (const target of [element, inside]) {
          target.dispatchEvent(
            new MouseEvent("click", { bubbles: true, cancelable: true }),
          );
        }

        await Promise.resolve();
      }
    };

    inside.addEventListener("click", (event) => {
      // eslint-disable-next-line @typescript-eslint/no-deprecated -- old code of a page writes it
      event.cancelBubble = true;
    });
    element.append(inside);
    await tick();
    await click4000Times();

    const heapBefore = takeHeapSnapshot();

    await click4000Times();

    const heapAfter = takeHeapSnapshot();

    unmount();

    // The threshold sits between max(3× the healthy delta, 256 KB) and a third of the
    // delta with the record of every stopped event left in place.
    expect(heapAfter - heapBefore).toBeLessThan(0.5 * MB);
  });
});
