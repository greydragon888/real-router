// packages/core/src/namespaces/RoutesNamespace/encoderThrows.ts

import { perBuild } from "../../perBuild";

/** What the routes' `encodeParams` threw, by identity. */
const thrown = perBuild("encoderThrows", new WeakSet<object>());

const isObject = (value: unknown): value is object =>
  (typeof value === "object" && value !== null) || typeof value === "function";

/** Records what a print is about to rethrow from a route's `encodeParams`. */
export function recordEncoderThrow(error: unknown): void {
  if (isObject(error)) {
    thrown.add(error);
  }
}

/**
 * Whether what a print failed with came out of the route's `encodeParams`. If
 * not, it is core's refusal of the channels — a path param nobody gave, a query
 * value no URL holds — or the throw of a value read while printing. A door that
 * answers `false` for a refusal reports the encoder's throw.
 *
 * By who threw, not by the error: an encoder that prints another route throws a
 * refusal of core's own.
 *
 * A primitive counts as the encoder's: core throws only errors.
 */
export function isEncoderThrow(error: unknown): boolean {
  return !isObject(error) || thrown.has(error);
}
