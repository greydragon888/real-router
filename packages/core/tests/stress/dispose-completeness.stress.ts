import { describe, it, expect } from "vitest";

import { getNavigator } from "@real-router/core";
import {
  getDependenciesApi,
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";

import {
  createStressRouter,
  forceGC,
  formatBytes,
  fullPluginFactory,
  MB,
  takeHeapSnapshot,
} from "./helpers";

const createFullPlugin = () => () => fullPluginFactory();

const alwaysAllowGuardFn = () => true;

const alwaysAllowGuard = () => alwaysAllowGuardFn;

// Resolves true if a mutating call on a disposed router is rejected/throws.
// Works whether the method throws synchronously or returns a rejected promise.
async function disposedMutationRejects(router: {
  navigate: (name: string) => Promise<unknown>;
}): Promise<boolean> {
  try {
    await router.navigate("route0");

    return false;
  } catch {
    return true;
  }
}

// One router taken through every factory that caches per router, navigated and
// disposed. Called, not inlined, so nothing in the caller's frame holds it.
async function useAndDispose(): Promise<WeakRef<object>> {
  const router = createStressRouter(5);

  getNavigator(router);
  getPluginApi(router);
  getRoutesApi(router);
  getDependenciesApi(router);
  getLifecycleApi(router);

  await router.start("/route0");
  await router.navigate("route1");

  expect(router.getState()?.name).toBe("route1");

  router.dispose();

  return new WeakRef(router);
}

// The body of the first test below, run before its first snapshot: the first
// routers a worker builds pay the path's one-time costs (JIT, lazy caches),
// which the reading must not carry.
async function advanceAndDispose(count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    const router = createStressRouter(10);

    await router.start("/route0");
    await router.navigate("route1");
    router.dispose();
  }
}

// Starts a navigation an async guard keeps in flight, disposes the router
// under it, and counts the navigations that rejected.
async function disposeMidTransition(count: number): Promise<number> {
  let rejected = 0;

  for (let i = 0; i < count; i++) {
    const router = createStressRouter(5);

    // The async activate guard puts navigate("route4") on the async path, so
    // it is genuinely IN-FLIGHT when dispose() runs.
    getLifecycleApi(router).addActivateGuard(
      "route4",
      () => () => Promise.resolve(true),
    );

    await router.start("/route0");

    const navigationPromise = router.navigate("route4");

    router.dispose();

    await navigationPromise.then(
      () => undefined,
      () => {
        rejected++;
      },
    );
  }

  return rejected;
}

// Starts and disposes `count` routers, then disposes each again; counts the
// second dispose() calls that returned without throwing.
async function startAndDisposeTwice(count: number): Promise<number> {
  let quiet = 0;

  for (let i = 0; i < count; i++) {
    const router = createStressRouter(5);

    await router.start("/route0");
    router.dispose();

    try {
      router.dispose();
      quiet++;
    } catch {
      // A throwing second dispose() is what the count leaves out.
    }
  }

  return quiet;
}

