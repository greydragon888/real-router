// packages/persistent-params-plugin/src/stored-value.ts

import { isPrimitiveValue } from "./is-primitive-value";

import type { SearchParamValue } from "@real-router/core";

/**
 * Intrinsic captured at module load, like `hasOwn` in `plugin.ts` (#1971): it
 * decides what a committed value is, for a value this module did not build.
 */
const isArray = Array.isArray;

/** Captured like `isArray`, but this one BUILDS the guarantee (#2073). */
const freeze = Object.freeze;

function isStorablePrimitive(value: unknown): boolean {
  return value === null || isPrimitiveValue(value);
}

function isStorableValue(value: unknown): value is SearchParamValue {
  if (!isArray(value)) {
    return isStorablePrimitive(value);
  }

  for (const element of value) {
    if (!isStorablePrimitive(element)) {
      return false;
    }
  }

  return true;
}

/**
 * The value the plugin stores for a committed query value, or `undefined` when
 * it stores none (#3159). It stores what a query string carries: a string, a
 * finite number, a boolean, `null` (a bare key), or an array of them. A `Date`,
 * an object, a function, a `bigint`, `NaN` and `±Infinity` are not stored: they
 * reach `state.search` from code, from a route's codec or from a schema that
 * coerces the value, and a stored value is injected into every route.
 *
 * Core commits a caller's array by reference and does not freeze it, so an
 * array is copied before it is checked: the value stored is the value checked,
 * frozen, and the caller changing its array afterwards changes nothing stored.
 */
export function storedValueOf(value: unknown): SearchParamValue | undefined {
  const candidate: unknown = isArray(value)
    ? [...(value as readonly unknown[])]
    : value;

  if (!isStorableValue(candidate)) {
    return undefined;
  }

  // A primitive comes back from `freeze` as itself.
  freeze(candidate);

  return candidate;
}

/**
 * Whether a value to store equals the stored one. Two arrays are equal when
 * their elements are, so a URL parsed again into a new array of the same
 * values keeps the published snapshot.
 */
export function isSameStoredValue(
  stored: unknown,
  value: SearchParamValue,
): boolean {
  if (stored === value) {
    return true;
  }

  if (!isArray(stored) || !isArray(value) || stored.length !== value.length) {
    return false;
  }

  for (const [index, element] of value.entries()) {
    if (stored[index] !== element) {
      return false;
    }
  }

  return true;
}
