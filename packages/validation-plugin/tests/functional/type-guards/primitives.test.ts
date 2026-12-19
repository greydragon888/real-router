import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { describe, it, expect } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { Options } from "@real-router/core";

/**
 * The three primitive guards, each asked through a door that hands it the
 * caller's value: `shouldUpdateNode` the node name (`isString`),
 * `addActivateGuard` the handler (`isBoolean`), and the retrospective pass at
 * `usePlugin` the keys of `queryParams` (`isObjKey`).
 */
function validated(options?: Partial<Options>) {
  const router = createRouter([{ name: "home", path: "/home" }], options);

  router.usePlugin(validationPlugin());

  return router;
}

function refusal(call: () => unknown): string | undefined {
  try {
    call();

    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
}

describe("Primitive Type Guards", () => {
  describe("isString — shouldUpdateNode's node name", () => {
    const router = validated();

    it("returns true for strings", () => {
      expect(refusal(() => router.shouldUpdateNode("home"))).toBeUndefined();
      expect(refusal(() => router.shouldUpdateNode(""))).toBeUndefined();
    });

    it("returns false for non-strings", () => {
      for (const value of [123, true, null, undefined, {}]) {
        expect(refusal(() => router.shouldUpdateNode(value as never))).toBe(
          `[router.shouldUpdateNode] nodeName must be a string, got ${typeof value}`,
        );
      }
    });
  });

  describe("isBoolean — addActivateGuard's handler", () => {
    const lifecycle = getLifecycleApi(validated());

    it("returns true for booleans", () => {
      expect(
        refusal(() => {
          lifecycle.addActivateGuard("home", true);
        }),
      ).toBeUndefined();
      expect(
        refusal(() => {
          lifecycle.addActivateGuard("home", false);
        }),
      ).toBeUndefined();
    });

    it("returns false for non-booleans", () => {
      for (const value of ["true", 1, null]) {
        expect(
          refusal(() => {
            lifecycle.addActivateGuard("home", value as never);
          }),
        ).toMatch(
          /^\[router\.addActivateGuard] Handler must be a boolean or factory function/,
        );
      }
    });
  });

  describe("isObjKey — the keys of queryParams", () => {
    it("returns true for existing keys", () => {
      for (const [key, value] of [
        ["arrayFormat", "none"],
        ["booleanFormat", "auto"],
        ["nullFormat", "default"],
        ["numberFormat", "auto"],
      ]) {
        expect(
          refusal(() => validated({ queryParams: { [key]: value } })),
        ).toBeUndefined();
      }
    });

    it("returns false for non-existing keys", () => {
      expect(
        refusal(() => validated({ queryParams: { format: "none" } as never })),
      ).toBe(
        '[router.constructor (retrospective)] Invalid "queryParams.format": unknown option',
      );
    });
  });
});
