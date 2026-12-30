/**
 * Stress tests for `announceNavigation` under rapid navigations (§7.2 #14, HIGH).
 *
 * The surfaces: the `pendingRoute` buffer keeps only the LAST page, the
 * 7-second auto-clear overlaps new announcements, and the
 * `lastAnnouncedText` dedupe meets `clearTimeout`.
 *
 * Counterpart: `packages/preact/tests/stress/announce-navigation-rapid.stress.tsx`.
 *
 * Background — `createRouteAnnouncer` (`shared/dom-utils/route-announcer.ts`):
 *   - 100 ms `SAFARI_READY_DELAY` window during which a page waits in
 *     `pendingRoute` (last write wins)
 *   - 7000 ms `CLEAR_DELAY` after each announce — `clearTimeout` must reset
 *     when a new announce arrives so the previous text isn't blanked
 *     mid-stream
 *   - `lastAnnouncedText` dedupe — a page that resolves to the text
 *     announced last does not re-write
 *   - the initial page load — the `start()` commit, the one with no previous
 *     route — is not announced. The router starts before the provider
 *     mounts, so every page a test goes to is announced; each test lands
 *     a first one before measuring announcer behaviour.
 *
 * Test design — no `<h1>` element is rendered: `resolveText` falls through
 * to `route.name`, so each distinct route name produces distinct announcer
 * text. Real timers are used so the double-rAF + 100 ms readiness window
 * + 7 s clear-timer machinery is exercised end-to-end. We never wait the
 * full 7 s — the regressions we care about surface inside the bounded
 * windows.
 */

import { flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { h } from "vue";

import { RouterProvider } from "../../src/RouterProvider";
import { createStressRouter } from "./helpers";

import type { Router } from "@real-router/core";

const ANNOUNCER_SELECTOR = "[data-real-router-announcer]";
const SAFARI_READY_WAIT_MS = 150;

/**
 * Drains the announcer's commit path:
 *   - two `requestAnimationFrame` ticks for the in-subscribe double-rAF,
 *   - a microtask drain so any pending state writes settle before assertions.
 */
async function flushAnnouncerPipeline(): Promise<void> {
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => {
      resolve();
    }),
  );
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => {
      resolve();
    }),
  );
  await flushPromises();
}

function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/**
 * Lands a first announced navigation — to a route that no test goes to — and
 * returns the announcer element so callers can keep observing it.
 */
async function landFirstNav(router: Router): Promise<Element> {
  await router.navigate("route14").catch(() => {});
  await flushAnnouncerPipeline();

  const announcer = document.querySelector(ANNOUNCER_SELECTOR);

  if (!announcer) {
    throw new Error("announcer not in DOM after landFirstNav");
  }

  return announcer;
}

// We use `@vue/test-utils` `mount` directly so the RouterProvider receives
// `announceNavigation: true` — the shared `mountWithProvider` helper does
// not forward that prop.

