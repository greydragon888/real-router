import { describe, it, expect } from "vitest";

import {
  createStressRouter,
  formatBytes,
  MB,
  takeHeapSnapshot,
} from "./helpers";

describe("S17: Hot path utilities", () => {
  it("S17.1 shouldUpdateNode predicate 10,000x: consistent results, heap stable", async () => {
    const router = createStressRouter(10);

    await router.start("/route0");

    const predicate = router.shouldUpdateNode("route0");

    await router.navigate("route1");

    const toState = router.getState();
    const fromState = router.getPreviousState();

    // eslint-disable-next-line vitest/no-conditional-in-test
    if (!toState || !fromState) {
      throw new Error("expected states to be defined");
    }

    const heapBefore = takeHeapSnapshot();

    let trueCount = 0;

    for (let i = 0; i < 10_000; i++) {
      if (predicate(toState, fromState)) {
        trueCount++;
      }
    }

    const heapAfter = takeHeapSnapshot();
    const delta = heapAfter - heapBefore;

    expect(trueCount).toBe(10_000);
    // Throughput guard: the predicate allocates nothing that outlives a call.
    expect(delta, `Heap grew by ${formatBytes(delta)}`).toBeLessThan(0.25 * MB);

    router.stop();
    router.dispose();
  });

  it("S17.3 shouldUpdateNode factory 20,000 closures: the router keeps none", async () => {
    const router = createStressRouter(10);

    await router.start("/route0");

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 20_000; i++) {
      router.shouldUpdateNode("route0");
    }

    const heapAfter = takeHeapSnapshot();
    const delta = heapAfter - heapBefore;

    // Genuine leak guard: each predicate is dropped, so only the persistent
    // router could keep it. The threshold sits between max(3× healthy,
    // 256 KB) and a third of the delta with every predicate kept.
    expect(delta, `Heap grew by ${formatBytes(delta)}`).toBeLessThan(
      0.375 * MB,
    );

    router.stop();
    router.dispose();
  });
});
