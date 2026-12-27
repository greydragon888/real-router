import { errorCodes } from "@real-router/core";
import { render, renderHook } from "@solidjs/testing-library";
import { createEffect } from "solid-js";
import { describe, beforeEach, afterEach, it, expect } from "vitest";

import { RouterProvider, useRouteStore } from "@real-router/solid";

import {
  countLiveSubscriptions,
  createTestRouterWithADefaultRouter,
} from "../helpers";

import type { Router, RouterError } from "@real-router/core";
import type { JSX } from "@solidjs/web";

const wrapper = (router: Router) => (props: { children: JSX.Element }) => (
  <RouterProvider router={router}>{props.children}</RouterProvider>
);

function RouteStoreProbe(): JSX.Element {
  const state = useRouteStore();

  return <span>{state.route?.name}</span>;
}

describe("useRouteStore hook", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();

    // Explicit "/" — JSDOM shares window.location across tests.
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("should return current route state as store object", () => {
    const { result } = renderHook(() => useRouteStore(), {
      wrapper: wrapper(router),
    });

    expect(result.route?.name).toStrictEqual("test");
    expect(result.previousRoute).toBeUndefined();
  });

  it("should update when route changes", async () => {
    const { result } = renderHook(() => useRouteStore(), {
      wrapper: wrapper(router),
    });

    expect(result.route?.name).toStrictEqual("test");

    await router.navigate("items");

    expect(result.route?.name).toStrictEqual("items");
  });

  // `useRouteStore` builds a route source per call, so each store holds a
  // router subscription of its own.
  it("unmounting releases the router subscription of each store", () => {
    const live = countLiveSubscriptions(router);
    const mountTree = (stores: number): ReturnType<typeof render> =>
      render(() => (
        <RouterProvider router={router}>
          {Array.from({ length: stores }, () => (
            <RouteStoreProbe />
          ))}
        </RouterProvider>
      ));

    const bare = mountTree(0);
    const providerOwn = live();

    bare.unmount();

    const tree = mountTree(2);

    expect(live()).toBe(providerOwn + 2);

    tree.unmount();

    expect(live()).toBe(0);
  });

  it("should throw error if router instance was not passed to provider", () => {
    expect(() => renderHook(() => useRouteStore())).toThrow(
      "useRouter must be used within a RouterProvider",
    );
  });

  it("should have deep granular reactivity on params", async () => {
    const observedIds: (string | number | undefined)[] = [];

    renderHook(
      () => {
        const state = useRouteStore();

        createEffect(
          () => state.route?.params.id as string | undefined,
          (value) => {
            observedIds.push(value);
          },
        );
      },
      { wrapper: wrapper(router) },
    );

    // Initial run: no id (router started on "test").
    expect(observedIds).toStrictEqual([undefined]);

    await router.navigate("items.item", { id: "123" });

    expect(observedIds).toStrictEqual([undefined, "123"]);

    await router.navigate("items.item", { id: "456" });

    expect(observedIds).toStrictEqual([undefined, "123", "456"]);
  });

  it("should have deep granular reactivity on route name", async () => {
    const observedNames: (string | undefined)[] = [];

    renderHook(
      () => {
        const state = useRouteStore();

        createEffect(
          () => state.route?.name,
          (value) => {
            observedNames.push(value);
          },
        );
      },
      { wrapper: wrapper(router) },
    );

    expect(observedNames).toStrictEqual(["test"]);

    await router.navigate("items");

    expect(observedNames).toStrictEqual(["test", "items"]);

    await router.navigate("items.item", { id: "123" });

    expect(observedNames).toStrictEqual(["test", "items", "items.item"]);

    // Only params change — effect reads state.route?.name, so it must NOT run.
    await router.navigate("items.item", { id: "456" });

    expect(observedNames).toStrictEqual(["test", "items", "items.item"]);
  });

  it("should access nested properties without function calls", async () => {
    const { result } = renderHook(() => useRouteStore(), {
      wrapper: wrapper(router),
    });

    await router.navigate("items.item", { id: "789" });

    expect(result.route?.name).toBe("items.item");
    expect(result.route?.params.id).toBe("789");
  });

  it("should have reactive previousRoute after navigation", async () => {
    let effectRunCount = 0;

    // Ensure known starting route (router may start elsewhere if JSDOM carries state)
    await router.navigate("test").catch((error: unknown) => {
      if ((error as RouterError).code !== errorCodes.SAME_STATES) {
        throw error;
      }
    });

    renderHook(
      () => {
        const state = useRouteStore();

        createEffect(
          () => state.previousRoute?.name,
          () => {
            effectRunCount++;
          },
        );
      },
      { wrapper: wrapper(router) },
    );

    const { result } = renderHook(() => useRouteStore(), {
      wrapper: wrapper(router),
    });

    expect(effectRunCount).toBe(1);

    await router.navigate("home");

    expect(result.route?.name).toBe("home");
    expect(result.previousRoute?.name).toBe("test");
    expect(effectRunCount).toBe(2);

    await router.navigate("about");

    expect(result.previousRoute?.name).toBe("home");
    expect(effectRunCount).toBe(3);
  });
});
