/**
 * Which navigation is a new page for `announceNavigation` (#3349): one that
 * changes the route or the path. One that changes the query or the hash alone
 * announces nothing and leaves the focus where it is. And the control that the
 * reader is changing keeps the focus on a new page, too, until Enter or a press
 * outside of it ends the change.
 */
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useRef } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { RouterProvider, useRoute, useRouter } from "@real-router/react";

import { layOut, openPage } from "../page/helpers";

import type { Router, State } from "@real-router/core";
import type { RenderResult } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";

const ROUTES = [
  { name: "home", path: "/" },
  { name: "search", path: "/search?q&sort" },
  { name: "item", path: "/items/:id" },
  { name: "find", path: "/find/:q" },
  { name: "guide", path: "/guide" },
  { name: "team", path: "/team?tab" },
  {
    name: "users",
    path: "/users?tab",
    children: [{ name: "list", path: "/" }],
  },
];

const HEADINGS: Record<string, string> = {
  home: "Home",
  search: "Search",
  item: "Item",
  find: "Find",
  guide: "Guide",
  team: "Team",
  users: "Users",
  "users.list": "Everyone",
};

/** The box of the header navigates once the typing has paused for this long. */
const PAUSE_MS = 200;
/** Between two keys of a reader who types on. */
const KEY_MS = 60;
/** The announcer looks for a heading of the new page's own for a second. */
const LOOKING_MS = 1100;

function announced(): string | null | undefined {
  return document.querySelector("[data-real-router-announcer]")?.textContent;
}

function focused(): Element | null {
  return document.activeElement;
}

function heading(): HTMLElement {
  return screen.getByRole("heading", { level: 1 });
}

/**
 * Lets the page draw, the announcer look for its heading, and it speak. React shows
 * a change of its state at the end.
 */
async function advance(ms = LOOKING_MS): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** A navigation of the application's own. */
async function go(navigate: () => unknown): Promise<void> {
  await act(async () => {
    await navigate();
  });
  await advance();
}

/** A key goes to what has the focus: a field that has lost it takes no letter. */
async function type(text: string): Promise<void> {
  for (const letter of text) {
    const target = focused();

    if (target instanceof HTMLInputElement) {
      fireEvent.keyDown(target, { key: letter });
      fireEvent.input(target, { target: { value: target.value + letter } });
    }

    await advance(KEY_MS);
  }
}

/** A choice in a `<select>`, with the events of Firefox, the last one a click. */
async function choose(select: HTMLElement, value: string): Promise<void> {
  select.focus();
  fireEvent.input(select, { target: { value } });
  fireEvent.change(select);
  fireEvent.click(screen.getByRole("option", { name: value }));
  await advance();
}

/** A page that writes the tab it shows into its address. */
function Team(): ReactNode {
  const router = useRouter();
  const { route } = useRoute();
  const { tab } = route.search;

  useEffect(() => {
    if (tab === undefined) {
      void router.navigate("team", {}, { tab: "all" }, { replace: true });
    }
  }, [router, tab]);

  return null;
}

/** A web component: a field and a button of its own, in a shadow root. */
class SiteSearch extends HTMLElement {
  readonly field = document.createElement("input");
  readonly button = document.createElement("button");
  readonly root = this.attachShadow({ mode: "open" });

  get focused(): Element | null {
    return this.root.activeElement;
  }

  connectedCallback(): void {
    this.root.append(this.field, this.button);
  }
}

