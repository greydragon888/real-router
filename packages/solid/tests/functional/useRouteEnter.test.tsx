// Solid useRouteEnter tests
//
// Test scope vs React reference (`packages/react/tests/functional/useRouteEnter.test.tsx`):
//
//   - **Excluded**: "uses the latest handler reference without resubscribing".
//     Solid components run **once** at mount; the handler is captured in
//     closure at the call site and there is no re-render-driven swap.
//     Reactivity in Solid happens through signals consumed inside the
//     handler body — not by replacing the handler reference.
//   - StrictMode test is React-only — Solid has no equivalent.
//
// All other tests mirror the React suite 1:1.

import { getRoutesApi } from "@real-router/core/api";
import { render, renderHook } from "@solidjs/testing-library";
import { createEffect, createSignal, Errored, flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  RouterProvider,
  RouteView,
  useRoute,
  useRouteEnter,
} from "@real-router/solid";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type {
  RouteEnterContext,
  RouteEnterHandler,
  UseRouteEnterOptions,
} from "@real-router/solid";
import type { JSX } from "@solidjs/web";

function ProbeEnter(
  props: Readonly<{
    handler: RouteEnterHandler;
    options?: UseRouteEnterOptions;
  }>,
): JSX.Element {
  useRouteEnter(props.handler, props.options);

  return <div data-testid="probe" />;
}

function CurrentRoute(): JSX.Element {
  const state = useRoute();

  return <>{state().route.name}</>;
}

const wrapper = (router: Router) => (props: { children: JSX.Element }) => (
  <RouterProvider router={router}>{props.children}</RouterProvider>
);

