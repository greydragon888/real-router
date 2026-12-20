import { describe, expect, it } from "vitest";

import { createMatcher } from "../../helpers/buildTree";

/**
 * Scale guard for the post-query fragment strip (#842).
 *
 * `#preparePath` strips a fragment (`#…`) that follows a query string before the
 * query is parsed, so `?ref=v#frag` recovers `ref="v"` rather than `ref="v#frag"`.
 * This asserts what coverage cannot: across tens of thousands of distinct
 * `?query#fragment` URLs, the fragment never leaks into a captured param. The
 * discriminating signal is "did any of N inputs leak", which one example can't
 * establish; removing the `indexOf("#")` strip makes every one of them carry
 * `…#frag` (mutationally verified).
 */

describe("S1: fragment after a query never leaks into a param under a flood", () => {
  it("strips the fragment for 30,000 distinct ?query#fragment URLs", () => {
    const matcher = createMatcher([{ name: "users", path: "/users/:id?ref" }]);

    let leaked = 0;
    let mismatched = 0;

    for (let i = 0; i < 30_000; i++) {
      const ref = `v${i}`;
      const result = matcher.match(`/users/u${i}?ref=${ref}#frag${i}`);
      // Query values live in `MatchResult.search`, path params in `.params`
      // (RFC-4 M2 / #1548); `ref` is a declared query param.
      const got = result?.search.ref;

      if (got !== ref) {
        mismatched++;
      }

      if (typeof got === "string" && got.includes("#")) {
        leaked++;
      }
    }

    // No input may carry the fragment into the query value, and every one must
    // recover the exact declared value.
    expect(leaked).toBe(0);
    expect(mismatched).toBe(0);
  });
});