function Shop(): ReactNode {
  const router = useRouter();
  const { route } = useRoute();
  const pauseRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const search = (q: string): void => {
    void router.navigate("search", {}, { q });
  };

  return (
    <>
      <header>
        <form
          aria-label="Search"
          onSubmit={(event) => {
            event.preventDefault();
            search("cart");
          }}
        >
          <input
            aria-label="Everywhere"
            onInput={({ currentTarget }) => {
              search(currentTarget.value);
            }}
          />
        </form>
        <input
          aria-label="Everywhere, after a pause"
          onInput={({ currentTarget: { value } }) => {
            clearTimeout(pauseRef.current);
            pauseRef.current = setTimeout(() => {
              search(value);
            }, PAUSE_MS);
          }}
        />
        <button
          type="button"
          // The suggestions of a combobox leave the focus in its field.
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            void router.navigate("item", { id: "1" });
          }}
        >
          Suggestion
        </button>
        <button
          type="button"
          // Another way to leave the focus in the field: to open the page at once.
          onPointerDown={(event) => {
            event.preventDefault();
            void router.navigate("item", { id: "2" });
          }}
        >
          Quick suggestion
        </button>
        <button
          type="button"
          // The older way. When such a suggestion goes at once, Firefox sends nothing
          // else for the press of a screen reader.
          onMouseDown={(event) => {
            event.preventDefault();
            void router.navigate("item", { id: "3" });
          }}
        >
          Older suggestion
        </button>
        <select
          aria-label="Page"
          onChange={({ currentTarget }) => {
            void router.navigate(currentTarget.value);
          }}
        >
          <option>home</option>
          <option>guide</option>
        </select>
      </header>
      <main>
        <h1>{HEADINGS[route.name] ?? "Page not found"}</h1>
        {route.name === "search" && (
          <>
            <input
              aria-label="On this page"
              onInput={({ currentTarget }) => {
                search(currentTarget.value);
              }}
            />
            <select
              aria-label="Sort by"
              onChange={({ currentTarget }) => {
                void router.navigate(
                  "search",
                  {},
                  { ...route.search, sort: currentTarget.value },
                );
              }}
            >
              <option>name</option>
              <option>price</option>
            </select>
            {route.search.sort !== undefined && (
              <button
                type="button"
                onClick={() => {
                  void router.navigate("search");
                }}
              >
                Clear the sort
              </button>
            )}
          </>
        )}
        {route.name === "find" && (
          <input
            aria-label="In the path"
            onInput={({ currentTarget }) => {
              void router.navigate("find", { q: currentTarget.value });
            }}
          />
        )}
        {route.name === "guide" && (
          <>
            <input aria-label="Note" />
            <input
              aria-label="Leads away"
              onInput={({ currentTarget }) => {
                void router.navigate("item", { id: currentTarget.value });
              }}
            />
          </>
        )}
        {route.name === "team" && <Team />}
      </main>
    </>
  );
}

