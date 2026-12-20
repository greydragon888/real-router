import { describe, expect, it } from "vitest";

import { buildParamMeta } from "../../../../src/engine/path-matcher/buildParamMeta";
import { createTestMatcher } from "../../helpers/createTestMatcher";

import type { MatcherInputNode } from "../../../../src/engine/path-matcher/types";

/**
 * Scale guard for the unified param grammar (#738).
 *
 * The fix derives the build-path name class from the same source as the
 * match-path class and builds `compileBuildParts`'s `paramRgx` via `new RegExp`
 * per registration. This asserts what coverage cannot: across thousands of
 * routes with diverse non-`\w` param names, every `match → buildPath`
 * round-trip is stable; the discriminating signal is "did any name in the
 * population fall out of grammar sync", which one example can't establish.
 * Registration time is not asserted: no regression it names separates from the
 * healthy time by a margin a ceiling could hold without flaking.
 */

function createInputNode(
  overrides: Partial<MatcherInputNode> & { name: string; path: string },
): MatcherInputNode {
  const paramMeta = buildParamMeta(overrides.path);

  return {
    fullName: overrides.name,
    absolute: false,
    children: new Map<string, MatcherInputNode>(),
    paramMeta,
    paramTypeMap: paramMeta.paramTypeMap,
    ...overrides,
  };
}

function createRoot(children: MatcherInputNode[]): MatcherInputNode {
  return createInputNode({
    name: "",
    path: "",
    fullName: "",
    children: new Map(children.map((c) => [c.fullName, c])),
  });
}

describe("S1: build/match round-trip holds across thousands of non-word names", () => {
  const WIDTH = 5000;
  // Rotating suffixes exercise the chars the old [\w]+ build grammar dropped.
  const SHAPES = ["plain", "with-hyphen", "with.dot", "with~tilde"];

  it(`registers ${WIDTH} hyphen/dot/tilde param routes and round-trips each`, () => {
    const matcher = createTestMatcher();

    const routes: MatcherInputNode[] = [];

    for (let i = 0; i < WIDTH; i++) {
      const paramName = `${SHAPES[i % SHAPES.length]}${i}`;

      routes.push(
        createInputNode({
          name: `r${i}`,
          path: `/seg${i}/:${paramName}`,
          fullName: `r${i}`,
        }),
      );
    }

    matcher.registerTree(createRoot(routes));

    // Sample across the whole population: match key must equal build key.
    for (let i = 0; i < WIDTH; i += 131) {
      const paramName = `${SHAPES[i % SHAPES.length]}${i}`;
      const value = `v${i}`;

      expect(matcher.match(`/seg${i}/${value}`)?.params).toStrictEqual({
        [paramName]: value,
      });
      expect(matcher.buildPath(`r${i}`, { [paramName]: value })).toBe(
        `/seg${i}/${value}`,
      );
    }
  });
});
