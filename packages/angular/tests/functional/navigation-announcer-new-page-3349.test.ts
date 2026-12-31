/**
 * Which navigation is a new page for `<navigation-announcer>` (#3349). The whole
 * table of cases is in the React suite `RouterProvider.a11y-new-page-3349`: the
 * announcer is one file for the six adapters.
 */
import { Component, NgZone } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  injectRoute,
  injectRouter,
  NavigationAnnouncer,
  provideRealRouter,
} from "@real-router/angular";

import type { ComponentFixture } from "@angular/core/testing";
import type { Router, State } from "@real-router/core";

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
  await vi.advanceTimersByTimeAsync(ms);
}

/** A key goes to what has the focus: a field that has lost it takes no letter. */
async function type(text: string): Promise<void> {
  for (const letter of text) {
    const target = focused();

    if (target instanceof HTMLInputElement) {
      target.value += letter;
      target.dispatchEvent(new Event("input", { bubbles: true }));
    }

    await advance();
  }
}

@Component({
  imports: [NavigationAnnouncer],
  template: `
    <navigation-announcer />
    <input
      id="everywhere"
      (input)="search({ q: valueOf($event) })"
      (keydown.enter)="open()"
    />
    <h1>{{ heading() }}</h1>
    @if (name() === "search") {
      <input id="on-this-page" (input)="search({ q: valueOf($event) })" />
      <select id="sort-by" (change)="search({ sort: valueOf($event) })">
        <option>name</option>
        <option>price</option>
      </select>
    }
  `,
})
class Shop {
  private readonly router = injectRouter();
  private readonly state = injectRoute();

  readonly name = (): string => this.state.routeState().route.name;
  readonly heading = (): string | undefined => HEADINGS[this.name()];

  valueOf({ target }: Event): string {
    return (target as HTMLInputElement | HTMLSelectElement).value;
  }

  search(query: { q?: string; sort?: string }): void {
    void this.router.navigate("search", {}, query);
  }

  open(): void {
    void this.router.navigate("item", { id: "1" });
  }
}

describe("NavigationAnnouncer — a new page (#3349)", () => {
  let router: Router;
  let fixture: ComponentFixture<Shop>;

  /** The page at `url`, past the Safari-ready window of the announcer. */
  async function open(
    url: string,
    getAnnouncementText?: (route: State) => string,
  ): Promise<void> {
    await router.start(url);
    TestBed.configureTestingModule({ providers: [provideRealRouter(router)] });
    fixture = TestBed.createComponent(Shop);

    if (getAnnouncementText) {
      // Under JIT a template cannot bind a signal input.
      const { componentInstance } = fixture.debugElement.query(
        (element) => element.componentInstance instanceof NavigationAnnouncer,
      );

      Object.defineProperty(componentInstance, "getAnnouncementText", {
        value: () => getAnnouncementText,
      });
    }

    fixture.detectChanges();
    await advance(150);
  }

  function find(selector: string): HTMLElement {
    const root = fixture.nativeElement as HTMLElement;
    const element = root.querySelector<HTMLElement>(selector);

    if (!element) {
      throw new Error(`${selector} is not on the page`);
    }

    return element;
  }

  /** The control with the focus on it. */
  function enter(id: string): HTMLInputElement | HTMLSelectElement {
    const control = find(`#${id}`) as HTMLInputElement | HTMLSelectElement;

    control.focus();

    return control;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    router = createRouter(ROUTES);
    router.usePlugin(browserPluginFactory());
  });

  afterEach(() => {
    fixture.destroy();
    router.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
    history.replaceState(null, "", "/");
  });

  it("a field that writes the query takes a whole word", async () => {
    await open("/search");

    const field = enter("on-this-page");

    await type("cart");

    expect({
      value: field.value,
      focus: focused(),
      said: announced(),
    }).toStrictEqual({ value: "cart", focus: field, said: "" });
  });

  it("a <select> that writes the query keeps the focus", async () => {
    await open("/search");

    const select = enter("sort-by");

    select.value = "price";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await advance();

    expect({
      url: location.search,
      focus: focused(),
      said: announced(),
    }).toStrictEqual({ url: "?sort=price", focus: select, said: "" });
  });

  it("a hash that the scroll spy writes leaves the reader in the field", async () => {
    await open("/search?q=a");

    const field = enter("on-this-page");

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

    const field = enter("on-this-page");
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

      enter("everywhere");
      void navigate();
      await advance();

      expect({ focus: focused(), said: announced() }).toStrictEqual({
        focus: find("h1"),
        said: `Navigated to ${title}`,
      });
    },
  );

  it("a field that opens another page takes a whole word", async () => {
    await open("/");

    const field = enter("everywhere");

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

    const field = enter("everywhere");

    await type("ca");
    field.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    await advance();

    expect({ focus: focused(), said: announced() }).toStrictEqual({
      focus: find("h1"),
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
      focus: find("h1"),
      region: path,
    });
  });

  it("a click beside such a field takes the reader to the heading, too", async () => {
    await open("/search");

    enter("everywhere");
    await type("ca");
    document.body.click();
    void router.navigate("item", { id: "1" });
    await advance();

    expect({ focus: focused(), said: announced() }).toStrictEqual({
      focus: find("h1"),
      said: "Navigated to Item",
    });
  });

  // Under ZoneJS an event that a listener of Angular's zone hears renders the
  // application.
  it("listens to the page outside of Angular's zone", async () => {
    await router.start("/");
    TestBed.configureTestingModule({ providers: [provideRealRouter(router)] });

    const zone = TestBed.inject(NgZone);
    const leaveZone = zone.runOutsideAngular.bind(zone);
    const places = new Set<string>();
    let place = "in the zone";

    vi.spyOn(zone, "runOutsideAngular").mockImplementation((run) => {
      const before = place;

      place = "outside of it";

      try {
        return leaveZone(run);
      } finally {
        place = before;
      }
    });
    vi.spyOn(document, "addEventListener").mockImplementation(() => {
      places.add(place);
    });
    fixture = TestBed.createComponent(Shop);
    fixture.detectChanges();

    expect([...places]).toStrictEqual(["outside of it"]);
  });
});
