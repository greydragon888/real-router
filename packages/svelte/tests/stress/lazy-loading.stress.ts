import { flushSync } from "svelte";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import LazyTest from "../helpers/LazyTest.svelte";
import MockFallbackComponent from "../helpers/MockFallbackComponent.svelte";
import MockLoadedComponent from "../helpers/MockLoadedComponent.svelte";
import LazyStale from "./components/LazyStale.svelte";
import { createStressRouter, renderWithRouter } from "./helpers";

import type { Router } from "@real-router/core";
import type { Component } from "svelte";

type Loader = () => Promise<{ default: Component }>;

describe("Stress: Lazy.svelte", () => {
  let router: Router;
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    router = createStressRouter(2);
    await router.start("/route0");
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
    router.stop();
  });

  // A Lazy whose loader changes while the first one is pending runs its
  // effect again; the first run's result must not land on top of the second.
  // An unmounted Lazy shows nothing whatever it writes, so the swap is where
  // the `active` flag of each run is observable.
  it("9.1 30 Lazy components swap their loader mid-flight — a stale result never replaces the current one", async () => {
    const renders: {
      container: HTMLElement;
      unmount: () => void;
      rerender: (props: Record<string, unknown>) => Promise<void>;
    }[] = [];
    const staleResolvers: ((value: { default: Component }) => void)[] = [];
    const currentResolvers: ((value: { default: Component }) => void)[] = [];

    for (let i = 0; i < 30; i++) {
      const stale: Loader = () =>
        new Promise<{ default: Component }>((resolve) => {
          staleResolvers.push(resolve);
        });

      renders.push(
        renderWithRouter(router, LazyTest, {
          router,
          loader: stale,
          fallback: MockFallbackComponent,
        }),
      );
    }

    flushSync();

    for (const r of renders) {
      const current: Loader = () =>
        new Promise<{ default: Component }>((resolve) => {
          currentResolvers.push(resolve);
        });

      await r.rerender({
        router,
        loader: current,
        fallback: MockFallbackComponent,
      });
    }

    expect(staleResolvers).toHaveLength(30);
    expect(currentResolvers).toHaveLength(30);

    // The current loaders resolve first, the stale ones after them.
    for (const resolve of currentResolvers) {
      resolve({ default: MockLoadedComponent });
    }

    await Promise.resolve();
    flushSync();

    for (const resolve of staleResolvers) {
      resolve({ default: LazyStale });
    }

    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }

    flushSync();

    for (const r of renders) {
      expect(
        r.container.querySelector("[data-testid='loaded']"),
      ).not.toBeNull();
      expect(r.container.querySelector("[data-testid='stale']")).toBeNull();
    }

    expect(consoleError).not.toHaveBeenCalled();

    for (const r of renders) {
      r.unmount();
    }
  });

  it("9.2 100 mount → load → unmount cycles — each cycle calls its loader once and shows what it loaded", async () => {
    let loaderCalls = 0;
    let loadedSeen = 0;

    for (let i = 0; i < 100; i++) {
      const loader: Loader = () => {
        loaderCalls++;

        return Promise.resolve({ default: MockLoadedComponent });
      };

      const r = renderWithRouter(router, LazyTest, {
        router,
        loader,
        fallback: MockFallbackComponent,
      });

      await Promise.resolve();
      flushSync();

      if (r.container.querySelector("[data-testid='loaded']")) {
        loadedSeen++;
      }

      r.unmount();
    }

    // Every cycle invoked the loader and resolved to the loaded component.
    expect(loaderCalls).toBe(100);
    expect(loadedSeen).toBe(100);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("9.3 Many Lazy components mounted at once — every one ends in 'ready' state", async () => {
    const renders: { unmount: () => void; container: HTMLElement }[] = [];

    for (let i = 0; i < 30; i++) {
      const loader: Loader = () =>
        Promise.resolve({ default: MockLoadedComponent });

      const r = renderWithRouter(router, LazyTest, {
        router,
        loader,
        fallback: MockFallbackComponent,
      });

      renders.push(r);
    }

    // Allow microtask queue to drain so every loader resolves.
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }

    flushSync();

    // Each render shows "loaded" — none stuck in fallback.
    for (const r of renders) {
      expect(
        r.container.querySelector("[data-testid='loaded']"),
      ).not.toBeNull();
      expect(r.container.querySelector("[data-testid='fallback']")).toBeNull();
    }

    for (const r of renders) {
      r.unmount();
    }
  });
});
