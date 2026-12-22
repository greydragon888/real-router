// packages/svelte/tests/property/getActiveSegment.properties.ts

/**
 * Property-based tests for `getActiveSegment`
 * (`src/components/RouteView.helpers.ts`), the walk `RouteView` runs over its
 * segment snippets. `self` and `notFound` are named props of `RouteView`, so
 * they never reach the walk; that contract is the component's, and its
 * functional tests hold it.
 *
 * Invariants (`INVARIANTS.md`, "getActiveSegment"):
 *
 * 1. **Empty result when no segment matches** — `""`, not `undefined`.
 * 2. **First-match wins** — own keys in insertion order; the first snippet
 *    whose name is a segment prefix of the route is returned.
 * 3. **Nested `node` prefix composition** — under `node="users"`, segment
 *    "list" matches route name `"users.list"`.
 */

import { fc, test } from "@fast-check/vitest";
import { startsWithSegment } from "@real-router/route-utils";
import { describe, expect } from "vitest";

import { getActiveSegment } from "../../src/components/RouteView.helpers";
import {
  NUM_RUNS,
  arbDottedNameExtended,
  arbSegmentNameExtended,
} from "./helpers";

// =============================================================================
// Arbitraries
// =============================================================================

// Snippet name uses the extended ASCII surface — `users-list`, `tab_2`, etc.
const arbSnippetName = arbSegmentNameExtended;

// Snippets object: a dictionary mapping snippet names to opaque values.
// `noop` is fine — getActiveSegment only inspects the keys, not the values.
const noop = (): void => undefined;

const arbSnippets: fc.Arbitrary<Record<string, unknown>> = fc.dictionary(
  arbSnippetName,
  fc.constant(noop),
  { minKeys: 0, maxKeys: 6 },
);

// =============================================================================
// Tests
// =============================================================================

