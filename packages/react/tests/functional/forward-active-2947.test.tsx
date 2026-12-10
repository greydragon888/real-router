import { createRouter } from "@real-router/core";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Link, RouterProvider } from "@real-router/react";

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

  // The issue's React table: a default-props link, a slow-path link and a
  // control, loaded on the forward's target and elsewhere. Each class is
  // compared with core asked with that link's own arguments.
  it.each([
    { start: "/dashboard", targets: ["settings", "home", "settings"] },
    { start: "/settings", targets: ["home", "settings", "home"] },
  ])(
    "each link's class is core's answer, loaded on $start",
    async ({ start, targets }) => {
      const router = createRouter([
        { name: "home", path: "/", forwardTo: "dashboard" },
        { name: "dashboard", path: "/dashboard" },
        { name: "settings", path: "/settings" },
      ]);

      await router.start(start);

      render(
        <RouterProvider router={router}>
          <Link routeName="home" activeClassName="active" data-testid="home">
            Home
          </Link>
          <Link
            routeName="home"
            ignoreQueryParams={false}
            activeClassName="active"
            data-testid="home-query"
          >
            Home
          </Link>
          <Link
            routeName="settings"
            activeClassName="active"
            data-testid="settings"
          >
            Settings
          </Link>
        </RouterProvider>,
      );

      const links = [
        { id: "home", core: () => router.isActiveRoute("home") },
        {
          id: "home-query",
          core: () =>
            router.isActiveRoute("home", undefined, undefined, false, false),
        },
        { id: "settings", core: () => router.isActiveRoute("settings") },
      ];
      const walk: { step: string; id: string; lit: boolean; core: boolean }[] =
        [];
      const record = (step: string): void => {
        for (const { id, core } of links) {
          walk.push({
            step,
            id,
            lit: screen.getByTestId(id).classList.contains("active"),
            core: core(),
          });
        }
      };

      record(`loaded on ${start}`);

      for (const target of targets) {
        await act(async () => {
          await router.navigate(target);
        });

        record(target);
      }

      expect(walk.filter(({ lit, core }) => lit !== core)).toStrictEqual([]);

      // Control: the walk lights each link and darkens it again.
      for (const { id } of links) {
        expect(
          new Set(walk.filter((row) => row.id === id).map(({ lit }) => lit)),
        ).toStrictEqual(new Set([true, false]));
      }

      router.stop();
    },
  );

  // #2250's link: params to a forwarding param route. Its href is the
  // forward's URL, and its class follows core after the navigation.
  it("lights a link with params to a forwarding param route on the page it lands on", async () => {
    const router = createRouter([
      { name: "home", path: "/home" },
      { name: "old", path: "/old/:id", forwardTo: "fresh" },
      { name: "fresh", path: "/fresh/:id" },
    ]);

    await router.start("/home");

    render(
      <RouterProvider router={router}>
        <Link
          routeName="old"
          routeParams={{ id: "1" }}
          activeClassName="active"
          data-testid="old"
        >
          Old
        </Link>
      </RouterProvider>,
    );

    const walk: { at: string | undefined; lit: boolean; core: boolean }[] = [];
    const record = (): void => {
      walk.push({
        at: router.getState()?.name,
        lit: screen.getByTestId("old").classList.contains("active"),
        core: router.isActiveRoute("old", { id: "1" }),
      });
    };

    record();

    await act(async () => {
      await router.navigate("old", { id: "1" });
    });

    record();

    await act(async () => {
      await router.navigate("home");
    });

    record();

    expect(walk).toStrictEqual([
      { at: "home", lit: false, core: false },
      { at: "fresh", lit: true, core: true },
      { at: "home", lit: false, core: false },
    ]);

    router.stop();
  });
});
