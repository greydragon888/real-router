import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { getLifecycleApi } from "@real-router/core/api";

import { carries } from "../../../helpers";
import {
  createLifecycleTestRouter,
  errorCodes,
  noop,
  pickRouteIdentity,
  type Router,
} from "./setup";

let router: Router;
let lifecycle: ReturnType<typeof getLifecycleApi>;

describe("core/route-lifecycle/addDeactivateGuard", () => {
  beforeEach(async () => {
    router = await createLifecycleTestRouter();
    lifecycle = getLifecycleApi(router);
  });

  afterEach(() => {
    router.stop();
  });

  it("should block navigation if a component refuses deactivation", async () => {
    lifecycle.addDeactivateGuard("users.list", () => () => Promise.reject());

    await router.navigate("users.list");

    await expect(router.navigate("users")).rejects.toSatisfy(
      carries(undefined),
    );

    expect(pickRouteIdentity(router.getState())).toStrictEqual({
      name: "users.list",
      params: {},
      path: "/users/list",
    });

    lifecycle.addDeactivateGuard("users.list", true);

    await router.navigate("users");

    expect(pickRouteIdentity(router.getState())).toStrictEqual({
      name: "users",
      params: {},
      path: "/users",
    });
  });

  it("should register and override canDeactivate handlers", async () => {
    lifecycle.addDeactivateGuard("users.list", false);

    await router.navigate("users.list");

    await expect(router.navigate("users")).rejects.toMatchObject({
      code: errorCodes.CANNOT_DEACTIVATE,
      segment: "users.list",
    });

    lifecycle.addDeactivateGuard("users.list", true);

    await router.navigate("users");
  });

  it("should block navigation if canDeactivate throws an Error", async () => {
    const blocked = new Error("blocked");

    lifecycle.addDeactivateGuard("users.list", () => () => {
      throw blocked;
    });

    await router.navigate("users.list");

    await expect(router.navigate("users")).rejects.toBe(blocked);

    expect(router.getState()?.name).toBe("users.list");
  });

  it("should return error when canDeactivate returns false", async () => {
    lifecycle.addDeactivateGuard("sign-in", () => () => false);

    await router.navigate("sign-in");

    await expect(router.navigate("users")).rejects.toMatchObject({
      code: errorCodes.CANNOT_DEACTIVATE,
    });

    expect(router.getState()?.name).toBe("sign-in");
  });

  describe("validation and edge cases", () => {
    it("should register guards without throwing", () => {
      expect(() => {
        lifecycle.addDeactivateGuard("route1", true);
        lifecycle.addDeactivateGuard("route2", false);
      }).not.toThrow();
    });

    // The twin of addActivateGuard's refusal: the root is no segment (#2895).
    it('should refuse the root node "" with a TypeError', () => {
      expect(() => {
        lifecycle.addDeactivateGuard("", () => () => false);
      }).toThrow(
        '[router.addDeactivateGuard] A guard on the root node "" never runs: no navigation activates or deactivates the root',
      );
      expect(() => {
        lifecycle.addDeactivateGuard("", true);
      }).toThrow(TypeError);
    });

    it("should throw TypeError for invalid handler types", () => {
      expect(() => {
        // @ts-expect-error: testing null
        lifecycle.addDeactivateGuard("route1", null);
      }).toThrow(TypeError);
      expect(() => {
        // @ts-expect-error: testing undefined
        lifecycle.addDeactivateGuard("route2", undefined);
      }).toThrow(TypeError);
      expect(() => {
        // @ts-expect-error: testing number
        lifecycle.addDeactivateGuard("route3", 123);
      }).toThrow(TypeError);
      expect(() => {
        // @ts-expect-error: testing string
        lifecycle.addDeactivateGuard("route4", "true");
      }).toThrow(TypeError);
      expect(() => {
        // @ts-expect-error: testing object
        lifecycle.addDeactivateGuard("route5", {});
      }).toThrow(TypeError);
      expect(() => {
        // @ts-expect-error: testing NaN
        lifecycle.addDeactivateGuard("route6", Number.NaN);
      }).toThrow(TypeError);
    });

    it("should throw TypeError if factory returns non-function", () => {
      // Factory returning null
      expect(() => {
        // @ts-expect-error: testing factory returning null
        lifecycle.addDeactivateGuard("route1", () => null);
      }).toThrow(TypeError);

      // Factory returning undefined
      expect(() => {
        // @ts-expect-error: testing factory returning undefined
        lifecycle.addDeactivateGuard("route2", () => undefined);
      }).toThrow(TypeError);

      // Factory returning number
      expect(() => {
        // @ts-expect-error: testing factory returning number
        lifecycle.addDeactivateGuard("route3", () => 42);
      }).toThrow(TypeError);

      // Factory returning object
      expect(() => {
        // @ts-expect-error: testing factory returning object
        lifecycle.addDeactivateGuard("route4", () => ({}));
      }).toThrow(TypeError);
    });

    it("should handle long route names without throwing", () => {
      const longName = "a".repeat(10_000);

      expect(() => {
        lifecycle.addDeactivateGuard(longName, true);
      }).not.toThrow();
    });

    it("should allow system routes with @@ prefix", () => {
      expect(() => {
        lifecycle.addDeactivateGuard("@@notFound", true);
      }).not.toThrow();

      // System routes can be registered - verified by no throw above
    });
  });

  describe("atomicity and consistency", () => {
    it("should rollback factory registration if compilation fails", () => {
      expect(() => {
        // @ts-expect-error: testing factory returning non-function
        lifecycle.addDeactivateGuard("problematic", () => null);
      }).toThrow(TypeError);

      // Verify rollback: can successfully re-register the same route
      expect(() => {
        lifecycle.addDeactivateGuard("problematic", true);
      }).not.toThrow();
    });

    it("should rollback if factory returns non-function", () => {
      expect(() => {
        // @ts-expect-error: testing factory returning object
        lifecycle.addDeactivateGuard("test", () => ({}));
      }).toThrow(TypeError);

      // Verify rollback: can successfully re-register the same route
      expect(() => {
        lifecycle.addDeactivateGuard("test", false);
      }).not.toThrow();
    });

    it("should maintain consistency after failed registration", async () => {
      // Register a valid guard first
      lifecycle.addDeactivateGuard("admin", false);

      expect(() => {
        // @ts-expect-error: testing invalid handler
        lifecycle.addDeactivateGuard("index", "not-a-function");
      }).toThrow(TypeError);

      // Valid guard should still work
      await router.navigate("admin");

      await expect(router.navigate("home")).rejects.toMatchObject({
        code: errorCodes.CANNOT_DEACTIVATE,
      });

      // Failed route can be re-registered (was rolled back)
      expect(() => {
        lifecycle.addDeactivateGuard("index", true);
      }).not.toThrow();
    });
  });

  describe("overwriting guards", () => {
    it("should NOT log warning when overwriting existing guard (no validation plugin)", () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(noop);

      lifecycle.addDeactivateGuard("route", true);

      expect(warnSpy).not.toHaveBeenCalled();

      lifecycle.addDeactivateGuard("route", false);

      expect(warnSpy).not.toHaveBeenCalled();

      warnSpy.mockRestore();
    });

    it("should replace old guard with new one", async () => {
      // First guard allows leaving
      lifecycle.addDeactivateGuard("admin", true);

      await router.navigate("admin");
      await router.navigate("index");

      // Replace with blocking guard
      lifecycle.addDeactivateGuard("index", false);

      // Now cannot leave index
      await expect(router.navigate("admin")).rejects.toMatchObject({
        code: errorCodes.CANNOT_DEACTIVATE,
      });

      expect(router.getState()?.name).toBe("index");
    });
  });
});
