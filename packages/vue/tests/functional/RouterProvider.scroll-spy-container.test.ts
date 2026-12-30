/**
 * `RouterProvider`'s `scrollSpy` when `scrollContainer` names another box: the
 * next page brings one of its own, and the state of the app picks one (#3346).
 * What the spy makes of the boxes of a page that scrolls, the tests of the React
 * adapter hold.
 */
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter, events } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, Fragment, h, nextTick, ref, watchEffect } from "vue";

import { RouterProvider, useRoute } from "@real-router/vue";

import { createTestRouterWithADefaultRouter } from "../helpers";
import {
  boxAt,
  hideBetweenHeadings,
  lastBoxAt,
  openPage,
  read,
  rest,
  showBetweenHeadings,
  url,
} from "../helpers/scroll-boxes";

import type { Router } from "@real-router/core";
import type { VueWrapper } from "@vue/test-utils";

const sections = (name: string) => [
  h("h2", { id: `${name}-1` }),
  h("h2", { id: `${name}-2` }),
];

/** The page of the router, with a box of its own. The one at `/` has none. */
const Page = defineComponent({
  setup() {
    const { route } = useRoute();

    return () => {
      const { name } = route.value;

      return h(
        name === "test" ? "section" : "main",
        { key: name },
        sections(name),
      );
    };
  },
});

