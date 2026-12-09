import { ApplicationInitStatus, REQUEST } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ROUTER } from "../../src/providers";
import { provideRealRouterFactory } from "../../src/providersFactory";
import { MB, takeHeapSnapshot } from "./helpers";

import type { PluginFactory, Router } from "@real-router/core";

/**
 * Closes review-2026-05-16 §7.4 Test 5 (MED).
 *
 * `provideRealRouterFactory` registers `DestroyRef.onDestroy(() =>
 * router.dispose())` per request — `router.dispose()` must actually run when
 * the application injector is destroyed (TestBed.resetTestingModule), and it
 * must release all plugin-owned subscriptions, interceptors, and namespace
 * claims.
 *
 * What we pin:
 *
 *   1. **Dispose actually fires.** A plugin records its own start + dispose
 *      count; after 100 cycles both equal 100 (no orphaned plugin instances).
 *
 *   2. **baseRouter survives the churn.** After 100 request-scoped clones are
 *      created, started, and disposed, `baseRouter` is still usable and its
 *      own state machine hasn't been touched.
 *
 *   3. **No clone outlives its request.** A clone kept after its injector is
 *      destroyed shows in the heap delta of 100 cycles.
 *
 *   4. **Symmetric start ↔ teardown count.** No plugin instance starts without
 *      a matching teardown (would indicate a leaked router) and no teardown
 *      fires without a prior start (would indicate double-dispose).
 */
const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

describe("provideRealRouterFactory dispose vs stop (Angular)", () => {
  let baseRouter: Router;

  beforeEach(() => {
    baseRouter = createRouter(routes);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    baseRouter.dispose();
  });

  it("(a) 100 cycles — start and teardown call counts are symmetric; baseRouter unaffected", async () => {
    const starts: number[] = [];
    const teardowns: number[] = [];

    const trackingFactory: PluginFactory = (router) => {
      const id = starts.length;

      starts.push(id);

      const api = getPluginApi(router);
      const unsubInterceptor = api.addInterceptor("start", async (next, path) =>
        next(path),
      );

      return {
        teardown: () => {
          teardowns.push(id);
          unsubInterceptor();
        },
      };
    };

    for (let i = 0; i < 100; i++) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          {
            provide: REQUEST,
            useValue: new Request(`http://localhost/users/${i}`),
          },
          provideRealRouterFactory({
            baseRouter,
            plugins: () => [trackingFactory],
          }),
        ],
      });

      await TestBed.inject(ApplicationInitStatus).donePromise;

      const router = TestBed.inject(ROUTER);

      expect(router).not.toBe(baseRouter);
      expect(router.getState()?.name).toBe("users.profile");
    }

    // Trigger the final dispose by resetting the module.
    TestBed.resetTestingModule();

    expect(starts).toHaveLength(100);
    expect(teardowns).toHaveLength(100);

    // Order: plugin n starts before plugin n+1 (sequential request scopes);
    // teardown order matches start order (FIFO).
    for (let i = 0; i < 100; i++) {
      expect(starts[i]).toBe(i);
      expect(teardowns[i]).toBe(i);
    }

    // baseRouter is still untouched and usable.
    await baseRouter.start("/");

    expect(baseRouter.getState()?.name).toBe("home");

    await baseRouter.navigate("users.profile", { id: "999" });

    expect(baseRouter.getState()?.params).toStrictEqual({ id: "999" });
  }, 90_000);

  it("(b) 100 cycles — no request clone outlives its injector", async () => {
    const noopFactory: PluginFactory = (router) => {
      const api = getPluginApi(router);
      const unsub = api.addInterceptor("start", async (next, path) =>
        next(path),
      );

      return {
        teardown: () => {
          unsub();
        },
      };
    };

    const requestOnce = async (i: number): Promise<void> => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          {
            provide: REQUEST,
            useValue: new Request(`http://localhost/users/${i}`),
          },
          provideRealRouterFactory({
            baseRouter,
            plugins: () => [noopFactory],
          }),
        ],
      });

      await TestBed.inject(ApplicationInitStatus).donePromise;
      TestBed.inject(ROUTER);
    };

    // The warm-up pays the one-time costs of the path, so the reading holds
    // when the test runs alone too.
    for (let i = 0; i < 20; i++) {
      await requestOnce(i);
    }

    TestBed.resetTestingModule();

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 100; i++) {
      await requestOnce(i);
    }

    TestBed.resetTestingModule();
    const heapAfter = takeHeapSnapshot();

    // Catches a request clone kept after its injector is destroyed, as a
    // registry holding every clone does. The line sits between max(3× the
    // healthy maximum, 256 KB) and a third of the delta with every clone
    // kept, both over the whole stress suite (root CLAUDE.md).
    expect(heapAfter - heapBefore).toBeLessThan(MB / 2);
  }, 90_000);

  it("(c) plugin teardown observed via context-namespace claim — claim is released on dispose", async () => {
    const claims: string[] = [];

    const namespaceFactory: PluginFactory = (router) => {
      const api = getPluginApi(router);
      const claim = api.claimContextNamespace("test-ns");

      claims.push("claimed");

      return {
        teardown: () => {
          claims.push("released");
          claim.release();
        },
      };
    };

    const cycles = 20;

    for (let i = 0; i < cycles; i++) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          {
            provide: REQUEST,
            useValue: new Request(`http://localhost/users/${i}`),
          },
          provideRealRouterFactory({
            baseRouter,
            plugins: () => [namespaceFactory],
          }),
        ],
      });

      await TestBed.inject(ApplicationInitStatus).donePromise;
    }

    TestBed.resetTestingModule();

    // Each cycle: one claim, one release. Two claims on the same router (if
    // teardowns didn't run) would throw `Cannot claim context namespace`.
    const claimed = claims.filter((s) => s === "claimed").length;
    const released = claims.filter((s) => s === "released").length;

    expect(claimed).toBe(cycles);
    expect(released).toBe(cycles);

    // baseRouter still has no claim on it — fresh clone with the same
    // namespace plugin can succeed.
    TestBed.configureTestingModule({
      providers: [
        {
          provide: REQUEST,
          useValue: new Request("http://localhost/"),
        },
        provideRealRouterFactory({
          baseRouter,
          plugins: () => [namespaceFactory],
        }),
      ],
    });

    await TestBed.inject(ApplicationInitStatus).donePromise;

    expect(claims.filter((s) => s === "claimed")).toHaveLength(cycles + 1);
  }, 60_000);
});
