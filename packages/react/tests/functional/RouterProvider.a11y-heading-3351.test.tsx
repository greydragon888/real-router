/**
 * Whose `<h1>` `announceNavigation` says, and gives the focus to (#3351): that of the
 * page that has opened. Another page may still have its own in the document, hidden or
 * on its way out, and the new one may come later than the commit.
 */
import { createRouter } from "@real-router/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { lazy, Suspense, useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  RouterProvider,
  RouteView,
  useRoute,
  useRouteNode,
  useRouter,
} from "@real-router/react";

import type { Router } from "@real-router/core";
import type { RenderResult } from "@testing-library/react";
import type {
  ComponentProps,
  ComponentType,
  ReactElement,
  ReactNode,
} from "react";

type Announce = NonNullable<
  ComponentProps<typeof RouterProvider>["announceNavigation"]
>;

const ROUTES = [
  { name: "home", path: "/" },
  { name: "about", path: "/about?tab" },
  { name: "users", path: "/users" },
  { name: "item", path: "/items/:id" },
  { name: "notes", path: "/notes" },
  { name: "vault", path: "/vault", canActivate: () => () => false },
];

const QUERY = { tab: "team" };

const UNKNOWN = "@@router/UNKNOWN_ROUTE";

const HEADINGS: Record<string, string> = {
  home: "Home",
  about: "About",
  users: "Users",
  item: "Item",
  [UNKNOWN]: "Not found",
};

const FRAME_MS = 10;
/** Past the two frames that the announcer gives a page. */
const FRAMES_MS = 60;
/** How long a page leaves, and how long another one loads. */
const EXIT_MS = 300;
const LOAD_MS = 200;
/** Longer than a heading of the last page is waited out. */
const SLOW_MS = 700;
/** The announcer waits for a heading no longer than a second. */
const ALMOST_A_SECOND = 900;
const OVER_A_SECOND = 1100;
/** A text leaves the region seven seconds after it was said. */
const CLEARED_AFTER = 7000;

/** What the region has said, a text after a text, and what it shows. */
let said: string[];
let shown: string;

function announced(): string | null | undefined {
  return document.querySelector("[data-real-router-announcer]")?.textContent;
}

function focused(): Element | null {
  return document.activeElement;
}

/** The label of what has the focus, the text of a heading among them. */
function nameOfFocused(): string | null | undefined {
  return (
    focused()?.getAttribute("aria-label") ??
    (focused() === document.body ? "nothing" : focused()?.textContent.trim())
  );
}

/** By the frame: what a timer sets is on the page once the `act()` around it ends. */
async function advance(ms: number): Promise<void> {
  for (let passed = 0; passed < ms; passed += FRAME_MS) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FRAME_MS);
    });

    const text = announced()?.replace("Navigated to ", "") ?? "";

    if (text && text !== shown) {
      said.push(text);
    }

    shown = text;
  }
}

function Page(): ReactNode {
  const { route } = useRoute();
  const heading = HEADINGS[route.name];

  return heading ? <h1>{heading}</h1> : <p>No heading</p>;
}

const Plain = (): ReactNode => {
  const { route } = useRoute();

  return <Page key={route.path} />;
};

const Kept = (): ReactNode => (
  <RouteView nodeName="">
    <RouteView.Match segment="home" keepAlive>
      <h1>Home</h1>
    </RouteView.Match>
    <RouteView.Match segment="about">
      <h1>About</h1>
    </RouteView.Match>
    <RouteView.Match segment="users">
      <h1>Users</h1>
    </RouteView.Match>
  </RouteView>
);

/** The header of the app has an `<h1>` of its own. */
const underA =
  (heading: ReactElement) =>
  (Pages: ComponentType): ComponentType =>
  () => (
    <>
      {heading}
      <Pages />
    </>
  );

const underABrand = underA(<h1>Acme</h1>);
/** The styles draw it. */
const underALogo = underA(<h1 className="logo" />);
const underAHiddenHeading = underA(<h1 style={{ display: "none" }}>Acme</h1>);

/** The footer of the app has an `<h1>`, too. */
const overA =
  (heading: ReactElement) =>
  (Pages: ComponentType): ComponentType =>
  () => (
    <>
      <Pages />
      {heading}
    </>
  );

/**
 * Keeps a page on the screen while it leaves, as `<AnimatePresence>` of `motion` does.
 * With `isWaiting` the next one comes after it, as with `mode="wait"`.
 */
