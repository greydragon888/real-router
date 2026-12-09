import {
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";

import { createStressRouter, noop } from "./helpers";

/**
 * B7.8 — heap stability across 30 000 buildUrl() calls
 *
 * `router.buildUrl(name, params)` is invoked on every render pass of
 * every `<Link>` component in every framework adapter. Lists of 1k+
 * links (dashboards, tables) call it in tight loops, so whatever a call
 * keeps grows with the app's uptime.
 *
 * This test burns 30 000 buildUrl calls with varied inputs, forces GC
 * before/after, and asserts the heap delta stays under a ceiling. It
 * catches what a call RETAINS — a memoization Map that grows unboundedly,
 * or each result kept. An allocation the call drops is collected before
 * the second snapshot, so a heap delta cannot see it.
 *
 * Genuine-linear heap guard: the router stays live, so what a call keeps
 * is reachable at the second snapshot. The threshold sits between
 * max(3× the healthy delta, 256 KB) and a third of the delta the smaller
 * of the two leaks above adds; the commit that set it records the measured
 * values.
 */
describe("B7.8 — heap stability across 30 000 buildUrl calls", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  beforeEach(() => {
    globalThis.history.replaceState({}, "", "/");
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("heapUsed delta stays below what a per-call retention adds", async ({
    skip,
  }) => {
    // `globalThis.gc` is exposed by --expose-gc (the stress runner enables it
    // via execArgv in vitest.config.stress.mts; normal runs lack it). `skip()`
    // reports this as skipped instead of a silent pass; the following `return`
    // both stops execution and narrows `globalThis.gc` to a function below.
    // eslint-disable-next-line vitest/no-conditional-in-test -- env-gated skip
    if (typeof globalThis.gc !== "function") {
      skip("requires --expose-gc (stress runner only)");

      return;
    }

    const { router } = createStressRouter({ base: "/app" });

    try {
      await router.start();

      const ITER = 30_000;
      const ROUTES = ["home", "users.list", "users.view"] as const;

      // Warm-up — drains one-shot allocations (JIT, route-node cache).
      for (let i = 0; i < 200; i++) {
        router.buildUrl(ROUTES[i % ROUTES.length], { id: String(i) });
      }

      globalThis.gc();
      globalThis.gc();
      const heapBefore = process.memoryUsage().heapUsed;

      for (let i = 0; i < ITER; i++) {
        router.buildUrl(ROUTES[i % ROUTES.length], { id: String(i) });
      }

      globalThis.gc();
      globalThis.gc();
      const heapAfter = process.memoryUsage().heapUsed;

      const deltaMB = (heapAfter - heapBefore) / (1024 * 1024);

      // The file header states the rule this threshold follows.
      expect(deltaMB).toBeLessThan(0.4);
    } finally {
      router.stop();
    }
  });
});
