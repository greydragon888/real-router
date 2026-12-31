/**
 * Which navigation is a new page for `announceNavigation` (#3349). The whole
 * table of cases is in the React suite of the same name: the announcer is one
 * file for the six adapters.
 */
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { act, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider, useRoute, useRouter } from "@real-router/preact";

import type { Router, State } from "@real-router/core";
import type { FunctionComponent } from "preact";

const ROUTES = [
  { name: "home", path: "/" },
  { name: "search", path: "/search?q&sort" },
  { name: "item", path: "/items/:id" },
];

const HEADINGS: Record<string, string> = {
  home: "Home",
  search: "Search",
  item: "Item",
};

function announced(): string | null | undefined {
  return document.querySelector("[data-real-router-announcer]")?.textContent;
}

function focused(): Element | null {
  return document.activeElement;
}

/**
 * Lets the page draw, the announcer look for its heading, and it speak. For a heading
 * of the new page's own it looks for a second.
 */
async function advance(ms = 1100): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** A key goes to what has the focus: a field that has lost it takes no letter. */
async function type(text: string): Promise<void> {
  for (const letter of text) {
    const target = focused();

    if (target instanceof HTMLInputElement) {
      fireEvent.input(target, { target: { value: target.value + letter } });
    }

    await advance();
  }
}

const Shop: FunctionComponent = () => {
  const router = useRouter();
  const { route } = useRoute();
  const search = (query: { q?: string; sort?: string }): void => {
    void router.navigate("search", {}, query);
  };

  return (
    <>
      <input
        aria-label="Everywhere"
        onInput={({ currentTarget }) => {
          search({ q: currentTarget.value });
        }}
        onKeyDown={({ key }) => {
          if (key === "Enter") {
            void router.navigate("item", { id: "1" });
          }
        }}
      />
      <h1>{HEADINGS[route.name]}</h1>
      {route.name === "search" && (
        <>
          <input
            aria-label="On this page"
            onInput={({ currentTarget }) => {
              search({ q: currentTarget.value });
            }}
          />
          <select
            aria-label="Sort by"
            onChange={({ currentTarget }) => {
              search({ sort: currentTarget.value });
            }}
          >
            <option>name</option>
            <option>price</option>
          </select>
        </>
      )}
    </>
  );
};

describe("RouterProvider announceNavigation — a new page (#3349)", () => {
  let router: Router;

  /** The page at `url`, past the Safari-ready window of the announcer. */
  async function open(
    url: string,
    getAnnouncementText?: (route: State) => string,
  ): Promise<void> {
    await router.start(url);
    render(
      <RouterProvider
        router={router}
        announceNavigation={
          getAnnouncementText ? { getAnnouncementText } : true
        }
      >
        <Shop />
      </RouterProvider>,
    );
    await advance(150);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    router = createRouter(ROUTES);
    router.usePlugin(browserPluginFactory());
  });

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
    history.replaceState(null, "", "/");
  });

  it("a field that writes the query takes a whole word", async () => {
    await open("/search");

    const field = screen.getByLabelText<HTMLInputElement>("On this page");

    field.focus();
    await type("cart");

    expect({
      value: field.value,
      focus: focused(),
      said: announced(),
    }).toStrictEqual({ value: "cart", focus: field, said: "" });
  });

  it("a <select> that writes the query keeps the focus", async () => {
    await open("/search");

    const select = screen.getByLabelText("Sort by");

    select.focus();
    fireEvent.change(select, { target: { value: "price" } });
    await advance();

    expect({
      url: location.search,
      focus: focused(),
      said: announced(),
    }).toStrictEqual({ url: "?sort=price", focus: select, said: "" });
  });

  it("a hash that the scroll spy writes leaves the reader in the field", async () => {
    await open("/search?q=a");

    const field = screen.getByLabelText("On this page");

    field.focus();
    void router.navigate(
      "search",
      {},
      { q: "a" },
      { hash: "results", replace: true, force: true, hashChange: true },
    );
    await advance();

    expect({
      url: location.hash,
      focus: focused(),
      said: announced(),
    }).toStrictEqual({ url: "#results", focus: field, said: "" });
  });

  it("a reload of the page leaves the reader in the field", async () => {
    await open("/search?q=a");

    const field = screen.getByLabelText("On this page");

    field.focus();

    const onCommit = vi.fn();
    const unsubscribe = router.subscribe(onCommit);

    void router.navigate("search", {}, { q: "a" }, { reload: true });
    await advance();
    unsubscribe();

    expect({
      commits: onCommit.mock.calls.length,
      focus: focused(),
      said: announced(),
    }).toStrictEqual({ commits: 1, focus: field, said: "" });
  });

  it.each([
    ["another route", "/", "Search", () => router.navigate("search")],
    [
      "other params",
      "/items/1",
      "Item",
      () => router.navigate("item", { id: "2" }),
    ],
  ])(
    "%s is announced, and its heading takes the focus",
    async (_, url, title, navigate) => {
      await open(url);

      screen.getByLabelText("Everywhere").focus();
      void navigate();
      await advance();

      expect({ focus: focused(), said: announced() }).toStrictEqual({
        focus: screen.getByRole("heading", { level: 1 }),
        said: `Navigated to ${title}`,
      });
    },
  );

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

  it("Enter in such a field takes the reader to the heading", async () => {
    await open("/search");

    const field = screen.getByLabelText("Everywhere");

    field.focus();
    await type("ca");
    fireEvent.keyDown(field, { key: "Enter" });
    await advance();

    expect({ focus: focused(), said: announced() }).toStrictEqual({
      focus: screen.getByRole("heading", { level: 1 }),
      said: "Navigated to Item",
    });
  });

  it.each([
    [
      "that writes its query as it opens is announced once, with the query",
      () => router.navigate("search"),
      () => router.navigate("search", {}, { sort: "price" }, { replace: true }),
      "/search?sort=price",
    ],
    [
      "that the reader has left at once says nothing",
      () => router.navigate("item", { id: "1" }),
      () => router.navigate("search"),
      "/search",
    ],
  ])("a page %s", async (_, first, second, path) => {
    const said: string[] = [];

    await open("/", (route) => {
      said.push(route.path);

      return route.path;
    });
    await first();
    await second();
    await advance();

    expect({ said, focus: focused(), region: announced() }).toStrictEqual({
      said: [path],
      focus: screen.getByRole("heading", { level: 1 }),
      region: path,
    });
  });

  it("a click beside such a field takes the reader to the heading, too", async () => {
    await open("/search");

    screen.getByLabelText("Everywhere").focus();
    await type("ca");
    fireEvent.click(document.body);
    void router.navigate("item", { id: "1" });
    await advance();

    expect({ focus: focused(), said: announced() }).toStrictEqual({
      focus: screen.getByRole("heading", { level: 1 }),
      said: "Navigated to Item",
    });
  });
});
