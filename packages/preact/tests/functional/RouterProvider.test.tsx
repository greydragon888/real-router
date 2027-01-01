import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { act, render, renderHook, screen } from "@testing-library/preact";
import { createContext } from "preact";
import { describe, beforeEach, afterEach, it, expect } from "vitest";

import * as entry from "@real-router/preact";
import * as ssrEntry from "@real-router/preact/ssr";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { ComponentChildren, FunctionComponent } from "preact";

const { RouterProvider, useRoute, useRouter } = entry;

describe("RouterProvider component", () => {
  let router: Router;

  const wrapper = ({ children }: { children?: ComponentChildren }) => (
    <RouterProvider router={router}>{children}</RouterProvider>
  );

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();

    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  // The hooks are the way to the router and to the route.
  it("should keep its contexts out of the entry", () => {
    const contextsOf = (values: object): string[] =>
      Object.entries(values)
        .filter(
          ([, value]) => typeof value === "function" && "Provider" in value,
        )
        .map(([name]) => name);

    expect(contextsOf({ Control: createContext(null) })).toStrictEqual([
      "Control",
    ]);
    expect(contextsOf({ ...entry, ...ssrEntry })).toStrictEqual([]);
  });

  it("should give its router to useRouter()", () => {
    const { result } = renderHook(() => useRouter(), {
      wrapper,
    });

    expect(result.current).toBe(router);
  });

  it("should render child component", () => {
    renderHook(() => useRouter(), {
      wrapper: () => (
        <RouterProvider router={router}>
          <div data-testid="child">Test</div>
        </RouterProvider>
      ),
    });

    expect(screen.getByTestId("child")).toHaveTextContent("Test");
  });

  it("should give the route the router shows to useRoute()", () => {
    const { result } = renderHook(() => useRoute(), {
      wrapper,
    });

    expect(result.current.route.name).toStrictEqual("test");
  });

  it("should give the next route and the one before it to useRoute()", async () => {
    const { result } = renderHook(() => useRoute(), {
      wrapper,
    });

    expect(result.current.route.name).toStrictEqual("test");

    await act(async () => {
      await router.navigate("one-more-test");
    });

    expect(result.current.route.name).toStrictEqual("one-more-test");
    expect(result.current.previousRoute?.name).toStrictEqual("test");
  });

  it("should calls unsubscribe on unmount", () => {
    const unsubscribe = vi.fn();

    vi.spyOn(router, "subscribe").mockImplementation(() => unsubscribe);

    const { unmount } = renderHook(() => useRoute(), {
      wrapper,
    });

    expect(router.subscribe).toHaveBeenCalledTimes(1);

    unmount();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("should not resubscribe on rerender with same router", () => {
    vi.spyOn(router, "subscribe");

    const { rerender, unmount } = renderHook(() => useRoute(), { wrapper });

    expect(router.subscribe).toHaveBeenCalledTimes(1);

    rerender();

    expect(router.subscribe).toHaveBeenCalledTimes(1);

    unmount();
  });

  it("should unsubscribe on unmount", () => {
    const unsubscribeSpy = vi.fn();

    vi.spyOn(router, "subscribe").mockImplementation((cb) => {
      cb({
        route: router.getState()!,
        previousRoute: undefined,
      });

      return unsubscribeSpy;
    });

    const { unmount } = renderHook(() => useRoute(), { wrapper });

    expect(router.subscribe).toHaveBeenCalledTimes(1);

    unmount();

    expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
  });

  it("should resubscribe when router instance changes", async () => {
    const router1 = createRouter(
      [
        { name: "home", path: "/" },
        { name: "about", path: "/about" },
      ],
      { defaultRoute: "home" },
    );

    router1.usePlugin(browserPluginFactory({}));
    await router1.start("/");

    const router2 = createRouter(
      [
        { name: "dashboard", path: "/" },
        { name: "settings", path: "/settings" },
      ],
      { defaultRoute: "dashboard" },
    );

    router2.usePlugin(browserPluginFactory({}));
    await router2.start("/");

    const TestChild: FunctionComponent = () => {
      const { route } = useRoute();

      return <div data-testid="route-name">{route.name}</div>;
    };

    const { rerender } = render(
      <RouterProvider router={router1}>
        <TestChild />
      </RouterProvider>,
    );

    expect(screen.getByTestId("route-name")).toHaveTextContent("home");

    rerender(
      <RouterProvider router={router2}>
        <TestChild />
      </RouterProvider>,
    );

    expect(screen.getByTestId("route-name")).toHaveTextContent("dashboard");

    router1.stop();
    router2.stop();
  });
});
