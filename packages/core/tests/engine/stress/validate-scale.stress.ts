import { describe, expect, it } from "vitest";

import { validateRoute } from "../../../src/engine/validation/route-batch";

import type { RouteDefinition } from "../../../src/engine/types";

/**
 * Recursion guard for `validateRoute`, which `@real-router/validation-plugin`
 * runs over every route of an `addRoute` and a `replaceRoutes` batch.
 * `createRouteTree` itself does NOT validate (validation is opt-in), so this
 * recursion is not the build's: it is the gate's own, beside buildTree/createNode
 * and routeTreeToDefinitions/nodeToDefinition, which build-scale S2 and
 * roundtrip-scale S3b guard.
 *
 * No heap and no timing assertions: the gate keeps nothing and visits each node
 * once. The signal is the message of a refusal at the deepest level.
 */

// NEST_DEPTH matches build-scale S2 / roundtrip-scale S3b: deep enough to make
// the recursion meaningful (~50× any realistic route tree) yet comfortably below
// the env-sensitive forks-pool stack cliff (~2–4k — the cliff is NOT asserted; a
// crank to 12k overflows, confirming this sits under it). validateRoute is ~1
// frame/level; the helper builds the INPUT iteratively (leaf → root) so only
// validateRoute's own recursion is exercised.
const NEST_DEPTH = 1000;

function buildDeepNesting(deepest: RouteDefinition): RouteDefinition {
  let def = deepest;

  for (let i = NEST_DEPTH - 2; i >= 0; i--) {
    def = { name: `n${i}`, path: `/s${i}`, children: [def] };
  }

  return def;
}

describe("S5: deep validation — validateRoute recurses the full nesting depth", () => {
  it(`refuses a route ${NEST_DEPTH} levels deep, naming every level above it`, () => {
    // Discriminates two ways: a recursion that truncates never reaches the
    // broken codec → no throw; a refactor adding stack frames per level
    // overflows first → a RangeError of other words. The full name is the
    // traversal's own record: a level it skipped is missing from it.
    const fullName = [
      ...Array.from({ length: NEST_DEPTH - 1 }, (_, i) => `n${i}`),
      "leaf",
    ].join(".");

    expect(() => {
      validateRoute(
        buildDeepNesting({ name: "leaf", path: "/leaf", decodeParams: 5 }),
        "addRoute",
      );
    }).toThrow(
      `[router.addRoute] Route "${fullName}" decodeParams must be a function`,
    );
  });

  it(`CONTROL — a ${NEST_DEPTH}-deep nesting with no defect passes`, () => {
    expect(() => {
      validateRoute(
        buildDeepNesting({ name: "leaf", path: "/leaf" }),
        "addRoute",
      );
    }).not.toThrow();
  });
});
