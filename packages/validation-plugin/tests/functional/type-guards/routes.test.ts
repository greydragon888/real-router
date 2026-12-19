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

/** A state name the plugin admits: `isState` asks `isRouteName` of it. */
function admitsStateName(name: unknown): boolean {
  return admitsState({ name, params: {}, path: "/home" });
}

describe("Route Type Guards", () => {
  describe("isRouteName", () => {
    describe("valid route names", () => {
      it("accepts simple route name", () => {
        expect(admitsStateName("home")).toBe(true);
      });

      it("accepts hierarchical route names", () => {
        expect(admitsStateName("users.profile")).toBe(true);
        expect(admitsStateName("admin.users.list")).toBe(true);
      });

      it("accepts route names with underscores", () => {
        expect(admitsStateName("admin_panel")).toBe(true);
        expect(admitsStateName("user_profile")).toBe(true);
      });

      it("accepts route names with hyphens", () => {
        expect(admitsStateName("api-v2")).toBe(true);
        expect(admitsStateName("some-route")).toBe(true);
      });

      it("accepts route names starting with uppercase", () => {
        expect(admitsStateName("Home")).toBe(true);
        expect(admitsStateName("AdminPanel")).toBe(true);
      });

      it("accepts route names with numbers (not at start)", () => {
        expect(admitsStateName("route123")).toBe(true);
        expect(admitsStateName("api2")).toBe(true);
      });

      it("accepts system routes starting with @@", () => {
        expect(admitsStateName("@@router/UNKNOWN_ROUTE")).toBe(true);
        expect(admitsStateName("@@system")).toBe(true);
      });
    });

    describe("invalid route names", () => {
      it("rejects non-string values", () => {
        expect(admitsStateName(123)).toBe(false);
        expect(admitsStateName(null)).toBe(false);
        expect(admitsStateName(undefined)).toBe(false);
        expect(admitsStateName({})).toBe(false);
        expect(admitsStateName([])).toBe(false);
        expect(admitsStateName(true)).toBe(false);
      });

      it("accepts empty string (root node)", () => {
        expect(admitsStateName("")).toBe(true);
      });

      it("rejects whitespace-only strings", () => {
        expect(admitsStateName(" ")).toBe(false);
        expect(admitsStateName("  ")).toBe(false);
        expect(admitsStateName("\t")).toBe(false);
        expect(admitsStateName("\n")).toBe(false);
      });

      it("rejects names with leading dot", () => {
        expect(admitsStateName(".users")).toBe(false);
      });

      it("rejects names with trailing dot", () => {
        expect(admitsStateName("users.")).toBe(false);
      });

      it("rejects names with consecutive dots", () => {
        expect(admitsStateName("users..profile")).toBe(false);
      });

      it("rejects names with segments starting with numbers", () => {
        expect(admitsStateName("123route")).toBe(false);
        expect(admitsStateName("users.123profile")).toBe(false);
      });

      it("rejects names with segments starting with hyphens", () => {
        expect(admitsStateName("-route")).toBe(false);
        expect(admitsStateName("users.-profile")).toBe(false);
      });

      it("rejects names containing spaces", () => {
        expect(admitsStateName("users profile")).toBe(false);
        expect(admitsStateName("admin panel")).toBe(false);
      });

      it("rejects names containing special characters", () => {
        expect(admitsStateName("users@profile")).toBe(false);
        expect(admitsStateName("users#profile")).toBe(false);
        expect(admitsStateName("users/profile")).toBe(false);
      });

      it("rejects names exceeding MAX_ROUTE_NAME_LENGTH", () => {
        const longName = "a".repeat(10_001);

        expect(admitsStateName(longName)).toBe(false);
      });

      it("accepts name exactly at MAX_ROUTE_NAME_LENGTH (kills >= mutant)", () => {
        // This ensures the boundary check is correct (> not >=)
        const maxLengthName = "a".repeat(10_000);

        expect(admitsStateName(maxLengthName)).toBe(true);
      });
    });
  });
});
