import { describe, expect, it } from "vitest";

import { validateRouteName } from "../../src/type-guards";
import { isRouteName } from "../../src/type-guards/guards/routes";
import { withinDeadline } from "./deadline";

/**
 * ReDoS-resistance sentinel for the route-name grammar `FULL_ROUTE_PATTERN`
 * (shared by `isRouteName` and `validateRouteName`), which run on untrusted route
 * names.
 *
 * The pattern is safe by construction — each `(?:\.…)*` repetition is anchored by
 * a literal `.` that the inner `[\w-]*` cannot match, so the inner and outer
 * quantifiers consume disjoint character classes and cannot backtrack
 * catastrophically. **But `security/detect-unsafe-regex` is disabled on that line**
 * (the rule over-flags the nested `*`), so lint will NOT catch an edit that makes
 * them overlap — `.` added to the inner class (`[\w.-]`), or the separator made
 * optional (`\.?`). The second keeps every verdict, so no functional test sees it.
 *
 * Each call runs under `withinDeadline`: a catastrophic variant does not return on
 * these inputs, and the watchdog turns that into a failure instead of a hung
 * worker. The deadline keeps the margin over the healthy call that the root
 * `CLAUDE.md` asks of a timing assertion.
 *
 * Inputs stay within `MAX_ROUTE_NAME_LENGTH` (10k) so the regex actually runs —
 * longer names are length-rejected before the pattern test, which would mask a
 * vulnerable pattern.
 */

// Adversarial near-limit names that FAIL (so the matcher must explore the whole
// input — the worst case for a backtracking variant) and stay <= 10k chars.
const ADVERSARIAL: readonly { name: string; input: string }[] = [
  {
    name: "long single-segment run + trailing dot",
    input: `${"a".repeat(9998)}.`,
  },
  { name: "many dot-segments + trailing dot", input: `a${".a".repeat(4999)}.` },
  { name: "long hyphen run + trailing dot", input: `a${"-".repeat(9997)}.` },
  {
    name: "alternating dot-segments + invalid tail",
    input: `${"a.".repeat(4999)}!`,
  },
];

const DEADLINE_MS = 100;

describe("S3: route-name validation stays linear on adversarial input (ReDoS sentinel)", () => {
  it.each(ADVERSARIAL)(
    'isRouteName rejects "$name" without catastrophic backtracking',
    ({ input }) => {
      expect(withinDeadline(() => isRouteName(input), DEADLINE_MS)).toBe(false);
    },
  );

  it("validateRouteName rejects adversarial input without hanging", () => {
    const input = `a${".a".repeat(4999)}.`;

    expect(() => {
      withinDeadline(() => {
        validateRouteName(input, "navigate");
      }, DEADLINE_MS);
    }).toThrow(TypeError);
  });
});
