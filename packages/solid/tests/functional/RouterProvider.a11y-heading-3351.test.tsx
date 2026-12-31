/**
 * Whose `<h1>` `announceNavigation` says, and gives the focus to (#3351). The whole
 * table of cases is in the React suite of the same name: the announcer is one file for
 * the six adapters.
 */
import { createRouter } from "@real-router/core";
import { render } from "@solidjs/testing-library";
import { createSignal, lazy, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider, RouteView, useRoute } from "@real-router/solid";

import type { Router } from "@real-router/core";
import type { JSX } from "@solidjs/web";
import type { Component, ComponentProps } from "solid-js";

type Announce = NonNullable<
  ComponentProps<typeof RouterProvider>["announceNavigation"]
>;

interface Seen {
  said: string[];
  focus: string | null | undefined;
}

const ROUTES = [
  { name: "home", path: "/" },
  { name: "about", path: "/about" },
];

const HEADINGS: Record<string, string> = { home: "Home", about: "About" };

/** How long the code of a page loads. */
const LOAD_MS = 200;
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

function seen(): Seen {
  const focused = document.activeElement;

  return {
    said: [...said],
    focus: focused === document.body ? "nothing" : focused?.textContent,
  };
}

const Plain = (): JSX.Element => {
  const state = useRoute();

  return (
    <Show when={state().route.name} keyed>
      {(name) => <h1>{HEADINGS[name]}</h1>}
    </Show>
  );
};

/** The app keeps the page for the way back, and hides it. */
const Hidden = (): JSX.Element => {
  const state = useRoute();
  const isHome = (): boolean => state().route.name === "home";

  return (
    <>
      <h1
        ref={(h1) => {
          // jsdom has none.
          h1.checkVisibility = isHome;
        }}
      >
        Home
      </h1>
      <Show when={!isHome()}>
        <Plain />
      </Show>
    </>
  );
};

/** The header of the app has an `<h1>` of its own. */
const UnderABrand = (): JSX.Element => (
  <>
    <h1>Acme</h1>
    <Plain />
  </>
);

/** The pages have no other heading than that of the header. */
const Layout = (): JSX.Element => (
  <>
    <h1>Acme</h1>
    <p>A page</p>
  </>
);

/** Only the home page has a heading. */
const Bare = (): JSX.Element => {
  const state = useRoute();

  return (
    <Show when={state().route.name === "home"} fallback={<p>No heading</p>}>
      <h1>Home</h1>
    </Show>
  );
};

/** The code of the page loads under a `fallback` once the page has opened. */
const lazyPages = (): Component => {
  const About = lazy(
    () =>
      new Promise<{ default: Component }>((resolve) => {
        setTimeout(() => {
          resolve({ default: () => <h1>About</h1> });
        }, LOAD_MS);
      }),
  );

  return () => (
    <RouteView nodeName="">
      <RouteView.Match segment="home">
        <h1>Home</h1>
      </RouteView.Match>
      <RouteView.Match segment="about" fallback={<p>Loading</p>}>
        <About />
      </RouteView.Match>
    </RouteView>
  );
};

describe("RouterProvider announceNavigation — whose heading (#3351)", () => {
  let router: Router;

  /** From the home page of the app to the other one. */
  async function goToAbout(
    App: Component,
    announceNavigation: () => Announce = () => true,
  ): Promise<void> {
    await router.start("/");
    render(() => (
      <RouterProvider router={router} announceNavigation={announceNavigation()}>
        <App />
      </RouterProvider>
    ));
    await vi.advanceTimersByTimeAsync(150);

    void router.navigate("about");
  }

  beforeEach(() => {
    said = [];
    region.observe(document.body, { childList: true, subtree: true });
    vi.useFakeTimers();
    document.title = "Shop";
    router = createRouter(ROUTES);
  });

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
    region.disconnect();
    document.title = "";
  });

  it.each<[string, Component]>([
    ["with no other page around", Plain],
    ["with a page before it that the app hides", Hidden],
    ["with an <h1> of the header above it", UnderABrand],
    ["whose code loads once it is open", lazyPages()],
  ])(
    "a page %s is announced, and its heading has the focus",
    async (_, App) => {
      await goToAbout(App);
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
    await goToAbout(App, () => announceNavigation);
    await vi.advanceTimersByTimeAsync(FRAMES_MS);

    const early = seen();

    await vi.advanceTimersByTimeAsync(OVER_A_SECOND);

    expect({ soon: early, later: seen() }).toStrictEqual({ soon, later });
  });

  it("a page is not announced once the app has switched that off, before its heading came", async () => {
    const [isOn, setIsOn] = createSignal(true);

    await goToAbout(lazyPages(), isOn);
    await vi.advanceTimersByTimeAsync(FRAMES_MS);
    setIsOn(false);
    await vi.advanceTimersByTimeAsync(OVER_A_SECOND);

    expect(seen()).toStrictEqual({ said: [], focus: "nothing" });
  });
});
