// Closes review §7.1 #14 (MED): announceNavigation rapid stress.
//
// `createRouteAnnouncer` has three sensitive surfaces under high-volume
// navigation:
//   1. Safari-ready 100ms `pendingRoute` buffer — rapid navs during the
//      bootstrap window get coalesced into the last page.
//   2. Same-text dedup — N navs that resolve to the same announcement
//      string must not announce it again or move focus again.
//   3. Double-mount collision — `getOrCreateAnnouncer` reuses the single
//      `data-real-router-announcer` element; mass mount/unmount must not
//      orphan it.
//
// Stress: hammer all three concurrently across 200+ navigations and 50+
// mount/unmount cycles, validate bounded heap and no console errors.

import { cleanup, render } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import RouterProviderAnnounceTest from "../helpers/RouterProviderAnnounceTest.svelte";
import { MB, createStressRouter, forceGC, getHeapUsedBytes } from "./helpers";

import type { Router } from "@real-router/core";

const ANNOUNCER_SEL = "[data-real-router-announcer]";
/** A heading that stays from the page before is announced after half a second. */
const HEADING_WAIT_MS = 500;

describe("Stress: announceNavigation rapid navigations", () => {
  let router: Router;
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });
    router = createStressRouter(10);
    await router.start("/route0");
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    try {
      router.stop();
    } catch {
      // already stopped
    }
    document.querySelectorAll(ANNOUNCER_SEL).forEach((element) => {
      element.remove();
    });
    document.querySelectorAll("h1").forEach((element) => {
      element.remove();
    });
    document.title = "";
    vi.useRealTimers();
    vi.unstubAllGlobals();
    consoleError.mockRestore();
  });

  it("200 navs after Safari-ready window — bounded heap, single announcer element", async () => {
    forceGC();
    const baseline = getHeapUsedBytes();

    render(RouterProviderAnnounceTest, {
      props: { router, announceNavigation: true },
    });
    flushSync();

    // Exit the Safari-ready 100ms window so pending-buffer path is bypassed.
    vi.advanceTimersByTime(100);

    for (let i = 0; i < 200; i++) {
      await router.navigate(`route${i % 10}`).catch(() => undefined);
      flushSync();
    }

    forceGC();
    const finalHeap = getHeapUsedBytes();

    // Throughput guard: one live RouterProvider drives 200 navigations, and a
    // per-navigation closure left on the live router is too small for the
    // reading to resolve at this count. The element count below holds the
    // announcer's single node. The bound is max(8–10× the healthy maximum,
    // 256 KB) over the whole stress suite (root CLAUDE.md).
    expect(finalHeap - baseline).toBeLessThan(10 * MB);
    // Single announcer element survives — no per-nav orphans.
    expect(document.querySelectorAll(ANNOUNCER_SEL)).toHaveLength(1);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("100 navs WITHIN Safari-ready 100ms window — only the last pending text is announced after flush", async () => {
    render(RouterProviderAnnounceTest, {
      props: { router, announceNavigation: true },
    });
    flushSync();

    // Stay BEFORE the 100ms Safari-ready window — every nav is buffered.
    for (let i = 0; i < 100; i++) {
      await router.navigate(`route${i % 10}`).catch(() => undefined);
      flushSync();
    }

    // The region is still empty (pendingRoute holds the page, not yet announced).
    expect(document.querySelector(ANNOUNCER_SEL)?.textContent).toBe("");

    // Advance past the window — pendingRoute is announced.
    vi.advanceTimersByTime(200);

    const text = document.querySelector(ANNOUNCER_SEL)?.textContent ?? "";

    // The text reflects the LAST navigation (last-pending wins): route9, with
    // no h1 and no document title to take precedence.
    expect(text).toBe("Navigated to route9");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("50 mount/unmount cycles with announceNavigation — single announcer element, no per-cycle orphans", async () => {
    let i = 0;
    const cycle = async (): Promise<void> => {
      const { unmount } = render(RouterProviderAnnounceTest, {
        props: { router, announceNavigation: true },
      });

      flushSync();
      vi.advanceTimersByTime(100);

      // Two navs per mount to exercise the live announcer.
      await router.navigate(`route${i % 10}`).catch(() => undefined);
      flushSync();
      await router.navigate(`route${(i + 1) % 10}`).catch(() => undefined);
      flushSync();
      i++;

      // Exactly one announcer element while the provider is mounted.
      expect(document.querySelectorAll(ANNOUNCER_SEL)).toHaveLength(1);

      unmount();
      // The testing library holds every container until cleanup(), and the
      // reading would hold them too.
      cleanup();

      // After unmount the announcer is removed (documented "first destroy
      // removes shared element" gotcha — in this stress each mount is the
      // only one alive, so cleanup is unambiguous).
      expect(document.querySelectorAll(ANNOUNCER_SEL)).toHaveLength(0);
    };

    // The first cycles pay the path's one-off costs, which no later cycle
    // repeats.
    for (let w = 0; w < 10; w++) {
      await cycle();
    }

    forceGC();
    const baseline = getHeapUsedBytes();

    for (let n = 0; n < 50; n++) {
      await cycle();
    }

    forceGC();
    const finalHeap = getHeapUsedBytes();

    // Throughput guard: the router lives across the loop, but an announcer
    // left subscribed leaves a closure too small for the reading to resolve at
    // this count. The in-loop element counts hold the teardown. The bound is
    // max(8–10× the healthy maximum, 256 KB) over the whole stress suite (root
    // CLAUDE.md).
    expect(finalHeap - baseline).toBeLessThan(3.5 * MB);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("same-text dedup under burst: 100 navigations between pages with one heading → announced and focused once", async () => {
    const h1 = document.createElement("h1");

    h1.textContent = "Page";
    document.body.append(h1);

    let focusCalls = 0;
    const focus = h1.focus.bind(h1);

    h1.focus = (options?: FocusOptions): void => {
      focusCalls++;
      focus(options);
    };

    render(RouterProviderAnnounceTest, {
      props: { router, announceNavigation: true },
    });
    flushSync();
    vi.advanceTimersByTime(100);

    // A first navigation, announced like every navigation after start(). Its
    // text clears 7 s after it is announced.
    await router.navigate("route1").catch(() => undefined);
    flushSync();
    vi.advanceTimersByTime(HEADING_WAIT_MS);

    expect(document.querySelector(ANNOUNCER_SEL)?.textContent).toBe(
      "Navigated to Page",
    );
    expect(focusCalls).toBe(1);

    vi.advanceTimersByTime(6000);

    // The heading stays as the pages change, so the last one has the text that
    // was last announced. It is another page than route1: a reader who is back
    // there hears its text again.
    for (let i = 0; i < 100; i++) {
      await router.navigate(`route${2 + (i % 2)}`).catch(() => undefined);
      flushSync();
    }

    vi.advanceTimersByTime(HEADING_WAIT_MS);

    expect(document.querySelector(ANNOUNCER_SEL)?.textContent).toBe(
      "Navigated to Page",
    );
    expect(focusCalls).toBe(1);

    // No re-announcement re-armed the clear: it fires 7 s after the first.
    vi.advanceTimersByTime(1000 - HEADING_WAIT_MS);

    expect(document.querySelector(ANNOUNCER_SEL)?.textContent).toBe("");
    expect(consoleError).not.toHaveBeenCalled();
  });
});