describe("RouterProvider announceNavigation — a new page (#3349)", () => {
  let router: Router;

  /** The page at `url`, past the Safari-ready window of the announcer. */
  async function open(
    url: string,
    props: Partial<ComponentProps<typeof RouterProvider>> = {},
    ready = 150,
  ): Promise<RenderResult> {
    await router.start(url);

    const view = render(
      <RouterProvider router={router} announceNavigation {...props}>
        <Shop />
      </RouterProvider>,
    );

    await advance(ready);

    return view;
  }

  beforeAll(() => {
    customElements.define("site-search", SiteSearch);
  });

  beforeEach(() => {
    vi.useFakeTimers();
    router = createRouter(ROUTES, { allowNotFound: true });
    router.usePlugin(browserPluginFactory());
  });

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    history.replaceState(null, "", "/");
  });

  describe("the query or the hash alone", () => {
    it("a field that writes the query takes a whole word", async () => {
      await open("/search");

      const field = screen.getByLabelText<HTMLInputElement>("On this page");

      field.focus();
      await type("cart");
      await advance();

      expect({
        value: field.value,
        url: location.search,
        focus: focused(),
        said: announced(),
      }).toStrictEqual({
        value: "cart",
        url: "?q=cart",
        focus: field,
        said: "",
      });
    });

    it("a field that writes the query takes the rest of the word after a pause", async () => {
      await open("/");
      await go(() => router.navigate("search"));

      expect(announced()).toBe("Navigated to Search");

      const field = screen.getByLabelText<HTMLInputElement>("On this page");

      field.focus();
      await type("ca");
      // The region forgets in seven seconds what it has said.
      await advance(8000);
      await type("rt");
      await advance();

      expect({
        value: field.value,
        focus: focused(),
        said: announced(),
      }).toStrictEqual({ value: "cart", focus: field, said: "" });
    });

    it("a <select> that writes the query keeps the focus", async () => {
      await open("/search");

      const select = screen.getByLabelText("Sort by");

      await choose(select, "price");

      expect({
        url: location.search,
        focus: focused(),
        said: announced(),
      }).toStrictEqual({ url: "?sort=price", focus: select, said: "" });
    });

    it("the section that the scroll spy names leaves the reader in the field", async () => {
      openPage(600);
      await open("/guide", { scrollSpy: { selector: "section" } });

      const note = screen.getByLabelText("Note");
      const section = document.createElement("section");

      note.focus();
      section.id = "first";
      screen.getByRole("main").append(section);
      layOut(section, { y: 0, height: 300, end: 300 });
      await advance(1000);
      await advance();

      expect({
        url: location.hash,
        focus: focused(),
        said: announced(),
      }).toStrictEqual({ url: "#first", focus: note, said: "" });
    });

    it("the section that the scroll spy names after a pause leaves the reader in the note", async () => {
      openPage(600);
      await open("/", { scrollSpy: { selector: "section" } });
      await go(() => router.navigate("guide"));

      const note = screen.getByLabelText<HTMLInputElement>("Note");
      const section = document.createElement("section");

      note.focus();
      await type("ab");
      await advance(8000);
      section.id = "first";
      screen.getByRole("main").append(section);
      layOut(section, { y: 0, height: 300, end: 300 });
      await advance(1000);
      await type("cd");
      await advance();

      expect({
        url: location.hash,
        value: note.value,
        focus: focused(),
        said: announced(),
      }).toStrictEqual({ url: "#first", value: "abcd", focus: note, said: "" });
    });

    it.each([
      [
        "a link to another query",
        () => router.navigate("search", {}, { q: "a", sort: "price" }),
      ],
      [
        "a link to a hash",
        () =>
          router.navigate(
            "search",
            {},
            { q: "a" },
            { hash: "results", hashChange: true, force: true },
          ),
      ],
      [
        "a reload",
        () => router.navigate("search", {}, { q: "a" }, { reload: true }),
      ],
    ])("%s leaves the focus on the link", async (_, navigate) => {
      await open("/search?q=a");

      const link = screen.getByRole("button", { name: "Suggestion" });
      const onCommit = vi.fn();
      const unsubscribe = router.subscribe(onCommit);

      link.focus();
      await go(navigate);
      unsubscribe();

      expect({
        commits: onCommit.mock.calls.length,
        focus: focused(),
        said: announced(),
      }).toStrictEqual({ commits: 1, focus: link, said: "" });
    });

    it("a button that goes with its query takes the focus along", async () => {
      await open("/search?sort=price");

      const button = screen.getByRole("button", { name: "Clear the sort" });

      button.focus();
      fireEvent.click(button);
      await advance();

      expect({
        url: location.search,
        isThere: button.isConnected,
        focus: focused(),
        said: announced(),
      }).toStrictEqual({
        url: "",
        isThere: false,
        focus: document.body,
        said: "",
      });
    });

    it("the slash at the end of the address makes no other page", async () => {
      await open("/search/");

      const field = screen.getByLabelText<HTMLInputElement>("On this page");

      field.focus();
      await type("c");
      await advance();

      expect({
        url: location.pathname + location.search,
        focus: focused(),
        said: announced(),
      }).toStrictEqual({ url: "/search?q=c", focus: field, said: "" });
    });
  });

  describe("another route or another path", () => {
    it.each([
      ["another route", "/", () => router.navigate("guide"), "Guide"],
      [
        "other params",
        "/items/1",
        () => router.navigate("item", { id: "2" }),
        "Item",
      ],
      [
        "another route at the same path",
        "/users?tab=all",
        () => router.navigate("users"),
        "Users",
      ],
      [
        "another page that was not found",
        "/gone/a",
        () => router.navigateToNotFound("/gone/b"),
        "Page not found",
      ],
    ])(
      "%s is announced, and its heading takes the focus",
      async (_, url, navigate, title) => {
        await open(url);

        screen.getByRole("button", { name: "Suggestion" }).focus();
        await go(navigate);

        expect({ focus: focused(), said: announced() }).toStrictEqual({
          focus: heading(),
          said: `Navigated to ${title}`,
        });
      },
    );

    it("a page whose text has just been said is silent, and moves no focus", async () => {
      await open("/");
      await go(() => router.navigate("item", { id: "1" }));

      const link = screen.getByRole("button", { name: "Suggestion" });

      link.focus();
      await go(() => router.navigate("item", { id: "2" }));

      expect({
        url: location.pathname,
        focus: focused(),
        said: announced(),
      }).toStrictEqual({
        url: "/items/2",
        focus: link,
        said: "Navigated to Item",
      });
    });

    it("another parameter of the root path is announced, and its heading takes the focus", async () => {
      getPluginApi(router).setRootPath("/:locale");
      await open("/en/guide");

      await go(() => router.navigate("guide", { locale: "de" }));

      expect({
        url: location.pathname,
        focus: focused(),
        said: announced(),
      }).toStrictEqual({
        url: "/de/guide",
        focus: heading(),
        said: "Navigated to Guide",
      });
    });
  });

  it.each([
    ["is announced once, with the query", 150],
    ["is announced with it once the announcer is ready", 0],
  ])("a page that writes its query as it opens %s", async (_, ready) => {
    const said: string[] = [];
    const getAnnouncementText = ({ path }: State): string => {
      said.push(path);

      return `The page ${path}`;
    };

    await open("/", { announceNavigation: { getAnnouncementText } }, ready);
    await go(() => router.navigate("team"));
    await advance(150);

    expect({ said, focus: focused(), region: announced() }).toStrictEqual({
      said: ["/team?tab=all"],
      focus: heading(),
      region: "The page /team?tab=all",
    });
  });

  it("a page that the reader has left before its turn says nothing", async () => {
    const said: string[] = [];

    await open("/", {
      announceNavigation: {
        getAnnouncementText: ({ name }: State) => {
          said.push(name);

          return name;
        },
      },
    });

    await go(async () => {
      await router.navigate("guide");
      await router.navigate("search");
    });

    expect({ said, focus: focused() }).toStrictEqual({
      said: ["search"],
      focus: heading(),
    });
  });

  describe("the control that the reader is changing", () => {
    it("a field that opens another page takes a whole word", async () => {
      await open("/");

      const field = screen.getByLabelText<HTMLInputElement>("Everywhere");

      field.focus();
      await type("cart");

      expect({
        value: field.value,
        focus: focused(),
        said: announced(),
      }).toStrictEqual({
        value: "cart",
        focus: field,
        said: "Navigated to Search",
      });
    });

    it("a field that writes the path takes a whole word", async () => {
      await open("/find/x");

      const field = screen.getByLabelText<HTMLInputElement>("In the path");

      field.focus();
      await type("cart");
      await advance();

      expect({
        value: field.value,
        url: location.pathname,
        focus: focused(),
        said: announced(),
      }).toStrictEqual({
        value: "cart",
        url: "/find/cart",
        focus: field,
        said: "Navigated to Find",
      });
    });

    it("a <select> of pages keeps the focus", async () => {
      await open("/");

      const select = screen.getByLabelText("Page");

      await choose(select, "guide");

      expect({ focus: focused(), said: announced() }).toStrictEqual({
        focus: select,
        said: "Navigated to Guide",
      });
    });

    it.each([
      ["a key that writes nothing", { key: "ArrowLeft", keyCode: 37 }],
      [
        "the Enter that ends a composition in Chromium and Firefox",
        { key: "Enter", keyCode: 229, isComposing: true },
      ],
      [
        "the Enter that ends a composition in Safari",
        { key: "Enter", keyCode: 229, isComposing: false },
      ],
    ])("%s leaves the reader in the field", async (_, key) => {
      await open("/");

      const field = screen.getByLabelText("Everywhere, after a pause");

      field.focus();
      await type("ca");
      fireEvent.keyDown(field, key);
      await advance(PAUSE_MS);

      expect({ focus: focused(), said: announced() }).toStrictEqual({
        focus: field,
        said: "Navigated to Search",
      });
    });

    it("a click that moves the caret leaves the reader in the field", async () => {
      await open("/");

      const field = screen.getByLabelText("Everywhere, after a pause");

      field.focus();
      await type("ca");
      fireEvent.pointerDown(field);
      fireEvent.mouseDown(field);
      fireEvent.click(field);
      await advance(PAUSE_MS);

      expect({ focus: focused(), said: announced() }).toStrictEqual({
        focus: field,
        said: "Navigated to Search",
      });
    });

    it("a field that goes with its page gives the focus to the heading", async () => {
      await open("/guide");

      const field = screen.getByLabelText("Leads away");

      field.focus();
      await type("7");

      expect({
        url: location.pathname,
        isThere: field.isConnected,
        focus: focused(),
        said: announced(),
      }).toStrictEqual({
        url: "/items/7",
        isThere: false,
        focus: heading(),
        said: "Navigated to Item",
      });
    });

    describe("the field of a web component", () => {
      let search: SiteSearch;

      beforeEach(async () => {
        await open("/");
        search = new SiteSearch();
        document.body.append(search);
        search.field.focus();
        fireEvent.input(search.field, { composed: true });
      });

      afterEach(() => {
        search.remove();
      });

      it("keeps the focus, also after a click that moves the caret", async () => {
        const { field } = search;

        fireEvent.pointerDown(field, { composed: true });
        fireEvent.click(field, { composed: true });
        await go(() => router.navigate("guide"));

        expect(search.focused).toBe(field);
      });

      // The event of its field stays inside then.
      it("keeps the focus if the component tells of the change itself", async () => {
        fireEvent.input(search);
        await go(() => router.navigate("guide"));

        expect(search.focused).toBe(search.field);
      });

      it("gives it to the heading after a click on the button beside it", async () => {
        fireEvent.click(search.button, { composed: true });
        await go(() => router.navigate("guide"));

        expect(focused()).toBe(heading());
      });

      it("does not keep it for the button beside it", async () => {
        search.button.focus();
        await go(() => router.navigate("guide"));

        expect(focused()).toBe(heading());
      });
    });

    it("an editor keeps the focus after a click in its text", async () => {
      await open("/");

      const editor = document.createElement("div");
      const text = document.createElement("p");

      editor.tabIndex = 0;
      editor.append(text);
      document.body.append(editor);
      editor.focus();
      fireEvent.input(editor);
      fireEvent.pointerDown(text);
      fireEvent.click(text);
      await go(() => router.navigate("guide"));

      const after = focused();

      editor.remove();

      expect(after).toBe(editor);
    });

    it("a field takes a whole word in an application that keeps its events to itself", async () => {
      const { container } = await open("/");

      container.addEventListener("input", (event) => {
        event.stopPropagation();
      });

      const field = screen.getByLabelText<HTMLInputElement>("Everywhere");

      field.focus();
      await type("cart");

      expect({ value: field.value, focus: focused() }).toStrictEqual({
        value: "cart",
        focus: field,
      });
    });
  });

  describe.each([
    ["", false],
    [" in an application that keeps its events to itself", true],
  ])("the change is over%s", (_where, isClosed) => {
    /** The page at `/`. A closed application lets none of its events out. */
    async function openShop(): Promise<void> {
      const { container } = await open("/");

      if (isClosed) {
        for (const type of ["pointerdown", "mousedown", "click", "keydown"]) {
          container.addEventListener(type, (event) => {
            event.stopPropagation();
          });
        }
      }
    }

    it("Enter in the field takes the reader to the heading", async () => {
      await openShop();

      const field = screen.getByLabelText("Everywhere, after a pause");

      field.focus();
      await type("ca");
      fireEvent.keyDown(field, { key: "Enter", keyCode: 13 });
      fireEvent.submit(screen.getByRole("form", { name: "Search" }));
      await advance();

      expect({ focus: focused(), said: announced() }).toStrictEqual({
        focus: heading(),
        said: "Navigated to Search",
      });
    });

    it.each([
      ["a click on a suggestion", "Suggestion", fireEvent.click],
      [
        "a click of the mouse on one",
        "Suggestion",
        (button: HTMLElement) => fireEvent.click(button, { detail: 1 }),
      ],
      ["a press on one", "Quick suggestion", fireEvent.pointerDown],
      ["a `mousedown` on one", "Older suggestion", fireEvent.mouseDown],
    ])(
      "%s, which leaves the focus in the field, takes the reader to the heading",
      async (_, name, press) => {
        await openShop();

        const field = screen.getByLabelText("Everywhere, after a pause");

        field.focus();
        await type("ca");
        press(screen.getByRole("button", { name }));
        // Ahead of the page that the field opens after its pause.
        await advance(KEY_MS);

        expect({ focus: focused(), said: announced() }).toStrictEqual({
          focus: heading(),
          said: "Navigated to Item",
        });
      },
    );

    it("another control that has the focus gives it to the heading", async () => {
      await openShop();

      const field = screen.getByLabelText("Everywhere, after a pause");

      field.focus();
      await type("ca");
      screen.getByLabelText("Page").focus();
      await advance(PAUSE_MS);

      expect({ focus: focused(), said: announced() }).toStrictEqual({
        focus: heading(),
        said: "Navigated to Search",
      });
    });
  });

  it("listens to the page until the provider goes", async () => {
    const { unmount } = await open("/");
    /** How often a listener has asked what the event is about. */
    const heard = (type: string): number => {
      const event = new KeyboardEvent(type, { bubbles: true });
      const path = vi.spyOn(event, "composedPath");
      const key = vi.spyOn(event, "key", "get");

      document.body.dispatchEvent(event);

      return path.mock.calls.length + key.mock.calls.length;
    };
    const events = ["input", "pointerdown", "mousedown", "click", "keydown"];
    const before = events.map((type) => heard(type) > 0);

    unmount();

    expect({ before, after: events.map((type) => heard(type)) }).toStrictEqual({
      before: [true, true, true, true, true],
      after: [0, 0, 0, 0, 0],
    });
  });
});
