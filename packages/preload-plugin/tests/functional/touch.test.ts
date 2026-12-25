import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { preloadPluginFactory } from "@real-router/preload-plugin";

import {
  createAnchor,
  createTestRouter,
  fireTouchMove,
  fireTouchStart,
  setupUrlToPath,
  waitForTimer,
} from "../helpers/testUtils";

// The fixed touch delay the wiki publishes (preload-plugin, 6. Behavior ›
// Touch). A literal, so the suite pins the value rather than following the
// plugin's own constant.
const TOUCH_PRELOAD_DELAY = 100;

describe("preload-plugin — touch", () => {
  let cleanup: (() => void) | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("fires the preload 100 ms after touchstart, not a millisecond earlier", async () => {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const anchor = createAnchor("/");

    fireTouchStart(anchor);
    await waitForTimer(TOUCH_PRELOAD_DELAY - 1);

    expect(preloadFn).not.toHaveBeenCalled();

    await waitForTimer(1);

    expect(preloadFn).toHaveBeenCalledTimes(1);

    router.stop();
  });

  it("keeps the touch delay fixed whatever the hover delay option says", async () => {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory({ delay: 300 }));
    await router.start("/");

    const anchor = createAnchor("/");

    fireTouchStart(anchor);
    await waitForTimer(TOUCH_PRELOAD_DELAY);

    expect(preloadFn).toHaveBeenCalledTimes(1);

    router.stop();
  });

  it("cancels preload when touchmove exceeds scroll threshold", async () => {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const anchor = createAnchor("/");

    fireTouchStart(anchor, 100);
    fireTouchMove(anchor, 115);

    await waitForTimer(TOUCH_PRELOAD_DELAY);

    expect(preloadFn).not.toHaveBeenCalled();

    router.stop();
  });

  it("does not cancel preload on micro-jitter (touchmove within threshold)", async () => {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const anchor = createAnchor("/");

    fireTouchStart(anchor, 100);
    fireTouchMove(anchor, 105);

    await waitForTimer(TOUCH_PRELOAD_DELAY);

    expect(preloadFn).toHaveBeenCalledTimes(1);

    router.stop();
  });

  it("does not cancel preload when touchmove equals scroll threshold exactly", async () => {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const anchor = createAnchor("/");

    fireTouchStart(anchor, 100);
    fireTouchMove(anchor, 110); // deltaY === 10, exactly at threshold (> not >=)

    await waitForTimer(TOUCH_PRELOAD_DELAY);

    expect(preloadFn).toHaveBeenCalledTimes(1);

    router.stop();
  });

  it("cancels first preload when second touchstart fires on different anchor", async () => {
    const preloadA = vi.fn().mockResolvedValue(undefined);
    const preloadB = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadA },
      { name: "about", path: "/about", preload: () => preloadB },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const anchorA = createAnchor("/");
    const anchorB = createAnchor("/about");

    fireTouchStart(anchorA);
    fireTouchStart(anchorB);

    await waitForTimer(TOUCH_PRELOAD_DELAY);

    expect(preloadA).not.toHaveBeenCalled();
    expect(preloadB).toHaveBeenCalledTimes(1);

    router.stop();
  });

  it("suppresses mouseover as ghost event when fired within 2500ms after touchstart on same target", async () => {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const anchor = createAnchor("/");

    fireTouchStart(anchor);
    await waitForTimer(TOUCH_PRELOAD_DELAY);

    preloadFn.mockClear();

    anchor.dispatchEvent(
      new MouseEvent("mouseover", { bubbles: true, cancelable: true }),
    );
    await waitForTimer(65);

    expect(preloadFn).not.toHaveBeenCalled();

    router.stop();
  });

  it("does not suppress mouseover when fired on a different target than touchstart", async () => {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const touchTarget = document.createElement("div");

    document.body.append(touchTarget);
    touchTarget.dispatchEvent(
      new TouchEvent("touchstart", {
        touches: [
          new Touch({
            identifier: 1,
            target: touchTarget,
            clientY: 0,
            clientX: 0,
          }),
        ],
        bubbles: true,
        cancelable: true,
      }),
    );

    const anchor = createAnchor("/");

    anchor.dispatchEvent(
      new MouseEvent("mouseover", { bubbles: true, cancelable: true }),
    );
    await waitForTimer(65);

    expect(preloadFn).toHaveBeenCalledTimes(1);

    router.stop();
  });

  it("does not suppress mouseover when fired after 2500ms since touchstart", async () => {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const anchor = createAnchor("/");

    fireTouchStart(anchor);
    await waitForTimer(TOUCH_PRELOAD_DELAY);

    preloadFn.mockClear();

    await waitForTimer(2500);

    anchor.dispatchEvent(
      new MouseEvent("mouseover", { bubbles: true, cancelable: true }),
    );
    await waitForTimer(65);

    expect(preloadFn).toHaveBeenCalledTimes(1);

    router.stop();
  });

  it("touchmove with no pending touch timer is a no-op", async () => {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const anchor = createAnchor("/");

    fireTouchMove(anchor, 999);
    await waitForTimer(TOUCH_PRELOAD_DELAY);

    expect(preloadFn).not.toHaveBeenCalled();

    router.stop();
  });

  it("touchstart on non-anchor element records last touch but does not preload", async () => {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const div = document.createElement("div");

    document.body.append(div);
    fireTouchStart(div);
    await waitForTimer(TOUCH_PRELOAD_DELAY);

    expect(preloadFn).not.toHaveBeenCalled();

    router.stop();
  });

  it("touchstart on anchor with no matching route does not preload", async () => {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const anchor = createAnchor("https://external.example.com/page");

    fireTouchStart(anchor);
    await waitForTimer(TOUCH_PRELOAD_DELAY);

    expect(preloadFn).not.toHaveBeenCalled();

    router.stop();
  });

  it("touchstart on anchor with no preload config does not preload", async () => {
    const { router } = createTestRouter([{ name: "home", path: "/" }]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const anchor = createAnchor("/");

    const consoleSpy = vi.spyOn(console, "error");

    fireTouchStart(anchor);
    await waitForTimer(TOUCH_PRELOAD_DELAY);

    // No preload function on route — should not error
    expect(consoleSpy).not.toHaveBeenCalled();

    consoleSpy.mockRestore();
    router.stop();
  });

  it("silently catches errors thrown by preload function on touch", async () => {
    const preloadFn = vi
      .fn()
      .mockRejectedValue(new Error("touch preload error"));
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const anchor = createAnchor("/");
    const consoleSpy = vi.spyOn(console, "error");

    fireTouchStart(anchor);
    await waitForTimer(TOUCH_PRELOAD_DELAY);

    expect(preloadFn).toHaveBeenCalledTimes(1);
    expect(consoleSpy).not.toHaveBeenCalled();

    consoleSpy.mockRestore();
    router.stop();
  });

  it("silently catches a synchronously-thrown error from preload function on touch (#806)", async () => {
    const preloadFn = vi.fn(() => {
      throw new Error("sync-boom");
    });
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const anchor = createAnchor("/");

    fireTouchStart(anchor);

    // The synchronous throw must not escape the touch timer callback.
    await expect(waitForTimer(TOUCH_PRELOAD_DELAY)).resolves.toBeUndefined();
    expect(preloadFn).toHaveBeenCalledTimes(1);

    router.stop();
  });

  it("handles touchstart with empty touches array gracefully", async () => {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const anchor = createAnchor("/");

    anchor.dispatchEvent(
      new TouchEvent("touchstart", { touches: [], bubbles: true }),
    );
    await waitForTimer(TOUCH_PRELOAD_DELAY);

    expect(preloadFn).not.toHaveBeenCalled();

    router.stop();
  });

  it("handles touchmove with empty touches array gracefully", async () => {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    const anchor = createAnchor("/");

    fireTouchStart(anchor, 100);

    anchor.dispatchEvent(
      new TouchEvent("touchmove", { touches: [], bubbles: true }),
    );

    await waitForTimer(TOUCH_PRELOAD_DELAY);

    // touchmove with empty touches is ignored — timer still fires
    expect(preloadFn).toHaveBeenCalledTimes(1);

    router.stop();
  });

  it("handles touchstart where target has no closest method", async () => {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory());
    await router.start("/");

    document.dispatchEvent(
      new TouchEvent("touchstart", {
        touches: [new Touch({ identifier: 0, target: document, clientY: 100 })],
      }),
    );
    await waitForTimer(TOUCH_PRELOAD_DELAY);

    expect(preloadFn).not.toHaveBeenCalled();

    router.stop();
  });
});
