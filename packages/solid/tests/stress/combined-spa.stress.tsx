import { createRouter } from "@real-router/core";
import { render, screen } from "@solidjs/testing-library";
import { createEffect } from "solid-js";
import { describe, it, expect, afterEach } from "vitest";

import {
  RouterProvider,
  RouteView,
  Link,
  useRouteNode,
  useRouterTransition,
} from "@real-router/solid";

import { createStressRouter } from "./helpers";

describe("R8 — combined SPA simulation", () => {
  afterEach(() => {
    // Solid testing library auto-cleans up
  });

  it("8.1: full app — 5 RouteView + 30 Links + 10 useRouteNode + 200 navigations", async () => {
    const routes = Array.from({ length: 5 }, (_, i) => ({
      name: `page${i}`,
      path: `/page${i}`,
    }));
    const router = createRouter(routes, { defaultRoute: "page0" });

    await router.start("/page0");

    const sidebarEffects = Array.from({ length: 10 }, () => 0);

    function SidebarSubscriber(props: { index: number }) {
      const routeState = useRouteNode(
        props.index < 5 ? `page${props.index}` : "",
      );

      createEffect(
        () => routeState(),
        () => {
          sidebarEffects[props.index]++;
        },
      );

      return null;
    }

    render(() => (
      <RouterProvider router={router}>
        <nav>
          {Array.from({ length: 30 }, (_, i) => (
            <Link routeName={`page${i % 5}`}>Link {i}</Link>
          ))}
        </nav>
        <main>
          <RouteView nodeName="">
            {routes.map((r) => (
              <RouteView.Match segment={r.name}>
                <div data-testid={r.name}>{r.name}</div>
              </RouteView.Match>
            ))}
          </RouteView>
        </main>
        {Array.from({ length: 10 }, (_, i) => (
          <SidebarSubscriber index={i} />
        ))}
      </RouterProvider>
    ));

    for (let nav = 0; nav < 200; nav++) {
      await router.navigate(`page${(nav + 1) % 5}`);
    }

    expect(router.getState()?.name).toBe(`page${200 % 5}`);
    expect(screen.getByTestId("page0")).toBeInTheDocument();
    expect(screen.queryByTestId("page4")).toBeNull();
    expect(document.querySelectorAll("nav a.active")).toHaveLength(6);

    // A root subscriber runs once at mount and once per navigation. A page
    // node runs once at mount and once per entry or exit: each page is
    // entered 40 times and left 40 times.
    expect(sidebarEffects).toStrictEqual([
      ...Array.from({ length: 5 }, () => 81),
      ...Array.from({ length: 5 }, () => 201),
    ]);

    router.stop();
  });

  it("8.2: nav menu — 50 Links + transition progress + 100 navigations", async () => {
    const routes = Array.from({ length: 50 }, (_, i) => ({
      name: `item${i}`,
      path: `/item${i}`,
    }));
    const router = createRouter(routes, { defaultRoute: "item0" });

    await router.start("/item0");

    let progressEffects = 0;

    function Progress() {
      const transition = useRouterTransition();

      createEffect(
        () => transition(),
        () => {
          progressEffects++;
        },
      );

      return null;
    }

    render(() => (
      <RouterProvider router={router}>
        <Progress />
        <nav>
          {routes.map((r) => (
            <Link routeName={r.name}>{r.name}</Link>
          ))}
        </nav>
      </RouterProvider>
    ));

    const afterMount = progressEffects;

    for (let nav = 0; nav < 100; nav++) {
      await router.navigate(`item${(nav % 49) + 1}`);
    }

    // Each navigation changes the transition snapshot three times: start,
    // leave approval, and the end that returns it to idle.
    expect(progressEffects - afterMount).toBe(0);

    router.stop();
  });

  it("8.3: mount -> 50 nav -> unmount -> remount -> 50 nav — each mount runs once per navigation and shows the route", async () => {
    const router = createStressRouter(50);

    await router.start("/route0");

    let effectCount = 0;

    function App() {
      const routeState = useRouteNode("");

      createEffect(
        () => routeState(),
        () => {
          effectCount++;
        },
      );

      return <div data-testid="app">{routeState().route?.name ?? "none"}</div>;
    }

    const { unmount } = render(() => (
      <RouterProvider router={router}>
        <App />
      </RouterProvider>
    ));

    for (let i = 0; i < 50; i++) {
      await router.navigate(`route${(i % 49) + 1}`);
    }

    // Once at mount, once per navigation.
    expect(effectCount).toBe(51);

    unmount();

    effectCount = 0;

    const { container, unmount: unmount2 } = render(() => (
      <RouterProvider router={router}>
        <App />
      </RouterProvider>
    ));

    expect(container.textContent).toBe("route1");

    for (let i = 0; i < 50; i++) {
      await router.navigate(`route${((i + 1) % 49) + 1}`);
    }

    expect(effectCount).toBe(51);
    expect(container.textContent).toBe("route2");

    unmount2();
    router.stop();
  });

  it("8.4: RouteView active match correctness through 100 navigations", async () => {
    const routes = Array.from({ length: 5 }, (_, i) => ({
      name: `section${i}`,
      path: `/section${i}`,
    }));
    const router = createRouter(routes, { defaultRoute: "section0" });

    await router.start("/section0");

    render(() => (
      <RouterProvider router={router}>
        <RouteView nodeName="">
          {routes.map((r) => (
            <RouteView.Match segment={r.name}>
              <div data-testid={`content-${r.name}`}>{r.name} content</div>
            </RouteView.Match>
          ))}
        </RouteView>
      </RouterProvider>
    ));

    expect(screen.getByTestId("content-section0")).toBeInTheDocument();

    for (let nav = 0; nav < 100; nav++) {
      const target = `section${(nav + 1) % 5}`;

      await router.navigate(target);

      expect(screen.getByTestId(`content-${target}`)).toBeInTheDocument();
    }

    router.stop();
  });
});
