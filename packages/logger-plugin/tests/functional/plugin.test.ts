import { format } from "node:util";

import { createRouter, errorCodes } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { loggerPluginFactory } from "@real-router/logger-plugin";

import type { Router } from "@real-router/core";
import type { LifecycleApi } from "@real-router/core/api";

const noop = () => {};

describe("@real-router/logger-plugin", () => {
  let router: Router;
  let lifecycle: LifecycleApi;
  let loggerSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let consoleGroupSpy: ReturnType<typeof vi.spyOn>;
  let consoleGroupEndSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // Setup router
    router = createRouter(
      [
        { name: "home", path: "/" },
        {
          name: "users",
          path: "/users",
          children: [{ name: "view", path: "/:id" }],
        },
        { name: "admin", path: "/admin" },
      ],
      { defaultRoute: "home" },
    );
    lifecycle = getLifecycleApi(router);

    // Spy on console methods (plugin uses console directly)
    loggerSpy = vi.spyOn(console, "log").mockImplementation(noop);
    warnSpy = vi.spyOn(console, "warn").mockImplementation(noop);
    errorSpy = vi.spyOn(console, "error").mockImplementation(noop);
    consoleGroupSpy = vi.spyOn(console, "group").mockImplementation(noop);
    consoleGroupEndSpy = vi.spyOn(console, "groupEnd").mockImplementation(noop);
  });

  afterEach(() => {
    router.stop();
    vi.restoreAllMocks();
  });

  describe("Basic Functionality", () => {
    beforeEach(() => {
      router.usePlugin(loggerPluginFactory());
    });

    it("should log router start event", async () => {
      await router.start("/");

      expect(loggerSpy).toHaveBeenCalledWith("[logger-plugin] Router started");
    });

    it("should log router stop event", async () => {
      await router.start("/");
      loggerSpy.mockClear();

      router.stop();

      expect(loggerSpy).toHaveBeenCalledWith("[logger-plugin] Router stopped");
    });

    it("should log transition start with route names", async () => {
      await router.start("/");
      loggerSpy.mockClear();

      await router.navigate("users");

      expect(loggerSpy).toHaveBeenCalledWith(
        "[logger-plugin] Transition: home → users",
        expect.objectContaining({
          from: expect.objectContaining({ name: "home" }),
          to: expect.objectContaining({ name: "users" }),
        }),
      );
    });

    it("should log transition success", async () => {
      await router.start("/");
      loggerSpy.mockClear();

      await router.navigate("users");

      expect(loggerSpy).toHaveBeenCalledWith(
        expect.stringContaining("[logger-plugin] Transition success"),
        expect.any(Object),
      );
    });

    it("should log transition error when route not found", async () => {
      await router.start("/");
      errorSpy.mockClear();

      await expect(
        router.navigate("nonexistent", {}, undefined, {}),
      ).rejects.toMatchObject({ code: errorCodes.ROUTE_NOT_FOUND });

      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining("[logger-plugin] Transition error"),
        expect.any(Object),
      );
    });

    it("should log transition cancel", async () => {
      vi.useFakeTimers();

      await router.start("/");
      warnSpy.mockClear();

      lifecycle.addActivateGuard("users", () => (_toState, _fromState) => {
        return new Promise<boolean>((resolve) =>
          setTimeout(() => {
            resolve(true);
          }, 200),
        );
      });

      // Start navigation (guard keeps it pending)
      const navPromise = router.navigate("users");

      // Stop router after transition starts
      setTimeout(() => {
        router.stop();
      }, 10);

      await vi.runAllTimersAsync();

      // Wait for the promise to reject
      try {
        await navPromise;
      } catch {
        // Expected TRANSITION_CANCELLED error
      }

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("[logger-plugin] Transition cancelled"),
        expect.any(Object),
      );

      vi.useRealTimers();
    });

    it("should format route name as (none) when fromState is undefined", async () => {
      await router.start("/");

      expect(loggerSpy).toHaveBeenCalledWith(
        "[logger-plugin] Transition: (none) → home",
        expect.objectContaining({
          from: undefined,
          to: expect.objectContaining({ name: "home" }),
        }),
      );
    });
  });

  describe("Console Groups", () => {
    it("should open group on transition start", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");

      await router.navigate("users");

      expect(consoleGroupSpy).toHaveBeenCalledWith("Router transition");
    });

    it("should close group on transition success", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");

      await router.navigate("users");

      expect(consoleGroupEndSpy).toHaveBeenCalled();
    });

    it("should close group on transition error", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      try {
        await router.navigate("nonexistent");
      } catch {
        // Expected error
      }

      expect(consoleGroupEndSpy).toHaveBeenCalled();
    });

    it("closes the group when the console cannot print the error", async () => {
      const { proxy, revoke } = Proxy.revocable({}, {});

      revoke();
      errorSpy.mockImplementation((...line: unknown[]) => {
        format(...line);
      });
      lifecycle.addActivateGuard("admin", () => () => {
        throw new Error("application", { cause: proxy });
      });
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      consoleGroupEndSpy.mockClear();

      await expect(router.navigate("admin")).rejects.toThrow("application");

      expect(consoleGroupEndSpy).toHaveBeenCalledTimes(1);
    });

    it("should close group on transition cancel", async () => {
      lifecycle.addDeactivateGuard("home", () => () => false);
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      try {
        await router.navigate("users");
      } catch {
        // Expected error
      }

      expect(consoleGroupEndSpy).toHaveBeenCalled();
    });

    it("should close any open group on router stop", async () => {
      vi.useFakeTimers();

      router.usePlugin(loggerPluginFactory());

      await router.start("/");

      lifecycle.addActivateGuard("users", () => (_toState, _fromState) => {
        return new Promise<boolean>((resolve) =>
          setTimeout(() => {
            resolve(true);
          }, 200),
        );
      });

      const navPromise = router.navigate("users");

      setTimeout(() => {
        consoleGroupEndSpy.mockClear();
        router.stop();
      }, 10);

      await vi.runAllTimersAsync();

      expect(consoleGroupEndSpy).toHaveBeenCalled();

      // Clean up the pending promise
      try {
        await navPromise;
      } catch {
        // Expected error
      }

      vi.useRealTimers();
    });

    it("should not open multiple groups for same transition", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      consoleGroupSpy.mockClear(); // Clear calls from start

      await router.navigate("users");

      // Group should be opened once for this navigation
      expect(consoleGroupSpy).toHaveBeenCalledTimes(1);
    });

    it("should auto-detect console.group support", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");

      await router.navigate("users");

      // Should use groups if available
      expect(consoleGroupSpy).toHaveBeenCalled();
    });

    it("should NOT open a group at level 'none' (#794)", async () => {
      router.usePlugin(loggerPluginFactory({ level: "none" }));
      await router.start("/");

      await router.navigate("users");
      await router.navigate("admin");

      // A console.group is itself console output — at level "none" the plugin
      // must be completely silent, with no empty expandable groups.
      expect(consoleGroupSpy).not.toHaveBeenCalled();
    });

    it("should NOT open a group at level 'errors' (#794)", async () => {
      router.usePlugin(loggerPluginFactory({ level: "errors" }));
      await router.start("/");

      await router.navigate("users");

      // Transition logging is gated off; the group must be too.
      expect(consoleGroupSpy).not.toHaveBeenCalled();
    });
  });

  describe("Edge Cases", () => {
    it("should handle missing console object gracefully", () => {
      const originalConsole = globalThis.console;

      delete (globalThis as any).console;

      router.usePlugin(loggerPluginFactory());

      expect(() => router.start("/")).not.toThrow();

      globalThis.console = originalConsole;
    });

    it("should handle rapid transitions correctly", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");

      await router.navigate("users", {}, undefined, {});
      await router.navigate("admin", {}, undefined, {});

      expect(consoleGroupEndSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    });

    it("should cleanup on teardown", async () => {
      vi.useFakeTimers();

      const unsubscribe = router.usePlugin(loggerPluginFactory());

      await router.start("/");

      lifecycle.addActivateGuard("users", () => (_toState, _fromState) => {
        return new Promise<boolean>((resolve) =>
          setTimeout(() => {
            resolve(true);
          }, 200),
        );
      });

      const navPromise = router.navigate("users");

      setTimeout(() => {
        consoleGroupEndSpy.mockClear();
        unsubscribe();
      }, 10);

      await vi.runAllTimersAsync();

      expect(consoleGroupEndSpy).toHaveBeenCalled();

      // Clean up the pending promise
      try {
        await navPromise;
      } catch {
        // Expected error
      }

      vi.useRealTimers();
    });
  });

  describe("Integration with Router", () => {
    it("should work with multiple plugins", async () => {
      const customPlugin = () => () => ({
        onStart: vi.fn(),
        onTransitionSuccess: vi.fn(),
      });

      router.usePlugin(customPlugin());
      router.usePlugin(loggerPluginFactory());

      await router.start("/");

      await router.navigate("users");

      expect(loggerSpy).toHaveBeenCalled();
    });

    it("should log nested route transitions", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      loggerSpy.mockClear();

      await router.navigate("users.view", { id: "123" });

      expect(loggerSpy).toHaveBeenCalledWith(
        expect.stringContaining("[logger-plugin]"),
        expect.any(Object),
      );
    });

    it("should log transitions with parameters", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      loggerSpy.mockClear();

      await router.navigate("users.view", { id: "42" });

      const calls = loggerSpy.mock.calls;
      const transitionCall = calls.find((call: unknown[]) =>
        (call[0] as string).includes("Transition:"),
      );

      expect(transitionCall).toBeDefined();
      expect(transitionCall?.[1]).toMatchObject({
        to: expect.objectContaining({
          params: expect.objectContaining({ id: "42" }),
        }),
      });
    });

    it("should handle router restart", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      router.stop();
      loggerSpy.mockClear();

      await router.start("/");

      expect(loggerSpy).toHaveBeenCalledWith("[logger-plugin] Router started");
    });
  });

  describe("Params Diff Feature", () => {
    it("should show params diff when navigating within same route (default behavior)", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      loggerSpy.mockClear();

      await router.navigate("users.view", { id: "123" });
      loggerSpy.mockClear();

      await router.navigate("users.view", { id: "456" });

      expect(loggerSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          '[logger-plugin]  params Changed: { id: "123" → "456" }',
        ),
      );
    });

    it("shows a search diff when only the query changes within a route (RFC-4 M2 / #1548)", async () => {
      // A declared query param so the path differs between the two navigations
      // (a same-path query-only change would dedupe as SAME_STATES).
      const r = createRouter(
        [
          { name: "home", path: "/" },
          { name: "search", path: "/search?sort" },
        ],
        { defaultRoute: "home" },
      );

      r.usePlugin(loggerPluginFactory());
      await r.start("/");
      await r.navigate("search", {}, { sort: "asc" });
      loggerSpy.mockClear();

      await r.navigate("search", {}, { sort: "desc" });

      expect(loggerSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          '[logger-plugin]  search Changed: { sort: "asc" → "desc" }',
        ),
      );

      r.stop();
    });

    it("should not show diff when navigating to different route", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      loggerSpy.mockClear();

      await router.navigate("users.view", { id: "123" });
      loggerSpy.mockClear();

      await router.navigate("admin");

      const calls = loggerSpy.mock.calls.map(
        (call: unknown[]) => call[0] as string,
      );
      const hasDiff = calls.some((msg: string) => msg.includes("Changed:"));

      expect(hasDiff).toBe(false);
    });

    it("should not show diff when params are identical", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      await router.navigate("users.view", { id: "123" });
      loggerSpy.mockClear();

      await router.navigate("users.view", { id: "123" }, undefined, {
        reload: true,
      });

      const calls = loggerSpy.mock.calls.map(
        (call: unknown[]) => call[0] as string,
      );
      const hasDiff = calls.some(
        (msg: string) =>
          msg.includes("Changed:") ||
          msg.includes("Added:") ||
          msg.includes("Removed:"),
      );

      expect(hasDiff).toBe(false);
    });
  });

  describe("Backward Compatibility", () => {
    it("should work with default loggerPluginFactory", async () => {
      router.usePlugin(loggerPluginFactory());

      await router.start("/");

      expect(loggerSpy).toHaveBeenCalledWith("[logger-plugin] Router started");
    });

    it("should maintain behavior for default usage", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      loggerSpy.mockClear();
      consoleGroupSpy.mockClear();

      await router.navigate("users");

      // Should log transition
      expect(loggerSpy).toHaveBeenCalled();
      // Should use groups
      expect(consoleGroupSpy).toHaveBeenCalled();
      // Should close group
      expect(consoleGroupEndSpy).toHaveBeenCalled();
    });
  });

  describe("onTransitionLeaveApprove hook", () => {
    it("should have onTransitionLeaveApprove in the plugin object", () => {
      const plugin = loggerPluginFactory()(createRouter(), null as any);

      expect(typeof plugin.onTransitionLeaveApprove).toBe("function");
    });

    it("should log leave-approved when hook is invoked directly", () => {
      const plugin = loggerPluginFactory()(createRouter(), null as any);
      const toState = { name: "users", params: {}, path: "/users" } as any;
      const fromState = { name: "home", params: {}, path: "/" } as any;

      plugin.onTransitionLeaveApprove!(toState, fromState);

      expect(loggerSpy).toHaveBeenCalledWith(
        "[logger-plugin] Leave approved",
        expect.objectContaining({
          to: expect.objectContaining({ name: "users" }),
          from: expect.objectContaining({ name: "home" }),
        }),
      );
    });

    it("should not log leave-approved when level is none", () => {
      const plugin = loggerPluginFactory({ level: "none" })(
        createRouter(),
        null as any,
      );
      const toState = { name: "users", params: {}, path: "/users" } as any;
      const fromState = { name: "home", params: {}, path: "/" } as any;

      plugin.onTransitionLeaveApprove!(toState, fromState);

      const leaveApprovedCalls = loggerSpy.mock.calls.filter(
        (call: unknown[]) => (call[0] as string).includes("Leave approved"),
      );

      expect(leaveApprovedCalls).toHaveLength(0);
    });

    it("should not log leave-approved when level is errors", () => {
      const plugin = loggerPluginFactory({ level: "errors" })(
        createRouter(),
        null as any,
      );
      const toState = { name: "users", params: {}, path: "/users" } as any;
      const fromState = { name: "home", params: {}, path: "/" } as any;

      plugin.onTransitionLeaveApprove!(toState, fromState);

      const leaveApprovedCalls = loggerSpy.mock.calls.filter(
        (call: unknown[]) => (call[0] as string).includes("Leave approved"),
      );

      expect(leaveApprovedCalls).toHaveLength(0);
    });

    it("should record perf mark for leave-approved when usePerformanceMarks is true", () => {
      const perfMarkSpy = vi.spyOn(performance, "mark");
      const plugin = loggerPluginFactory({ usePerformanceMarks: true })(
        createRouter(),
        null as any,
      );
      const toState = { name: "users", params: {}, path: "/users" } as any;
      const fromState = { name: "home", params: {}, path: "/" } as any;

      plugin.onTransitionStart!(toState, fromState);
      perfMarkSpy.mockClear();

      plugin.onTransitionLeaveApprove!(toState, fromState);

      expect(perfMarkSpy).toHaveBeenCalledWith(
        expect.stringContaining("router:leave-approved:"),
      );
    });

    it("should pass toState and fromState to the hook correctly", () => {
      const plugin = loggerPluginFactory()(createRouter(), null as any);
      const toState = { name: "users", params: {}, path: "/users" } as any;
      const fromState = { name: "home", params: {}, path: "/" } as any;

      plugin.onTransitionLeaveApprove!(toState, fromState);

      expect(loggerSpy).toHaveBeenCalledWith("[logger-plugin] Leave approved", {
        to: toState,
        from: fromState,
      });
    });
  });

  describe("usePerformanceMarks:false", () => {
    let perfMarkSpy: ReturnType<typeof vi.spyOn>;
    let perfMeasureSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      perfMarkSpy = vi.spyOn(performance, "mark");
      perfMeasureSpy = vi.spyOn(performance, "measure");
    });

    it("should NOT call performance.mark when usePerformanceMarks is false (default)", async () => {
      router.usePlugin(loggerPluginFactory({ usePerformanceMarks: false }));
      await router.start("/");
      perfMarkSpy.mockClear();
      perfMeasureSpy.mockClear();

      await router.navigate("users");

      expect(perfMarkSpy).not.toHaveBeenCalledWith(
        expect.stringContaining("router:transition"),
      );
      expect(perfMeasureSpy).not.toHaveBeenCalledWith(
        expect.stringContaining("router:transition"),
      );
    });

    it("should NOT call performance.mark on error when usePerformanceMarks is false", async () => {
      router.usePlugin(loggerPluginFactory({ usePerformanceMarks: false }));
      await router.start("/");
      perfMarkSpy.mockClear();
      perfMeasureSpy.mockClear();

      try {
        await router.navigate("nonexistent");
      } catch {
        // Expected error
      }

      expect(perfMarkSpy).not.toHaveBeenCalledWith(
        expect.stringContaining("router:transition"),
      );
    });
  });

  describe("out-of-band terminal on a cleared slot (#793)", () => {
    let perfMarkSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      perfMarkSpy = vi.spyOn(performance, "mark");
    });

    it("does not create an empty-label error mark or warn on ROUTE_NOT_FOUND after a successful transition", async () => {
      router.usePlugin(loggerPluginFactory({ usePerformanceMarks: true }));
      await router.start("/");
      // A successful transition clears the perf slot (#startMarkName = "").
      await router.navigate("users");

      perfMarkSpy.mockClear();
      warnSpy.mockClear();

      // The not-found error is an out-of-band terminal with no preceding start.
      await expect(router.navigate("nonexistent")).rejects.toMatchObject({
        code: errorCodes.ROUTE_NOT_FOUND,
      });

      expect(perfMarkSpy).not.toHaveBeenCalledWith("router:transition-error:");
      expect(warnSpy).not.toHaveBeenCalledWith(
        expect.stringContaining("Failed to create performance measure"),
        expect.anything(),
      );
    });

    it("logs a guard-redirect as a single cancel, with no trailing error (#1609)", async () => {
      // Classic guard-redirect: the guard navigates elsewhere and returns false.
      // Core USED TO emit a double terminal for that one redirect — the guard's
      // `CANNOT_ACTIVATE` was reported after the redirect target had already
      // committed, so the logger saw `[START, CANCEL, START, SUCCESS, ERROR]`
      // and had to survive an out-of-band error on a cleared perf slot. #1609
      // removed the stale report at the source: a navigation that is no longer
      // the one in flight is a cancellation, and cancellations are not reported.
      lifecycle.addActivateGuard("users", () => () => {
        void router.navigate("admin");

        return false;
      });
      router.usePlugin(loggerPluginFactory({ usePerformanceMarks: true }));
      await router.start("/");

      perfMarkSpy.mockClear();
      warnSpy.mockClear();
      errorSpy.mockClear();

      await expect(router.navigate("users")).rejects.toMatchObject({
        code: errorCodes.TRANSITION_CANCELLED,
      });

      // Let the redirect target's success settle.
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(router.getState()?.name).toBe("admin");
      // The superseded navigation produces no error output at all — a regression
      // to the double terminal shows up here first.
      expect(errorSpy).not.toHaveBeenCalledWith(
        expect.stringContaining("Transition error"),
        expect.anything(),
      );
      expect(perfMarkSpy).not.toHaveBeenCalledWith("router:transition-error:");
      expect(warnSpy).not.toHaveBeenCalledWith(
        expect.stringContaining("Failed to create performance measure"),
        expect.anything(),
      );
    });
  });

  describe("what names a failure in the error line (#3088)", () => {
    const THROWN: readonly (readonly [
      label: string,
      thrown: Error,
      name: string,
    ])[] = [
      [
        "an Error that carries no code: its name",
        new TypeError("Failed to fetch"),
        "TypeError",
      ],
      [
        "an Error with a string code of its own: that code",
        Object.assign(new Error("connect"), { code: "ECONNREFUSED" }),
        "ECONNREFUSED",
      ],
      [
        "an AbortError, whose code is a number: its name",
        new DOMException("aborted", "AbortError"),
        "AbortError",
      ],
      [
        "an Error whose code cannot be read: its name",
        Object.defineProperty(new TypeError("trapped"), "code", {
          get: (): never => {
            throw new Error("the code getter");
          },
        }),
        "TypeError",
      ],
    ];

    /** The first argument of each error line the plugin wrote. */
    const errorLines = (): unknown[] =>
      (errorSpy.mock.calls as unknown[][])
        .map(([line]) => line)
        .filter((line) => String(line).startsWith("[logger-plugin]"));

    beforeEach(async () => {
      router.usePlugin(loggerPluginFactory({ showTiming: false }));
      await router.start("/");
    });

    it("the table registers its cells", () => {
      expect(THROWN).toHaveLength(4);
    });

    it.each(THROWN)(
      "%s, and its group closes",
      async (_label, thrown, name) => {
        lifecycle.addActivateGuard("admin", () => () => {
          throw thrown;
        });

        await expect(router.navigate("admin")).rejects.toBe(thrown);

        expect(errorLines()).toStrictEqual([
          `[logger-plugin] Transition error: ${name}`,
        ]);
        expect(consoleGroupEndSpy).toHaveBeenCalledTimes(
          consoleGroupSpy.mock.calls.length,
        );
      },
    );

    it("the router's own refusal: its code", async () => {
      lifecycle.addActivateGuard("admin", () => () => false);

      await expect(router.navigate("admin")).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });

      expect(errorLines()).toStrictEqual([
        "[logger-plugin] Transition error: CANNOT_ACTIVATE",
      ]);
    });
  });

  describe("perf entry accumulation (#795)", () => {
    afterEach(() => {
      performance.clearMarks();
      performance.clearMeasures();
    });

    it("clears its own marks/measures so the User Timing buffer stays bounded across navigations", async () => {
      performance.clearMarks();
      performance.clearMeasures();

      router.usePlugin(loggerPluginFactory({ usePerformanceMarks: true }));
      await router.start("/");

      const N = 30;

      for (let i = 0; i < N; i++) {
        await router.navigate(i % 2 ? "users" : "admin");
      }

      const routerMarks = performance
        .getEntriesByType("mark")
        .filter((entry) => entry.name.startsWith("router:"));
      const routerMeasures = performance
        .getEntriesByType("measure")
        .filter((entry) => entry.name.startsWith("router:"));

      // Pre-fix this grows ~3 marks + 1 measure per navigation (~94 / ~31 for
      // N=30). Post-fix only the standalone `router:start` mark survives until
      // the router stops — everything else is cleared by name as it terminates.
      expect(routerMarks.length).toBeLessThanOrEqual(4);
      expect(routerMeasures.length).toBeLessThanOrEqual(1);
    });
  });

  describe("Multiple error codes", () => {
    it("should log CANNOT_ACTIVATE error code", async () => {
      lifecycle.addActivateGuard("users", () => () => false);
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      errorSpy.mockClear();

      try {
        await router.navigate("users");
      } catch {
        // Expected error
      }

      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining("CANNOT_ACTIVATE"),
        expect.any(Object),
      );
    });

    it("should log CANNOT_DEACTIVATE error code", async () => {
      lifecycle.addDeactivateGuard("home", () => () => false);
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      errorSpy.mockClear();

      try {
        await router.navigate("users");
      } catch {
        // Expected error
      }

      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining("CANNOT_DEACTIVATE"),
        expect.any(Object),
      );
    });

    it("should log SAME_STATES error code when navigating to same state", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      errorSpy.mockClear();

      try {
        await router.navigate("home");
      } catch {
        // Expected SAME_STATES error
      }

      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining("SAME_STATES"),
        expect.any(Object),
      );
    });
  });

  describe("Unknown options key", () => {
    it("should not throw when factory receives unknown options key", () => {
      expect(() => {
        loggerPluginFactory({
          level: "all",
          // @ts-expect-error — testing unknown key at runtime
          unknownKey: true,
        });
      }).not.toThrow();
    });

    it("should not throw when factory receives multiple unknown options keys", () => {
      expect(() => {
        loggerPluginFactory({
          // @ts-expect-error — testing unknown keys at runtime
          foo: "bar",
          baz: 123,
        });
      }).not.toThrow();
    });
  });

  describe("Params diff with complex nested objects", () => {
    it("should detect diff when nested object references change", async () => {
      router.usePlugin(loggerPluginFactory({ showParamsDiff: true }));
      await router.start("/");

      await router.navigate("users.view", { id: "123" });
      loggerSpy.mockClear();

      await router.navigate("users.view", { id: "456" });

      const calls = loggerSpy.mock.calls.map(
        (call: unknown[]) => call[0] as string,
      );
      const hasDiff = calls.some((msg: string) => msg.includes("Changed:"));

      expect(hasDiff).toBe(true);
    });
  });

  describe("Stress Testing", () => {
    it("should handle 100 transitions without errors", async () => {
      router.usePlugin(loggerPluginFactory());
      await router.start("/");
      for (let i = 0; i < 100; i++) {
        await router.navigate(i % 2 ? "users" : "admin");
      }

      expect(() => router.getState()).not.toThrow();
    });
  });

  describe("Configuration Options", () => {
    describe("level option", () => {
      it("should not log anything when level is 'none'", async () => {
        router.usePlugin(loggerPluginFactory({ level: "none" }));
        await router.start("/");

        expect(loggerSpy).not.toHaveBeenCalled();

        await router.navigate("users");

        expect(loggerSpy).not.toHaveBeenCalled();
        expect(warnSpy).not.toHaveBeenCalled();
      });

      it("should not log errors when level is 'none'", async () => {
        router.usePlugin(loggerPluginFactory({ level: "none" }));
        await router.start("/");
        errorSpy.mockClear();
        try {
          await router.navigate("nonexistent");
        } catch {
          // Expected error
        }

        expect(errorSpy).not.toHaveBeenCalled();
      });

      it("should not log cancel when level is 'none'", async () => {
        vi.useFakeTimers();

        router.usePlugin(loggerPluginFactory({ level: "none" }));
        await router.start("/");
        warnSpy.mockClear();

        lifecycle.addActivateGuard("users", () => (_toState, _fromState) => {
          return new Promise<boolean>((resolve) =>
            setTimeout(() => {
              resolve(true);
            }, 200),
          );
        });

        const navPromise = router.navigate("users");

        setTimeout(() => {
          router.stop();
        }, 10);

        await vi.runAllTimersAsync();

        try {
          await navPromise;
        } catch {
          // Expected TRANSITION_CANCELLED error
        }

        expect(warnSpy).not.toHaveBeenCalled();

        await router.start("/");
        vi.useRealTimers();
      });

      it("should not log cancel when level is 'errors'", async () => {
        vi.useFakeTimers();

        router.usePlugin(loggerPluginFactory({ level: "errors" }));
        await router.start("/");
        warnSpy.mockClear();

        lifecycle.addActivateGuard("users", () => (_toState, _fromState) => {
          return new Promise<boolean>((resolve) =>
            setTimeout(() => {
              resolve(true);
            }, 200),
          );
        });

        const navPromise = router.navigate("users");

        setTimeout(() => {
          router.stop();
        }, 10);

        await vi.runAllTimersAsync();

        try {
          await navPromise;
        } catch {
          // Expected TRANSITION_CANCELLED error
        }

        expect(warnSpy).not.toHaveBeenCalled();

        await router.start("/");
        vi.useRealTimers();
      });

      it("should log only errors when level is 'errors'", async () => {
        router.usePlugin(loggerPluginFactory({ level: "errors" }));
        await router.start("/");

        expect(loggerSpy).not.toHaveBeenCalled();

        await router.navigate("users");

        expect(loggerSpy).not.toHaveBeenCalled();

        try {
          await router.navigate("nonexistent");
        } catch {
          // Expected error
        }

        expect(errorSpy).toHaveBeenCalled();
      });

      it("should log transitions but not lifecycle when level is 'transitions'", async () => {
        router.usePlugin(loggerPluginFactory({ level: "transitions" }));
        await router.start("/");
        loggerSpy.mockClear();

        await router.navigate("users");

        expect(loggerSpy).toHaveBeenCalledWith(
          expect.stringContaining("[logger-plugin] Transition:"),
          expect.any(Object),
        );
      });
    });

    describe("showTiming option", () => {
      it("should not show timing when showTiming is false", async () => {
        router.usePlugin(loggerPluginFactory({ showTiming: false }));
        await router.start("/");
        loggerSpy.mockClear();

        await router.navigate("users");

        const successCall = loggerSpy.mock.calls.find((call: unknown[]) =>
          (call[0] as string).includes("Transition success"),
        );

        expect(successCall?.[0]).not.toMatch(/\(\d+/);
      });

      it("should not show timing on cancel when showTiming is false", async () => {
        vi.useFakeTimers();

        router.usePlugin(loggerPluginFactory({ showTiming: false }));
        await router.start("/");
        warnSpy.mockClear();

        lifecycle.addActivateGuard("users", () => (_toState, _fromState) => {
          return new Promise<boolean>((resolve) =>
            setTimeout(() => {
              resolve(true);
            }, 200),
          );
        });

        const navPromise = router.navigate("users");

        setTimeout(() => {
          router.stop();
        }, 10);

        await vi.runAllTimersAsync();

        try {
          await navPromise;
        } catch {
          // Expected TRANSITION_CANCELLED error
        }

        const cancelCall = warnSpy.mock.calls.find((call: unknown[]) =>
          (call[0] as string).includes("Transition cancelled"),
        );

        expect(cancelCall?.[0]).not.toMatch(/\(\d+/);

        vi.useRealTimers();
      });

      it("should not show timing on error when showTiming is false", async () => {
        router.usePlugin(loggerPluginFactory({ showTiming: false }));
        await router.start("/");
        errorSpy.mockClear();

        await expect(
          router.navigate("nonexistent", {}, undefined, {}),
        ).rejects.toMatchObject({ code: errorCodes.ROUTE_NOT_FOUND });

        const errorCall = errorSpy.mock.calls.find((call: unknown[]) =>
          (call[0] as string).includes("Transition error"),
        );

        expect(errorCall?.[0]).not.toMatch(/\(\d+/);
      });

      it("should show timing when showTiming is true (default)", async () => {
        router.usePlugin(loggerPluginFactory({ showTiming: true }));
        await router.start("/");
        loggerSpy.mockClear();

        await router.navigate("users");

        const successCall = loggerSpy.mock.calls.find((call: unknown[]) =>
          (call[0] as string).includes("Transition success"),
        );

        expect(successCall?.[0]).toMatch(/\(\d+/);
      });
    });

    describe("showParamsDiff option", () => {
      it("should not show params diff when showParamsDiff is false", async () => {
        router.usePlugin(loggerPluginFactory({ showParamsDiff: false }));
        await router.start("/");
        await router.navigate("users.view", { id: "123" });
        loggerSpy.mockClear();

        await router.navigate("users.view", { id: "456" });

        const calls = loggerSpy.mock.calls.map(
          (call: unknown[]) => call[0] as string,
        );
        const hasDiff = calls.some((msg: string) => msg.includes("Changed:"));

        expect(hasDiff).toBe(false);
      });
    });

    describe("context option", () => {
      it("should use custom context", async () => {
        router.usePlugin(loggerPluginFactory({ context: "my-router" }));
        await router.start("/");

        expect(loggerSpy).toHaveBeenCalledWith("[my-router] Router started");
      });
    });

    describe("usePerformanceMarks option", () => {
      let perfMarkSpy: ReturnType<typeof vi.spyOn>;
      let perfMeasureSpy: ReturnType<typeof vi.spyOn>;

      beforeEach(() => {
        perfMarkSpy = vi.spyOn(performance, "mark");
        perfMeasureSpy = vi.spyOn(performance, "measure");
      });

      it("should create perf marks on successful transition", async () => {
        router.usePlugin(loggerPluginFactory({ usePerformanceMarks: true }));
        await router.start("/");
        perfMarkSpy.mockClear();
        perfMeasureSpy.mockClear();

        await router.navigate("users");

        expect(perfMarkSpy).toHaveBeenCalledWith(
          expect.stringContaining("router:transition-start:"),
        );
        expect(perfMarkSpy).toHaveBeenCalledWith(
          expect.stringContaining("router:transition-end:"),
        );
        expect(perfMeasureSpy).toHaveBeenCalledWith(
          expect.stringContaining("router:transition:"),
          expect.stringContaining("router:transition-start:"),
          expect.stringContaining("router:transition-end:"),
        );
      });

      it("should create perf marks on cancelled transition", async () => {
        lifecycle.addActivateGuard(
          "users",
          () => (_to, _from, signal) =>
            new Promise<boolean>((_resolve, reject) => {
              signal?.addEventListener(
                "abort",
                () => {
                  reject(signal.reason);
                },
                {
                  once: true,
                },
              );
            }),
        );
        router.usePlugin(loggerPluginFactory({ usePerformanceMarks: true }));
        await router.start("/");
        perfMarkSpy.mockClear();
        perfMeasureSpy.mockClear();

        const navPromise = router.navigate("users");

        await router.navigate("admin");

        try {
          await navPromise;
        } catch {
          // Expected TRANSITION_CANCELLED
        }

        expect(perfMarkSpy).toHaveBeenCalledWith(
          expect.stringContaining("router:transition-cancel:"),
        );
        expect(perfMeasureSpy).toHaveBeenCalledWith(
          expect.stringContaining("router:transition-cancelled:"),
          expect.stringContaining("router:transition-start:"),
          expect.stringContaining("router:transition-cancel:"),
        );
      });

      it("should create perf marks on errored transition", async () => {
        lifecycle.addDeactivateGuard("home", () => () => false);
        router.usePlugin(loggerPluginFactory({ usePerformanceMarks: true }));
        await router.start("/");
        perfMarkSpy.mockClear();
        perfMeasureSpy.mockClear();

        try {
          await router.navigate("users");
        } catch {
          // Expected TRANSITION_CANCELLED error
        }

        expect(perfMarkSpy).toHaveBeenCalledWith(
          expect.stringContaining("router:transition-error:"),
        );
        expect(perfMeasureSpy).toHaveBeenCalledWith(
          expect.stringContaining("router:transition-failed:"),
          expect.stringContaining("router:transition-start:"),
          expect.stringContaining("router:transition-error:"),
        );
      });
    });
  });
});