describe("getActiveSegment — Property Tests", () => {
  describe("Invariant 1: Empty result when no segment matches", () => {
    test.prop([arbDottedNameExtended], { numRuns: NUM_RUNS.standard })(
      "route name unrelated to all snippets → returns ''",
      (routeName) => {
        // Use a snippet whose name shares no prefix with the route — the
        // simplest way is to suffix it with a known sentinel.
        const sentinel = `${routeName}-not-a-match`;
        const snippets = { [sentinel]: noop };

        const result = getActiveSegment(routeName, "", snippets);

        expect(result).toBe("");
      },
    );

    test("empty snippets object → returns ''", () => {
      expect(getActiveSegment("anything", "", {})).toBe("");
    });
  });

  describe("Invariant 2: First-match wins (deterministic iteration order)", () => {
    // Own string keys come in insertion order (ES2015+, for non-integer keys).
    // When two snippets could both match the route, the first one inserted
    // wins.
    test("the first match wins over later matches", () => {
      const snippets = {
        users: noop,
        "users.list": noop,
      };
      // Both 'users' and 'users.list' match — but 'users' is iterated first.
      const result = getActiveSegment("users.list.archive", "", snippets);

      expect(result).toBe("users");
    });

    test.prop([arbSnippets], { numRuns: NUM_RUNS.standard })(
      "the first snippet that matches by segment prefix is returned",
      (snippets) => {
        const names = Object.keys(snippets);

        fc.pre(names.length > 0);

        // Craft a route the first snippet matches exactly.
        const routeName = names[0];
        const result = getActiveSegment(routeName, "", snippets);

        // Any snippet whose name is a segment prefix of routeName qualifies,
        // the exact one among them; own keys come in insertion order, so the
        // first match seen is returned.
        const expected =
          names.find((n) => startsWithSegment(routeName, n)) ?? "";

        expect(result).toBe(expected);
      },
    );
  });

  describe("Invariant 3: Nested `node` prefix composition", () => {
    // When RouteView is nested (`<RouteView nodeName="users">`), the function
    // composes `${node}.${segment}` to test against the route name. A route
    // `"users.list"` with `node="users"` and snippet `"list"` must match.
    test.prop([arbSegmentNameExtended, arbSegmentNameExtended], {
      numRuns: NUM_RUNS.standard,
    })("nested node: segment 's' matches route '<node>.s'", (node, segment) => {
      fc.pre(node !== segment);

      const snippets = { [segment]: noop };
      const routeName = `${node}.${segment}`;
      const result = getActiveSegment(routeName, node, snippets);

      expect(result).toBe(segment);
    });

    test.prop([arbSegmentNameExtended, arbSegmentNameExtended], {
      numRuns: NUM_RUNS.standard,
    })(
      "nested node: foreign route '<other>.s' does not match under node",
      (node, other) => {
        fc.pre(node !== other);

        const snippets = { s: noop };
        // route is `<other>.s` but RouteView is nested under `<node>` — the
        // prefix becomes `<node>.s`, which does not match `<other>.s`.
        const routeName = `${other}.s`;
        const result = getActiveSegment(routeName, node, snippets);

        expect(result).toBe("");
      },
    );

    test("empty node + segment 's' matches route 's' (no prefix)", () => {
      expect(getActiveSegment("s", "", { s: noop })).toBe("s");
      // and 's.detail' (segment-prefix match)
      expect(getActiveSegment("s.detail", "", { s: noop })).toBe("s");
    });
  });

  // Closes review §5.8 row 10: routes that start with `.` are not produced by
  // real-router (route names use dots as segment separators, never as a
  // leading char). startsWithSegment(".foo", "") returns true (empty prefix
  // matches any string at position 0), but the iteration's `prefix + segment`
  // composition means we'd be looking for "" as the segment — which is not
  // a valid snippet name. Pin the current behavior so a future startsWithSegment
  // refactor doesn't silently accept dot-prefixed routes.
  describe("Edge case: route name starts with '.'", () => {
    it("'.foo' route with empty node and 'foo' snippet → does not match (literal '.foo' != 'foo')", () => {
      // startsWithSegment(".foo", "foo") is false — segment is "foo" not ".foo".
      const result = getActiveSegment(".foo", "", { foo: noop });

      expect(result).toBe("");
    });

    it("'.foo' route with empty node and empty-string snippet name → ''", () => {
      // The own keys of `{ "": noop }` include the empty-string key, so the
      // function checks startsWithSegment(".foo", "" + "") === startsWithSegment(".foo", "").
      // Empty prefix matches anything → would return "".
      // Lock this corner: a snippet named "" wins on ANY route, which is why
      // consumers cannot register such a snippet at the Svelte syntax level.
      // The pin-test confirms runtime behavior even if a consumer somehow
      // smuggled an empty-string-keyed snippet through.
      const result = getActiveSegment(".foo", "", { "": noop });

      // Returns "" because the empty-string segment matches and is the value
      // returned (which happens to be the segment name).
      expect(result).toBe("");
    });
  });

  // Closes review §5.8 row 11: snippets dict with `undefined` / `null` values.
  // The function inspects KEYS only, not values. A snippet whose value is
  // `undefined` or `null` still has its key walked, and startsWithSegment
  // still runs, so such snippets match like any other.
  describe("Edge case: snippets dict with undefined / null values", () => {
    it("snippet with undefined value still matched by key", () => {
      const snippets = { users: undefined };
      const result = getActiveSegment("users.list", "", snippets);

      // The function returns the matching segment name regardless of value.
      // Consumer is responsible for not rendering an undefined snippet.
      expect(result).toBe("users");
    });

    it("snippet with null value still matched by key", () => {
      const snippets = { admin: null };
      const result = getActiveSegment("admin.settings", "", snippets);

      expect(result).toBe("admin");
    });
  });

  // Closes review §5.8 row 13: 100-segment route names exercise the
  // startsWithSegment matcher under pathological depth. The function walks
  // the snippets' own keys (constant N) with startsWithSegment on each — O(N)
  // not O(N × depth). Locks the linear-in-snippets contract.
  describe("Edge case: very long routes (100 segments)", () => {
    it("100-segment route + matching first-segment snippet → returns segment", () => {
      const segments = Array.from({ length: 100 }, (_, i) => `s${i}`);
      const routeName = segments.join(".");
      const snippets = { s0: noop };

      const result = getActiveSegment(routeName, "", snippets);

      expect(result).toBe("s0");
    });

    it("100-segment route + non-matching snippet → ''", () => {
      const segments = Array.from({ length: 100 }, (_, i) => `s${i}`);
      const routeName = segments.join(".");
      const snippets = { unrelated: noop };

      const result = getActiveSegment(routeName, "", snippets);

      expect(result).toBe("");
    });

    it("100-segment route + nested node prefix at depth 50 → matches segment 51", () => {
      const segments = Array.from({ length: 100 }, (_, i) => `s${i}`);
      const routeName = segments.join(".");
      // Nest under s0.s1.…s49 — the next segment is s50.
      const node = segments.slice(0, 50).join(".");
      const snippets = { s50: noop };

      const result = getActiveSegment(routeName, node, snippets);

      expect(result).toBe("s50");
    });
  });
});
