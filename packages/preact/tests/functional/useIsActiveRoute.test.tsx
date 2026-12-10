import { errorCodes } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { createActiveRouteSource } from "@real-router/sources";
import { act, renderHook } from "@testing-library/preact";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { RouterProvider } from "@real-router/preact";

import { useIsActiveRoute } from "../../src/hooks/useIsActiveRoute";
import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { FunctionComponent } from "preact";

const wrapper: FunctionComponent<{ router: Router }> = ({
  children,
  router,
}) => <RouterProvider router={router}>{children}</RouterProvider>;

describe("useIsActiveRoute", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/users/123");
  });

  afterEach(() => {
    router.stop();
  });

  it("should check if route is active", () => {
    const { result } = renderHook(
      () => useIsActiveRoute("users.view", { id: "123" }),
      { wrapper: (props) => wrapper({ ...props, router }) },
    );

    expect(result.current).toBe(true);
  });

  it("a default useIsActiveRoute uses the shared name-selector fast path, NOT a per-instance createActiveRouteSource (#1249)", () => {
    // #1249 — a default-options call (no params, non-strict, ignoreQueryParams,
    // no hash) resolves active state through the per-router
    // `createActiveNameSelector` (ONE shared `router.subscribe` for any number
    // of distinct-name links) instead of a per-instance `createActiveRouteSource`.
    // Direct port of svelte (#1101) / angular (#1104) / react (#1248).
    //
    // Discriminator: the canonical undefined-params slow-path source is still
    // UNBUILT after the hook mounts → building it now is a cache MISS →
    // `router.isActiveRoute` is called (a pre-#1249 HIT would NOT re-run it).
    renderHook(() => useIsActiveRoute("users"), {
      wrapper: (props) => wrapper({ ...props, router }),
    });

    const isActiveRouteSpy = vi.spyOn(router, "isActiveRoute");

    createActiveRouteSource(router, "users", undefined, undefined, {
      strict: false,
      ignoreQueryParams: true,
    });

    expect(isActiveRouteSpy).toHaveBeenCalled();
  });

  it("an empty routeName is inactive — agrees with router.isActiveRoute('') (#1427)", () => {
    // #1427 — an empty `routeName` is a misuse (matches no route). The canonical
    // answer is `router.isActiveRoute("") === false`, and the hook must agree.
    // The default-options fast-path predicate lacked the `routeName !== ""` guard,
    // so "" took the name-selector fast path where `selector.isActive("") === true`
    // (the root is every route's ancestor) and the hook wrongly reported active.
    // The shared `createActiveSource` builder carries the guard, routing "" to the
    // slow path whose snapshot is `router.isActiveRoute("")`.
    expect(router.isActiveRoute("")).toBe(false);

    const { result } = renderHook(() => useIsActiveRoute(""), {
      wrapper: (props) => wrapper({ ...props, router }),
    });

    expect(result.current).toBe(false);
  });

  it("should handle non-strict mode", () => {
    const { result } = renderHook(
      () => useIsActiveRoute("users", {}, undefined, false),
      {
        wrapper: (props) => wrapper({ ...props, router }),
      },
    );

    expect(result.current).toBe(true);
  });

  it("should handle strict mode", () => {
    const { result } = renderHook(
      () => useIsActiveRoute("users", {}, undefined, true),
      {
        wrapper: (props) => wrapper({ ...props, router }),
      },
    );

    expect(result.current).toBe(false);
  });

  it("asks core on every navigation and re-renders only on a changed answer (#2947)", async () => {
    // A link to a forwarding route can flip on a navigation between routes its
    // name is not related to, so the source asks core each time; an unchanged
    // answer reaches no listener.
    const isActiveRouteSpy = vi.spyOn(router, "isActiveRoute");
    let hookRuns = 0;

    const { result } = renderHook(
      () => {
        hookRuns++;

        return useIsActiveRoute("users.view", { id: "123" });
      },
      { wrapper: (props) => wrapper({ ...props, router }) },
    );

    const step = async (target: string) => {
      const askedBefore = isActiveRouteSpy.mock.calls.length;
      const runsBefore = hookRuns;

      await act(async () => {
        await router.navigate(target);
      });

      return {
        asked: isActiveRouteSpy.mock.calls.length - askedBefore,
        rerendered: hookRuns > runsBefore,
        active: result.current,
      };
    };

    // users.view → home flips the answer; home → about leaves it false.
    expect({
      leaving: await step("home"),
      unrelated: await step("about"),
    }).toStrictEqual({
      leaving: { asked: 1, rerendered: true, active: false },
      unrelated: { asked: 1, rerendered: false, active: false },
    });
  });

  describe("Optimization and parameters", () => {
    it("should update when activeStrict changes and router navigates", async () => {
      const { result, rerender } = renderHook(
        ({ strict }: { strict: boolean }) =>
          useIsActiveRoute("users", {}, undefined, strict),
        {
          wrapper: (props) => wrapper({ ...props, router }),
          initialProps: { strict: false },
        },
      );

      expect(result.current).toBe(true);

      rerender({ strict: true });

      await act(async () => {
        await router.navigate("home");
      });
      await act(async () => {
        await router.navigate("users.view", { id: "123" });
      });

      expect(result.current).toBe(false);

      rerender({ strict: false });
      await act(async () => {
        await router.navigate("home");
      });
      await act(async () => {
        await router.navigate("users.view", { id: "123" });
      });

      expect(result.current).toBe(true);
    });

    it("should handle complex route parameters correctly", async () => {
      getRoutesApi(router).add([{ name: "complex", path: "/complex" }]);

      const complexParams = {
        filter: "active",
        sort: "date",
        page: 1,
        // A primitive array is a valid route-param value (SearchParamValue) and
        // compares by CONTENT (areParamValuesEqual). A nested object is NOT a
        // valid param value (M2 params are primitives / primitive arrays) and
        // would compare by reference — fragile across adapters.
        tags: [1, 2],
      };

      // `/complex` has no path params and these keys are undeclared, so they
      // don't render to the URL — both navigations build the same path. `reload`
      // allows the same-URL re-navigation; isActiveRoute still compares the
      // params bag (path/arbitrary channel), which is what this test exercises.
      await act(async () => {
        await router.navigate("complex", complexParams, undefined, {
          reload: true,
        });
      });

      const { result } = renderHook(
        () => useIsActiveRoute("complex", complexParams),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(result.current).toBe(true);

      await act(async () => {
        await router.navigate(
          "complex",
          { ...complexParams, page: 2 },
          undefined,
          {
            reload: true,
          },
        );
      });

      const { result: result2 } = renderHook(
        () => useIsActiveRoute("complex", { ...complexParams, page: 2 }),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(result2.current).toBe(true);
    });

    it("should handle params change dynamically", async () => {
      const { result, rerender } = renderHook(
        ({ params }: { params: Record<string, string> }) =>
          useIsActiveRoute("users.view", params),
        {
          wrapper: (props) => wrapper({ ...props, router }),
          initialProps: { params: { id: "123" } },
        },
      );

      expect(result.current).toBe(true);

      rerender({ params: { id: "456" } });

      await act(async () => {
        await router.navigate("home");
      });
      await act(async () => {
        await router.navigate("users.view", { id: "123" });
      });

      expect(result.current).toBe(false);

      rerender({ params: { id: "123" } });
      await act(async () => {
        await router.navigate("home");
      });
      await act(async () => {
        await router.navigate("users.view", { id: "123" });
      });

      expect(result.current).toBe(true);
    });
  });

  describe("Edge cases with parameters", () => {
    it("should handle empty and undefined parameters", async () => {
      router.stop();
      await router.start("/users/list");

      const { result: emptyParams } = renderHook(
        () => useIsActiveRoute("users.list", {}),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(emptyParams.current).toBe(true);

      const { result: undefinedParams } = renderHook(
        () => useIsActiveRoute("users.list"),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(undefinedParams.current).toBe(true);

      const { result: partialUndefined } = renderHook(
        () => useIsActiveRoute("users.list", { id: undefined }),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(partialUndefined.current).toBe(true);
    });

    it("should handle special characters in parameters", async () => {
      getRoutesApi(router).add([{ name: "search", path: "/search" }]);

      const specialParams = {
        q: "hello#world&test?param=value/path",
        filter: "a&b",
      };

      await act(async () => {
        await router.navigate("search", specialParams);
      });

      const { result } = renderHook(
        () => useIsActiveRoute("search", specialParams),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(result.current).toBe(true);
    });

    it("should handle numeric vs string parameters consistently", async () => {
      const { result: stringParam } = renderHook(
        () => useIsActiveRoute("users.view", { id: "123" }),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(stringParam.current).toBe(true);

      // URL params decode as strings, but a caller commonly passes the number —
      // both print the same path (/users/123), so the hook reports active for
      // either form (#1554, provenance-tolerant comparison in core).
      const { result: numericParam } = renderHook(
        () => useIsActiveRoute("users.view", { id: 123 }),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(numericParam.current).toBe(true);

      // Still discriminating: a genuinely different value is not active.
      const { result: otherParam } = renderHook(
        () => useIsActiveRoute("users.view", { id: 124 }),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(otherParam.current).toBe(false);

      await act(async () => {
        const navErr = await router
          .navigate("users.view", { id: "123" })
          .catch((error: unknown) => error);

        expect(navErr).toMatchObject({ code: errorCodes.SAME_STATES });
      });

      expect(stringParam.current).toBe(true);
      expect(numericParam.current).toBe(true);
      expect(otherParam.current).toBe(false);
    });
  });

  describe("Performance with frequent updates", () => {
    it("should handle 1000 navigation checks efficiently", async () => {
      const { result } = renderHook(
        () => useIsActiveRoute("users.view", { id: "123" }),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      for (let i = 0; i < 1000; i++) {
        await act(async () => {
          await router.navigate(i % 2 === 0 ? "home" : "users.view", {
            id: "123",
          });
        });
      }

      expect(result.current).toBe(true);
    });

    it("should optimize multiple hooks for same route", async () => {
      const hooks = [];

      for (let i = 0; i < 10; i++) {
        hooks.push(
          renderHook(() => useIsActiveRoute("users.view", { id: "123" }), {
            wrapper: (props) => wrapper({ ...props, router }),
          }),
        );
      }

      for (const hook of hooks) {
        expect(hook.result.current).toBe(true);
      }

      await act(async () => {
        await router.navigate("home");
      });

      for (const hook of hooks) {
        expect(hook.result.current).toBe(false);
      }
    });

    it("should handle dynamic routeName changes", () => {
      // Current route is "users.view" (beforeEach started at /users/123).
      // Each row: [routeName prop, expected isActive for "users.view"].
      const cases: [string, boolean][] = [
        ["users", true], // ancestor match (strict=false default)
        ["users.view", true], // exact match
        ["users.list", false], // sibling route
        ["home", false], // unrelated route
        ["about", false], // unrelated route
      ];

      const { result, rerender } = renderHook(
        ({ routeName }: { routeName: string }) =>
          useIsActiveRoute(routeName, { id: "123" }),
        {
          wrapper: (props) => wrapper({ ...props, router }),
          initialProps: { routeName: cases[0][0] },
        },
      );

      for (const [routeName, expected] of cases) {
        rerender({ routeName });

        expect(result.current, `routeName=${routeName}`).toBe(expected);
      }
    });
  });

  describe("Route hierarchy edge cases", () => {
    it("should correctly check parent route with nested active route", async () => {
      getRoutesApi(router).add([
        {
          name: "settings",
          path: "/settings",
          children: [
            {
              name: "profile",
              path: "/profile",
              children: [{ name: "edit", path: "/edit" }],
            },
          ],
        },
      ]);

      await act(async () => {
        await router.navigate("settings.profile.edit");
      });

      const { result: nonStrict } = renderHook(
        () => useIsActiveRoute("settings", {}, undefined, false),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(nonStrict.current).toBe(true);

      const { result: strict } = renderHook(
        () => useIsActiveRoute("settings", {}, undefined, true),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(strict.current).toBe(false);

      const { result: intermediate } = renderHook(
        () => useIsActiveRoute("settings.profile", {}, undefined, false),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(intermediate.current).toBe(true);
    });

    it("should distinguish routes with similar names", async () => {
      getRoutesApi(router).add([
        { name: "user", path: "/user" },
        { name: "user-settings", path: "/user-settings" },
      ]);

      await act(async () => {
        const navErr = await router
          .navigate("users.view", { id: "123" })
          .catch((error: unknown) => error);

        expect(navErr).toMatchObject({ code: errorCodes.SAME_STATES });
      });

      const { result: userRoute } = renderHook(
        () => useIsActiveRoute("user", {}),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(userRoute.current).toBe(false);

      await act(async () => {
        await router.navigate("user");
      });

      expect(userRoute.current).toBe(true);

      const { result: usersRoute } = renderHook(
        () => useIsActiveRoute("users", {}),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(usersRoute.current).toBe(false);
    });

    it("should handle root-level route correctly", async () => {
      getRoutesApi(router).add([{ name: "dashboard", path: "/dashboard" }]);

      await act(async () => {
        await router.navigate("dashboard");
      });

      const { result: dashboardCheck } = renderHook(
        () => useIsActiveRoute("dashboard", {}),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(dashboardCheck.current).toBe(true);

      await act(async () => {
        await router.navigate("users.view", { id: "123" });
      });

      expect(dashboardCheck.current).toBe(false);
    });
  });

  describe("Router synchronization", () => {
    it("should handle check before router start", async () => {
      const newRouter = createTestRouterWithADefaultRouter();

      const { result } = renderHook(
        () => useIsActiveRoute("users.view", { id: "123" }),
        {
          wrapper: (props) => (
            <RouterProvider router={newRouter}>{props.children}</RouterProvider>
          ),
        },
      );

      expect(result.current).toBe(false);

      await act(async () => {
        await newRouter.start("/users/123");
      });

      expect(result.current).toBe(true);

      newRouter.stop();
    });

    it("should handle router stop and restart during operation", async () => {
      await act(async () => {
        router.stop();
        await router.start("/home");
      });

      const { result } = renderHook(
        () => useIsActiveRoute("users.view", { id: "123" }),
        { wrapper: (props) => wrapper({ ...props, router }) },
      );

      expect(result.current).toBe(false);

      await act(async () => {
        await router.navigate("users.view", { id: "123" });
      });

      expect(result.current).toBe(true);

      await act(async () => {
        await router.navigate("home");
      });

      expect(result.current).toBe(false);
    });

    it("should work with different router instances independently", async () => {
      const router1 = createTestRouterWithADefaultRouter();
      const router2 = createTestRouterWithADefaultRouter();

      await router1.start("/users/123");
      await router2.start("/home");

      const { result: result1 } = renderHook(
        () => useIsActiveRoute("users.view", { id: "123" }),
        {
          wrapper: ({ children }) => (
            <RouterProvider router={router1}>{children}</RouterProvider>
          ),
        },
      );

      expect(result1.current).toBe(true);

      const { result: result2 } = renderHook(
        () => useIsActiveRoute("users.view", { id: "123" }),
        {
          wrapper: ({ children }) => (
            <RouterProvider router={router2}>{children}</RouterProvider>
          ),
        },
      );

      expect(result2.current).toBe(false);

      await act(async () => {
        await router2.navigate("users.view", { id: "123" });
      });

      expect(result2.current).toBe(true);
      expect(result1.current).toBe(true);

      router1.stop();
      router2.stop();
    });
  });
});
