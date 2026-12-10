import { createRouter } from "@real-router/core";
import { describe, expect, it } from "vitest";

import { getStaticPaths } from "@real-router/ssr-utils";

import { measureTimeAsync } from "./helpers";

/**
 * Leaf-enumeration robustness + throughput for `getStaticPaths` (the SSG path
 * enumerator). It walks the route tree collecting leaf route names, then
 * `buildPath`s each — run at build time over a project's full route set.
 *
 * Accumulating a subtree's leaves with `push(...spread)` passes one argument
 * per leaf, and V8 caps spread/apply arguments: past the cap, `push(...big)`
 * throws `RangeError: Maximum call stack size exceeded` — a cryptic failure that
 * reads like infinite recursion, not "too many routes". A large content site
 * (many static leaf routes under one section) can cross that line, so
 * `getStaticPaths` accumulates into one shared array instead.
 *
 * Discrimination: a single intermediate node with more static leaf children
 * than the cap — a spread accumulation throws. Plus a no-drop count + order
 * check and a catastrophe-only timing ceiling, which an enumeration quadratic
 * in the leaf count crosses.
 */
describe("S28. getStaticPaths leaf enumeration at scale", () => {
  // Above the measured ~124,395 spread-argument limit, with margin, so the
  // spread path throws deterministically across engine-version drift.
  const LEAVES = 200_000;

  it(`enumerates ${LEAVES} static leaves under one parent without RangeError`, async () => {
    const children = Array.from({ length: LEAVES }, (_, i) => ({
      name: `p${i}`,
      path: `/p${i}`,
    }));
    const router = createRouter([{ name: "g", path: "/g", children }]);

    const { result: paths, durationMs } = await measureTimeAsync(() =>
      getStaticPaths(router),
    );

    // No drop: every leaf enumerated, in tree order.
    expect(paths).toHaveLength(LEAVES);
    expect(paths[0]).toBe("/g/p0");
    expect(paths.at(-1)).toBe(`/g/p${LEAVES - 1}`);

    // Catastrophe-only ceiling: at least 100× the healthy enumeration, and at
    // most a third of one quadratic in the leaf count.
    expect(
      durationMs,
      `enumerated ${paths.length} paths in ${durationMs.toFixed(0)}ms`,
    ).toBeLessThan(15_000);

    router.dispose();
  });
});
