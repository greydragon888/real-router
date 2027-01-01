import { act, renderHook } from "@testing-library/preact";
import { describe, beforeEach, afterEach, it, expect } from "vitest";

import { RouterProvider, useRoute } from "@real-router/preact";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Params, Router } from "@real-router/core";
import type { ComponentChildren } from "preact";

const wrapper =
  (router: Router) =>
  ({ children }: { children?: ComponentChildren }) => (
    <RouterProvider router={router}>{children}</RouterProvider>
  );

describe("useRoute hook", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();

    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("should return navigator with full method surface", () => {
    const { result } = renderHook(() => useRoute(), {
      wrapper: wrapper(router),
    });

    expect(
      Object.keys(result.current.navigator).toSorted((a, b) =>
        a.localeCompare(b),
      ),
    ).toStrictEqual([
      "canNavigateTo",
      "getState",
      "isActiveRoute",
      "isLeaveApproved",
      "navigate",
      "subscribe",
      "subscribeLeave",
    ]);
  });

  it("should return current route", async () => {
    const { result } = renderHook(() => useRoute(), {
      wrapper: wrapper(router),
    });

    expect(result.current.route.name).toStrictEqual("test");

    await act(async () => {
      await router.navigate("items");
    });

    expect(result.current.route.name).toStrictEqual("items");
  });

  it("should return previousRoute after navigation", async () => {
    const { result } = renderHook(() => useRoute(), {
      wrapper: wrapper(router),
    });

    expect(result.current.route.name).toStrictEqual("test");

    await act(async () => {
      await router.navigate("home");
    });

    expect(result.current.route.name).toStrictEqual("home");
    expect(result.current.previousRoute?.name).toStrictEqual("test");
  });

  it("should give one object to all that read the same page", async () => {
    const { result, rerender } = renderHook(() => [useRoute(), useRoute()], {
      wrapper: wrapper(router),
    });
    const [first] = result.current;

    expect(result.current[1]).toBe(first);

    // The app draws the provider again.
    rerender();

    expect(result.current[0]).toBe(first);

    await act(async () => {
      await router.navigate("items");
    });

    expect(result.current[0].route.name).toStrictEqual("items");
    expect(result.current[1]).toBe(result.current[0]);
  });

  it("should throw error if router instance was not passed to provider", () => {
    expect(() => renderHook(() => useRoute())).toThrow(
      "useRoute must be used within a RouterProvider",
    );
  });

  it("should throw a clear error if router has not started yet", () => {
    const unstartedRouter = createTestRouterWithADefaultRouter();

    expect(() =>
      renderHook(() => useRoute(), { wrapper: wrapper(unstartedRouter) }),
    ).toThrow(
      /useRoute called with no active route\. Did you forget to await router\.start\(\) before rendering, or is the router stopped\/disposed\?/,
    );
  });

  it("should propagate generic params type without runtime change", async () => {
    type TypedParams = { id: string; tab: string } & Params;

    const { result } = renderHook(() => useRoute<TypedParams>(), {
      wrapper: wrapper(router),
    });

    const params: TypedParams = result.current.route.params;

    expect(result.current.route.name).toStrictEqual("test");
    expect(params).toStrictEqual({});
  });
});
