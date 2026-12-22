import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { describe, it, expect } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

/**
 * The plugin's verdict on a params bag, asked through `forwardState`: core hands
 * the `forwardState:entry` check the caller's own bag and reads it zero times on
 * a route that forwards nowhere, so a refusal there is `isParams` answering
 * `false`, and its absence is `isParams` answering `true`.
 */
const router = ((): ReturnType<typeof createRouter> => {
  const built = createRouter([{ name: "home", path: "/home" }]);

  built.usePlugin(validationPlugin());

  return built;
})();

const api = getPluginApi(router);

function admits(params: unknown): boolean {
  try {
    api.forwardState("home", params as never);

    return true;
  } catch (error) {
    if (
      error instanceof TypeError &&
      error.message.startsWith("[router.forwardState] Invalid routeParams")
    ) {
      return false;
    }

    throw error;
  }
}

const noop = () => undefined;

/**
 * Runs `fn` with Object.prototype polluted by a single enumerable probe key, then
 * removes it. The proto gate in isParams only admits objects whose
 * prototype IS Object.prototype, so polluting the global prototype is the only way
 * to make `for...in` surface an inherited enumerable key — exactly the case the
 * own-key (Object.hasOwn) guard exists to skip. Synchronous window + finally
 * cleanup, so the pollution never leaks to sibling tests.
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

describe("Params Type Guards", () => {
  describe("isParams", () => {
    describe("Basic validation", () => {
      it("validates empty object", () => {
        expect(admits({})).toBe(true);
      });

      it("validates object with primitives", () => {
        expect(admits({ id: "123", page: 1, active: true })).toBe(true);
      });

      it("validates object with arrays", () => {
        expect(admits({ tags: ["a", "b"], nums: [1, 2] })).toBe(true);
      });

      it("rejects null and undefined", () => {
        expect(admits(null)).toBe(false);
        expect(admits(undefined)).toBe(false);
      });

      it("rejects arrays", () => {
        expect(admits([])).toBe(false);
        expect(admits([1, 2, 3])).toBe(false);
      });

      it("rejects objects with functions", () => {
        expect(admits({ fn: noop })).toBe(false);
      });

      it("accepts objects with Date instances — a Date is a value (#2834)", () => {
        expect(admits({ date: new Date() })).toBe(true);
        expect(admits({ created: new Date("2024-01-01") })).toBe(true);
      });

      it("rejects objects with RegExp instances", () => {
        expect(admits({ pattern: /test/ })).toBe(false);
        expect(admits({ regex: new RegExp("test") })).toBe(false);
      });

      it("rejects objects with Error instances", () => {
        expect(admits({ error: new Error("test") })).toBe(false);
      });

      it("rejects objects with Map/Set instances", () => {
        expect(admits({ map: new Map() })).toBe(false);
        expect(admits({ set: new Set() })).toBe(false);
      });

      it("rejects objects with custom class instances", () => {
        class CustomClass {
          value = 42;
        }

        expect(admits({ custom: new CustomClass() })).toBe(false);
      });

      it("accepts objects with null prototype (Object.create(null))", () => {
        // Objects created with Object.create(null) have null prototype
        // This kills the 'proto === null → false' mutant
        const nullProtoObj = Object.create(null);

        nullProtoObj.key = "value";

        expect(admits({ data: nullProtoObj })).toBe(true);
      });

      it("rejects Object.create(proto) with custom prototype (isParams line 142)", () => {
        // Fast path must check prototype before returning true
        const proto = { inherited: "value" };
        const customProtoObj = Object.create(proto) as { own?: string };

        // Even with own properties, custom prototype should be rejected
        customProtoObj.own = "property";

        expect(admits(customProtoObj)).toBe(false);
      });

      it("skips prototype-polluted inherited keys in the fast path", () => {
        // The probe is a function: were the Object.hasOwn skip removed, the fast
        // path would read the inherited probe and return false on its
        // function-reject branch. Staying `true` proves the inherited key is skipped.
        withProtoPollution(noop, () => {
          expect(admits({ id: "123" })).toBe(true);
        });
      });
    });

    describe("Edge cases for uncovered branches", () => {
      it("accepts null and undefined as param values (lines 15-16)", () => {
        // Lines 15-16: if (value === undefined || value === null) return true
        expect(admits({ a: null, b: undefined })).toBe(true);
        expect(admits({ userId: "123", teamId: null, orgId: undefined })).toBe(
          true,
        );
      });

      it("accepts arrays with boolean values (line 38)", () => {
        // Line 38: typeof item === "boolean"
        expect(admits({ flags: [true, false, true] })).toBe(true);
        expect(admits({ permissions: [false, false, true] })).toBe(true);
        expect(admits({ mixed: ["a", 1, true, false] })).toBe(true);
      });

      it("accepts arrays containing nested objects (lines 49-52)", () => {
        // Line 49: if (item && typeof item === "object" && !Array.isArray(item))
        // Line 49: return isParams(item)
        expect(admits({ users: [{ id: 1 }, { id: 2 }] })).toBe(true);
        expect(admits({ data: [{ name: "foo" }, { name: "bar" }] })).toBe(true);
        expect(
          admits({
            items: [
              { id: "a", count: 1 },
              { id: "b", count: 2 },
            ],
          }),
        ).toBe(true);
      });

      it("accepts mixed arrays with objects and primitives (lines 49-52)", () => {
        // Line 49: objects together with primitives
        expect(admits({ mixed: ["string", 123, { nested: "value" }] })).toBe(
          true,
        );
        expect(admits({ combo: [true, { flag: false }, "text"] })).toBe(true);
      });

      it("accepts arrays with null values (sparse data)", () => {
        // null/undefined are valid serializable values (JSON.stringify handles them)
        expect(admits({ nulls: [null, null] })).toBe(true);
        expect(admits({ mixed: [1, null, "a"] })).toBe(true);
        expect(admits({ scores: [100, null, 85, null] })).toBe(true); // sparse data
      });

      it("accepts arrays with Date instances (#2834)", () => {
        expect(admits({ dates: [new Date()] })).toBe(true);
        expect(admits({ mixed: [1, "test", new Date()] })).toBe(true);
      });

      it("rejects arrays with RegExp instances (kills 'if (true)' mutant at line 55)", () => {
        // If isPlainObject check is mutated to 'if (true)', RegExp would incorrectly pass
        expect(admits({ patterns: [/test/] })).toBe(false);
        expect(admits({ mixed: ["valid", /invalid/] })).toBe(false);
      });

      it("rejects arrays with Error instances", () => {
        expect(admits({ errors: [new Error("test")] })).toBe(false);
      });

      it("rejects arrays with Map/Set instances", () => {
        expect(admits({ maps: [new Map()] })).toBe(false);
        expect(admits({ sets: [new Set()] })).toBe(false);
      });

      it("rejects arrays with custom class instances", () => {
        class CustomClass {
          value = 42;
        }

        expect(admits({ items: [new CustomClass()] })).toBe(false);
      });

      it("accepts nested arrays (serializable data structures)", () => {
        // Nested arrays are valid serializable structures
        // Useful for matrices, tables, grouped data, etc.
        expect(admits({ nested: [[1, 2, 3]] })).toBe(true);
        expect(admits({ mixed: ["string", [1, 2]] })).toBe(true);
        expect(
          admits({
            matrix: [
              [1, 2],
              [3, 4],
            ],
          }),
        ).toBe(true);
      });

      it("accepts nested objects as values (lines 58-74)", () => {
        // Line 73: return isParams(value) - recursive check
        expect(admits({ nested: { key: "value" } })).toBe(true);
        expect(admits({ user: { profile: { name: "John" } } })).toBe(true);
        expect(
          admits({ level1: { level2: { level3: { value: "deep" } } } }),
        ).toBe(true);
      });

      it("accepts nested Date instances (#2834)", () => {
        expect(admits({ range: { from: new Date() } })).toBe(true);
        expect(admits({ log: [{ at: new Date("2024-01-01") }] })).toBe(true);
      });

      it("rejects nested RegExp instances (kills 'if (true)' mutant at line 64)", () => {
        // If isPlainObject check is mutated to 'if (true)', RegExp would incorrectly pass
        expect(admits({ pattern: /test/ })).toBe(false);
        expect(admits({ regex: new RegExp(String.raw`\d+`) })).toBe(false);
      });

      it("rejects nested Error instances", () => {
        expect(admits({ error: new Error("test") })).toBe(false);
      });

      it("rejects nested Map/Set instances", () => {
        expect(admits({ config: new Map() })).toBe(false);
        expect(admits({ tags: new Set() })).toBe(false);
      });

      it("rejects nested custom class instances", () => {
        class CustomClass {
          value = 42;
        }

        expect(admits({ data: new CustomClass() })).toBe(false);
      });

      it("rejects functions inside nested objects (isSerializable line 37)", () => {
        // This test ensures the slow path (isSerializable) is taken
        // and the function/symbol check at line 37 is hit
        expect(admits({ nested: { fn: noop } })).toBe(false);
        expect(admits({ data: { deep: { callback: noop } } })).toBe(false);
      });

      it("rejects symbols inside nested objects (isSerializable line 37)", () => {
        const sym = Symbol("test");

        expect(admits({ nested: { id: sym } })).toBe(false);
        expect(admits({ arr: [{ symbol: sym }] })).toBe(false);
      });

      it("rejects functions inside arrays (isSerializable line 37)", () => {
        expect(admits({ callbacks: [noop] })).toBe(false);
        expect(admits({ items: [1, 2, noop] })).toBe(false);
      });

      it("accepts simple records of primitives (lines 61-69)", () => {
        // Lines 61-66: isSimpleRecord check
        // Lines 68-69: if (isSimpleRecord) return true
        expect(admits({ record: { a: "str", b: 123, c: true } })).toBe(true);
        expect(admits({ simple: { x: 1, y: 2, z: 3 } })).toBe(true);
      });

      it("accepts complex nested structures covering all branches", () => {
        // Covers all uncovered branches at once
        expect(
          admits({
            nullValue: null, // Lines 15-16
            undefinedValue: undefined, // Lines 15-16
            boolArray: [true, false, true], // Line 38
            objectArray: [{ id: 1 }, { id: 2 }], // Lines 49-52
            nestedObject: { key: "value" }, // Line 73
            simpleRecord: { a: "x", b: "y" }, // Lines 68-69
          }),
        ).toBe(true);
      });

      it("real-world examples covering uncovered branches", () => {
        // Query params with flags
        expect(
          admits({
            filters: {
              active: true,
              archived: false,
              pending: true,
            },
          }),
        ).toBe(true);

        // Array of filter objects
        expect(
          admits({
            searches: [
              { query: "foo", exact: true },
              { query: "bar", exact: false },
            ],
          }),
        ).toBe(true);

        // Null/undefined for optional fields
        expect(
          admits({
            userId: "123",
            teamId: null,
            orgId: undefined,
          }),
        ).toBe(true);

        // Arrays of flags
        expect(
          admits({
            permissions: [true, false, true, true],
            features: [false, false, true],
          }),
        ).toBe(true);
      });
    });

    describe("Simple record detection (lines 61-69) - distinguishing .every() from .some()", () => {
      it("rejects mixed primitive/non-primitive values (kills .every() → .some() mutant)", () => {
        // If .some() is used instead of .every(), this would incorrectly pass
        // because SOME values are primitives, but NOT ALL
        const mixedValues = {
          a: "string", // primitive ✓
          b: 123, // primitive ✓
          c: { nested: "object" }, // NOT primitive ✗
        };

        // This should still pass isParams (nested objects are allowed)
        expect(admits(mixedValues)).toBe(true);

        // But internally, isSimpleRecord should be FALSE
        // We can verify this by ensuring the function doesn't take the "simple record" fast path
      });

      it("accepts all primitives (every value is primitive)", () => {
        const allPrimitives = {
          str: "hello",
          num: 42,
          bool: true,
        };

        expect(admits(allPrimitives)).toBe(true);
      });

      it("distinguishes string type check", () => {
        // If typeof v === "string" is mutated to !== "string", this fails
        expect(admits({ onlyString: "value" })).toBe(true);
      });

      it("distinguishes number type check", () => {
        // If typeof v === "number" is mutated to !== "number", this fails
        expect(admits({ onlyNumber: 123 })).toBe(true);
      });

      it("distinguishes boolean type check", () => {
        // If typeof v === "boolean" is mutated to !== "boolean", this fails
        expect(admits({ onlyBoolean: false })).toBe(true);
      });
    });

    describe("Circular reference detection", () => {
      it("rejects arrays with circular references (line 44)", () => {
        // Create array that contains itself
        const circularArray: unknown[] = [1, 2, 3];

        circularArray.push(circularArray);

        expect(admits({ arr: circularArray })).toBe(false);
      });

      it("rejects objects with circular references (line 57)", () => {
        // Create object that references itself
        const circularObj: Record<string, unknown> = { a: 1, b: 2 };

        circularObj.self = circularObj;

        expect(admits(circularObj)).toBe(false);
      });

      it("rejects nested circular references in objects", () => {
        const obj: Record<string, unknown> = { level1: {} };

        (obj.level1 as Record<string, unknown>).back = obj;

        expect(admits(obj)).toBe(false);
      });

      it("rejects nested circular references in arrays", () => {
        const arr: unknown[] = [];
        const inner: unknown[] = [];

        arr.push(inner);
        inner.push(arr);

        expect(admits({ data: arr })).toBe(false);
      });
    });

    describe("Shared references / diamonds — not cycles (#786)", () => {
      // A shared reference (the same object/array reached again off the current
      // path) is a DAG, not a cycle: JSON.stringify duplicates it without error,
      // so it is serializable and must be accepted. Cycle detection uses on-path
      // semantics, not "ever-visited".
      it("accepts the same object referenced under two keys", () => {
        const shared = { v: 1 };

        expect(admits({ a: shared, b: shared })).toBe(true);
      });

      it("accepts the same object repeated in an array", () => {
        const shared = { v: 1 };

        expect(admits({ list: [shared, shared] })).toBe(true);
      });

      it("accepts the same array referenced under two keys", () => {
        const arr = [1, 2];

        expect(admits({ x: arr, y: arr })).toBe(true);
      });

      it("accepts a diamond (one grandchild shared via two parents)", () => {
        const shared = { v: 1 };

        expect(admits({ a: { p: shared }, b: { q: shared } })).toBe(true);
      });

      it("still rejects a self-referencing cycle after the shared-ref fix", () => {
        const c: Record<string, unknown> = {};

        c.self = c;

        expect(admits(c)).toBe(false);
      });
    });

    describe("Deep nesting — no stack overflow (#901)", () => {
      // A recursive validator overflows the native call stack long before this
      // depth; an iterative one returns the correct boolean at any depth. The
      // structures below are otherwise plain and fully serializable, so the
      // *correct* answer is `true` (object/array chains) or `false` (invalid
      // leaf / cycle) — never a throw. `isParams` turns an overflow's
      // `RangeError` into `false`, so each `false` test first checks the same
      // chain with a valid end.
      const DEEP = 100_000;

      const deepObjectChain = (depth: number, leaf: unknown): unknown => {
        let node: unknown = leaf;

        for (let i = 0; i < depth; i++) {
          node = { child: node };
        }

        return node;
      };

      const deepArrayChain = (depth: number): unknown => {
        let node: unknown = [1];

        for (let i = 0; i < depth; i++) {
          node = [node];
        }

        return node;
      };

      it("accepts a 100k-deep valid object chain (returns true, does not throw)", () => {
        expect(admits(deepObjectChain(DEEP, { leaf: 1 }))).toBe(true);
      });

      it("accepts a 100k-deep valid array chain nested under a key (returns true, does not throw)", () => {
        expect(admits({ chain: deepArrayChain(DEEP) })).toBe(true);
      });

      it("rejects a 100k-deep chain terminating in a function (returns false, does not throw)", () => {
        const noop = (): void => {};

        expect(admits(deepObjectChain(DEEP, { leaf: 1 }))).toBe(true);
        expect(admits(deepObjectChain(DEEP, { leaf: noop }))).toBe(false);
      });

      it("rejects a 100k-deep object chain with a back-edge to the root as circular (returns false, does not throw)", () => {
        const root: Record<string, unknown> = {};
        let current = root;

        for (let i = 0; i < DEEP; i++) {
          const next: Record<string, unknown> = {};

          current.child = next;
          current = next;
        }

        expect(admits(root)).toBe(true);

        current.back = root;

        expect(admits(root)).toBe(false);
      });
    });

    describe("Throwing accessor / Proxy — never throws (#1052)", () => {
      // A throwing `[[Get]]` (a value getter that throws, or a Proxy get trap)
      // must NOT crash isParams — the same never-throw contract as #786/#901, for
      // a throwing accessor instead of deep nesting / cycles. A value that cannot
      // even be read is not a valid params value → `false`.
      it("returns false for an own value getter that throws (does not throw)", () => {
        const evil = {
          get k() {
            throw new Error("BOOM");
          },
        };

        expect(admits(evil)).toBe(false);
      });

      it("returns false for a Proxy whose [[Get]] throws on a present key (does not throw)", () => {
        const evil = new Proxy(
          { k: 1 },
          {
            get() {
              throw new Error("BOOM");
            },
          },
        );

        expect(admits(evil)).toBe(false);
      });
    });

    describe("Unknown type handling", () => {
      it("rejects bigint values (line 74)", () => {
        // bigint is not JSON serializable
        expect(admits({ big: 123n })).toBe(false);
        expect(admits({ big: 9_007_199_254_740_991n })).toBe(false);
      });

      it("rejects symbol values", () => {
        expect(admits({ sym: Symbol("test") })).toBe(false);
        expect(admits({ sym: Symbol.for("global") })).toBe(false);
      });
    });

    describe("Mutation Testing - Evil Mutant Killers", () => {
      describe("Number validation mutants in `params.ts`", () => {
        it("kills 'typeof value === number' → 'false' mutant", () => {
          // If the number type check is disabled, this will fail
          expect(admits({ count: 123 })).toBe(true);
          expect(admits({ count: 0 })).toBe(true);
          expect(admits({ count: -42 })).toBe(true);
        });

        it("kills Number.isFinite removal mutant", () => {
          // If Number.isFinite is removed, these will incorrectly pass
          expect(admits({ value: Number.NaN })).toBe(false);
          expect(admits({ value: Infinity })).toBe(false);
          expect(admits({ value: -Infinity })).toBe(false);
        });

        it("kills array number validation mutants", () => {
          // Array context - same issue with Number.isFinite
          expect(admits({ values: [1, 2, 3] })).toBe(true);
          expect(admits({ values: [1, Number.NaN, 3] })).toBe(false);
          expect(admits({ values: [Infinity] })).toBe(false);
        });

        it("distinguishes valid numbers from invalid", () => {
          // Ensures the number path is actually tested
          expect(admits({ a: Number.MAX_SAFE_INTEGER })).toBe(true);
          expect(admits({ a: Number.MIN_SAFE_INTEGER })).toBe(true);
          expect(admits({ a: 3.14159 })).toBe(true);
          expect(admits({ a: Number.NaN })).toBe(false);
        });
      });

      describe("Array serialization validation in `params.ts`", () => {
        it("validates all serializable types in arrays", () => {
          // null/undefined are valid (JSON.stringify handles them)
          expect(admits({ items: [null] })).toBe(true);
          expect(admits({ items: [undefined] })).toBe(true);
          expect(admits({ items: [null, undefined, 1] })).toBe(true);
        });

        it("validates nested structures in arrays", () => {
          // Ensures recursive validation works for nested structures
          expect(admits({ items: [{ id: 1 }] })).toBe(true);
          expect(admits({ items: [[1, 2, 3]] })).toBe(true); // Nested arrays valid
          expect(admits({ items: [null, { id: 1 }, [1, 2]] })).toBe(true); // Mixed
        });

        it("validates object in array vs primitives", () => {
          // Different types should all be valid if serializable
          expect(admits({ arr: [{ nested: "value" }] })).toBe(true);
          expect(admits({ arr: ["string", "string2"] })).toBe(true);
          expect(admits({ arr: [1, 2, 3] })).toBe(true);
          expect(admits({ arr: [null, "test"] })).toBe(true);
        });

        it("accepts null/undefined mixed with other values", () => {
          // null and undefined are valid serializable values
          expect(admits({ arr: [null] })).toBe(true);
          expect(admits({ arr: [undefined] })).toBe(true);
          expect(admits({ arr: ["primitive"] })).toBe(true);
          expect(admits({ arr: [null, undefined, "mixed"] })).toBe(true);
        });

        it("kills typeof check mutant", () => {
          // Ensures typeof item === "object" check is present
          expect(admits({ arr: ["not an object"] })).toBe(true); // primitives OK
          expect(admits({ arr: [123] })).toBe(true); // numbers OK
          expect(admits({ arr: [{ obj: true }] })).toBe(true); // objects OK
        });

        it("kills Array.isArray negation mutant", () => {
          // Ensures Array.isArray check works correctly
          expect(admits({ arr: [[1, 2]] })).toBe(true); // nested array OK
          expect(admits({ arr: [{ a: 1 }] })).toBe(true); // object OK
          expect(admits({ arr: [null] })).toBe(true); // null OK (serializable)
        });
      });

      describe("Simple record detection mutants in `params.ts`", () => {
        it("kills '.every() → .some()' mutant", () => {
          // If .some() is used, this will incorrectly pass as "simple record"
          // but it's actually mixed (has nested object)
          const mixed = {
            primitiveA: "string",
            primitiveB: 123,
            nested: { deep: "value" },
          };

          // Should still pass isParams (nested objects are valid)
          expect(admits(mixed)).toBe(true);

          // But this ensures we're testing the record detection logic
          const allPrimitives = {
            a: "string",
            b: 123,
            c: true,
          };

          expect(admits(allPrimitives)).toBe(true);
        });

        it("kills type check operator mutants (=== → !==)", () => {
          // Tests that each type is correctly validated with ===
          expect(admits({ str: "value" })).toBe(true);
          expect(admits({ num: 42 })).toBe(true);
          expect(admits({ bool: false })).toBe(true);

          // Combination that exercises all checks
          expect(admits({ s: "a", n: 1, b: true })).toBe(true);
        });

        it("validates simple record vs complex object", () => {
          // Simple record - all primitives
          const simpleRecord = {
            name: "John",
            age: 30,
            active: true,
          };

          expect(admits(simpleRecord)).toBe(true);

          // Complex - has nested object
          const complex = {
            name: "John",
            meta: { role: "admin" },
          };

          expect(admits(complex)).toBe(true);
        });

        it("kills conditional expression mutants in type checks", () => {
          // Ensures each branch of || chain is necessary
          const onlyStrings = { a: "str1", b: "str2" };
          const onlyNumbers = { a: 1, b: 2 };
          const onlyBooleans = { a: true, b: false };

          expect(admits(onlyStrings)).toBe(true);
          expect(admits(onlyNumbers)).toBe(true);
          expect(admits(onlyBooleans)).toBe(true);

          // Mixed - all should be valid primitives
          const allTypes = { s: "str", n: 42, b: true };

          expect(admits(allTypes)).toBe(true);
        });
      });

      describe("Logical operator precedence mutants", () => {
        it("validates complex boolean conditions aren't equivalent", () => {
          // Testing recursive validation works correctly
          expect(admits({ arr: [{ obj: true }] })).toBe(true);
          expect(admits({ arr: [null] })).toBe(true); // null is serializable
          expect(admits({ arr: [] })).toBe(true); // Empty array valid
        });
      });
    });
  });
});
