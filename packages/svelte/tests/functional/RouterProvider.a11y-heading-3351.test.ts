/**
 * Whose `<h1>` `announceNavigation` says, and gives the focus to (#3351), under the
 * transitions and the loading of Svelte. The whole table of cases is in the React suite
 * of the same name: the announcer is one file for the six adapters.
 */
import { createRouter } from "@real-router/core";
import { render } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AboutPage from "../helpers/AboutPage.svelte";
import FadingApp from "../helpers/FadingApp.svelte";
import HeadingPages from "../helpers/HeadingPages.svelte";
import LazyPages from "../helpers/LazyPages.svelte";

import type { Router } from "@real-router/core";
import type { Component } from "svelte";

interface Seen {
  said: string[];
  focus: string | null | undefined;
}

const ROUTES = [
  { name: "home", path: "/" },
  { name: "about", path: "/about" },
];

/** How long a page leaves, and how long another one loads. */
const EXIT_MS = 300;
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

/** The code of the page loads once the page has opened. */
const loader = (): Promise<{ default: Component }> =>
  new Promise((resolve) => {
    setTimeout(() => {
      resolve({ default: AboutPage });
    }, LOAD_MS);
  });

/** jsdom plays no animation: Svelte asks for one, and waits for its end. */
function animate(
  _: unknown,
  { duration = 0 }: { duration?: number } = {},
): Partial<Animation> {
  const animation: Partial<Animation> = {
    cancel: () => {
      clearTimeout(end);
    },
  };
  const end = setTimeout(() => {
    animation.onfinish?.call(
      animation as Animation,
      new Event("finish") as AnimationPlaybackEvent,
    );
  }, duration);

  return animation;
}

describe("RouterProvider announceNavigation — whose heading (#3351)", () => {
  let router: Router;

  /** From the home page of the app to the other one. */
  async function goToAbout(renderApp: () => void): Promise<void> {
    await router.start("/");
    renderApp();
    await vi.advanceTimersByTimeAsync(150);

    void router.navigate("about");
  }

  beforeEach(() => {
    said = [];
    region.observe(document.body, { childList: true, subtree: true });
    vi.useFakeTimers();
    document.title = "Shop";
    router = createRouter(ROUTES);
    Element.prototype.animate = animate as typeof Element.prototype.animate;
  });

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
    region.disconnect();
    document.title = "";
    Reflect.deleteProperty(Element.prototype, "animate");
  });

  it.each<[string, () => void]>([
    [
      "that takes the place of the last one at once",
      () => {
        render(FadingApp, { props: { router, exit: 0, delay: 0 } });
      },
    ],
    [
      "with an <h1> of the header above it",
      () => {
        const headings = { header: "Acme", home: "Home", about: "About" };

        render(HeadingPages, { props: { router, headings } });
      },
    ],
    [
      "that fades in as the last one fades out",
      () => {
        render(FadingApp, { props: { router, exit: EXIT_MS, delay: 0 } });
      },
    ],
    [
      "that fades in after the last one",
      () => {
        render(FadingApp, { props: { router, exit: EXIT_MS, delay: EXIT_MS } });
      },
    ],
    [
      "whose code loads once it is open",
      () => {
        render(LazyPages, { props: { router, loader } });
      },
    ],
  ])(
    "a page %s is announced, and its heading has the focus",
    async (_, renderApp) => {
      await goToAbout(renderApp);
      await vi.advanceTimersByTimeAsync(OVER_A_SECOND);

      expect(seen()).toStrictEqual({
        said: ["Navigated to About"],
        focus: "About",
      });
    },
  );

  it.each<[string, () => void, Seen, Seen]>([
    [
      "a page under the heading of the last one is announced after a wait",
      () => {
        render(HeadingPages, {
          props: { router, headings: { header: "Acme" } },
        });
      },
      { said: [], focus: "nothing" },
      { said: ["Navigated to Acme"], focus: "Acme" },
    ],
    [
      "a page with no heading is announced after a wait, by the title",
      () => {
        render(HeadingPages, { props: { router, headings: { home: "Home" } } });
      },
      { said: [], focus: "nothing" },
      { said: ["Navigated to Shop"], focus: "nothing" },
    ],
    [
      "a text of the app is said at once, and the focus comes with the heading",
      () => {
        const announceNavigation = { getAnnouncementText: () => "Opened" };

        render(LazyPages, { props: { router, loader, announceNavigation } });
      },
      { said: ["Opened"], focus: "nothing" },
      { said: ["Opened"], focus: "About" },
    ],
  ])("%s", async (_, renderApp, soon, later) => {
    await goToAbout(renderApp);
    await vi.advanceTimersByTimeAsync(FRAMES_MS);

    const early = seen();

    await vi.advanceTimersByTimeAsync(OVER_A_SECOND);

    expect({ soon: early, later: seen() }).toStrictEqual({ soon, later });
  });
});
