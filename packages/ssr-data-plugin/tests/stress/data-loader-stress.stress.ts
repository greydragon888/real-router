import { createRouter } from "@real-router/core";
import { cloneRouter } from "@real-router/core/api";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

import { invalidate, ssrDataPluginFactory } from "../../src";

import type { DataLoaderFactoryMap } from "../../src";
import type { Router } from "@real-router/core";

const noop = (): void => undefined;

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
  { name: "about", path: "/about" },
];

describe("Data Loader Stress", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("200 sequential start() calls with loader: each returns correct data", async () => {
    const base = createRouter(routes, { defaultRoute: "home" });
    const loaders: DataLoaderFactoryMap = {
      "users.profile":
        () =>
        ({ params }) =>
          Promise.resolve({ userId: params.id, ts: Date.now() }),
    };

    for (let i = 0; i < 200; i++) {
      const clone = cloneRouter(base);

      clone.usePlugin(ssrDataPluginFactory(loaders));
      const state = await clone.start(`/users/${i}`);

      const data = state.context.data as { userId: string };

      expect(data.userId).toBe(String(i));

      clone.dispose();
    }
  });

  it("500 concurrent clone+start+dispose: per-request isolation preserved", async () => {
    const base = createRouter(routes, { defaultRoute: "home" });
    const loaders: DataLoaderFactoryMap = {
      "users.profile":
        () =>
        ({ params }) =>
          Promise.resolve({ id: params.id }),
    };

    const results = await Promise.all(
      Array.from({ length: 500 }, async (_, i) => {
        const clone = cloneRouter(base);

        clone.usePlugin(ssrDataPluginFactory(loaders));
        const state = await clone.start(`/users/${i}`);
        const data = state.context.data;

        clone.dispose();

        return data;
      }),
    );

    for (let i = 0; i < 500; i++) {
      expect(results[i]).toStrictEqual({ id: String(i) });
    }
  });

  it("200 start() with multiple loaders: correct loader invoked per route", async () => {
    const homeLoader = vi.fn().mockResolvedValue({ page: "home" });
    const profileLoader = vi
      .fn()
      .mockImplementation(({ params }: { params: { id: string } }) =>
        Promise.resolve({ user: params.id }),
      );
    const aboutLoader = vi.fn().mockResolvedValue({ page: "about" });

    const loaders: DataLoaderFactoryMap = {
      home: () => homeLoader,
      "users.profile": () => profileLoader,
      about: () => aboutLoader,
    };

    const base = createRouter(routes, { defaultRoute: "home" });

    const startPaths = ["/", "/users/42", "/about"];

    for (let i = 0; i < 200; i++) {
      const path = startPaths[i % startPaths.length];
      const clone = cloneRouter(base);

      clone.usePlugin(ssrDataPluginFactory(loaders));
      const state = await clone.start(path);

      const data = state.context.data;

      const expectedByPath: Record<string, unknown> = {
        "/": { page: "home" },
        "/users/42": { user: "42" },
        "/about": { page: "about" },
      };

      expect(data).toStrictEqual(expectedByPath[path]);

      clone.dispose();
    }

    // Distribution is fully deterministic: 200 starts cycled over 3 paths
    // via `i % 3`. i≡0 (home): i=0,3,…,198 → 67. i≡1 (profile): i=1,4,…,199
    // → 67. i≡2 (about): i=2,5,…,197 → 66. A `>=66` lower bound passed even
    // if one loader fired 0 and another 200; pin the exact split so a routing
    // regression (wrong loader per route) fails here.
    expect(homeLoader).toHaveBeenCalledTimes(67);
    expect(profileLoader).toHaveBeenCalledTimes(67);
    expect(aboutLoader).toHaveBeenCalledTimes(66);
  });

  it("100 usePlugin/start/unsubscribe cycles on one router: each start runs only the live plugin's loader", async () => {
    // A teardown that kept a claim or the registration would make the next
    // usePlugin() throw; one that kept its start interceptor would run that
    // plugin's loader again on every later start().
    const router: Router = createRouter(routes, { defaultRoute: "home" });
    let loaderCalls = 0;
    const loaders: DataLoaderFactoryMap = {
      home: () => () => {
        loaderCalls += 1;

        return Promise.resolve("data");
      },
    };

    for (let i = 0; i < 100; i++) {
      const unsub = router.usePlugin(ssrDataPluginFactory(loaders));

      const state = await router.start("/");

      expect(state.context.data).toBe("data");
      expect(loaderCalls).toBe(i + 1);

      router.stop();
      unsub();
    }
  });

  it("1000 clone+start+refresh cycles, half disposed and half dropped: no router stays reachable", async () => {
    // The plugin keys two module-level registries by router: its
    // registrations and the stale flags invalidate() sets. Both must hold a
    // router weakly — a disposed one, and one dropped without dispose(), is
    // garbage once its caller lets go. The WeakRef is taken inside `cycle()`
    // so this frame holds no clone, and gc runs in a new task.
    const base = createRouter(routes, { defaultRoute: "home" });
    const loaders: DataLoaderFactoryMap = {
      "users.profile":
        () =>
        ({ params }) =>
          Promise.resolve({ id: params.id }),
    };
    const cycle = async (i: number): Promise<WeakRef<Router>> => {
      const clone = cloneRouter(base);

      clone.usePlugin(ssrDataPluginFactory(loaders));
      await clone.start(`/users/${i}`);
      invalidate(clone, "data");
      await clone.navigate("users.profile", { id: `refreshed-${i}` });

      if (i % 2 === 0) {
        clone.dispose();
      }

      return new WeakRef(clone);
    };
    const refs: WeakRef<Router>[] = [];

    for (let i = 0; i < 1000; i++) {
      refs.push(await cycle(i));
    }

    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    globalThis.gc?.();

    expect(refs.filter((ref) => ref.deref() !== undefined)).toHaveLength(0);
  });

  it("200 rapid usePlugin/unsubscribe without start: the churn leaves no claim, registration or interceptor behind", async () => {
    const router: Router = createRouter(routes, { defaultRoute: "home" });
    let loaderCalls = 0;
    const loaders: DataLoaderFactoryMap = {
      home: () => () => {
        loaderCalls += 1;

        return Promise.resolve("data");
      },
    };

    for (let i = 0; i < 200; i++) {
      const unsub = router.usePlugin(ssrDataPluginFactory(loaders));

      unsub();
    }

    // A churned plugin that kept a claim or its registration would make this
    // usePlugin() throw. One that kept its start interceptor writes nothing —
    // its claims are released — but runs its loader on this start().
    const freshUnsub = router.usePlugin(ssrDataPluginFactory(loaders));
    const state = await router.start("/");

    expect(state.context.data).toBe("data");
    expect(state.context.ssrDataMode).toBe("full");
    expect(loaderCalls).toBe(1);

    // And the fresh plugin itself tears down cleanly, freeing the claim
    // for one more re-register — a held claim here would throw.
    router.stop();
    freshUnsub();

    expect(() => {
      const reUnsub = router.usePlugin(ssrDataPluginFactory(loaders));

      reUnsub();
    }).not.toThrow();
  });

  it("100 teardowns while start() is in its interceptor: start() commits, the torn-down plugin publishes no data", async () => {
    // start() commits its state inside `next(path)`, and the interceptor
    // resumes after it; teardown lands in between. The interceptor runs on
    // with its claims released, so start() resolves with the committed state
    // and the loader's result does not reach it. A teardown that kept the
    // data claim would publish onto that state.
    const base = createRouter(routes, { defaultRoute: "home" });

    for (let i = 0; i < 100; i++) {
      const router = cloneRouter(base);
      const loaders: DataLoaderFactoryMap = {
        home: () => () => Promise.resolve(`i${i}`),
      };

      const unsub = router.usePlugin(ssrDataPluginFactory(loaders));
      const startPromise = router.start("/");

      await Promise.resolve();
      unsub();

      const state = await startPromise;

      expect(state.name).toBe("home");
      expect(state.context.data).toBeUndefined();

      router.dispose();
    }
  });

  it("200 navigations that commit while start()'s loader is pending: the late result lands on the state start() committed", async () => {
    // start() commits `home` and then waits for its loader; a navigation to
    // `about` commits in that window. The loader's result belongs to the
    // state it was started for: it lands on `home`, and the state the router
    // moved to carries nothing.
    const base = createRouter(routes, { defaultRoute: "home" });

    for (let i = 0; i < 200; i++) {
      const router = cloneRouter(base);
      let releaseLoader: (() => void) | undefined;
      const loaders: DataLoaderFactoryMap = {
        home: () => () =>
          new Promise((resolve) => {
            releaseLoader = (): void => {
              resolve({ i, payload: "late" });
            };
          }),
      };

      router.usePlugin(ssrDataPluginFactory(loaders));

      const startPromise = router.start("/");
      const about = await router.navigate("about");

      expect(releaseLoader).toBeDefined();

      releaseLoader?.();

      const started = await startPromise;

      expect(started.name).toBe("home");
      expect(started.context.data).toStrictEqual({ i, payload: "late" });
      expect(about.context.data).toBeUndefined();

      router.dispose();
    }
  });
});