function Leaving({
  page,
  isWaiting,
  isInert,
  exitMs = EXIT_MS,
}: Readonly<{
  page: ReactElement;
  isWaiting: boolean;
  isInert: boolean;
  exitMs?: number | undefined;
}>): ReactNode {
  const [last, setLast] = useState(page);
  const isLeaving = last.key !== page.key;

  useEffect(() => {
    if (!isLeaving) {
      return;
    }

    const exit = setTimeout(() => {
      setLast(page);
    }, exitMs);

    return () => {
      clearTimeout(exit);
    };
  }, [exitMs, isLeaving, page]);

  return (
    <>
      <main key={last.key} inert={isLeaving && isInert}>
        {isLeaving ? last : page}
      </main>
      {isLeaving && !isWaiting && <main key={page.key}>{page}</main>}
    </>
  );
}

/** A page keeps its text as it leaves. */
const still =
  (isWaiting: boolean, isInert: boolean, exitMs?: number): ComponentType =>
  () => {
    const { route } = useRoute();

    return (
      <Leaving
        page={
          <article key={route.path}>
            <h1>{HEADINGS[route.name]}</h1>
            <button type="button" aria-label="On the page" />
          </article>
        }
        isWaiting={isWaiting}
        isInert={isInert}
        exitMs={exitMs}
      />
    );
  };

/** The page that leaves shows the new route already, as a `<RouteView>` in it does. */
const Live = (): ReactNode => {
  const { route } = useRoute();

  return <Leaving page={<Page key={route.path} />} isWaiting isInert />;
};

/** The page of the route, or what the app says while there is none. */
const orASorry =
  (isAnimated: boolean): ComponentType =>
  () => {
    const { route } = useRouteNode("");
    const page = (
      <h1 key={route?.path ?? "none"}>
        {route ? HEADINGS[route.name] : "Sorry"}
      </h1>
    );

    return isAnimated ? (
      <Leaving page={page} isWaiting isInert={false} />
    ) : (
      page
    );
  };

/** The code of the page loads once the page has opened. */
const lazyPages = (loadMs = LOAD_MS): ComponentType => {
  const About = lazy(
    () =>
      new Promise<{ default: ComponentType }>((resolve) => {
        setTimeout(() => {
          resolve({ default: () => <h1>About</h1> });
        }, loadMs);
      }),
  );

  return () => {
    const { route } = useRoute();

    return route.name === "about" ? (
      <Suspense fallback={<p>Loading</p>}>
        <About />
      </Suspense>
    ) : (
      <Page key={route.path} />
    );
  };
};

/** The text of a heading comes later than its page. */
function useHeading(loadMs: number): string | undefined {
  const { route } = useRoute();
  const [heading, setHeading] = useState<string>();

  useEffect(() => {
    const load = setTimeout(() => {
      setHeading(HEADINGS[route.name]);
    }, loadMs);

    return () => {
      clearTimeout(load);
    };
  }, [loadMs, route.name]);

  return heading;
}

type Late = ComponentType<Readonly<{ loadMs: number }>>;

/** The heading is on the page at once, with a space for its text. */
const Loaded: Late = ({ loadMs }) => <h1> {useHeading(loadMs)} </h1>;

/** The heading itself comes with the text. */
const Fetched: Late = ({ loadMs }) => {
  const heading = useHeading(loadMs);

  return heading ? <h1>{heading}</h1> : <p>Loading</p>;
};

const dataPages =
  (loadMs = LOAD_MS): ComponentType =>
  () => {
    const { route } = useRoute();

    return route.name === "about" ? (
      <Loaded loadMs={loadMs} />
    ) : (
      <Page key={route.path} />
    );
  };

const DataPages = dataPages();

/** Another page opens under this heading, a 404 too. The app says so while it has none. */
const headed =
  (heading: ReactElement): ComponentType =>
  () => {
    const { route } = useRouteNode("");

    if (!route) {
      return <h1>Sorry</h1>;
    }

    return ["about", UNKNOWN].includes(route.name) ? (
      heading
    ) : (
      <Page key={route.path} />
    );
  };

const takeFocus = (element: HTMLElement | null): void => {
  element?.focus();
};

const FOCUSED = { "aria-label": "Name", ref: takeFocus };

/** The elements in a web component. */
const inside = (host: HTMLElement, ...elements: HTMLElement[]): void => {
  // Strict Mode calls a ref twice.
  (host.shadowRoot ?? host.attachShadow({ mode: "open" })).append(...elements);
};