describe("§7.2 #14 — announceNavigation rapid navigations (Vue)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(15);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
    for (const node of document.querySelectorAll(ANNOUNCER_SELECTOR)) {
      node.remove();
    }

    document.title = "";
  });

  it("14.1: after the Safari-ready window, 10 distinct-route navs produce distinct announcer text", async () => {
    const { mount } = await import("@vue/test-utils");

    mount({
      setup: () => () =>
        h(
          RouterProvider,
          { router, announceNavigation: true },
          { default: () => h("div") },
        ),
    });

    await sleep(SAFARI_READY_WAIT_MS);
    const announcer = await landFirstNav(router);

    const observed: (string | null)[] = [];

    for (let i = 1; i <= 10; i++) {
      await router.navigate(`route${i}`).catch(() => {});
      await flushAnnouncerPipeline();

      const text = announcer.textContent;

      // Per-iteration: textContent must be non-empty.
      expect(text).not.toBe("");
      expect(text).not.toBeNull();

      observed.push(text);
    }

    // 10 distinct route names → no two consecutive announces identical.
    for (let i = 1; i < observed.length; i++) {
      expect(observed[i]).not.toBe(observed[i - 1]);
    }
  });

  it("14.2: a page that yields the announcement text of the one before does not re-write the announcer", async () => {
    const { mount } = await import("@vue/test-utils");

    mount({
      setup: () => () =>
        h(
          RouterProvider,
          { router, announceNavigation: true },
          { default: () => h("div") },
        ),
    });

    await sleep(SAFARI_READY_WAIT_MS);
    const announcer = await landFirstNav(router);

    document.title = "Page";
    await router.navigate("route1").catch(() => {});
    await flushAnnouncerPipeline();

    expect(announcer.textContent).toBe("Navigated to Page");

    // A re-write of the same text leaves the same content behind, so the
    // test counts the writes themselves.
    let writes = 0;
    const observer = new MutationObserver((records) => {
      writes += records.length;
    });

    observer.observe(announcer, {
      childList: true,
      characterData: true,
      subtree: true,
    });

    // Go between two pages 10 times. No <h1>, and one title for both →
    // resolveText returns the same text → dedupe keeps the announcer
    // content stable.
    for (let i = 0; i < 10; i++) {
      await router.navigate(`route${2 - (i % 2)}`).catch(() => {});
      await flushAnnouncerPipeline();
    }

    writes += observer.takeRecords().length;
    observer.disconnect();

    expect(writes).toBe(0);
    expect(announcer.textContent).toBe("Navigated to Page");
  });

  it("14.3: post-unmount navigations do NOT mutate the announcer's textContent", async () => {
    const { mount } = await import("@vue/test-utils");
    const wrapper = mount({
      setup: () => () =>
        h(
          RouterProvider,
          { router, announceNavigation: true },
          { default: () => h("div") },
        ),
    });

    await sleep(SAFARI_READY_WAIT_MS);
    const announcer = await landFirstNav(router);

    await router.navigate("route1").catch(() => {});
    await flushAnnouncerPipeline();

    const textBefore = announcer.textContent;

    expect(textBefore).not.toBe("");

    wrapper.unmount();

    // RouterProvider's watch cleanup calls `announcer.destroy()`, which
    // removes the announcer node. A post-unmount navigation must NOT
    // re-create it, nor write to the node it removed.
    await router.navigate("route2").catch(() => {});
    await flushAnnouncerPipeline();

    expect(document.querySelector(ANNOUNCER_SELECTOR)).toBeNull();
    expect(announcer.textContent).toBe(textBefore);
  });

  it("14.4: rapid burst across the Safari-ready window — announcer non-empty after the burst (no buffer leak)", async () => {
    const { mount } = await import("@vue/test-utils");

    mount({
      setup: () => () =>
        h(
          RouterProvider,
          { router, announceNavigation: true },
          { default: () => h("div") },
        ),
    });

    // Do NOT pre-cross the ready window — this is the point of the test.
    // Fire navs immediately so the first few land in pendingRoute.
    for (let i = 1; i <= 30; i++) {
      await router.navigate(`route${i % 9}`).catch(() => {});
      await flushAnnouncerPipeline();
    }

    // Ensure the ready window has passed for the final flush.
    await sleep(SAFARI_READY_WAIT_MS);
    await flushAnnouncerPipeline();

    const announcer = document.querySelector(ANNOUNCER_SELECTOR);

    expect(announcer).not.toBeNull();
    expect(announcer!.textContent).toMatch(/Navigated to /);
  });

  it("14.5: 50 rapid navs across two routes — announcer never crashes, final text non-empty", async () => {
    // Sustained burst — exercises clearTimeoutId overlap (each announce
    // resets the previous 7 s clear-timer) and double-rAF stacking. The
    // regression we'd catch is an exception in the rAF callback or a
    // stuck-empty announcer after the burst settles.
    const { mount } = await import("@vue/test-utils");

    mount({
      setup: () => () =>
        h(
          RouterProvider,
          { router, announceNavigation: true },
          { default: () => h("div") },
        ),
    });

    await sleep(SAFARI_READY_WAIT_MS);
    await landFirstNav(router);

    for (let i = 0; i < 50; i++) {
      await router.navigate(i % 2 === 0 ? "route1" : "route2").catch(() => {});
      await flushAnnouncerPipeline();
    }

    const announcer = document.querySelector(ANNOUNCER_SELECTOR);

    expect(announcer).not.toBeNull();
    expect(announcer!.textContent).not.toBe("");
  });
});
