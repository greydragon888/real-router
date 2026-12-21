import { describe, it, expect } from "vitest";

import { isState } from "@real-router/browser-plugin";

const noop = () => undefined;

/**
 * Coverage owner for the shared/browser-env `state-guard.ts` twin (M1 dissolution
 * of `type-guards`). Only `isState` is public here — its transitive closure
 * (`isRequiredFields`, `isRouteName`, `isParams` + serialization machinery) is
 * module-private, so every branch is exercised THROUGH `isState`. Its
 * code is a twin of validation-plugin's copy, which
 * `scripts/tests/twin-lockstep.test.mjs` holds identical; the same cases that
 * cover the guards directly there cover them via the state guard here.
 */

/**
 * Runs `fn` with Object.prototype polluted by a single enumerable probe key, then
 * removes it — the only way to make the fast-path `for...in` surface an inherited
 * enumerable key, exercising the own-key (`Object.hasOwn`) skip in `isParams`.
 */
function withProtoPollution(value: unknown, fn: () => void): void {
  Object.defineProperty(Object.prototype, "__rrPollutionProbe__", {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });

  try {
    fn();
  } finally {
    delete (Object.prototype as Record<string, unknown>).__rrPollutionProbe__;
  }
}

describe("isState (shared/browser-env twin)", () => {
  describe("basic structure", () => {
    it("validates valid state with type checking", () => {
      expect(isState({ name: "home", params: {}, path: "/home" })).toBe(true);
    });

    it("validates state with array params", () => {
      expect(
        isState({
          name: "search",
          params: { tags: ["js", "ts", "react"], ids: [1, 2, 3] },
          path: "/search",
        }),
      ).toBe(true);
    });

    it("rejects object with wrong name type", () => {
      expect(isState({ name: 123, params: {}, path: "/home" })).toBe(false);
    });

    it("rejects object with wrong path type", () => {
      expect(isState({ name: "home", params: {}, path: 123 })).toBe(false);
    });

    it("accepts object with valid params (nested objects)", () => {
      expect(
        isState({
          name: "home",
          params: { nested: { valid: true } },
          path: "/home",
        }),
      ).toBe(true);
    });

    it("rejects object with invalid params (function)", () => {
      expect(
        isState({ name: "home", params: { fn: noop }, path: "/home" }),
      ).toBe(false);
    });

    it("rejects null and undefined", () => {
      expect(isState(null)).toBe(false);
      expect(isState(undefined)).toBe(false);
    });

    it("rejects non-object values", () => {
      expect(isState("string")).toBe(false);
      expect(isState(123)).toBe(false);
      expect(isState(true)).toBe(false);
      expect(isState([])).toBe(false);
    });

    it("accepts state with arbitrary extra properties", () => {
      expect(
        isState({
          name: "home",
          params: {},
          path: "/",
          foo: "bar",
          baz: 42,
        }),
      ).toBe(true);
    });
  });

  describe("route-name validation (via isRequiredFields → isRouteName)", () => {
    it("accepts empty name (root node)", () => {
      expect(isState({ name: "", params: {}, path: "/" })).toBe(true);
    });

    it("accepts system routes (@@-prefixed)", () => {
      expect(isState({ name: "@@router/UNKNOWN", params: {}, path: "/" })).toBe(
        true,
      );
    });

    it("accepts hierarchical / hyphenated / underscored names", () => {
      expect(isState({ name: "admin.users.list", params: {}, path: "/" })).toBe(
        true,
      );
      expect(isState({ name: "api-v2", params: {}, path: "/" })).toBe(true);
      expect(isState({ name: "admin_panel", params: {}, path: "/" })).toBe(
        true,
      );
    });

    it("rejects invalid-pattern names", () => {
      expect(isState({ name: "users..profile", params: {}, path: "/" })).toBe(
        false,
      );
      expect(isState({ name: ".users", params: {}, path: "/" })).toBe(false);
      expect(isState({ name: "users.", params: {}, path: "/" })).toBe(false);
      expect(isState({ name: "users profile", params: {}, path: "/" })).toBe(
        false,
      );
      expect(isState({ name: " ".repeat(3), params: {}, path: "/" })).toBe(
        false,
      );
    });

    it("rejects a name exceeding MAX_ROUTE_NAME_LENGTH", () => {
      expect(isState({ name: "a".repeat(10_001), params: {}, path: "/" })).toBe(
        false,
      );
    });

    it("accepts a name exactly at MAX_ROUTE_NAME_LENGTH", () => {
      expect(isState({ name: "a".repeat(10_000), params: {}, path: "/" })).toBe(
        true,
      );
    });
  });

  describe("params structural validation (via isRequiredFields → isParams)", () => {
    const validState = (params: unknown) => ({
      name: "home",
      path: "/",
      params,
    });

    it("rejects primitive (non-object) params", () => {
      expect(isState(validState("nope"))).toBe(false);
      expect(isState(validState(123))).toBe(false);
      expect(isState(validState(null))).toBe(false);
    });

    it("rejects top-level array params", () => {
      expect(isState(validState([]))).toBe(false);
      expect(isState(validState([1, 2, 3]))).toBe(false);
    });

    it("rejects class-instance params (custom prototype) at top level", () => {
      expect(isState(validState(new Date()))).toBe(false);
      expect(isState(validState(new Map()))).toBe(false);
      expect(isState(validState(/re/))).toBe(false);
    });

    it("accepts null-prototype params object", () => {
      const p = Object.create(null) as Record<string, unknown>;

      p.id = "1";

      expect(isState(validState(p))).toBe(true);
    });

    it("accepts null / undefined param values", () => {
      expect(isState(validState({ a: null, b: undefined }))).toBe(true);
    });

    it("rejects nested class instances other than a Date (slow path, #2834)", () => {
      expect(isState(validState({ a: { b: new Map() } }))).toBe(false);
      expect(isState(validState({ items: [new Map()] }))).toBe(false);
      expect(isState(validState({ a: { b: new Date() } }))).toBe(true);
    });

    it("rejects params with NaN / Infinity (flat and nested)", () => {
      expect(isState(validState({ v: Number.NaN }))).toBe(false);
      expect(isState(validState({ v: Infinity }))).toBe(false);
      expect(isState(validState({ nums: [1, Number.NaN, 3] }))).toBe(false);
    });

    it("rejects params with symbol values (early fast-path reject)", () => {
      expect(isState(validState({ s: Symbol("x") }))).toBe(false);
    });

    it("accepts arrays of plain objects (slow path, done-set)", () => {
      expect(isState(validState({ items: [{ id: 1 }, { id: 2 }] }))).toBe(true);
    });

    it("accepts nested null / undefined leaves (slow path)", () => {
      expect(
        isState(
          validState({ scores: [100, null, 85], meta: { x: undefined } }),
        ),
      ).toBe(true);
    });

    it("rejects nested function / symbol leaves (slow path)", () => {
      expect(isState(validState({ callbacks: [noop] }))).toBe(false);
      expect(isState(validState({ data: { deep: noop } }))).toBe(false);
      expect(isState(validState({ items: [Symbol("x")] }))).toBe(false);
    });

    it("accepts a shared reference / diamond (not a cycle)", () => {
      const shared = { k: "v" };

      expect(isState(validState({ a: shared, b: shared }))).toBe(true);
    });

    it("rejects a circular reference", () => {
      const cyclic: Record<string, unknown> = { a: 1 };

      cyclic.self = cyclic;

      expect(isState(validState(cyclic))).toBe(false);
    });

    it("rejects params whose value getter throws (never-throw boundary)", () => {
      const throwing = Object.defineProperty({}, "x", {
        get() {
          throw new Error("boom");
        },
        enumerable: true,
        configurable: true,
      });

      expect(isState(validState(throwing))).toBe(false);
    });

    it("skips inherited enumerable keys via Object.hasOwn (proto pollution)", () => {
      withProtoPollution("polluted", () => {
        expect(isState(validState({ real: "value" }))).toBe(true);
      });
    });
  });
});
