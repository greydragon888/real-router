// packages/validation-plugin/src/type-guards/utilities/params-defect.ts

import { isParams } from "../guards/params";
import { getTypeDescription } from "./type-description";

const getPrototypeOf = Object.getPrototypeOf;
const objectKeys = Object.keys;

/** What a params value is, as a refusal of it names it. */
export const PARAM_VALUE_KINDS =
  "a string, a boolean, a finite number, null, a Date, or an array or plain object of those";

/** A key of a params bag whose value `isParams` refuses, and what that value is. */
export interface ParamsDefect {
  readonly key: string;
  /** `is NaN`, `is a function`, `is an instance of Map`, … */
  readonly predicate: string;
}

/**
 * The first own key of a plain params bag whose value `isParams` refuses. The
 * value is judged by `isParams` on a bag of that key alone, so what a params
 * value may be stays `isParams`'s rule.
 *
 * `undefined` for a value that is not a plain object, whose shape is the defect;
 * for a bag no single key accounts for; and when a read throws. The refusal then
 * keeps its shape message, as `isParams` refuses a bag whose read throws (#1052).
 */
export function findParamsDefect(value: unknown): ParamsDefect | undefined {
  try {
    // An array is refused for its shape, whatever its prototype answers.
    if (Array.isArray(value)) {
      return undefined;
    }

    // `null` and `undefined` throw here, into the `catch`; a primitive or a class
    // instance answers a prototype of its own, so its shape is refused too.
    const proto = getPrototypeOf(value) as object | null;

    if (proto !== null && proto !== Object.prototype) {
      return undefined;
    }

    for (const key of objectKeys(value as object)) {
      const entry: unknown = (value as Record<string, unknown>)[key];

      if (!isParams({ [key]: entry })) {
        return { key, predicate: describeRefusedValue(entry) };
      }
    }
  } catch {
    // A read threw: there is no key to name.
  }

  return undefined;
}

function describeRefusedValue(entry: unknown): string {
  if (typeof entry === "number") {
    // The numbers `isParams` refuses: NaN, Infinity and -Infinity.
    return `is ${String(entry)}`;
  }

  if (typeof entry !== "object") {
    // A function, a symbol or a bigint.
    return `is a ${typeof entry}`;
  }

  if (Array.isArray(entry)) {
    return "is an array holding a value params cannot hold";
  }

  const proto = getPrototypeOf(entry) as object | null;

  if (proto === null || proto === Object.prototype) {
    return "is an object holding a value params cannot hold";
  }

  const name = getTypeDescription(entry);

  return name === "object"
    ? "is an object with a prototype of its own"
    : `is an instance of ${name}`;
}
