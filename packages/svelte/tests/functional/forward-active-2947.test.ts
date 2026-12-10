import { createRouter } from "@real-router/core";
import { flushSync } from "svelte";
import { describe, expect, it } from "vitest";

import Link from "../../src/components/Link.svelte";
import { renderWithRouter } from "../helpers";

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

    renderWithRouter(router, Link, {
      routeName: "home",
      activeClassName: "active",
    });

    const walk: { lit: boolean; core: boolean }[] = [];
    const record = (): void => {
      walk.push({
        lit: document.querySelector("a")?.classList.contains("active") ?? false,
        core: router.isActiveRoute("home"),
      });
    };

    record();

    await router.navigate("dashboard");
    flushSync();

    record();

    await router.navigate("settings");
    flushSync();

    record();

    expect(walk).toStrictEqual([
      { lit: false, core: false },
      { lit: true, core: true },
      { lit: false, core: false },
    ]);

    router.stop();
  });
});
