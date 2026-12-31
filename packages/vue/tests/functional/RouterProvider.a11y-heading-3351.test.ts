/**
 * Whose `<h1>` `announceNavigation` says, and gives the focus to (#3351), under the
 * animations and the loading of Vue. The whole table of cases is in the React suite of
 * the same name: the announcer is one file for the six adapters.
 */
import { createRouter } from "@real-router/core";
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  defineAsyncComponent,
  defineComponent,
  h,
  Transition,
  type Component,
  type VNode,
} from "vue";

import { RouterProvider, RouteView, useRoute } from "@real-router/vue";

import type { Router } from "@real-router/core";
import type { VueWrapper } from "@vue/test-utils";

type Announce = true | { getAnnouncementText: () => string };

interface Seen {
  said: string[];
  focus: string | null | undefined;
}

const ROUTES = [
  { name: "home", path: "/" },
  { name: "about", path: "/about" },
];

const HEADINGS: Record<string, string> = {
  home: "Home",
  about: "About",
  "@@router/UNKNOWN_ROUTE": "Not found",
};

/** How long a page leaves, and how long another one loads. */
const EXIT_MS = 300;
const LOAD_MS = 200;
/** Longer than a heading of the last page is waited out. */
const SLOW_MS = 700;
/** Past the two frames that the announcer gives a page. */
const FRAMES_MS = 60;
/** The announcer waits for a heading no longer than a second. */
const OVER_A_SECOND = 1100;

/** Every text that the region says, in turn. */
let said: string[];

const region = new MutationObserver(() => {
  const text = document.querySelector(
    "[data-real-router-announcer]",
  )?.textContent;

  if (text && text !== said.at(-1)) {
    said.push(text);
  }
});

/** The page of the route, in `around`. */
const pages = (around: (page: VNode) => VNode): Component =>
  defineComponent({
    setup() {
      const { route } = useRoute();

      return () =>
        around(
          h(
            "main",
            { key: route.value.path },
            h("h1", HEADINGS[route.value.name]),
          ),
        );
    },
  });

const Plain = pages((page) => page);
/** The header of the app has an `<h1>` of its own. */
const UnderABrand = pages((page) => h("div", [h("h1", "Acme"), page]));
const OutIn = pages((page) =>
  h(Transition, { mode: "out-in", duration: EXIT_MS }, () => page),
);
const CrossFade = pages((page) =>
  h(Transition, { duration: EXIT_MS }, () => page),
);

/** The heading fades by itself, under a name that the app has given to the transition. */
const SlowHeading = defineComponent({
  setup() {
    const { route } = useRoute();

    return () =>
      h(Transition, { name: "fade", mode: "out-in", duration: SLOW_MS }, () =>
        h("h1", { key: route.value.path }, HEADINGS[route.value.name]),
      );
  },
});

const Kept = (): VNode =>
  h(RouteView, { nodeName: "" }, () => [
    h(RouteView.Match, { segment: "home", keepAlive: true }, () =>
      h("h1", "Home"),
    ),
    h(RouteView.Match, { segment: "about" }, () => h("h1", "About")),
  ]);

/** The pages have no other heading than that of the header. */
const Layout = (): VNode => h("div", [h("h1", "Acme"), h("p", "A page")]);

/** Only the home page has a heading. */
const Bare = (): VNode =>
  h(RouteView, { nodeName: "" }, () => [
    h(RouteView.Match, { segment: "home" }, () => h("h1", "Home")),
    h(RouteView.Match, { segment: "about" }, () => h("p", "No heading")),
  ]);

/** The code of the page loads once the page has opened. */
const lazyPages = (): Component => {
  const About = defineAsyncComponent(
    () =>
      new Promise<Component>((resolve) => {
        setTimeout(() => {
          resolve(() => h("h1", "About"));
        }, LOAD_MS);
      }),
  );

  return () =>
    h(RouteView, { nodeName: "" }, () => [
      h(RouteView.Match, { segment: "home" }, () => h("h1", "Home")),
      h(RouteView.Match, { segment: "about" }, () => h(About)),
    ]);
};

describe("RouterProvider announceNavigation — whose heading (#3351)", () => {
  let router: Router;
  let wrapper: VueWrapper;

  async function open(
    App: Component,
    announceNavigation: Announce = true,
  ): Promise<void> {
    await router.start("/");
    wrapper = mount(
      () => h(RouterProvider, { router, announceNavigation }, () => h(App)),
      {
        attachTo: document.body,
        // The animation of the test utils ends at once.
        global: { stubs: { transition: false } },
      },
    );
    await vi.advanceTimersByTimeAsync(150);
  }

  const seen = (): Seen => {
    const focused = document.activeElement;

    return {
      said: [...said],
      focus: focused === document.body ? "nothing" : focused?.textContent,
    };
  };

  beforeEach(() => {
    said = [];
    region.observe(document.body, { childList: true, subtree: true });
    vi.useFakeTimers();
    document.title = "Shop";
    router = createRouter(ROUTES, { allowNotFound: true });
  });

  afterEach(() => {
    wrapper.unmount();
    router.stop();
    vi.useRealTimers();
    region.disconnect();
    document.title = "";
  });

  it.each<[string, Component]>([
    ["with no other page around", Plain],
    ["with an <h1> of the header above it", UnderABrand],
    ["with a page before it that keepAlive has taken out", Kept],
    ["that waits for the last one to leave", OutIn],
    ["that waits for a slow heading to leave", SlowHeading],
    ["that comes in beside the last one", CrossFade],
    ["whose code loads once it is open", lazyPages()],
  ])(
    "a page %s is announced, and its heading has the focus",
    async (_, App) => {
      await open(App);

      void router.navigate("about");
      await vi.advanceTimersByTimeAsync(OVER_A_SECOND);

      expect(seen()).toStrictEqual({
        said: ["Navigated to About"],
        focus: "About",
      });
    },
  );

  it.each<[string, Component, Announce, Seen, Seen]>([
    [
      "a page under the heading of the last one is announced after a wait",
      Layout,
      true,
      { said: [], focus: "nothing" },
      { said: ["Navigated to Acme"], focus: "Acme" },
    ],
    [
      "a page with no heading is announced after a wait, by the title",
      Bare,
      true,
      { said: [], focus: "nothing" },
      { said: ["Navigated to Shop"], focus: "nothing" },
    ],
    [
      "a text of the app is said at once, and the focus comes with the heading",
      lazyPages(),
      { getAnnouncementText: () => "Opened" },
      { said: ["Opened"], focus: "nothing" },
      { said: ["Opened"], focus: "About" },
    ],
  ])("%s", async (_, App, announceNavigation, soon, later) => {
    await open(App, announceNavigation);

    void router.navigate("about");
    await vi.advanceTimersByTimeAsync(FRAMES_MS);

    const early = seen();

    await vi.advanceTimersByTimeAsync(OVER_A_SECOND);

    expect({ soon: early, later: seen() }).toStrictEqual({ soon, later });
  });

  it("a 404 that takes the place of the page as it leaves is announced", async () => {
    await open(OutIn);

    router.navigateToNotFound("/gone");
    await vi.advanceTimersByTimeAsync(OVER_A_SECOND);

    expect(seen()).toStrictEqual({
      said: ["Navigated to Not found"],
      focus: "Not found",
    });
  });
});