/** The field of a web component is often a web component, too. */
const takeFocusInside = (form: HTMLElement | null): void => {
  if (form) {
    const host = document.createElement("div");
    const field = document.createElement("input");

    inside(host, field);
    inside(form, host);
    field.focus();
  }
};

/** Another page puts the focus where it wants it as it opens. */
const formPages = (
  loadMs: number,
  control = <input {...FOCUSED} />,
  Heading = Loaded,
): ComponentType =>
  headed(
    <>
      <Heading loadMs={loadMs} />
      {control}
    </>,
  );

const NoHeadings = (): ReactNode => {
  const { route } = useRoute();

  return <h2>{HEADINGS[route.name]}</h2>;
};

/** Pages under one heading, and a dialog with another. */
function Tabs(): ReactNode {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <h1>Settings</h1>
      <NoHeadings />
      <button
        type="button"
        aria-label="Edit"
        onClick={() => {
          setIsOpen(true);
        }}
      />
      {isOpen && (
        <dialog open>
          <h1>Edit the profile</h1>
        </dialog>
      )}
    </>
  );
}

/** A dialog with a heading opens by itself on the page, and takes the focus. */
function News(): ReactNode {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const opening = setTimeout(() => {
      setIsOpen(true);
    }, SLOW_MS);

    return () => {
      clearTimeout(opening);
    };
  }, []);

  return (
    isOpen && (
      <dialog open {...FOCUSED} tabIndex={-1}>
        <h1>What is new</h1>
      </dialog>
    )
  );
}

/** The page writes a query of its own as it opens. */
const writingTheirQuery =
  (Pages: ComponentType): ComponentType =>
  () => {
    const router = useRouter();
    const { route } = useRoute();

    useEffect(() => {
      if (route.name === "about") {
        void router.navigate("about", {}, QUERY, { replace: true });
      }
    }, [route.name, router]);

    return <Pages />;
  };

