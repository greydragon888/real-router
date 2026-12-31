/**
 * Whose `<h1>` `announceNavigation` says, and gives the focus to (#3351). The whole
 * table of cases is in the React suite of the same name: the announcer is one file for
 * the six adapters.
 */
import { createRouter } from "@real-router/core";
import { act, render } from "@testing-library/preact";
import { lazy, Suspense } from "preact/compat";
import { useEffect, useState } from "preact/hooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider, useRoute } from "@real-router/preact";

import type { Router } from "@real-router/core";
import type { ComponentProps, FunctionComponent, VNode } from "preact";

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

const FRAME_MS = 10;
/** How long a page leaves, and how long another one loads. */
const EXIT_MS = 300;
const LOAD_MS = 200;
/** Past the two frames that the announcer gives a page. */
const FRAMES_MS = 60;
/** The announcer waits for a heading no longer than a second. */
const OVER_A_SECOND = 1100;

function announced(): string | null | undefined {
  return document.querySelector("[data-real-router-announcer]")?.textContent;
}

/** Every text that the region says, in turn. */
let said: string[];

const region = new MutationObserver(() => {
  const text = announced();

  if (text && text !== said.at(-1)) {
    said.push(text);
  }
});

function focused(): Element | null {
  return document.activeElement;
}

const seen = (): Seen => ({
  said: [...said],
  focus: focused() === document.body ? "nothing" : focused()?.textContent,
});

/** By the frame: what a timer sets is on the page once the `act()` around it ends. */
async function advance(ms: number): Promise<void> {
  for (let passed = 0; passed < ms; passed += FRAME_MS) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FRAME_MS);
    });
  }
}

const Plain: FunctionComponent = () => {
  const { route } = useRoute();

  return <h1 key={route.name}>{HEADINGS[route.name]}</h1>;
};

/** The header of the app has an `<h1>` of its own. */
const UnderABrand: FunctionComponent = () => (
  <>
    <h1>Acme</h1>
    <Plain />
  </>
);

/** The pages have no other heading than that of the header. */
const Layout: FunctionComponent = () => (
  <>
    <h1>Acme</h1>
    <p>A page</p>
  </>
);

/** Only the home page has a heading. */
const Bare: FunctionComponent = () => {
  const { route } = useRoute();

  return route.name === "home" ? <h1>Home</h1> : <p>No heading</p>;
};

/** The old page stays until it has left, as under `<AnimatePresence mode="wait">`. */
const OutIn: FunctionComponent = () => {
  const { route } = useRoute();
  const [shown, setShown] = useState(route.name);
  const isLeaving = shown !== route.name;

  useEffect(() => {
    if (!isLeaving) {
      return;
    }

    const exit = setTimeout(() => {
      setShown(route.name);
    }, EXIT_MS);

    return () => {
      clearTimeout(exit);
    };
  }, [isLeaving, route.name]);

  return (
    <main key={shown} inert={isLeaving}>
      <h1>{HEADINGS[shown]}</h1>
    </main>
  );
};

/** The code of the page loads once the page has opened. */
const lazyPages = (): FunctionComponent => {
  const About = lazy(
    () =>
      new Promise<{ default: () => VNode }>((resolve) => {
        setTimeout(() => {
          resolve({ default: () => <h1>About</h1> });
        }, LOAD_MS);
      }),
  );

  return () => {
    const { route } = useRoute();

    return route.name === "about" ? (
      <Suspense fallback={<p>Loading</p>}>
        <About />
      </Suspense>
    ) : (
      <Plain />
    );
  };
};

describe("RouterProvider announceNavigation — whose heading (#3351)", () => {
  let router: Router;

  /** From the home page of the app to the other one. */
  async function goToAbout(
    App: FunctionComponent,
    announceNavigation: Announce = true,
  ): Promise<void> {
    await router.start("/");
    render(
      <RouterProvider router={router} announceNavigation={announceNavigation}>
        <App />
      </RouterProvider>,
    );
    await advance(150);

    await act(async () => {
      await router.navigate("about");
    });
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

  it.each<[string, FunctionComponent]>([
    ["with no other page around", Plain],
    ["with an <h1> of the header above it", UnderABrand],
    ["that waits for the last one to leave", OutIn],
    ["whose code loads once it is open", lazyPages()],
  ])(
    "a page %s is announced, and its heading has the focus",
    async (_, App) => {
      await goToAbout(App);
      await advance(OVER_A_SECOND);

      expect(seen()).toStrictEqual({
        said: ["Navigated to About"],
        focus: "About",
      });
    },
  );

  it.each<[string, FunctionComponent, Announce, Seen, Seen]>([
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
    await goToAbout(App, announceNavigation);
    await advance(FRAMES_MS);

    const early = seen();

    await advance(OVER_A_SECOND);

    expect({ soon: early, later: seen() }).toStrictEqual({ soon, later });
  });
});
