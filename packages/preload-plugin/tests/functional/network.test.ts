import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { preloadPluginFactory } from "@real-router/preload-plugin";

import {
  createAnchor,
  createTestRouter,
  fireMouseOver,
  fireTouchStart,
  setupUrlToPath,
  waitForTimer,
} from "../helpers/testUtils";

import type { PreloadPluginOptions } from "@real-router/preload-plugin";

interface ConnectionShape {
  saveData?: boolean;
  effectiveType?: string;
}

function stubConnection(connection: ConnectionShape | undefined): void {
  Object.defineProperty(navigator, "connection", {
    configurable: true,
    get: () => connection,
  });
}

function restoreConnection(): void {
  Object.defineProperty(navigator, "connection", {
    configurable: true,
    get: () => undefined,
  });
}

describe("preload-plugin — network", () => {
  let cleanup: (() => void) | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    document.body.innerHTML = "";
    vi.useRealTimers();
    restoreConnection();
  });

  async function startWithPreload(
    options?: PreloadPluginOptions,
  ): Promise<{ preloadFn: ReturnType<typeof vi.fn>; stop: () => void }> {
    const preloadFn = vi.fn().mockResolvedValue(undefined);
    const { router } = createTestRouter([
      { name: "home", path: "/", preload: () => preloadFn },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(preloadPluginFactory(options));
    await router.start("/");

    return {
      preloadFn,
      stop: () => {
        router.stop();
      },
    };
  }

  // The wiki's rule (preload-plugin, 6. Behavior › Network Awareness):
  // Save-Data, or an effectiveType of 2g or slow-2g, disables preloading.
  // The other rows hold that nothing else does, an absent
  // navigator.connection included.
  it.each<{ connection: ConnectionShape | undefined; preloads: boolean }>([
    { connection: undefined, preloads: true },
    { connection: {}, preloads: true },
    { connection: { saveData: true }, preloads: false },
    { connection: { saveData: false, effectiveType: "4g" }, preloads: true },
    { connection: { effectiveType: "slow-2g" }, preloads: false },
    { connection: { effectiveType: "2g" }, preloads: false },
    { connection: { effectiveType: "3g" }, preloads: true },
    { connection: { effectiveType: "4g" }, preloads: true },
  ])(
    "hover with navigator.connection $connection preloads: $preloads",
    async ({ connection, preloads }) => {
      stubConnection(connection);

      const { preloadFn, stop } = await startWithPreload();

      fireMouseOver(createAnchor("/"));
      await waitForTimer(65);

      expect(preloadFn).toHaveBeenCalledTimes(preloads ? 1 : 0);

      stop();
    },
  );

  it("preloads even on slow connection when networkAware is false", async () => {
    stubConnection({ saveData: true });

    const { preloadFn, stop } = await startWithPreload({
      networkAware: false,
    });

    fireMouseOver(createAnchor("/"));
    await waitForTimer(65);

    expect(preloadFn).toHaveBeenCalledTimes(1);

    stop();
  });

  it("does not preload on touchstart when saveData is true", async () => {
    stubConnection({ saveData: true });

    const { preloadFn, stop } = await startWithPreload();

    fireTouchStart(createAnchor("/"));
    await waitForTimer(100);

    expect(preloadFn).not.toHaveBeenCalled();

    stop();
  });
});
