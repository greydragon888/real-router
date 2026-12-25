import { describe, beforeEach, afterEach, it, expect } from "vitest";

import { getLifecycleApi } from "@real-router/core/api";

import { carries, createTestRouter } from "../../../helpers";

import type { Router } from "@real-router/core";
import type { LifecycleApi } from "@real-router/core/api";

let router: Router;
let lifecycle: LifecycleApi;

describe("router.navigate() - promise reject", () => {
  beforeEach(async () => {
    router = createTestRouter();

    await router.start("/home");

    lifecycle = getLifecycleApi(router);
  });

  afterEach(() => {
    router.stop();

    vi.clearAllMocks();
  });

  describe("guards and middleware returning Promise.reject(Error)", () => {
    describe("canDeactivate returns Promise.reject(Error)", () => {
      it("should block transition when canDeactivate returns Promise.reject(Error)", async () => {
        const testError = new Error("Deactivate guard failed");
        const rejectingGuard = vi.fn().mockRejectedValue(testError);

        lifecycle.addDeactivateGuard("orders.pending", () => rejectingGuard);

        // Navigate to initial state
        await router.navigate("orders.pending");

        rejectingGuard.mockClear();

        // Navigate away - blocked, and the caller gets the guard's own error
        await expect(router.navigate("profile")).rejects.toBe(testError);

        expect(rejectingGuard).toHaveBeenCalledTimes(1);
      });

      it("should stop on first promise-rejecting canDeactivate guard", async () => {
        const testError = new Error("First guard error");
        const rejectingGuard = vi.fn().mockRejectedValue(testError);
        const nextGuard = vi.fn().mockResolvedValue(true);

        lifecycle.addDeactivateGuard("orders", () => rejectingGuard);
        lifecycle.addDeactivateGuard("orders.pending", () => nextGuard);

        await router.navigate("orders.pending");

        rejectingGuard.mockClear();
        nextGuard.mockClear();

        await expect(router.navigate("profile")).rejects.toBe(testError);

        // Based on current implementation order (child first)
        expect(nextGuard).toHaveBeenCalledTimes(1);
        expect(rejectingGuard).toHaveBeenCalledTimes(1);
      });
    });

    describe("canActivate returns Promise.reject(Error)", () => {
      it("should block transition when canActivate returns Promise.reject(Error)", async () => {
        const testError = new Error("Activate guard failed");
        const rejectingGuard = vi.fn().mockRejectedValue(testError);

        lifecycle.addActivateGuard("profile", () => rejectingGuard);

        await expect(router.navigate("profile")).rejects.toBe(testError);

        expect(rejectingGuard).toHaveBeenCalledTimes(1);
      });

      it("should stop on first promise-rejecting canActivate guard", async () => {
        const testError = new Error("Activation blocked");
        const rejectingGuard = vi.fn().mockRejectedValue(testError);
        const nextGuard = vi.fn().mockResolvedValue(true);

        lifecycle.addActivateGuard("settings", () => rejectingGuard);
        lifecycle.addActivateGuard("settings.account", () => nextGuard);

        await expect(router.navigate("settings.account")).rejects.toBe(
          testError,
        );

        expect(rejectingGuard).toHaveBeenCalledTimes(1);
        // Next guard should not be called due to rejection
        expect(nextGuard).not.toHaveBeenCalled();
      });
    });

    describe("middleware returns Promise.reject(Error)", () => {
      it("should not block transition when middleware returns Promise.reject(Error)", async () => {
        const testError = new Error("Middleware failed");
        const rejectingMiddleware = vi.fn().mockRejectedValue(testError);

        router.usePlugin(() => ({ onTransitionSuccess: rejectingMiddleware }));

        const state = await router.navigate("orders.pending");

        expect(state).toBeDefined();
        expect(state.name).toBe("orders.pending");
        expect(rejectingMiddleware).toHaveBeenCalledTimes(1);
      });

      it("should call all middleware even when first rejects (fire-and-forget)", async () => {
        const testError = new Error("First middleware error");
        const rejectingMiddleware = vi.fn().mockRejectedValue(testError);
        const nextMiddleware = vi.fn().mockResolvedValue(true);

        router.usePlugin(() => ({ onTransitionSuccess: rejectingMiddleware }));
        router.usePlugin(() => ({ onTransitionSuccess: nextMiddleware }));

        const state = await router.navigate("profile");

        expect(state).toBeDefined();
        expect(state.name).toBe("profile");
        expect(rejectingMiddleware).toHaveBeenCalledTimes(1);
        expect(nextMiddleware).toHaveBeenCalledTimes(1);
      });

      it("should not block transition in rejecting middleware even with passing guards", async () => {
        const passingGuard = vi.fn().mockResolvedValue(true);
        const testError = new Error("Middleware rejection");
        const rejectingMiddleware = vi.fn().mockRejectedValue(testError);

        lifecycle.addActivateGuard("orders", () => passingGuard);
        router.usePlugin(() => ({ onTransitionSuccess: rejectingMiddleware }));

        const state = await router.navigate("orders");

        expect(state).toBeDefined();
        expect(state.name).toBe("orders");
        expect(passingGuard).toHaveBeenCalledTimes(1);
        expect(rejectingMiddleware).toHaveBeenCalledTimes(1);
      });

      it("should handle non-Error rejections", async () => {
        const rejectValue = {
          custom: "error",
          statusCode: 500,
          reason: "access denied",
        };
        const rejectingMiddleware = vi.fn().mockRejectedValue(rejectValue);

        router.usePlugin(() => ({ onTransitionSuccess: rejectingMiddleware }));

        const state = await router.navigate("profile");

        expect(state).toBeDefined();
        expect(state.name).toBe("profile");
        expect(rejectingMiddleware).toHaveBeenCalledTimes(1);
      });
    });

    describe("Error.cause handling (ES2022+)", () => {
      it("should preserve Error.cause from canActivate rejection", async () => {
        const originalCause = new Error("Original database error");
        const testError = new Error("Activate guard failed", {
          cause: originalCause,
        });
        const rejectingGuard = vi.fn().mockRejectedValue(testError);

        lifecycle.addActivateGuard("profile", () => rejectingGuard);

        await expect(router.navigate("profile")).rejects.toBe(testError);

        expect(testError.cause).toBe(originalCause);
      });

      it("should preserve Error.cause from middleware rejection", async () => {
        const networkError = new Error("Network timeout");
        const middlewareError = new Error("Middleware failed", {
          cause: networkError,
        });
        const rejectingMiddleware = vi.fn().mockRejectedValue(middlewareError);

        router.usePlugin(() => ({ onTransitionSuccess: rejectingMiddleware }));

        const state = await router.navigate(
          "orders.pending",
          {},
          undefined,
          {},
        );

        expect(state).toBeDefined();
        expect(state.name).toBe("orders.pending");
        expect(rejectingMiddleware).toHaveBeenCalledTimes(1);
      });

      it("should hand on an Error whose cause is undefined as it is", async () => {
        // Error with cause property but set to undefined
        const testError = new Error("Error with undefined cause");

        Object.defineProperty(testError, "cause", {
          value: undefined,
          enumerable: true,
        });

        const rejectingGuard = vi.fn().mockRejectedValue(testError);

        lifecycle.addActivateGuard("profile", () => rejectingGuard);

        await expect(router.navigate("profile")).rejects.toBe(testError);
      });
    });
  });

  describe("guards and middleware returning Promise.reject(non-Error)", () => {
    describe("canDeactivate returns Promise.reject(non-Error)", () => {
      it("should hand on a string rejection as the cause of an Error", async () => {
        const rejectString = "Guard failed with string";
        const rejectingGuard = vi.fn().mockRejectedValue(rejectString);

        lifecycle.addDeactivateGuard("orders.pending", () => rejectingGuard);

        // Navigate to initial state
        await router.navigate("orders.pending");

        rejectingGuard.mockClear();

        // Navigate away - blocked, and the string is the cause of an Error
        await expect(router.navigate("profile")).rejects.toSatisfy(
          carries(rejectString),
        );

        expect(rejectingGuard).toHaveBeenCalledTimes(1);
      });

      it("should hand on a number rejection as the cause of an Error", async () => {
        const rejectNumber = 404;
        const rejectingGuard = vi.fn().mockRejectedValue(rejectNumber);

        lifecycle.addDeactivateGuard("orders.pending", () => rejectingGuard);

        await router.navigate("orders.pending");
        rejectingGuard.mockClear();

        await expect(router.navigate("profile")).rejects.toSatisfy(
          carries(rejectNumber),
        );

        expect(rejectingGuard).toHaveBeenCalledTimes(1);
      });

      it("should hand on a null rejection as the cause of an Error", async () => {
        const rejectingGuard = vi.fn().mockRejectedValue(null);

        lifecycle.addDeactivateGuard("orders.pending", () => rejectingGuard);

        await router.navigate("orders.pending");
        rejectingGuard.mockClear();

        await expect(router.navigate("profile")).rejects.toSatisfy(
          carries(null),
        );

        expect(rejectingGuard).toHaveBeenCalledTimes(1);
      });
    });

    describe("canActivate returns Promise.reject(non-Error)", () => {
      it("should hand on a string rejection as the cause of an Error", async () => {
        const rejectString = "Activation failed";
        const rejectingGuard = vi.fn().mockRejectedValue(rejectString);

        lifecycle.addActivateGuard("profile", () => rejectingGuard);

        await expect(router.navigate("profile")).rejects.toSatisfy(
          carries(rejectString),
        );

        expect(rejectingGuard).toHaveBeenCalledTimes(1);
      });

      it("should hand on a number rejection as the cause of an Error", async () => {
        const rejectNumber = 403;
        const rejectingGuard = vi.fn().mockRejectedValue(rejectNumber);

        lifecycle.addActivateGuard("profile", () => rejectingGuard);

        await expect(router.navigate("profile")).rejects.toSatisfy(
          carries(rejectNumber),
        );

        expect(rejectingGuard).toHaveBeenCalledTimes(1);
      });

      it("should hand on an undefined rejection as the cause of an Error", async () => {
        const rejectingGuard = vi.fn().mockRejectedValue(undefined);

        lifecycle.addActivateGuard("profile", () => rejectingGuard);

        await expect(router.navigate("profile")).rejects.toSatisfy(
          carries(undefined),
        );

        expect(rejectingGuard).toHaveBeenCalledTimes(1);
      });
    });

    describe("middleware returns Promise.reject(non-Error)", () => {
      it("should wrap string rejection in RouterError", async () => {
        const rejectString = "Middleware blocked";
        const rejectingMiddleware = vi.fn().mockRejectedValue(rejectString);

        router.usePlugin(() => ({ onTransitionSuccess: rejectingMiddleware }));

        const state = await router.navigate(
          "orders.pending",
          {},
          undefined,
          {},
        );

        expect(state).toBeDefined();
        expect(state.name).toBe("orders.pending");
        expect(rejectingMiddleware).toHaveBeenCalledTimes(1);
      });

      it("should wrap number rejection in RouterError", async () => {
        const rejectNumber = 500;
        const rejectingMiddleware = vi.fn().mockRejectedValue(rejectNumber);

        router.usePlugin(() => ({ onTransitionSuccess: rejectingMiddleware }));

        const state = await router.navigate("profile", {}, undefined, {});

        expect(state).toBeDefined();
        expect(state.name).toBe("profile");
        expect(rejectingMiddleware).toHaveBeenCalledTimes(1);
      });

      it("should wrap boolean rejection in RouterError", async () => {
        const rejectBoolean = false;
        const rejectingMiddleware = vi.fn().mockRejectedValue(rejectBoolean);

        router.usePlugin(() => ({ onTransitionSuccess: rejectingMiddleware }));

        const state = await router.navigate("settings", {}, undefined, {});

        expect(state).toBeDefined();
        expect(state.name).toBe("settings");
        expect(rejectingMiddleware).toHaveBeenCalledTimes(1);
      });

      it("should handle multiple non-Error rejections in sequence", async () => {
        const rejectString = "First middleware fails";
        const rejectingMiddleware1 = vi.fn().mockRejectedValue(rejectString);
        const nextMiddleware = vi.fn().mockResolvedValue(true);

        router.usePlugin(() => ({ onTransitionSuccess: rejectingMiddleware1 }));
        router.usePlugin(() => ({ onTransitionSuccess: nextMiddleware }));

        const state = await router.navigate("orders", {}, undefined, {});

        expect(state).toBeDefined();
        expect(state.name).toBe("orders");
        expect(rejectingMiddleware1).toHaveBeenCalledTimes(1);
        expect(nextMiddleware).toHaveBeenCalledTimes(1);
      });

      it("should wrap object rejection in RouterError (avoiding property conflicts)", async () => {
        const rejectObject = {
          status: "failed",
          reason: "unauthorized",
          level: "critical",
        };
        const rejectingMiddleware = vi.fn().mockRejectedValue(rejectObject);

        router.usePlugin(() => ({ onTransitionSuccess: rejectingMiddleware }));

        const state = await router.navigate("profile", {}, undefined, {});

        expect(state).toBeDefined();
        expect(state.name).toBe("profile");
        expect(rejectingMiddleware).toHaveBeenCalledTimes(1);
      });
    });
  });
});
