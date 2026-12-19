import { createRouter } from "@real-router/core";
import { describe, expect, it } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

/**
 * A null-prototype option bag installs the plugin (#2217).
 *
 * The retrospective pass at `usePlugin` judges the options core stored, and core
 * copies an object `limits`, `defaultParams` or `defaultSearch` into an object of
 * its own: the caller's prototype never reaches the pass. What still reaches it
 * is what the copy keeps — an array stays an array, and a primitive or `null`
 * stays itself — so those are the bags it refuses.
 */

const nullProtoBag = (
  source: Record<string, unknown>,
): Record<string, unknown> =>
  Object.assign(Object.create(null) as Record<string, unknown>, source);

const SLOTS = ["limits", "defaultParams", "defaultSearch"] as const;

/** Every object bag, whatever its prototype: core's copy is what is judged. */
const ACCEPTED: readonly (readonly [string, () => unknown])[] = [
  ["an ordinary literal", () => ({ maxListeners: 50 })],
  ["a null-prototype bag", () => nullProtoBag({ maxListeners: 50 })],
  [
    "a literal demoted with setPrototypeOf",
    () => Object.setPrototypeOf({ maxListeners: 50 }, null) as unknown,
  ],
  ["a Date", () => new Date(0)],
  [
    "a class instance",
    () =>
      new (class Limits {
        readonly maxListeners = 50;
      })(),
  ],
];

/** What core's copy keeps as it was handed. */
const REFUSED: readonly (readonly [string, () => unknown])[] = [
  ["an array", () => [50]],
  ["a string", () => "maxListeners=50"],
  ["null", () => null],
];

function install(slot: (typeof SLOTS)[number], bag: unknown): void {
  createRouter([{ name: "home", path: "/" }], {
    [slot]: bag,
  }).usePlugin(validationPlugin());
}

describe("option bags at the retrospective pass (#2217)", () => {
  it("CONTROL — every table below registers the cells it claims to", () => {
    expect(SLOTS).toHaveLength(3);
    expect(ACCEPTED).toHaveLength(5);
    expect(REFUSED).toHaveLength(3);
  });

  describe.each(SLOTS)("%s", (slot) => {
    it.each(ACCEPTED)("installs over %s", (_label, build) => {
      expect(() => {
        install(slot, build());
      }).not.toThrow();
    });

    it.each(REFUSED)("refuses %s", (_label, build) => {
      expect(() => {
        install(slot, build());
      }).toThrow(TypeError);
    });
  });

  it("a function still passes where a defaults bag is expected — the other accepted shape", () => {
    expect(() => {
      install("defaultParams", () => ({}));
    }).not.toThrow();
    expect(() => {
      install("defaultSearch", () => ({}));
    }).not.toThrow();
  });
});