describe("RouterProvider — scrollSpy goes over to the box that the app names now", () => {
  let router: Router;
  let wrapper: VueWrapper;

  beforeEach(async () => {
    globalThis.history.replaceState(null, "", "/home");
    router = createTestRouterWithADefaultRouter();
    await router.start();
    openPage();
  });

  afterEach(() => {
    wrapper.unmount();
    router.stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    globalThis.history.replaceState(null, "", "/");
  });

  async function navigate(name: string): Promise<void> {
    await router.navigate(name);
    await rest();
  }

  it("the next page has a box of its own", async () => {
    const scrollSpy = { selector: "h2", scrollContainer: boxAt("main") };

    wrapper = mount(
      () =>
        h(RouterProvider, { router, scrollSpy }, { default: () => h(Page) }),
      { attachTo: document.body },
    );
    await rest();

    await expect(read()).resolves.toStrictEqual([
      "/home#home-1",
      "/home#home-2",
    ]);

    await navigate("about");

    await expect(read()).resolves.toStrictEqual([
      "/about#about-1",
      "/about#about-2",
    ]);
  });

  it("the box has left with its page, and the next page has none", async () => {
    const scrollSpy = { selector: "h2", scrollContainer: lastBoxAt("main") };

    wrapper = mount(
      () =>
        h(RouterProvider, { router, scrollSpy }, { default: () => h(Page) }),
      { attachTo: document.body },
    );
    await rest();
    await navigate("test");

    await expect(read()).resolves.toStrictEqual(["/#test-1", "/#test-2"]);
  });

  it("a tab hides with none of its headings in the zone, and comes back", async () => {
    const scrollContainer = boxAt("main:not([hidden])");

    wrapper = mount(
      () =>
        h(
          RouterProvider,
          { router, scrollSpy: { selector: "h2", scrollContainer } },
          {
            default: () =>
              ["list", "text"].map((id) => h("main", { id }, sections(id))),
          },
        ),
      { attachTo: document.body },
    );
    await rest();
    await hideBetweenHeadings("#list");

    expect(url()).toBe("/home#text-1");

    await showBetweenHeadings("#list");

    expect(url()).toBe("/home#list-1");
  });

  it.each([
    // The links of the app have no slash there (#3349).
    ["an address that had a slash at the end", "preserve", "/home"],
    ["addresses that all have a slash at the end", "always", "/home/"],
  ] as const)(
    "a tab comes back with its list sorted anew, at %s",
    async (_, trailingSlash, path) => {
      const Tabs = defineComponent({
        setup() {
          const { route } = useRoute();

          return () => [
            h("main", { id: "list" }, [
              h(Fragment, { key: route.value.path }, sections("list")),
            ]),
            h("main", sections("text")),
          ];
        },
      });
      const scrollSpy = {
        selector: "h2",
        scrollContainer: boxAt("main:not([hidden])"),
      };

      router.stop();
      globalThis.history.replaceState(null, "", "/home/");
      router = createRouter([{ name: "home", path: "/home?sort" }], {
        trailingSlash,
      });
      router.usePlugin(browserPluginFactory());
      await router.start();
      wrapper = mount(
        () =>
          h(RouterProvider, { router, scrollSpy }, { default: () => h(Tabs) }),
        { attachTo: document.body },
      );
      await rest();
      await hideBetweenHeadings("#list");

      expect(url()).toBe(`${path}#text-1`);

      await router.navigate("home", {}, { sort: "price" });
      await showBetweenHeadings("#list");

      expect(url()).toBe(`${path}#list-1`);
    },
  );

  it("nothing but the reader's scroll tells of the box on top", async () => {
    let top = "#list";

    const scrollSpy = {
      selector: "h2",
      scrollContainer: () => boxAt(top)(),
    };

    wrapper = mount(
      () =>
        h(
          RouterProvider,
          { router, scrollSpy },
          {
            default: () =>
              ["list", "text"].map((id) => h("main", { id }, sections(id))),
          },
        ),
      { attachTo: document.body },
    );
    await rest();
    top = "#text";
    boxAt(top)()!.dispatchEvent(new Event("scroll"));
    await rest();

    expect(url()).toBe("/home#text-1");
  });

  it("the reader picks another pane, with the options in the template", async () => {
    const picked = ref("list");
    const scrollContainer = () => boxAt(`#${picked.value}`)();

    wrapper = mount(
      () => [
        h("h1", picked.value),
        h(
          RouterProvider,
          { router, scrollSpy: { selector: "h2", scrollContainer } },
          {
            default: () =>
              ["list", "text"].map((id) => h("main", { id }, sections(id))),
          },
        ),
      ],
      { attachTo: document.body },
    );
    await rest();

    expect(url()).toBe("/home#list-1");

    picked.value = "text";
    await rest();

    expect(url()).toBe("/home#text-1");
  });

  it("an effect of the app that navigates does not hear of what the function reads", async () => {
    const isSignedIn = ref(true);
    const box = ref("main");
    const run = vi.fn(() => {
      if (!isSignedIn.value) {
        void router.navigate("about");
      }
    });

    wrapper = mount(
      () =>
        h(
          RouterProvider,
          {
            router,
            scrollSpy: {
              selector: "h2",
              scrollContainer: () => boxAt(box.value)(),
            },
          },
          { default: () => h(Page) },
        ),
      { attachTo: document.body },
    );

    const stop = watchEffect(run);

    await rest();
    isSignedIn.value = false;
    await rest();

    expect(url()).toBe("/about#about-1");

    box.value = "body main";
    await rest();
    stop();

    expect(run).toHaveBeenCalledTimes(2);
  });

  it("an error of the function stops nothing of the app", async () => {
    const count = ref(0);
    const getBox = (): HTMLElement | null => {
      if (router.getState()?.name === "about") {
        throw new Error("the page has no box");
      }

      return boxAt("main")();
    };

    wrapper = mount(
      () => [
        h("output", count.value),
        h(
          RouterProvider,
          {
            router,
            scrollSpy: { selector: "h2", scrollContainer: () => getBox() },
          },
          { default: () => h(Page) },
        ),
      ],
      { attachTo: document.body },
    );
    await rest();

    await expect(navigate("about")).rejects.toThrow("the page has no box");

    count.value += 1;
    await nextTick();

    await expect(rest()).rejects.toThrow("the page has no box");

    count.value += 1;
    await nextTick();

    expect(wrapper.get("output").text()).toBe("2");
  });

  it("a page that no route matches has no address to write to", async () => {
    const onError = vi.fn();
    const scrollSpy = { selector: "h2", scrollContainer: boxAt("main") };

    getPluginApi(router).addEventListener(events.TRANSITION_ERROR, onError);
    router.navigateToNotFound("/nowhere");
    wrapper = mount(
      () =>
        h(
          RouterProvider,
          { router, scrollSpy },
          { default: () => h("main", sections("nowhere")) },
        ),
      { attachTo: document.body },
    );
    await rest();

    expect(onError).not.toHaveBeenCalled();
  });
});
