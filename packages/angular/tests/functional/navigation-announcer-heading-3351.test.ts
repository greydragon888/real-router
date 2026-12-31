/**
 * Whose `<h1>` `<navigation-announcer>` says, and gives the focus to (#3351). The whole
 * table of cases is in the React suite `RouterProvider.a11y-heading-3351`: the announcer
 * is one file for the six adapters.
 */
import {
  Component,
  computed,
  effect,
  NgZone,
  signal,
  untracked,
  type Type,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { createRouter } from "@real-router/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  injectRoute,
  NavigationAnnouncer,
  provideRealRouter,
} from "@real-router/angular";

import type { ComponentFixture } from "@angular/core/testing";
import type { Router } from "@real-router/core";

interface Seen {
  said: string[];
  focus: string | null | undefined;
}

const ROUTES = [
  { name: "home", path: "/" },
  { name: "about", path: "/about" },
];

const HEADINGS: Record<string, string> = { home: "Home", about: "About" };

/** How long a page leaves, and how long the code of another one loads. */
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

class Pages {
  readonly name = computed(() => this.state.routeState().route.name);

  private readonly state = injectRoute();
}

@Component({
  imports: [NavigationAnnouncer],
  template: `
    <navigation-announcer />
    @for (page of [name()]; track page) {
      <h1>{{ headings[page] }}</h1>
    }
  `,
})
class Plain extends Pages {
  readonly headings = HEADINGS;
}

/** The header of the app has an `<h1>` of its own. */
@Component({
  imports: [NavigationAnnouncer],
  template: `
    <navigation-announcer />
    <h1>Acme</h1>
    @for (page of [name()]; track page) {
      <h1>{{ headings[page] }}</h1>
    }
  `,
})
class UnderABrand extends Pages {
  readonly headings = HEADINGS;
}

/** The pages have no other heading than that of the header. */
@Component({
  imports: [NavigationAnnouncer],
  template: `
    <navigation-announcer />
    <h1>Acme</h1>
    <p>A page</p>
  `,
})
class Layout extends Pages {}

/** Only the home page has a heading. */
@Component({
  imports: [NavigationAnnouncer],
  template: `
    <navigation-announcer />
    @if (name() === "home") {
      <h1>Home</h1>
    } @else {
      <p>No heading</p>
    }
  `,
})
class Bare extends Pages {}

/** The old page stays until it has left, as `animate.leave` keeps it in a browser. */
@Component({
  imports: [NavigationAnnouncer],
  template: `
    <navigation-announcer />
    @for (page of shown(); track page) {
      <main>
        <h1>{{ headings[page] }}</h1>
      </main>
    }
  `,
})
class Leaving extends Pages {
  readonly headings = HEADINGS;
  readonly shown = computed(() => [...new Set([this.last(), this.name()])]);

  private readonly last = signal(untracked(this.name));

  constructor() {
    super();
    effect((onCleanup) => {
      const name = this.name();
      const exit = setTimeout(() => {
        this.last.set(name);
      }, EXIT_MS);

      onCleanup(() => {
        clearTimeout(exit);
      });
    });
  }
}

/** The code of the page loads once the page has opened. */
@Component({
  imports: [NavigationAnnouncer],
  template: `
    <navigation-announcer />
    @if (name() === "home") {
      <h1>Home</h1>
    } @else if (isLoaded()) {
      <h1>About</h1>
    }
  `,
})
class Loading extends Pages {
  readonly isLoaded = signal(false);

  constructor() {
    super();
    effect(() => {
      if (this.name() === "about") {
        setTimeout(() => {
          this.isLoaded.set(true);
        }, LOAD_MS);
      }
    });
  }
}

describe("NavigationAnnouncer — whose heading (#3351)", () => {
  let router: Router;
  let fixture: ComponentFixture<unknown>;

  /** From the home page of the app to the other one. */
  async function goToAbout(App: Type<unknown>, text?: string): Promise<void> {
    await router.start("/");
    TestBed.configureTestingModule({
      providers: [provideRealRouter(router)],
    });
    fixture = TestBed.createComponent(App);

    if (text) {
      // Under JIT a template cannot bind a signal input.
      const { componentInstance } = fixture.debugElement.query(
        (element) => element.componentInstance instanceof NavigationAnnouncer,
      );

      Object.defineProperty(componentInstance, "getAnnouncementText", {
        value: () => () => text,
      });
    }

    document.body.append(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();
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
    fixture.destroy();
    TestBed.resetTestingModule();
    router.stop();
    vi.useRealTimers();
    region.disconnect();
    document.title = "";
  });

  it.each<[string, Type<unknown>]>([
    ["with no other page around", Plain],
    ["with an <h1> of the header above it", UnderABrand],
    ["that comes in beside the one that leaves", Leaving],
    ["whose code loads once it is open", Loading],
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

  it.each<[string, Type<unknown>, string | undefined, Seen, Seen]>([
    [
      "a page under the heading of the last one is announced after a wait",
      Layout,
      undefined,
      { said: [], focus: "nothing" },
      { said: ["Navigated to Acme"], focus: "Acme" },
    ],
    [
      "a page with no heading is announced after a wait, by the title",
      Bare,
      undefined,
      { said: [], focus: "nothing" },
      { said: ["Navigated to Shop"], focus: "nothing" },
    ],
    [
      "a text of the app is said at once, and the focus comes with the heading",
      Loading,
      "Opened",
      { said: ["Opened"], focus: "nothing" },
      { said: ["Opened"], focus: "About" },
    ],
  ])("%s", async (_, App, text, soon, later) => {
    await goToAbout(App, text);
    await vi.advanceTimersByTimeAsync(FRAMES_MS);

    const early = seen();

    await vi.advanceTimersByTimeAsync(OVER_A_SECOND);

    expect({ soon: early, later: seen() }).toStrictEqual({ soon, later });
  });

  // Under ZoneJS a frame or a timer that Angular's zone has asked for renders the
  // application, and what it asks for in its turn stays in the zone.
  it("waits for the heading outside of Angular's zone", async () => {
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
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation(() => {
      places.add(place);

      return 0;
    });
    fixture = TestBed.createComponent(Plain);
    fixture.detectChanges();
    void router.navigate("about");

    expect([...places]).toStrictEqual(["outside of it"]);
  });
});
