import { createRouter } from "@real-router/core";
import { describe, it, expect } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

/**
 * The plugin's verdict on a state, asked through `areStatesEqual`, whose
 * `:entry` check judges each state the caller hands it with `isState`.
 */
const router = ((): ReturnType<typeof createRouter> => {
  const built = createRouter([{ name: "home", path: "/home" }]);

  built.usePlugin(validationPlugin());

  return built;
})();

const HOME = { name: "home", params: {}, path: "/home" };

function admitsState(state: unknown): boolean {
  try {
    router.areStatesEqual(state as never, HOME as never);

    return true;
  } catch (error) {
    if (
      error instanceof TypeError &&
      error.message.startsWith("[router.areStatesEqual] Invalid state1")
    ) {
      return false;
    }

    throw error;
  }
}

describe("State Type Guards", () => {
  describe("isState", () => {
    it("validates valid state", () => {
      const validState = {
        name: "home",
        params: {},
        path: "/home",
      };

      expect(admitsState(validState)).toBe(true);
    });

    it("validates state with meta", () => {
      const stateWithMeta = {
        name: "home",
        params: {},
        path: "/home",
        meta: {
          id: 1,
          params: {},
        },
      };

      expect(admitsState(stateWithMeta)).toBe(true);
    });

    it("validates state with primitive params", () => {
      const state = {
        name: "users.view",
        params: {
          id: "123",
          active: true,
          page: 1,
        },
        path: "/users/view/123",
      };

      expect(admitsState(state)).toBe(true);
    });

    it("rejects null and undefined", () => {
      expect(admitsState(null)).toBe(false);
      expect(admitsState(undefined)).toBe(false);
    });

    it("rejects non-object", () => {
      expect(admitsState("string")).toBe(false);
      expect(admitsState(123)).toBe(false);
      expect(admitsState(true)).toBe(false);
    });

    it("rejects object without required fields", () => {
      expect(admitsState({ params: {}, path: "/home" })).toBe(false);
      expect(admitsState({ name: "home", path: "/home" })).toBe(false);
      expect(admitsState({ name: "home", params: {} })).toBe(false);
    });
  });
});
