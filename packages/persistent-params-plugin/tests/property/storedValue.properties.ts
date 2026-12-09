import { fc, test } from "@fast-check/vitest";
import { describe, expect } from "vitest";

import { isSameStoredValue, storedValueOf } from "../../src/stored-value";
import {
  arbQueryPrimitive,
  arbQueryValue,
  arbUnstorableValue,
} from "./helpers";

import type { SearchParamValue } from "@real-router/core";

// =============================================================================
// Constants
// =============================================================================

const NUM_RUNS = 200;

// =============================================================================
// Arbitraries
// =============================================================================

const arbQueryArray = fc.array(arbQueryPrimitive, { maxLength: 4 });

/**
 * Pairs `isSameStoredValue` must tell apart: equal by construction (a copy of
 * the same value), one element short, and independent — the stored side may
 * also be empty, as for a key nothing has stored.
 */
const arbStoredPair: fc.Arbitrary<readonly [unknown, SearchParamValue]> =
  fc.oneof(
    arbQueryValue.map(
      (value) => [Array.isArray(value) ? [...value] : value, value] as const,
    ),
    fc
      .array(arbQueryPrimitive, { minLength: 1, maxLength: 4 })
      .map((value) => [value.slice(0, -1), value] as const),
    fc
      .array(arbQueryPrimitive, { minLength: 1, maxLength: 4 })
      .map((value) => [value, value.slice(0, -1)] as const),
    fc.tuple(fc.option(arbQueryValue, { nil: undefined }), arbQueryValue),
  );

// =============================================================================
// storedValueOf
// =============================================================================

describe("stored values: the plugin stores what a query string carries (#3159)", () => {
  test.prop([arbQueryValue], { numRuns: NUM_RUNS })(
    "a string, a finite number, a boolean, null, or an array of them is stored as an equal value",
    (value) => {
      expect(storedValueOf(value)).toStrictEqual(value);
    },
  );

  test.prop([arbUnstorableValue], { numRuns: NUM_RUNS })(
    "a value only code passes, or an array that holds one, stores nothing",
    (value) => {
      expect(storedValueOf(value)).toBeUndefined();
    },
  );

  test.prop([arbQueryArray], { numRuns: NUM_RUNS })(
    "an array is stored as a frozen copy",
    (value) => {
      const kept = storedValueOf(value);

      expect(kept).not.toBe(value);
      expect(Object.isFrozen(kept)).toBe(true);
    },
  );

  test.prop([arbQueryPrimitive], { numRuns: NUM_RUNS })(
    "any other value is stored as itself",
    (value) => {
      expect(storedValueOf(value)).toBe(value);
    },
  );
});

// =============================================================================
// isSameStoredValue
// =============================================================================

describe("stored values: equality is element-wise (#3159)", () => {
  test.prop([arbStoredPair], { numRuns: NUM_RUNS })(
    "two values are the same exactly when they print the same JSON",
    ([stored, value]) => {
      expect(isSameStoredValue(stored, value)).toBe(
        JSON.stringify(stored) === JSON.stringify(value),
      );
    },
  );
});