describe("useRouteEnter", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("does not fire on initial mount when there is no previousRoute", () => {
    const handler = vi.fn();

    renderHook(
      () => {
        useRouteEnter(handler);
      },
      { wrapper: wrapper(router) },
    );

    expect(handler).not.toHaveBeenCalled();
  });

  it("does not fire on a mount AFTER a navigation — previousRoute is undefined although transition.from is truthy (#1218)", async () => {
    const handler = vi.fn();

    await router.navigate("about"); // transition.from = "test" (truthy)

    // The Provider mounts AFTER the navigation, so the source's initial snapshot
    // carries previousRoute: undefined. The mount-firing createEffect reaches the
    // gate with transition.from truthy but previousRoute undefined → the shared
    // gate's !previousRoute guard skips (skipSameRoute: false rules out the
    // same-route arm as the cause). #1435 delegates this to sources.
    renderHook(
      () => {
        useRouteEnter(handler, { skipSameRoute: false });
      },
      { wrapper: wrapper(router) },
    );

    expect(handler).not.toHaveBeenCalled();
  });

  it("fires once after a navigation when component is already mounted", async () => {
    const handler = vi.fn();

    renderHook(
      () => {
        useRouteEnter(handler);
      },
      { wrapper: wrapper(router) },
    );

    await router.navigate("about");

    expect(handler).toHaveBeenCalledTimes(1);

    const ctx: RouteEnterContext = handler.mock.calls[0][0];

    expect(ctx.route.name).toBe("about");
    expect(ctx.previousRoute.name).toBe("test");
  });

  // Solid shows the two in one go, so the page of the first was never there.
  it("of two navigations in one task fires for the page that is shown", async () => {
    const handler = vi.fn();

    renderHook(
      () => {
        useRouteEnter(handler);
      },
      { wrapper: wrapper(router) },
    );

    await Promise.all([router.navigate("about"), router.navigate("home")]);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0].route.name).toBe("home");
  });

  it("tells the page that comes, not the one whose place it takes", async () => {
    const told: string[] = [];

    const Page = (props: { name: string }): JSX.Element => {
      useRouteEnter(({ route }) => {
        told.push(`${props.name} of ${route.name}`);
      });

      return <>{props.name}</>;
    };

    render(() => (
      <RouterProvider router={router}>
        <RouteView nodeName="">
          <RouteView.Match segment="about">
            <Page name="about" />
          </RouteView.Match>
          <RouteView.Match segment="home">
            <Page name="home" />
          </RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));

    await router.navigate("about");
    await router.navigate("home");

    expect(told).toStrictEqual(["about of about", "home of home"]);
  });

  it("fires again on each subsequent navigation", async () => {
    const handler = vi.fn();

    renderHook(
      () => {
        useRouteEnter(handler);
      },
      { wrapper: wrapper(router) },
    );

    await router.navigate("about");
    await router.navigate("home");
    await router.navigate("users.list");

    expect(handler).toHaveBeenCalledTimes(3);
    expect(handler.mock.calls[0][0].route.name).toBe("about");
    expect(handler.mock.calls[1][0].route.name).toBe("home");
    expect(handler.mock.calls[2][0].route.name).toBe("users.list");
  });

  it("provides previousRoute and route at mount time", async () => {
    const handler = vi.fn();

    renderHook(
      () => {
        useRouteEnter(handler);
      },
      { wrapper: wrapper(router) },
    );

    await router.navigate("users.view", { id: "42" });

    expect(handler).toHaveBeenCalledTimes(1);

    const ctx = handler.mock.calls[0][0];

    expect(ctx.route.name).toBe("users.view");
    expect(ctx.route.params.id).toBe("42");
    expect(ctx.previousRoute.name).toBe("test");
  });

  it("skips the handler on same-route navigation by default", async () => {
    const handler = vi.fn();

    renderHook(
      () => {
        useRouteEnter(handler);
      },
      { wrapper: wrapper(router) },
    );

    await router.navigate("users.view", { id: "1" });

    expect(handler).toHaveBeenCalledTimes(1);

    handler.mockClear();

    await router.navigate("users.view", { id: "1" }, { q: "x" });

    expect(handler).not.toHaveBeenCalled();
  });

  it("invokes the handler on same-route navigation when skipSameRoute=false", async () => {
    const handler = vi.fn();
    const options: UseRouteEnterOptions = { skipSameRoute: false };

    renderHook(
      () => {
        useRouteEnter(handler, options);
      },
      {
        wrapper: wrapper(router),
      },
    );

    await router.navigate("users.view", { id: "1" });
    handler.mockClear();

    await router.navigate("users.view", { id: "1" }, { q: "x" });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("handler is captured at init — replacing the handler reference has no effect (gotcha #1)", async () => {
    // Solid components run **once** at mount; `useRouteEnter(handler)` reads
    // its argument synchronously during init and stores it in a closure on
    // the createEffect listener. Swapping the prop/signal that produced the
    // handler later must NOT reach the live effect.
    //
    // Mirrors the React "uses the latest handler reference without resubscribing"
    // test inverted — React DOES swap via handlerRef; Solid does NOT.
    const initialHandler = vi.fn();
    const swappedHandler = vi.fn();
    const [handler, setHandler] = createSignal<typeof initialHandler>(
      () => initialHandler,
    );

    render(() => (
      <RouterProvider router={router}>
        <ProbeEnter handler={handler()} />
      </RouterProvider>
    ));

    // Swap the signal BEFORE navigating — useRouteEnter already captured
    // `initialHandler` at component init, so this update is invisible.
    setHandler(() => swappedHandler);
    flush();

    await router.navigate("about");

    expect(initialHandler).toHaveBeenCalledTimes(1);
    expect(swappedHandler).not.toHaveBeenCalled();
  });

  it("an error thrown by the handler is the nearest <Errored>'s, and the next page comes", async () => {
    const { container } = render(() => (
      <RouterProvider router={router}>
        <Errored fallback={(error) => (error() as Error).message}>
          <ProbeEnter
            handler={({ route }) => {
              if (route.name === "about") {
                throw new Error("handler failed");
              }
            }}
          />
          the page
        </Errored>
      </RouterProvider>
    ));

    await router.navigate("about");

    expect(container.textContent).toBe("handler failed");

    await router.navigate("home");

    expect(container.textContent).toBe("the page");
  });

  it("a navigation that the handler starts opens its page", async () => {
    const { container } = render(() => (
      <RouterProvider router={router}>
        <ProbeEnter
          handler={({ route }) => {
            if (route.name === "about") {
              void router.navigate("home");
            }
          }}
        />
        <CurrentRoute />
      </RouterProvider>
    ));

    await router.navigate("about");

    expect(container.textContent).toBe("home");
  });

  it("does not fire on unmount", async () => {
    const handler = vi.fn();

    const { cleanup } = renderHook(
      () => {
        useRouteEnter(handler);
      },
      {
        wrapper: wrapper(router),
      },
    );

    cleanup();

    await router.navigate("about");

    expect(handler).not.toHaveBeenCalled();
  });

  it("does not fire when routes.replace() keeps the page shown (#2946)", async () => {
    const handler = vi.fn();
    const shown = vi.fn();

    const Reader = (): null => {
      const route = useRoute();

      createEffect(
        () => route().route,
        (state) => {
          shown(state);
        },
      );

      return null;
    };

    render(() => (
      <RouterProvider router={router}>
        <ProbeEnter handler={handler} options={{ skipSameRoute: false }} />
        <Reader />
      </RouterProvider>
    ));

    await router.navigate("about");
    getRoutesApi(router).replace([{ name: "about", path: "/about" }]);
    flush();

    // The page has a new state, and nobody has entered it again.
    expect(shown.mock.lastCall?.[0]).toBe(router.getState());
    expect(handler).toHaveBeenCalledTimes(1);
  });

  // The shared `createRouteEnterGate` (@real-router/sources, #1435) answers at
  // most once per `route.transition`. An effect that runs again over the states
  // of one transition fires the handler AT MOST ONCE.
  it("fires for every navigation, back to the same page included", async () => {
    const handler = vi.fn();

    renderHook(
      () => {
        useRouteEnter(handler, { skipSameRoute: false });
      },
      { wrapper: wrapper(router) },
    );

    // First real navigation — handler fires once.
    await router.navigate("about");

    expect(handler).toHaveBeenCalledTimes(1);

    // Capture the route ref the handler just received.
    const firstCallRoute = (handler.mock.calls[0]?.[0] as RouteEnterContext)
      .route;

    expect(firstCallRoute.name).toBe("about");

    // Now navigate to a NEW route and back. Each navigation has a
    // transition of its own, so the gate never blocks legitimate flow.
    await router.navigate("test");
    await router.navigate("about");

    expect(handler).toHaveBeenCalledTimes(3);

    // The "about" route the handler received on the third call is a
    // DIFFERENT reference than the first call: a re-entry of the page.
    const thirdCallRoute = (handler.mock.calls[2]?.[0] as RouteEnterContext)
      .route;

    expect(thirdCallRoute.name).toBe("about");
    expect(thirdCallRoute).not.toBe(firstCallRoute);
  });
});
