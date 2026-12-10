import { createRouter } from "@real-router/core";
import { act, render, screen } from "@testing-library/preact";
import { describe, expect, it } from "vitest";

import { Link, RouterProvider } from "@real-router/preact";

// #2947: a <Link> to a route that forwards answers what `router.isActiveRoute`
// answers — lit on the page the forward lands on, dark after leaving it.
describe("<Link> to a forwarding route (#2947)", () => {
  it("is lit on the page its forward lands on and dark after leaving it", async () => {
    const router = createRouter([
      { name: "home", path: "/", forwardTo: "dashboard" },
      { name: "dashboard", path: "/dashboard" },
      { name: "settings", path: "/settings" },
    ]);

    await router.start("/settings");

    render(
      <RouterProvider router={router}>
        <Link routeName="home" activeClassName="active" data-testid="home">
          Home
        </Link>
      </RouterProvider>,
    );

    const walk: { lit: boolean; core: boolean }[] = [];
    const record = (): void => {
      walk.push({
        lit: screen.getByTestId("home").classList.contains("active"),
        core: router.isActiveRoute("home"),
      });
    };

    record();

    await act(async () => {
      await router.navigate("dashboard");
    });

    record();

    await act(async () => {
      await router.navigate("settings");
    });

    record();

    expect(walk).toStrictEqual([
      { lit: false, core: false },
      { lit: true, core: true },
      { lit: false, core: false },
    ]);

    router.stop();
  });
});
