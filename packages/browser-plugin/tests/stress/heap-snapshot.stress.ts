import {
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";

import {
  createStressRouter,
  expectedStressError,
  noop,
  waitForTransitions,
} from "./helpers";

/**
 * B7.3 — 40 000 navigation cycles + heap snapshot
 *
 * Guards what the plugin keeps per navigation — a listener registered on
 * each one, or each committed state held — which stays invisible until the
 * app runs for hours. This test compresses that timeline into one process:
 * it forces a GC, snapshots `process.memoryUsage().heapUsed`, runs 40 000
 * navigations, forces GC again, and re-snapshots.
 *
 * Navigations use `{ replace: true }` ON PURPOSE. With `pushState`, jsdom
 * retains every entry in its session history, so the healthy delta grows
 * O(N) and swamps a per-navigation router leak — no absolute threshold can
 * discriminate. `replace: true` keeps jsdom's history at one entry, so the
 * baseline goes FLAT in N and the only O(N) growth left is a genuine router
 * leak.
 *
 * Genuine-linear heap guard: the router stays live through the loop, so
 * what a leak keeps is reachable at the second snapshot. The threshold sits
 * between max(3× the healthy delta, 256 KB) and a third of the delta the
 * smaller of the two leaks above adds; the commit that set it records the
 * measured values.
 *
 * Requires `--expose-gc` (already enabled in `vitest.config.stress.mts`
 * via `execArgv`).
 */
describe("B7.3 — heap stability across 40 000 navigations", () => {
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

  it("heapUsed delta stays below what a per-navigation leak adds", async ({
    skip,
  }) => {
    // `globalThis.gc` is exposed by `--expose-gc` (see vitest.config.stress
    // execArgv). Outside the stress runner it is absent — `skip()` reports this
    // as skipped instead of a silent pass; the following `return` both stops
    // execution and narrows `globalThis.gc` to a function below.
    // eslint-disable-next-line vitest/no-conditional-in-test -- env-gated skip
    if (typeof globalThis.gc !== "function") {
      skip("requires --expose-gc (stress runner only)");

      return;
    }

    const { router } = createStressRouter();

    try {
      await router.start();

      const ITER = 40_000;
      const ROUTES = ["users.list", "home", "users.view"] as const;

      // Warm-up: 100 navigations + GC to stabilize the JIT and clear
      // initial allocations. `replace: true` to match the measured loop.
      for (let i = 0; i < 100; i++) {
        await router
          .navigate(ROUTES[i % ROUTES.length], { id: String(i) }, undefined, {
            replace: true,
          })
          .catch(expectedStressError);
      }

      await waitForTransitions(20);

      globalThis.gc();
      globalThis.gc();
      const heapBefore = process.memoryUsage().heapUsed;

      // `replace: true` — see file header: keeps jsdom session history flat so
      // the healthy baseline does not grow O(N) and mask a real router leak.
      for (let i = 0; i < ITER; i++) {
        await router
          .navigate(ROUTES[i % ROUTES.length], { id: String(i) }, undefined, {
            replace: true,
          })
          .catch(expectedStressError);
      }

      await waitForTransitions(20);
      globalThis.gc();
      globalThis.gc();
      const heapAfter = process.memoryUsage().heapUsed;

      const deltaMB = (heapAfter - heapBefore) / (1024 * 1024);

      // The file header states the rule this threshold follows.
      expect(deltaMB).toBeLessThan(2);
    } finally {
      router.stop();
    }
  });
});
