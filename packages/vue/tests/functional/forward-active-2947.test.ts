import { createRouter } from "@real-router/core";
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { defineComponent, h, nextTick } from "vue";

import { Link } from "../../src/components/Link";
import { RouterProvider } from "../../src/RouterProvider";

import type { Component } from "vue";

const LinkAsComponent = Link as unknown as Component;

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

    const wrapper = mount(
      defineComponent({
        setup: () => () =>
          h(
            RouterProvider,
            { router },
            {
              default: () =>
                h(
                  LinkAsComponent,
                  { routeName: "home", activeClassName: "active" },
                  { default: () => "Home" },
                ),
            },
          ),
      }),
    );

    const walk: { lit: boolean; core: boolean }[] = [];
    const record = (): void => {
      walk.push({
        lit: wrapper.find("a").classes("active"),
        core: router.isActiveRoute("home"),
      });
    };

    record();

    await router.navigate("dashboard");
    await nextTick();

    record();

    await router.navigate("settings");
    await nextTick();

    record();

    expect(walk).toStrictEqual([
      { lit: false, core: false },
      { lit: true, core: true },
      { lit: false, core: false },
    ]);

    wrapper.unmount();
    router.stop();
  });
});