describe("RouterProvider announceNavigation — whose heading (#3351)", () => {
  let router: Router;

  const appOf = (
    App: ComponentType,
    announceNavigation: Announce,
  ): ReactElement => (
    <RouterProvider router={router} announceNavigation={announceNavigation}>
      <button type="button" aria-label="Menu" />
      <input aria-label="Search" />
      <App />
    </RouterProvider>
  );

  /** The app at `url`, past the Safari-ready window of the announcer. */
  async function open(
    App: ComponentType,
    url = "/",
    announceNavigation: Announce = true,
    forMs = 150,
  ): Promise<RenderResult> {
    router = createRouter(ROUTES, { allowNotFound: true });
    // A guard may refuse the first page.
    await router.start(url).catch(() => undefined);

    const view = render(appOf(App, announceNavigation));

    await advance(forMs);

    return view;
  }

  async function go(
    name: string,
    params: Record<string, string> = {},
    search: Record<string, string> = {},
  ): Promise<void> {
    await act(async () => {
      await router.navigate(name, params, search);
    });
  }

  beforeEach(() => {
    said = [];
    shown = "";
    vi.useFakeTimers();
    document.title = "Shop";
    Object.assign(HTMLElement.prototype, {
      // jsdom has none. React hides a page with a style of its own.
      checkVisibility(this: HTMLElement) {
        return !this.matches('[style*="none"], [style*="none"] *');
      },
    });
  });

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
    document.title = "";
    Reflect.deleteProperty(HTMLElement.prototype, "checkVisibility");
  });

  describe("the page that has opened", () => {
    it.each<[string, ComponentType]>([
      ["with no other page around", Plain],
      ["with a page before it that keepAlive hides", Kept],
      ["with an <h1> of the header above it", underABrand(Plain)],
      [
        "with more of them under its own",
        headed(
          <>
            <h1>About</h1>
            <article>
              <h1>A post</h1>
            </article>
          </>,
        ),
      ],
      ["that waits for the last one to leave", still(true, true)],
      ["that waits for one with no mark on it", still(true, false)],
      ["that comes in as the last one leaves", still(false, true)],
      ["that comes in beside one with no mark on it", still(false, false)],
      ["that the one on its way out shows, too", Live],
      ["whose code loads once it is open", lazyPages()],
      ["whose heading comes with its data", DataPages],
      ["that writes its query as it opens", writingTheirQuery(Page)],
      ["that writes its query ahead of its data", writingTheirQuery(DataPages)],
    ])("%s is announced, and its heading has the focus", async (_, App) => {
      await open(App);
      await go("about");
      await advance(EXIT_MS + LOAD_MS);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["About"],
        focus: "About",
      });
    });

    it("is announced on the way through pages that keepAlive hides, and back", async () => {
      const focus: unknown[] = [];

      await open(Kept);

      for (const name of ["about", "users", "home"]) {
        await go(name);
        await advance(FRAMES_MS);
        focus.push(nameOfFocused());
      }

      expect({ said, focus }).toStrictEqual({
        said: ["About", "Users", "Home"],
        focus: ["About", "Users", "Home"],
      });
    });

    it("is announced past a heading that the last page has changed since", async () => {
      await open(still(true, false));
      screen.getByRole("heading").textContent = "Home (3)";
      await go("about");
      await advance(EXIT_MS + LOAD_MS);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["About"],
        focus: "About",
      });
    });

    it("is waited for after a page with no heading, too", async () => {
      await open(DataPages);
      await go("notes");
      await advance(FRAMES_MS);
      await go("about");
      await advance(EXIT_MS);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["About"],
        focus: "About",
      });
    });

    // No leave comes before the commit of `navigateToNotFound()`.
    it.each<[string, string[], string[]]>([
      ["the first page", [], ["Not found"]],
      ["the page of a navigation", ["users"], ["Users", "Not found"]],
    ])("is a 404 that waits for %s to leave", async (_, way, texts) => {
      await open(still(true, false));

      for (const name of way) {
        await go(name);
        await advance(EXIT_MS + LOAD_MS);
      }

      act(() => {
        router.navigateToNotFound("/gone");
      });
      await advance(EXIT_MS + LOAD_MS);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: texts,
        focus: "Not found",
      });
    });

    // The looks for the heading of the last page end with it, wherever one is due.
    it.each([100, 110, 120, 130, 140])(
      "is a 404 in the place of a page that still loads, at once, after %i ms",
      async (ms) => {
        await open(lazyPages());
        await go("about");
        await advance(ms);
        act(() => {
          router.navigateToNotFound("/gone");
        });
        await advance(FRAMES_MS);

        expect({ said, focus: nameOfFocused() }).toStrictEqual({
          said: ["Not found"],
          focus: "Not found",
        });
      },
    );

    // The app shows a screen of its own in the place of a page that did not open (#3364).
    it.each<[string, boolean]>([
      ["in the place of that screen", false],
      ["once that screen has left", true],
    ])("is the first after a failed start, %s", async (_, isAnimated) => {
      await open(orASorry(isAnimated), "/vault");
      await go("about");
      await advance(EXIT_MS + LOAD_MS);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["About"],
        focus: "About",
      });
    });

    it("is a 404 in the place of the first page, as soon as that has opened", async () => {
      await open(Page, "/items/1", true, 0);
      act(() => {
        router.navigateToNotFound("/items/1");
      });
      await advance(EXIT_MS);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["Not found"],
        focus: "Not found",
      });
    });
  });

  describe("the wait for its heading", () => {
    it("is a second long for a page that has none", async () => {
      await open(Page);
      await go("notes");
      await advance(ALMOST_A_SECOND);

      const early = [...said];

      await advance(OVER_A_SECOND - ALMOST_A_SECOND);

      expect({ early, said, focus: nameOfFocused() }).toStrictEqual({
        early: [],
        said: ["Shop"],
        focus: "nothing",
      });
    });

    it.each<[string, Announce, string]>([
      ["", true, "Shop"],
      [
        ", also under a text of the app",
        { getAnnouncementText: () => "Opened" },
        "Opened",
      ],
    ])("is no longer than that%s", async (_, announceNavigation, text) => {
      const Pages = overA(<h1 className="logo" />)(dataPages(OVER_A_SECOND));

      await open(Pages, "/", announceNavigation);
      await go("about");
      await advance(OVER_A_SECOND + LOAD_MS);

      // The heading has the focus by the time that its text comes.
      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: [text],
        focus: "About",
      });
    });

    it("ends with the options of that moment", async () => {
      const { rerender } = await open(DataPages, "/", { prefix: "Now on " });

      await go("about");
      await advance(FRAMES_MS);
      // The app goes to another language with the page.
      rerender(appOf(DataPages, { prefix: "Jetzt auf " }));
      await advance(LOAD_MS);

      expect(announced()).toBe("Jetzt auf About");
    });

    it.each<[string, ComponentType, Announce, string[], string[]]>([
      ["", Page, true, [], ["Item"]],
      [", under a logo", underALogo(Page), true, [], ["Item"]],
      [", over another one", overA(<h1>News</h1>)(Page), true, [], ["Item"]],
      [
        ", for the focus alone under a text of the app",
        Page,
        { getAnnouncementText: () => "Opened" },
        ["Opened"],
        ["Opened"],
      ],
    ])(
      "is half of it while the heading of the last page stays%s",
      async (_, App, announceNavigation, soon, later) => {
        await open(App, "/items/1", announceNavigation);
        await go("item", { id: "2" });
        await advance(400);

        const early = { said: [...said], focus: nameOfFocused() };

        await advance(200);

        expect({ early, said, focus: nameOfFocused() }).toStrictEqual({
          early: { said: soon, focus: "nothing" },
          said: later,
          focus: "Item",
        });
      },
    );

    it("goes on past that heading, for one of the page's own", async () => {
      await open(underABrand(lazyPages(SLOW_MS)));
      await go("about");
      await advance(OVER_A_SECOND);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["Acme", "About"],
        focus: "About",
      });
    });

    it("is over with that heading, whatever the page writes in it later", async () => {
      await open(Plain);
      await go("about");
      await advance(FRAMES_MS);
      screen.getByRole("heading").textContent = "About (3)";
      await advance(OVER_A_SECOND);

      expect(said).toStrictEqual(["About"]);
    });

    it.each<[string, ComponentType]>([
      ["", Tabs],
      [", a page that has written its query, too", writingTheirQuery(Tabs)],
    ])(
      "is over once the reader has heard of the page and gone on%s",
      async (_, App) => {
        await open(App);
        await go("about");
        await advance(600);
        fireEvent.click(screen.getByLabelText("Edit"));
        await advance(OVER_A_SECOND);

        expect({ said, focus: nameOfFocused() }).toStrictEqual({
          said: ["Settings"],
          focus: "Settings",
        });
      },
    );

    it("is over once a dialog has opened by itself, and has the focus", async () => {
      await open(underABrand(headed(<News />)));
      await go("about");
      await advance(OVER_A_SECOND);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["Acme"],
        focus: "Name",
      });
    });

    it("is over with the first text for a reader who has gone on ahead of it", async () => {
      await open(underABrand(dataPages(SLOW_MS)));
      await go("about");
      await advance(LOAD_MS);
      fireEvent.keyDown(document.body, { key: "Tab" });
      screen.getByLabelText("Menu").focus();
      await advance(OVER_A_SECOND);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["Acme"],
        focus: "Menu",
      });
    });

    it.each<[string, ComponentType]>([
      ["a heading on its way out", still(true, true, SLOW_MS)],
      ["a heading with no text yet", dataPages(SLOW_MS)],
    ])("does not end with %s", async (_, App) => {
      await open(App);
      await go("about");
      await advance(OVER_A_SECOND);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["About"],
        focus: "About",
      });
    });

    it.each<[string, ReactNode]>([
      ["an <img>", <img key="img" alt="About" src="about.png" />],
      ["an <svg>", <svg key="svg" />],
      ["a field with a label", <input key="input" aria-label="Title" />],
    ])("is not for a heading that is %s", async (_, content) => {
      await open(headed(<h1>{content}</h1>));
      await go("about");
      await advance(FRAMES_MS);

      expect({ said, focus: focused()?.localName }).toStrictEqual({
        said: ["Shop"],
        focus: "h1",
      });
    });

    it("is not for a heading that has a label for its text", async () => {
      await open(headed(<h1 aria-label="About" />));
      await go("about");
      await advance(FRAMES_MS);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["Shop"],
        focus: "About",
      });
    });

    it("does not hold the text that the app gives", async () => {
      await open(lazyPages(), "/", {
        getAnnouncementText: (route) => `Opened ${route.name}`,
      });
      await go("about");
      await advance(FRAMES_MS);

      const early = { said: [...said], focus: nameOfFocused() };

      await advance(LOAD_MS);

      expect({ early, said, focus: nameOfFocused() }).toStrictEqual({
        early: { said: ["Opened about"], focus: "nothing" },
        said: ["Opened about"],
        focus: "About",
      });
    });

    it("asks the app for that text once", async () => {
      const getAnnouncementText = vi.fn(() => "Opened");

      await open(lazyPages(), "/", { getAnnouncementText });
      await go("about");
      await advance(FRAMES_MS + LOAD_MS);

      expect({
        asked: getAnnouncementText.mock.calls.length,
        focus: nameOfFocused(),
      }).toStrictEqual({ asked: 1, focus: "About" });
    });

    it.each<[string, ComponentType]>([
      ["has no headings", NoHeadings],
      ["has a hidden one alone", underAHiddenHeading(NoHeadings)],
    ])("is not for an app that %s", async (_, App) => {
      await open(App);
      await go("about");
      await advance(FRAMES_MS);

      expect(said).toStrictEqual(["Shop"]);
    });

    // They have pressed a link, heard nothing, and gone back.
    it.each<[string, string, Record<string, string>, string, () => void]>([
      ["", "users", {}, "Users", () => {}],
      [", though its query is another", "about", QUERY, "About", () => {}],
      [", a page with no heading", "notes", {}, "Shop", () => {}],
      [
        ", though they press a key ahead of its data",
        "about",
        {},
        "About",
        () => {
          fireEvent.keyDown(document.body, { key: "Tab" });
        },
      ],
    ])(
      "leaves the page before to be announced once more%s",
      async (_, name, search, text, step) => {
        await open(DataPages);
        await go(name, {}, search);
        await advance(OVER_A_SECOND);
        await go("item", { id: "1" });
        await go(name);
        await advance(FRAMES_MS);
        act(step);
        await advance(OVER_A_SECOND);

        expect(said).toStrictEqual([text, text]);
      },
    );

    it("leaves a heading that they have just heard unsaid", async () => {
      await open(Page, "/items/1");
      await go("item", { id: "2" });
      await advance(600);
      screen.getByLabelText("Menu").focus();
      await go("item", { id: "3" });
      await advance(100);
      await go("item", { id: "4" });
      await advance(OVER_A_SECOND);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["Item"],
        focus: "Menu",
      });
    });

    it("leaves such a text of the app unsaid as well", async () => {
      await open(Page, "/items/1", { getAnnouncementText: () => "An item" });
      await go("item", { id: "2" });
      await advance(600);
      screen.getByLabelText("Menu").focus();
      await go("item", { id: "3" });
      await advance(OVER_A_SECOND);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["An item"],
        focus: "Menu",
      });
    });

    it("leaves it unsaid, too, when the region is cleared meanwhile", async () => {
      await open(Page, "/items/1");
      await go("item", { id: "2" });
      await advance(CLEARED_AFTER - 250);
      screen.getByLabelText("Menu").focus();
      await go("item", { id: "3" });
      await advance(OVER_A_SECOND);

      expect({ said, shown, focus: nameOfFocused() }).toStrictEqual({
        said: ["Item"],
        shown: "",
        focus: "Menu",
      });
    });

    it("starts anew as the reader opens the page again", async () => {
      await open(Plain);
      await go("notes");
      await advance(600);
      await go("home");
      await go("notes");
      await advance(600);

      const early = [...said];

      await advance(600);

      expect({ early, said }).toStrictEqual({ early: [], said: ["Shop"] });
    });

    it("does not count what the reader has done before it", async () => {
      await open(lazyPages());
      await go("about");
      await advance(100);
      await go("home");
      fireEvent.click(screen.getByLabelText("Menu"));
      await go("about");
      await advance(OVER_A_SECOND);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["About"],
        focus: "About",
      });
    });

    it("ends as the app takes the provider off the page", async () => {
      const { rerender } = await open(DataPages);

      await go("about");
      await advance(100);
      rerender(<h1>About</h1>);

      const timers = vi.getTimerCount();

      await advance(OVER_A_SECOND);

      expect({ timers, focus: nameOfFocused() }).toStrictEqual({
        timers: 0,
        focus: "nothing",
      });
    });
  });

  describe("the focus, with a heading that comes late", () => {
    const by =
      (label: string, step: (element: HTMLElement) => void) => (): void => {
        step(screen.getByLabelText(label));
      };
    const toFocus = (element: HTMLElement): void => {
      element.focus();
    };
    const toPress = (key: string) => (element: HTMLElement) => {
      fireEvent.keyDown(element, { key });
    };

    it.each<[string, string, () => void, string]>([
      ["goes to it from where it was", "Menu", () => {}, "About"],
      ["goes to it from a field of the header", "Search", () => {}, "About"],
      [
        "goes to it from a page that has left",
        "On the page",
        () => {},
        "About",
      ],
      [
        "stays where it has gone since",
        "Menu",
        by("Search", toFocus),
        "Search",
      ],
      ["stays on a button, too", "Search", by("Menu", toFocus), "Menu"],
      [
        "goes to it from where a dialog has given it back",
        "Menu",
        () => {
          by("Search", toFocus)();
          by("Menu", toFocus)();
        },
        "About",
      ],
      ["stays by a key", "Search", by("Search", toPress("a")), "Search"],
      ["stays by a press", "Menu", by("Menu", fireEvent.click), "Menu"],
      ["stays by a touch", "Menu", by("Menu", fireEvent.pointerDown), "Menu"],
      // A screen reader falls silent on one of these.
      ...["Alt", "Control", "Meta", "Shift"].map(
        (key): [string, string, () => void, string] => [
          `goes to it past the key ${key}`,
          "Menu",
          by("Menu", toPress(key)),
          "About",
        ],
      ),
    ])("%s", async (_, from, step, focus) => {
      await open(still(true, false));
      screen.getByLabelText(from).focus();
      await go("about");
      await advance(100);
      act(step);
      await advance(EXIT_MS + LOAD_MS);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["About"],
        focus,
      });
    });

    it("goes to it from the heading of the last page, which has left at once", async () => {
      await open(headed(<Fetched loadMs={LOAD_MS} />));
      await go("users");
      await advance(FRAMES_MS);

      const early = nameOfFocused();

      await go("about");
      await advance(OVER_A_SECOND);

      expect({ said, early, focus: nameOfFocused() }).toStrictEqual({
        said: ["Users", "About"],
        early: "Users",
        focus: "About",
      });
    });

    // What the page focuses as it opens, and what has the focus in the end if an `<h1>`
    // has been on the screen since then.
    const CONTROLS: [string, string, ReactElement][] = [
      ["a field", "Name", <input key="field" {...FOCUSED} />],
      ["a text area", "Name", <textarea key="area" {...FOCUSED} />],
      ["a list", "Name", <select key="list" {...FOCUSED} />],
      // jsdom gives the focus to this one and to a dialog by their tabindex alone.
      [
        "an editor",
        "Name",
        <p key="editor" contentEditable tabIndex={0} {...FOCUSED} />,
      ],
      ["a frame", "Name", <iframe key="frame" title="Card" {...FOCUSED} />],
      [
        "a field of a web component",
        "Name",
        <section key="form" aria-label="Name" ref={takeFocusInside} />,
      ],
      ["a button", "About", <button key="button" type="button" {...FOCUSED} />],
      [
        "a dialog",
        "About",
        <dialog key="dialog" open tabIndex={-1} {...FOCUSED} />,
      ],
    ];

    it.each(CONTROLS)(
      "stays on %s that a page with no <h1> yet has focused",
      async (_, _focus, control) => {
        await open(formPages(LOAD_MS, control, Fetched));
        await go("about");
        await advance(OVER_A_SECOND);

        expect({ said, focus: nameOfFocused() }).toStrictEqual({
          said: ["About"],
          focus: "Name",
        });
      },
    );

    it.each(CONTROLS)(
      "is kept from an <h1> that waits for its text by a field alone: %s",
      async (_, focus, control) => {
        await open(formPages(LOAD_MS, control));
        await go("about");
        await advance(OVER_A_SECOND);

        expect({ said, focus: nameOfFocused() }).toStrictEqual({
          said: ["About"],
          focus,
        });
      },
    );

    // The document tells of the focus in a web component by the component itself.
    it("stays where a web component has moved it", async () => {
      await open(
        underA(<section aria-label="Steps" />)(
          headed(<Fetched loadMs={LOAD_MS} />),
        ),
      );

      const button = document.createElement("button");
      const field = document.createElement("input");

      inside(screen.getByLabelText("Steps"), button, field);
      button.focus();
      await go("about");
      field.focus();
      await advance(OVER_A_SECOND);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["About"],
        focus: "Steps",
      });
    });

    it.each<[string, ComponentType, string, string[], string]>([
      [
        "stays there past a heading of the header, too",
        underABrand(formPages(SLOW_MS)),
        "/",
        ["Acme", "About"],
        "Name",
      ],
      [
        "leaves it for a heading that is there at once",
        formPages(0),
        "/",
        ["About"],
        "About",
      ],
      [
        "leaves it for one like that in an app that has shown no other",
        formPages(0),
        "/notes",
        ["About"],
        "About",
      ],
      [
        "leaves a button there for one that waits for its text",
        formPages(LOAD_MS, <button type="button" {...FOCUSED} />),
        "/notes",
        ["Shop"],
        "About",
      ],
    ])("%s", async (_, App, url, texts, focus) => {
      await open(App, url);
      await go("about");
      await advance(OVER_A_SECOND);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: texts,
        focus,
      });
    });

    it("stays in a field that the page has locked while it loads", async () => {
      await open(formPages(LOAD_MS));
      await go("about");
      await advance(100);

      const field = screen.getByLabelText("Name");

      field.blur();
      await advance(LOAD_MS - 100);
      field.focus();
      await advance(LOAD_MS);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["About"],
        focus: "Name",
      });
    });

    // The link was in the menu, and the page opens under it.
    it.each<[string, string, ComponentType, string, string]>([
      ["goes to", "that waits for its text", DataPages, "About", "About"],
      [
        "goes to",
        "that the pages share",
        underABrand(NoHeadings),
        "Acme",
        "Acme",
      ],
      [
        "goes to",
        "of a page that waits for the last one to leave",
        still(true, true),
        "About",
        "About",
      ],
      [
        "stays there for",
        "of a page that had none on the screen",
        lazyPages(),
        "About",
        "Menu",
      ],
    ])(
      "from the button of a menu that closes ahead of the first look %s an <h1> %s",
      async (_, _which, App, text, focus) => {
        await open(App);
        screen.getByLabelText("Search").focus();
        await go("about");
        screen.getByLabelText("Menu").focus();
        await advance(OVER_A_SECOND);

        expect({ said, focus: nameOfFocused() }).toStrictEqual({
          said: [text],
          focus,
        });
      },
    );

    it.each<[string, Announce, string]>([
      ["", true, "Acme"],
      [
        ", nor with the text of the app",
        { getAnnouncementText: (route) => `Opened ${route.name}` },
        "Opened about",
      ],
    ])(
      "does not go twice to an <h1> that the pages share%s",
      async (_, announce, text) => {
        await open(underABrand(NoHeadings), "/", announce);
        screen.getByLabelText("Search").focus();
        await go("about");
        await advance(EXIT_MS + EXIT_MS);

        const early = nameOfFocused();

        screen.getByLabelText("Search").focus();
        await advance(OVER_A_SECOND);

        expect({ said, early, focus: nameOfFocused() }).toStrictEqual({
          said: [text],
          early: "Acme",
          focus: "Search",
        });
      },
    );

    // No leave has told where the focus was.
    it.each<[string, string, () => void, string]>([
      [
        "a 404",
        "/",
        () => {
          router.navigateToNotFound("/gone");
        },
        "Not found",
      ],
      [
        "the first page after a failed start",
        "/vault",
        () => {
          void router.navigate("about");
        },
        "About",
      ],
    ])("stays in the field of %s", async (_, url, openIt, text) => {
      await open(formPages(LOAD_MS, undefined, Fetched), url);
      act(openIt);
      await advance(OVER_A_SECOND);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: [text],
        focus: "Name",
      });
    });

    // No leave comes before the commit of `navigateToNotFound()`.
    it.each<[string, () => void, string]>([
      ["goes to that of a 404 from where it was", () => {}, "Not found"],
      [
        "stays on a 404 where it has gone since",
        by("Search", toFocus),
        "Search",
      ],
    ])("%s", async (_, step, focus) => {
      await open(still(true, false));
      screen.getByLabelText("Menu").focus();
      act(() => {
        router.navigateToNotFound("/gone");
      });
      await advance(100);
      act(step);
      await advance(EXIT_MS + LOAD_MS);

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["Not found"],
        focus,
      });
    });

    // By its type `activeElement` may be `null`. A throw as the last page is left would
    // refuse the navigation.
    it("goes to it in a document that tells of no focus", async () => {
      const told = vi
        .spyOn(document, "activeElement", "get")
        .mockReturnValue(null);

      await open(DataPages);
      await go("about");
      await advance(LOAD_MS + 100);
      told.mockRestore();

      expect({ said, focus: nameOfFocused() }).toStrictEqual({
        said: ["About"],
        focus: "About",
      });
    });
  });
});