describe("S4. Router dispose completeness", () => {
  it("should advance + dispose 100 routers; a disposed router is not kept reachable", async () => {
    await advanceAndDispose(200);

    const before = takeHeapSnapshot();
    let advanced = 0;
    let terminated = 0;

    for (let i = 0; i < 100; i++) {
      const router = createStressRouter(10);

      await router.start("/route0");
      await router.navigate("route1");

      advanced += Number(router.getState()?.name === "route1");

      router.dispose();

      terminated += Number(await disposedMutationRejects(router));
    }

    const after = takeHeapSnapshot();
    const delta = after - before;

    // Each router actually advanced to route1 before being torn down, and
    // dispose really terminated it (mutating now rejects). Counted rather than
    // asserted per iteration: the runner keeps every `expect` until the test
    // ends, and the heap reading would carry them.
    expect(advanced).toBe(100);
    expect(terminated).toBe(100);

    // Each router is dropped, so only a reference from module scope — a
    // registry keyed by router that holds it strongly — keeps it alive. Genuine
    // leak guard for that: the threshold sits between max(3× healthy, 256 KB)
    // and a third of the delta with every router kept.
    expect(delta, `Heap grew by ${formatBytes(delta)}`).toBeLessThan(0.5 * MB);
  });

  it("should fully tear down a router loaded with 10 plugins, 50 listeners, and 20 guards", async () => {
    const before = takeHeapSnapshot();

    const router = createStressRouter(10);
    const lifecycle = getLifecycleApi(router);

    for (let i = 0; i < 10; i++) {
      router.usePlugin(createFullPlugin());
    }

    for (let l = 0; l < 50; l++) {
      router.subscribe(() => {});
    }

    for (let g = 0; g < 20; g++) {
      lifecycle.addActivateGuard(`route${g % 10}`, alwaysAllowGuard);
    }

    await router.start("/route0");
    await router.navigate("route1");

    expect(router.getState()?.name).toBe("route1");

    router.dispose();

    // A heavily-loaded router is genuinely terminated: no longer active and
    // mutating it rejects. (The single router is dropped at function end, so a
    // heap snapshot can't see whether internals were freed — the functional
    // checks below carry the discrimination; heap stays a throughput guard.)
    expect(router.isActive()).toBe(false);
    await expect(disposedMutationRejects(router)).resolves.toBe(true);

    const after = takeHeapSnapshot();
    const delta = after - before;

    expect(delta, `Heap grew by ${formatBytes(delta)}`).toBeLessThan(1 * MB);
  });

  it("should cancel the in-flight navigation when disposed mid-transition × 100", async () => {
    // Warm-up with the same body: the first routers through the async-guard
    // path pay its one-time costs, which the reading below must not carry.
    await disposeMidTransition(100);

    const before = takeHeapSnapshot();
    const rejected = await disposeMidTransition(100);
    const after = takeHeapSnapshot();
    const delta = after - before;

    // dispose() aborts the in-flight transition → every navigation rejects
    // (none silently succeeds on a disposed router). Counted rather than
    // asserted per iteration: the runner keeps every `expect` until the test
    // ends, and the heap reading would carry them.
    expect(rejected).toBe(100);

    // The cancellation invariant above discriminates a dispose that does not
    // cancel. The heap line guards what the first test's does — a dropped
    // router kept alive by a module-scope reference — with the same rule.
    expect(delta, `Heap grew by ${formatBytes(delta)}`).toBeLessThan(0.5 * MB);
  });

  it("should be idempotent — double dispose 100 times should not throw", async () => {
    // Warm-up with the same body: the first routers pay the path's one-time
    // costs, which the reading below must not carry.
    await startAndDisposeTwice(100);

    const before = takeHeapSnapshot();
    const quiet = await startAndDisposeTwice(100);
    const after = takeHeapSnapshot();
    const delta = after - before;

    // Every second dispose() returned without throwing. Counted rather than
    // asserted per iteration: the runner keeps every `expect` until the test
    // ends, and the heap reading would carry them.
    expect(quiet).toBe(100);

    // The heap line guards what the first test's does — a dropped router kept
    // alive by a module-scope reference — with the same rule.
    expect(delta, `Heap grew by ${formatBytes(delta)}`).toBeLessThan(0.5 * MB);
  });

  // Every factory that caches per router keeps its cache in a WeakMap, so a
  // disposed router nothing else references is collected. A cache that held
  // its router strongly would keep every router of an SSR server that builds
  // one per request. The threshold is a third of N: such a cache keeps all N.
  it("a disposed router is collected after its navigator and APIs were taken", async () => {
    const N = 60;
    const refs: WeakRef<object>[] = [];

    for (let i = 0; i < N; i++) {
      refs.push(await useAndDispose());
    }

    forceGC();
    await new Promise((resolve) => setTimeout(resolve, 20));
    forceGC();

    const alive = refs.filter((ref) => ref.deref() !== undefined).length;

    expect(alive).toBeLessThan(20);
  });
});
