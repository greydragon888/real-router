import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { describe, it, expect } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

/**
 * The plugin's verdict on a navigation options bag, asked through
 * `navigateToState`: its `:entry` check judges the caller's options as they are,
 * `null` included, and refuses synchronously. An omitted bag is the empty one
 * core runs on.
 */
const api = await (async () => {
  const router = createRouter([
    { name: "home", path: "/home" },
    { name: "other", path: "/other" },
  ]);

  router.usePlugin(validationPlugin());
  await router.start("/home");

  return getPluginApi(router);
})();
const OTHER = api.makeState("other", {}, {}, "/other");

/** What a call throws synchronously, or `undefined`. */
function thrownBy(call: () => void): Error | undefined {
  try {
    call();

    return undefined;
  } catch (error) {
    return error as Error;
  }
}

function admitsOptions(options: unknown): boolean {
  const error = thrownBy(() => {
    api.navigateToState(OTHER, options as never).catch(() => undefined);
  });

  if (error === undefined) {
    return true;
  }

  if (
    error instanceof TypeError &&
    error.message.startsWith("[router.navigateToState] Invalid options")
  ) {
    return false;
  }

  throw error;
}

describe("Router Type Guards", () => {
  describe("isNavigationOptions", () => {
    it("validates empty object", () => {
      expect(admitsOptions({})).toBe(true);
    });

    it("validates object with boolean options", () => {
      expect(
        admitsOptions({
          replace: true,
          reload: false,
        }),
      ).toBe(true);
    });

    it("rejects null", () => {
      expect(admitsOptions(null)).toBe(false);
    });

    // An omitted bag is the empty one core runs on: no door hands the guard
    // `undefined`, so the public answer is acceptance.
    it("accepts an omitted bag", () => {
      expect(admitsOptions(undefined)).toBe(true);
    });

    it("rejects arrays", () => {
      expect(admitsOptions([])).toBe(false);
      expect(admitsOptions([{ replace: true }])).toBe(false);
    });

    it("validates partial options", () => {
      expect(admitsOptions({ replace: true })).toBe(true);
      expect(admitsOptions({ reload: false })).toBe(true);
    });

    // ⚑ RED for #2311. `revalidate` is declared `boolean | undefined` on core's
    // `NavigationOptions` and was absent from the walked list — so the guard
    // ADMITTED a non-boolean there while rejecting it on its five siblings. The
    // cell below enumerates the same five the list did, which is why it could
    // never have caught this: the pin was written FROM the list.
    it("rejects a non-boolean revalidate, like every other boolean field", () => {
      expect(admitsOptions({ revalidate: "true" })).toBe(false);
    });

    it("rejects object with non-boolean field values", () => {
      expect(admitsOptions({ replace: "true" } as any)).toBe(false);
      expect(admitsOptions({ reload: 1 } as any)).toBe(false);
      expect(admitsOptions({ force: {} } as any)).toBe(false);
      expect(admitsOptions({ forceDeactivate: [] } as any)).toBe(false);
      expect(admitsOptions({ redirected: Symbol("test") } as any)).toBe(false);
    });

    it("rejects object with mixed valid and invalid fields", () => {
      // One valid, one invalid - should reject the entire object
      expect(
        admitsOptions({
          replace: true, // valid
          reload: "false", // invalid
        } as any),
      ).toBe(false);

      expect(
        admitsOptions({
          reload: false, // valid
          force: 123, // invalid
        } as any),
      ).toBe(false);
    });

    it("validates signal field (AbortSignal)", () => {
      expect(admitsOptions({ signal: new AbortController().signal })).toBe(
        true,
      );
      expect(admitsOptions({ signal: undefined })).toBe(true);
    });

    it("rejects non-AbortSignal signal values", () => {
      expect(admitsOptions({ signal: 42 } as any)).toBe(false);
      expect(admitsOptions({ signal: "not-a-signal" } as any)).toBe(false);
      expect(admitsOptions({ signal: {} } as any)).toBe(false);
      expect(admitsOptions({ signal: true } as any)).toBe(false);
    });

    it("accepts object with unknown extra fields (only known fields are validated)", () => {
      expect(admitsOptions({ replace: true, invalidField: 123 })).toBe(true);
      expect(admitsOptions({ reload: false, extra: "string", count: 42 })).toBe(
        true,
      );
      expect(admitsOptions({ unknownOnly: [1, 2, 3] })).toBe(true);
    });

    it("validates all fields are optional", () => {
      // All fields undefined (absent)
      expect(admitsOptions({})).toBe(true);

      // Only one field present
      expect(admitsOptions({ replace: true })).toBe(true);

      // All fields present
      expect(
        admitsOptions({
          replace: true,
          reload: false,
          force: false,
          forceDeactivate: true,
          redirected: false,
        }),
      ).toBe(true);
    });
  });
});
