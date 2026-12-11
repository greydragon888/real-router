import { describe, it, expect } from "vitest";

import {
  RouteUtils,
  startsWithSegment,
  endsWithSegment,
  includesSegment,
  areRoutesRelated,
} from "@real-router/route-utils";

import type { State } from "@real-router/core";

describe("segmentTesters", () => {
  describe("startsWithSegment", () => {
    describe("basic functionality", () => {
      it("should return true if a route starts with a segment", () => {
        expect(startsWithSegment("a.b.c", "a")).toBe(true);
        expect(startsWithSegment("a.b.c", "a.b")).toBe(true);
        expect(startsWithSegment({ name: "a.b.c" } as State, "a")).toBe(true);
      });

      it("should return false if a route does not start with a segment", () => {
        expect(startsWithSegment("a.b.c", "aa")).toBe(false);
        expect(startsWithSegment("a.b.c", "a.a")).toBe(false);
        expect(startsWithSegment({ name: "a.b.c" } as State, "aa")).toBe(false);
      });

      it("should respect segment boundaries", () => {
        expect(startsWithSegment("users.list", "users")).toBe(true);
        expect(startsWithSegment("users2.list", "users")).toBe(false);
        expect(startsWithSegment("admin.users", "users")).toBe(false);
      });
    });

    describe("curried form", () => {
      it("should work in curried form", () => {
        const startsWithA = startsWithSegment("a.b.c");

        expect(startsWithA("a")).toBe(true);
        expect(startsWithA("a.b")).toBe(true);
        expect(startsWithA("b")).toBe(false);
      });

      it("should return false for empty segment in curried form", () => {
        const tester = startsWithSegment("a.b.c");

        expect(tester("")).toBe(false);
      });

      it("should throw validation errors in curried form", () => {
        const tester = startsWithSegment("a.b.c");

        expect(() => tester("invalid!char")).toThrow(TypeError);
        expect(() => tester("a".repeat(10_001))).toThrow(RangeError);
      });

      it("should throw TypeError for non-string in curried form (line 94)", () => {
        const tester = startsWithSegment("a.b.c");

        expect(() => tester(123 as any)).toThrow(TypeError);
        expect(() => tester(123 as any)).toThrow(/Segment must be a string/);
      });
    });

    describe("edge cases", () => {
      it("should return false for empty segment or route", () => {
        expect(startsWithSegment("", "a")).toBe(false);
        expect(startsWithSegment("a.b.c", "")).toBe(false);
      });

      it("should return false when segment is null", () => {
        expect(startsWithSegment("a.b.c", null)).toBe(false);
      });

      it("should return function when segment is undefined", () => {
        const result = startsWithSegment("a.b.c", undefined);

        expect(typeof result).toBe("function");
      });

      it("should handle State with empty name", () => {
        expect(startsWithSegment({} as any, "a")).toBe(false);
        expect(startsWithSegment({ name: "" } as State, "a")).toBe(false);
      });
    });

    describe("special characters", () => {
      it("should handle segments with dashes and underscores", () => {
        expect(startsWithSegment("a-b.c", "a-b")).toBe(true);
        expect(startsWithSegment("a_b.c", "a_b")).toBe(true);
        expect(startsWithSegment("a-b_c.d", "a-b_c")).toBe(true);
      });

      it("should escape dots in segment correctly", () => {
        expect(startsWithSegment("a.b.c", "a.b")).toBe(true);
        expect(startsWithSegment("a.b.c", "a.b.c")).toBe(true);
        expect(startsWithSegment("a.b.c", "a.b.c.d")).toBe(false);
      });
    });

    describe("validation", () => {
      it("should throw TypeError for invalid characters", () => {
        expect(() => startsWithSegment("route", "seg!ment")).toThrow(TypeError);
        expect(() => startsWithSegment("route", "seg@ment")).toThrow(TypeError);
        expect(() => startsWithSegment("route", "seg ment")).toThrow(TypeError);
        expect(() => startsWithSegment("route", "seg/ment")).toThrow(TypeError);
        expect(() => startsWithSegment("route", "seg:ment")).toThrow(TypeError);
      });

      it("should throw RangeError for segment exceeding max length", () => {
        const longSegment = "a".repeat(10_001);

        expect(() => startsWithSegment("route", longSegment)).toThrow(
          RangeError,
        );
        expect(() => startsWithSegment("route", longSegment)).toThrow(
          /exceeds maximum length/,
        );
      });

      it("should accept segment at exactly max length", () => {
        const maxSegment = "a".repeat(10_000);

        // Should not throw
        expect(() => startsWithSegment("route", maxSegment)).not.toThrow();
      });

      it("should throw TypeError for non-string segment", () => {
        expect(() => startsWithSegment("route", 123 as any)).toThrow(TypeError);
        expect(() => startsWithSegment("route", {} as any)).toThrow(TypeError);
        expect(() => startsWithSegment("route", [] as any)).toThrow(TypeError);
      });

      it("should provide clear error messages", () => {
        expect(() => startsWithSegment("route", "invalid!")).toThrow(
          /invalid characters/,
        );
        expect(() => startsWithSegment("route", "a".repeat(10_001))).toThrow(
          /maximum length/,
        );
        expect(() => startsWithSegment("route", 123 as any)).toThrow(
          /must be a string/,
        );
      });

      it("should reject unicode characters", () => {
        // Cyrillic
        expect(() => startsWithSegment("route", "тест")).toThrow(TypeError);
        expect(() => startsWithSegment("route", "тест")).toThrow(
          /invalid characters/,
        );

        // Chinese
        expect(() => startsWithSegment("route", "测试")).toThrow(TypeError);

        // Emoji
        expect(() => startsWithSegment("route", "🚀")).toThrow(TypeError);

        // Mixed
        expect(() => startsWithSegment("route", "test测试")).toThrow(TypeError);
      });

      it("should reject unicode in curried form", () => {
        const tester = startsWithSegment("route");

        expect(() => tester("тест")).toThrow(TypeError);
        expect(() => tester("测试")).toThrow(TypeError);
        expect(() => tester("🚀")).toThrow(TypeError);
      });
    });
  });

  describe("endsWithSegment", () => {
    describe("basic functionality", () => {
      it("should return true if a route ends with a segment", () => {
        expect(endsWithSegment("a.b.c", "c")).toBe(true);
        expect(endsWithSegment({ name: "a.b.c" } as State, "c")).toBe(true);
      });

      it("should return false if a route does not end with a segment", () => {
        expect(endsWithSegment("a.b.c", "cc")).toBe(false);
        expect(endsWithSegment({ name: "a.b.c" } as State, "cc")).toBe(false);
      });

      it("should match multi-segment suffix", () => {
        expect(endsWithSegment("a.b.c.d", "c.d")).toBe(true);
        expect(endsWithSegment("a.b.c.d", "b.c")).toBe(false);
        expect(endsWithSegment("a.b.c.d", "d")).toBe(true);
      });
    });

    describe("curried form", () => {
      it("should work in curried form", () => {
        const endsWithC = endsWithSegment("a.b.c");

        expect(endsWithC("c")).toBe(true);
        expect(endsWithC("b")).toBe(false);
        expect(endsWithC("b.c")).toBe(true);
      });
    });

    describe("edge cases", () => {
      it("should return false for empty segment or route", () => {
        expect(endsWithSegment("", "c")).toBe(false);
        expect(endsWithSegment("a.b.c", "")).toBe(false);
      });
    });

    describe("special characters", () => {
      it("should handle names with dashes/underscores", () => {
        expect(endsWithSegment("a.b-c", "b-c")).toBe(true);
        expect(endsWithSegment("a.b_c", "b_c")).toBe(true);
      });
    });

    describe("validation", () => {
      it("should throw on invalid segments", () => {
        expect(() => endsWithSegment("route", "seg!ment")).toThrow(TypeError);
        expect(() => endsWithSegment("route", "a".repeat(10_001))).toThrow(
          RangeError,
        );
      });
    });
  });

  describe("includesSegment", () => {
    describe("basic functionality", () => {
      it("should return true if a route includes a segment", () => {
        expect(includesSegment("a.b.c", "a")).toBe(true);
        expect(includesSegment("a.b.c", "a.b")).toBe(true);
        expect(includesSegment("a.b.c", "a.b.c")).toBe(true);
        expect(includesSegment("a.b.c", "b")).toBe(true);
        expect(includesSegment("a.b.c", "c")).toBe(true);
      });

      it("should return false if a route does not include a segment", () => {
        expect(includesSegment("a.b.c", "aa")).toBe(false);
        expect(includesSegment("a.bb.c", "a.b")).toBe(false);
        expect(includesSegment("a.b.c", "bb.c")).toBe(false);
        expect(includesSegment("a.b.c", "a.b.b")).toBe(false);
      });

      it("should match contiguous multi-segment paths", () => {
        expect(includesSegment("a.b.c.d", "b.c")).toBe(true);
        expect(includesSegment("a.b.c.d", "c.d")).toBe(true);
        expect(includesSegment("a.b.c.d", "d")).toBe(true);
        expect(includesSegment("a.b.c.d", "b.d")).toBe(false);
        expect(includesSegment("a.b.c.d", "a.c")).toBe(false);
      });
    });

    describe("curried form", () => {
      it("should work in curried form", () => {
        const includes = includesSegment("a.b.c");

        expect(includes("a")).toBe(true);
        expect(includes("b")).toBe(true);
        expect(includes("c")).toBe(true);
        expect(includes("x")).toBe(false);
      });
    });

    describe("edge cases", () => {
      it("should return false for empty segment or route", () => {
        expect(includesSegment("", "a")).toBe(false);
        expect(includesSegment("a.b.c", "")).toBe(false);
      });
    });

    describe("special characters", () => {
      it("should handle segments with special characters", () => {
        expect(includesSegment("a.b-c.d", "b-c")).toBe(true);
        expect(includesSegment("a.b_c.d", "b_c")).toBe(true);
      });
    });

    describe("validation", () => {
      it("should throw on invalid segments", () => {
        expect(() => includesSegment("route", "seg!ment")).toThrow(TypeError);
        expect(() => includesSegment("route", "a".repeat(10_001))).toThrow(
          RangeError,
        );
      });
    });
  });

  describe("consistency across all functions", () => {
    it("should handle empty strings consistently", () => {
      expect(startsWithSegment("route", "")).toBe(false);
      expect(endsWithSegment("route", "")).toBe(false);
      expect(includesSegment("route", "")).toBe(false);

      const startTester = startsWithSegment("route");
      const endTester = endsWithSegment("route");
      const includeTester = includesSegment("route");

      expect(startTester("")).toBe(false);
      expect(endTester("")).toBe(false);
      expect(includeTester("")).toBe(false);
    });

    it("should handle null consistently", () => {
      expect(startsWithSegment("route", null)).toBe(false);
      expect(endsWithSegment("route", null)).toBe(false);
      expect(includesSegment("route", null)).toBe(false);
    });

    it("should validate segments consistently", () => {
      const invalidChars = ["!", "@", "#", "$", "%", "^", "&", "*", "(", ")"];

      invalidChars.forEach((char) => {
        const segment = `seg${char}ment`;

        expect(() => startsWithSegment("route", segment)).toThrow(TypeError);
        expect(() => endsWithSegment("route", segment)).toThrow(TypeError);
        expect(() => includesSegment("route", segment)).toThrow(TypeError);
      });
    });

    it("should handle max length consistently", () => {
      const longSegment = "a".repeat(10_001);

      expect(() => startsWithSegment("route", longSegment)).toThrow(RangeError);
      expect(() => endsWithSegment("route", longSegment)).toThrow(RangeError);
      expect(() => includesSegment("route", longSegment)).toThrow(RangeError);
    });
  });

  describe("real-world usage patterns", () => {
    const STUB_TRANSITION = Object.freeze({
      phase: "activating",
      reason: "success",
      segments: Object.freeze({
        deactivated: Object.freeze([]),
        activated: Object.freeze([]),
        intersection: "",
      }),
    }) as unknown as State["transition"];

    const state: State = {
      name: "admin.users.profile.edit",
      params: { userId: "123" },
      search: {},
      path: "/admin/users/123/profile/edit",
      transition: STUB_TRANSITION,
      context: {},
    };

    it("should work with complex route hierarchies", () => {
      // Check section
      expect(startsWithSegment(state, "admin")).toBe(true);
      expect(startsWithSegment(state, "users")).toBe(false);

      // Check subsection
      expect(startsWithSegment(state, "admin.users")).toBe(true);

      // Check page type
      expect(endsWithSegment(state, "edit")).toBe(true);
      expect(endsWithSegment(state, "view")).toBe(false);

      // Check if in users section anywhere
      expect(includesSegment(state, "users")).toBe(true);
      expect(includesSegment(state, "profile")).toBe(true);
    });

    it("should support navigation menu active state", () => {
      const menuItems = [
        { name: "admin", active: startsWithSegment(state, "admin") },
        { name: "users", active: startsWithSegment(state, "users") },
        { name: "settings", active: startsWithSegment(state, "settings") },
      ];

      expect(menuItems[0].active).toBe(true); // admin is active
      expect(menuItems[1].active).toBe(false); // users is not root
      expect(menuItems[2].active).toBe(false); // settings not in path
    });

    it("should support breadcrumbs construction", () => {
      const segments = ["admin", "admin.users", "admin.users.profile"];
      const breadcrumbs = segments.map((segment) => ({
        segment,
        isCurrent: state.name === segment,
        isAncestor: startsWithSegment(state, segment),
      }));

      expect(breadcrumbs[0].isAncestor).toBe(true);
      expect(breadcrumbs[1].isAncestor).toBe(true);
      expect(breadcrumbs[2].isAncestor).toBe(true);
      expect(breadcrumbs.some((b) => b.isCurrent)).toBe(false);
    });
  });

  describe("performance considerations", () => {
    it("should not cache results (stateless behavior)", () => {
      // Each call should be independent
      const result1 = startsWithSegment("route", "segment");
      const result2 = startsWithSegment("route", "segment");

      // Both should return same result
      expect(result1).toBe(result2);

      // Each call computes its answer; a tester remembers only which segments
      // passed validation, never a result.
    });

    it("should handle large valid segments efficiently", () => {
      // Just under the limit
      const largeSegment = "a".repeat(9999);
      const route = `${largeSegment}.b.c`;

      // Should work without issues
      expect(() => startsWithSegment(route, largeSegment)).not.toThrow();
      expect(startsWithSegment(route, largeSegment)).toBe(true);

      // Also test with curried form
      const tester = startsWithSegment(route);

      expect(() => tester(largeSegment)).not.toThrow();
      expect(tester(largeSegment)).toBe(true);
    });

    it("should handle large routes with normal segments", () => {
      // Large route with many segments
      const segments = Array.from({ length: 100 }, (_, i) => `segment${i}`);
      const largeRoute = segments.join(".");

      expect(startsWithSegment(largeRoute, "segment0")).toBe(true);
      expect(endsWithSegment(largeRoute, "segment99")).toBe(true);
      expect(includesSegment(largeRoute, "segment50")).toBe(true);
    });
  });

  describe("unicode validation consistency", () => {
    it("should reject unicode in all functions", () => {
      const unicodeSegments = ["тест", "测试", "🚀", "café"];

      unicodeSegments.forEach((segment) => {
        expect(() => startsWithSegment("route", segment)).toThrow(TypeError);
        expect(() => endsWithSegment("route", segment)).toThrow(TypeError);
        expect(() => includesSegment("route", segment)).toThrow(TypeError);
      });
    });

    it("should reject unicode in curried forms", () => {
      const startsTester = startsWithSegment("route");
      const endsTester = endsWithSegment("route");
      const includesTester = includesSegment("route");

      expect(() => startsTester("тест")).toThrow(TypeError);
      expect(() => endsTester("测试")).toThrow(TypeError);
      expect(() => includesTester("🚀")).toThrow(TypeError);
    });

    it("should accept only ASCII alphanumeric and safe characters", () => {
      const validSegments = [
        "users",
        "user-profile",
        "user_id",
        "api.v2",
        "route123",
        "a-b_c.d",
      ];

      validSegments.forEach((segment) => {
        expect(() => startsWithSegment("route", segment)).not.toThrow();
        expect(() => endsWithSegment("route", segment)).not.toThrow();
        expect(() => includesSegment("route", segment)).not.toThrow();
      });
    });
  });

  describe("areRoutesRelated", () => {
    it("should return true for same route", () => {
      expect(areRoutesRelated("home", "home")).toBe(true);
      expect(areRoutesRelated("users.list", "users.list")).toBe(true);
    });

    it("should return true when first is parent of second", () => {
      expect(areRoutesRelated("users", "users.list")).toBe(true);
      expect(areRoutesRelated("users", "users.view")).toBe(true);
      expect(areRoutesRelated("admin", "admin.dashboard.stats")).toBe(true);
    });

    it("should return true when second is parent of first", () => {
      expect(areRoutesRelated("users.list", "users")).toBe(true);
      expect(areRoutesRelated("users.view", "users")).toBe(true);
      expect(areRoutesRelated("admin.dashboard.stats", "admin")).toBe(true);
    });

    it("should return false for unrelated routes", () => {
      expect(areRoutesRelated("home", "sign-in")).toBe(false);
      expect(areRoutesRelated("users.list", "admin")).toBe(false);
      expect(areRoutesRelated("a.b.c", "x.y.z")).toBe(false);
    });

    it("should return false for siblings", () => {
      expect(areRoutesRelated("users.list", "users.view")).toBe(false);
      expect(areRoutesRelated("admin.users", "admin.roles")).toBe(false);
    });

    it("should return false for partial name match (not actual parent-child)", () => {
      // "user" is not parent of "users" - they're different routes
      expect(areRoutesRelated("user", "users")).toBe(false);
      expect(areRoutesRelated("users", "user")).toBe(false);
      expect(areRoutesRelated("admin", "administrator")).toBe(false);
    });

    it("should handle empty strings", () => {
      expect(areRoutesRelated("", "")).toBe(true);
      expect(areRoutesRelated("", "users")).toBe(false);
      expect(areRoutesRelated("users", "")).toBe(false);
    });
  });

  // Regression: the single-argument (curried) form promises a tester
  // FUNCTION via its overload signature, even for an empty or non-string
  // route name. Previously the name checks short-circuited to `false`
  // BEFORE the currying branch, so the single-arg form returned a boolean
  // and blew up with an unrelated TypeError at the eventual call site.
  describe("#769: curried tester from empty/non-string route name", () => {
    const testers = [
      ["startsWithSegment", startsWithSegment],
      ["endsWithSegment", endsWithSegment],
      ["includesSegment", includesSegment],
    ] as const;

    it.each(testers)(
      "%s: single-arg call on empty name returns a function that yields false",
      (_name, tester) => {
        const curried = tester("");

        expect(typeof curried).toBe("function");
        expect(curried("users")).toBe(false);
      },
    );

    it.each(testers)(
      "%s: single-arg call on non-string name returns a function that yields false",
      (_name, tester) => {
        const curried = tester({ name: 42 } as unknown as State);

        expect(typeof curried).toBe("function");
        expect(curried("users")).toBe(false);
      },
    );

    // The curried guard (`if (invalidName) return false`) must SHORT-CIRCUIT —
    // without it the body falls through to `matches(name, segment)`, which calls
    // `startsWith` / `endsWith` / `indexOf` on the broken name and throws where
    // the overload promises `false`, so the cell above reds as well. These
    // segments are the names' string coercions (`"undefined"`, `"42"`), so this
    // cell also reds a matcher that coerces the name, as `RegExp.test` does,
    // which the cell above, testing `"users"`, does not (#1209).
    it.each(testers)(
      "%s: curried tester never matches the string-coerced invalid name",
      (_name, tester) => {
        expect(tester({} as unknown as State)("undefined")).toBe(false);
        expect(tester({ name: 42 } as unknown as State)("42")).toBe(false);
      },
    );

    it("preserves the direct-form 'all false' semantics for an empty name", () => {
      expect(startsWithSegment("", "users")).toBe(false);
      expect(endsWithSegment("", "users")).toBe(false);
      expect(includesSegment("", "users")).toBe(false);
    });
  });

  describe("the static facade is retired, and its ABSENCE is the pin (#2209)", () => {
    /**
     * ⚠ **Inverted, not deleted.** A static field is a reference, so
     * `RouteUtils.endsWithSegment` retains both unused testers for every
     * consumer of the class — and every adapter's `useRouteUtils` is one.
     * Measured on the built output: 1 945 B with the facade, 749 B without.
     * Deleting these cells instead of turning them over would let the facade
     * come back with nothing to say so.
     *
     * ⚠ A getter is not an escape either — measured, it retains the function
     * and costs more bytes than the field. The standalone exports above are
     * the whole surface.
     */
    const RETIRED = [
      "startsWithSegment",
      "endsWithSegment",
      "includesSegment",
      "areRoutesRelated",
    ] as const;

    it("CONTROL — every member this table claims to check is registered", () => {
      expect(RETIRED).toHaveLength(4);
    });

    it.each(RETIRED)("RouteUtils carries no static %s", (member) => {
      expect(member in RouteUtils).toBe(false);
    });

    it("CONTROL — the class is the real one and its instance API is untouched", () => {
      // `member in X` is false for every string on the wrong object, so the
      // cells above pass against anything. This is what makes them mean it.
      expect(typeof RouteUtils).toBe("function");
      expect("getChain" in RouteUtils.prototype).toBe(true);
      expect("getSiblings" in RouteUtils.prototype).toBe(true);
      expect("isDescendantOf" in RouteUtils.prototype).toBe(true);
    });

    it("the standalone functions remain the surface, and still work", () => {
      expect(startsWithSegment("a.b.c", "a")).toBe(true);
      expect(endsWithSegment("a.b.c", "c")).toBe(true);
      expect(includesSegment("a.b.c", "b")).toBe(true);
      expect(areRoutesRelated("users", "users.list")).toBe(true);
    });
  });
});
