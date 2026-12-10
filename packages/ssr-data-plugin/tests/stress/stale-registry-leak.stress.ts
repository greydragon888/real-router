import { createRouter } from "@real-router/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { invalidate, ssrDataPluginFactory } from "../../src";
import { clearStaleMark, markStale, staleMark } from "../../src/shared-ssr";

import type { DataLoaderFactoryMap } from "../../src";

const noop = (): void => undefined;

const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

describe("Stale registry leak budget", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("10000 invalidate→navigate cycles: each commit clears the flag, and no refresh record outlives its state", async () => {
    // Each iteration: invalidate() records a mark, the navigate's leave
    // handler runs the loader and records the refresh against the new
    // state's context, and the commit clears the flag. The record must hold
    // the context weakly, or a long-lived router keeps one context per
    // refresh. The WeakRef is taken inside `refresh()` so this frame holds
    // no context, and gc runs in a new task.
    const loaders: DataLoaderFactoryMap = {
      "users.profile":
        () =>
        ({ params }) => ({ id: params.id }),
    };

    const router = createRouter(routes, { defaultRoute: "home" });

    router.usePlugin(ssrDataPluginFactory(loaders));
    await router.start("/users/seed");

    const refresh = async (i: number): Promise<WeakRef<object>> => {
      invalidate(router, "data");

      // Same-route reload — guarantees the leave handler fires and the
      // loader writes data, so the commit carries a refresh (the only
      // branch that clears the stale flag).
      const state = await router.navigate(
        "users.profile",
        { id: `i${i}` },
        undefined,
        { reload: true },
      );

      return new WeakRef(state.context);
    };
    const sampledFlags: { i: number; stale: boolean }[] = [];
    const sampledContexts: WeakRef<object>[] = [];

    for (let i = 0; i < 10_000; i++) {
      const context = await refresh(i);

      // Sample every 1000th iteration, then assert once outside the loop:
      // Vitest's `no-conditional-expect` rule requires unconditional
      // assertions, and a regression that re-arms the flag would land on
      // at least one sampled point.
      if (i % 1000 === 0) {
        sampledFlags.push({
          i,
          stale: staleMark(router, "data") !== undefined,
        });
        sampledContexts.push(context);
      }
    }

    expect(sampledFlags.every(({ stale }) => !stale)).toBe(true);
    expect(staleMark(router, "data")).toBeUndefined();

    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    globalThis.gc?.();

    // The router left every sampled state long ago.
    expect(
      sampledContexts.filter((ref) => ref.deref() !== undefined),
    ).toHaveLength(0);

    router.stop();
  });

  it("1000 markStale → clearStaleMark cycles: a clear with the latest mark leaves the namespace clean", async () => {
    // Lower-level loop that exercises the staleRegistry primitives
    // without going through the navigation pipeline — the assertion is
    // about correctness, not perf: after every cycle the namespace must
    // not be stale.
    const router = createRouter(routes, { defaultRoute: "home" });

    for (let i = 0; i < 1000; i++) {
      markStale(router, "data");

      const mark = staleMark(router, "data");

      expect(mark).toBeDefined();

      // Two paths that should both leave the namespace clear: a clear with
      // the latest mark (the path a committed refresh takes) and a no-op
      // clear on an already-clear namespace.
      clearStaleMark(router, "data", mark ?? Number.NaN);

      expect(staleMark(router, "data")).toBeUndefined();

      clearStaleMark(router, "data", mark ?? Number.NaN);

      expect(staleMark(router, "data")).toBeUndefined();
    }

    router.stop();
  });
});
