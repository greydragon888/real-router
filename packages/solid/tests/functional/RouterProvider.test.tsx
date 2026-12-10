import { renderHook, render, screen } from "@solidjs/testing-library";
import { useContext } from "solid-js";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import {
  RouterProvider,
  RouterContext,
  RouteContext,
} from "@real-router/solid";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { JSX } from "solid-js";

describe("RouterProvider component", () => {
  let router: Router;

  const wrapper = (props: { children: JSX.Element }) => (
    <RouterProvider router={router}>{props.children}</RouterProvider>
  );

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();

    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("should provide value from context correctly", () => {
    const { result } = renderHook(() => useContext(RouterContext), {
      wrapper,
    });

    expect(result?.router).toBe(router);
  });

  it("should render child component", () => {
    render(() => (
      <RouterProvider router={router}>
        <div data-testid="child">Test</div>
      </RouterProvider>
    ));

    expect(screen.getByTestId("child")).toHaveTextContent("Test");
  });

  it("should provide initial state from context", () => {
    const { result } = renderHook(() => useContext(RouteContext), {
      wrapper,
    });

    expect(result!().route?.name).toStrictEqual("test");
  });

  it("should update context on router state change", async () => {
    const { result } = renderHook(() => useContext(RouteContext), {
      wrapper,
    });

    expect(result!().route?.name).toStrictEqual("test");

    await router.navigate("one-more-test");

    expect(result!().route?.name).toStrictEqual("one-more-test");
    expect(result!().previousRoute?.name).toStrictEqual("test");
  });

  it("should call unsubscribe on unmount", () => {
    const unsubscribe = vi.fn();

    vi.spyOn(router, "subscribe").mockImplementation(() => unsubscribe);

    const { cleanup } = renderHook(() => useContext(RouteContext), {
      wrapper,
    });

    // The shared active-name selector the provider holds from mount, its
    // route source and its delivery listener.
    expect(router.subscribe).toHaveBeenCalledTimes(3);

    cleanup();

    expect(unsubscribe).toHaveBeenCalledTimes(3);
  });

  it("should provide navigator via RouterContext", async () => {
    const { result } = renderHook(() => useContext(RouterContext), {
      wrapper,
    });

    // Navigator is a functional object — verify behavior, not just presence.
    const navigator = result!.navigator;

    expect(navigator.getState()?.name).toBe("test");
    expect(navigator.isActiveRoute("test")).toBe(true);

    await navigator.navigate("one-more-test");

    expect(navigator.getState()?.name).toBe("one-more-test");
  });

  it("should render without children", () => {
    const { container } = render(() => (
      <RouterProvider router={router}>{undefined}</RouterProvider>
    ));

    expect(container.innerHTML).toBe("");
  });

  it("should render multiple children", () => {
    render(() => (
      <RouterProvider router={router}>
        <div data-testid="a">A</div>
        <div data-testid="b">B</div>
        <div data-testid="c">C</div>
      </RouterProvider>
    ));

    expect(screen.getByTestId("a")).toBeInTheDocument();
    expect(screen.getByTestId("b")).toBeInTheDocument();
    expect(screen.getByTestId("c")).toBeInTheDocument();
  });
});
