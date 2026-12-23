import { flushPromises, mount } from "@vue/test-utils";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { defineComponent, h, nextTick, withDirectives } from "vue";

import { vLink } from "../../src/directives/vLink";
import { RouterProvider } from "../../src/RouterProvider";
import { createStressRouter, takeHeapSnapshot, MB } from "./helpers";

import type { Router } from "@real-router/core";

describe("v-link directive stress tests (Vue)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(50);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("5.1: 200 v-link elements mount — all receive cursor:pointer and handlers", async () => {
    const App = defineComponent({
      name: "App",
      directives: { link: vLink },
      setup() {
        return () =>
          h(
            RouterProvider,
            { router },
            {
              default: () =>
                Array.from({ length: 200 }, (_, i) => {
                  const key = i;
                  const testid = `vlink-${i}`;
                  const routeName = `route${i % 50}`;

                  return withDirectives(
                    h("div", { key, "data-testid": testid }, `Link ${i}`),
                    [[vLink, { name: routeName }]],
                  );
                }),
            },
          );
      },
    });

    const wrapper = mount(App);

    await nextTick();
    await flushPromises();

    for (let i = 0; i < 200; i++) {
      const element = wrapper.find(`[data-testid='vlink-${i}']`)
        .element as HTMLElement;

      expect(element.style.cursor).toBe("pointer");
      expect(element.getAttribute("role")).toBe("link");
      expect(element.getAttribute("tabindex")).toBe("0");
    }

    wrapper.unmount();
  });

  it("5.2: mount/unmount 200 v-link elements × 100 cycles — bounded heap, WeakMap cleanup", () => {
    const heapBefore = takeHeapSnapshot();

    for (let cycle = 0; cycle < 100; cycle++) {
      const App = defineComponent({
        name: "App",
        directives: { link: vLink },
        setup() {
          return () =>
            h(
              RouterProvider,
              { router },
              {
                default: () =>
                  Array.from({ length: 200 }, (_, i) => {
                    const key = i;
                    const routeName = `route${i % 50}`;

                    return withDirectives(h("div", { key }, `Link ${i}`), [
                      [vLink, { name: routeName }],
                    ]);
                  }),
              },
            );
        },
      });

      const wrapper = mount(App);

      wrapper.unmount();
    }

    const heapAfter = takeHeapSnapshot();

    // Catches handler entries kept past unmount in a map that holds its
    // elements. The line sits between max(3× the healthy maximum, 256 KB) and a
    // third of the delta with that leak, both over the whole stress suite (root
    // CLAUDE.md). The listeners die with the element, and
    // tests/functional/vLink.test.ts holds that they navigate nothing by then.
    expect(heapAfter - heapBefore).toBeLessThan(24 * MB);
  });

  it("5.3: v-link update 100 times — handlers updated correctly", async () => {
    const routeIndexRef = { current: 0 };

    const App = defineComponent({
      name: "App",
      directives: { link: vLink },
      setup() {
        return () =>
          h(
            RouterProvider,
            { router },
            {
              default: () =>
                withDirectives(
                  h("div", { "data-testid": "dynamic-vlink" }, "Dynamic Link"),
                  [[vLink, { name: `route${routeIndexRef.current}` }]],
                ),
            },
          );
      },
    });

    const wrapper = mount(App);

    await nextTick();
    await flushPromises();

    // The binding moves through route1..route49 and ends away from route0,
    // the route it started on and the one the router shows.
    for (let i = 0; i < 100; i++) {
      routeIndexRef.current = (i % 49) + 1;
      wrapper.vm.$forceUpdate();
      await nextTick();
    }

    const finalRoute = `route${routeIndexRef.current}`;
    const navigate = vi.spyOn(router, "navigate");

    await wrapper.find("[data-testid='dynamic-vlink']").trigger("click");
    await nextTick();
    await flushPromises();

    // One click, one navigation, to the binding's latest route: each update
    // replaced the value the listeners read, and added no listener.
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate.mock.calls[0]?.[0]).toBe(finalRoute);
    expect(router.getState()?.name).toBe(finalRoute);

    wrapper.unmount();
  });

  it("5.4: v-link click navigates correctly after mass mount", async () => {
    const App = defineComponent({
      name: "App",
      directives: { link: vLink },
      setup() {
        return () =>
          h(
            RouterProvider,
            { router },
            {
              default: () =>
                Array.from({ length: 50 }, (_, i) => {
                  const key = i;
                  const testid = `nav-${i}`;
                  const routeName = `route${i}`;

                  return withDirectives(
                    h("div", { key, "data-testid": testid }, `Nav ${i}`),
                    [[vLink, { name: routeName }]],
                  );
                }),
            },
          );
      },
    });

    const wrapper = mount(App);

    await nextTick();
    await flushPromises();

    await wrapper.find("[data-testid='nav-5']").trigger("click");
    await nextTick();
    await flushPromises();

    expect(router.getState()?.name).toBe("route5");

    await wrapper.find("[data-testid='nav-10']").trigger("click");
    await nextTick();
    await flushPromises();

    expect(router.getState()?.name).toBe("route10");

    wrapper.unmount();
  });
});
