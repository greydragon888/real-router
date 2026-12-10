import { createRouter } from "@real-router/core";
import { cloneRouter } from "@real-router/core/api";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { invalidate, ssrDataPluginFactory } from "../../src";

const noop = (): void => undefined;

/** A loader whose n-th call, as `counter.calls` counts them, resolves `{ v: n }`. */
const countingLoader =
  (counter: { calls: number }) => (): Promise<{ v: number }> => {
    counter.calls += 1;

    return Promise.resolve({ v: counter.calls });
  };

const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [
      { name: "list", path: "/" },
      { name: "profile", path: "/:id" },
    ],
  },
];

describe("invalidate() race conditions", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("100 teardowns while the leave handler awaits its loader: the navigation commits without the torn-down plugin's data", async () => {
    // invalidate() marks the namespace stale, so the navigation's leave
    // handler awaits the refresh loader; teardown lands in that await. The
    // handler resumes with its claims released, so its write is inert and
    // the navigation commits with no `data`. A teardown that kept the data
    // claim would publish the late result onto the committed state.
    const base = createRouter(routes, { defaultRoute: "home" });

    for (let i = 0; i < 100; i++) {
      const clone = cloneRouter(base);
      let refreshCalls = 0;
      let releaseSlowLoader: (() => void) | undefined;
      const slowPromise = new Promise<{ v: number }>((resolve) => {
        releaseSlowLoader = (): void => {
          resolve({ v: i });
        };
      });

      const unsub = clone.usePlugin(
        ssrDataPluginFactory({
          home: () => () => Promise.resolve({ page: "home" }),
          "users.profile": () => () => {
            refreshCalls += 1;

            return slowPromise;
          },
        }),
      );

      await clone.start("/"); // home — primes the leave-handler path

      invalidate(clone, "data");
      const navPromise = clone.navigate("users.profile", {
        id: String(i),
      });

      // The leave dispatch is synchronous, so the handler already awaits.
      expect(refreshCalls).toBe(1);

      unsub();
      releaseSlowLoader?.();

      const state = await navPromise;

      expect(state.name).toBe("users.profile");
      expect(state.params).toStrictEqual({ id: String(i) });
      expect(state.context.data).toBeUndefined();

      clone.dispose();
    }
  });

  it("200 navigations after invalidate(), each cancelled after its loader ran: the flag survives until a refresh commits", async () => {
    // A cancelled navigation skips its write and must leave the flag set.
    // The burst ends on `home`, which has no entry, so no navigation in it
    // commits a refresh: the flag must survive all 199 cancellations. Each
    // navigate() reaches its leave dispatch synchronously (no guards), so
    // every `users.profile` navigation runs its loader before the next call
    // cancels it.
    const router = createRouter(routes, { defaultRoute: "home" });
    const counter = { calls: 0 };

    router.usePlugin(
      ssrDataPluginFactory({ "users.profile": () => countingLoader(counter) }),
    );

    await router.start("/users/42");
    counter.calls = 0;

    invalidate(router, "data");

    const results = await Promise.allSettled([
      ...Array.from({ length: 199 }, () =>
        router.navigate("users.profile", { id: "42" }, undefined, {
          reload: true,
        }),
      ),
      router.navigate("home"),
    ]);

    expect(results.map(({ status }) => status)).toStrictEqual([
      ...Array.from({ length: 199 }, () => "rejected"),
      "fulfilled",
    ]);
    expect(counter.calls).toBe(199);
    // No cancelled loader wrote onto the committed state.
    expect(router.getState()?.context.data).toBeUndefined();

    // The flag survived, so the next navigation to the loader route refreshes…
    const refreshed = await router.navigate("users.profile", { id: "42" });

    expect(counter.calls).toBe(200);
    expect(refreshed.context.data).toStrictEqual({ v: 200 });

    // …and its commit consumed the flag.
    await router.navigate("home");
    await router.navigate("users.profile", { id: "42" });

    expect(counter.calls).toBe(200);

    router.stop();
  });

  it("100 invalidate() calls before a navigation: they collapse into one re-run, and the next navigation runs none", async () => {
    // A namespace holds one mark at a time, however many marks it took: the
    // first navigation refreshes once and its commit clears the flag. A
    // registry that queued a re-run per mark would refresh again on the
    // second navigation.
    const router = createRouter(routes, { defaultRoute: "home" });
    const counter = { calls: 0 };

    router.usePlugin(
      ssrDataPluginFactory({ "users.profile": () => countingLoader(counter) }),
    );

    await router.start("/users/42");
    counter.calls = 0;

    for (let i = 0; i < 100; i++) {
      invalidate(router, "data");
    }

    await router.navigate("users.profile", { id: "42" }, undefined, {
      reload: true,
    });

    expect(counter.calls).toBe(1);

    await router.navigate("users.profile", { id: "42" }, undefined, {
      reload: true,
    });

    expect(counter.calls).toBe(1);

    router.stop();
  });
});
