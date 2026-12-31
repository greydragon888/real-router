// @vitest-environment jsdom

import { fc, test } from "@fast-check/vitest";
import { describe, expect, beforeAll, afterAll, vi } from "vitest";

import { createRouteAnnouncer } from "../../../src/dom-utils";
import {
  NUM_RUNS,
  arbRouteName,
  arbNonEmptyPrefix,
  arbInstanceCount,
  createMockRouter,
} from "./helpers";

import type { RouteAnnouncerOptions } from "../../../src/dom-utils";

const ANNOUNCER_ATTR = "[data-real-router-announcer]";

describe("RouteAnnouncer — Property Tests", () => {
  beforeAll(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });
  });

  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe("Invariant 1: getOrCreateAnnouncer is idempotent", () => {
    test.prop([arbInstanceCount], { numRuns: NUM_RUNS.standard })(
      "creating N announcers never produces more than 1 [data-real-router-announcer] element",
      (n) => {
        document.body.innerHTML = "";

        const instances = Array.from({ length: n }, () => {
          const { router } = createMockRouter();

          return createRouteAnnouncer(router, () => true);
        });

        const count = document.querySelectorAll(ANNOUNCER_ATTR).length;

        expect(count).toBe(1);

        for (const ann of instances) {
          ann.destroy();
        }

        document.body.innerHTML = "";
      },
    );
  });

  describe("Invariant 2: resolveText always returns non-empty when prefix is non-empty", () => {
    test.prop([arbNonEmptyPrefix, arbRouteName], {
      numRuns: NUM_RUNS.standard,
    })(
      "announcer textContent is non-empty after navigation when prefix is non-empty",
      (prefix, routeName) => {
        document.body.innerHTML = "";
        document.title = "";

        const { router, trigger } = createMockRouter();
        const ann = createRouteAnnouncer(router, () => ({ prefix }));

        vi.advanceTimersByTime(100);
        trigger(routeName);

        const text =
          document.querySelector<HTMLElement>(ANNOUNCER_ATTR)?.textContent ??
          "";

        expect(text.length).toBeGreaterThan(0);
        expect(text).toContain(prefix);

        ann.destroy();
        document.body.innerHTML = "";
        document.title = "";
      },
    );
  });

  describe("Invariant 3: create/destroy symmetry", () => {
    test.prop([arbInstanceCount], { numRuns: NUM_RUNS.standard })(
      "after all destroy() calls, no announcer element remains in the DOM",
      (n) => {
        document.body.innerHTML = "";

        const instances = Array.from({ length: n }, () => {
          const { router } = createMockRouter();

          return createRouteAnnouncer(router, () => true);
        });

        for (const ann of instances) {
          ann.destroy();
        }

        const count = document.querySelectorAll(ANNOUNCER_ATTR).length;

        expect(count).toBe(0);

        document.body.innerHTML = "";
      },
    );
  });

  describe("Invariant 4: destroying one of N instances keeps the shared element (#783)", () => {
    test.prop([fc.integer({ min: 2, max: 5 })], { numRuns: NUM_RUNS.standard })(
      "with N>=2 instances, destroying ONE does not remove the shared announcer element",
      (n) => {
        document.body.innerHTML = "";

        const instances = Array.from({ length: n }, () => {
          const { router } = createMockRouter();

          return createRouteAnnouncer(router, () => true);
        });

        expect(document.querySelectorAll(ANNOUNCER_ATTR)).toHaveLength(1);

        // Tear down exactly one — the shared element must survive for the rest.
        instances[0].destroy();

        expect(document.querySelectorAll(ANNOUNCER_ATTR)).toHaveLength(1);

        // Tear down the remaining holders — only now is the element gone.
        for (let i = 1; i < n; i++) {
          instances[i].destroy();
        }

        expect(document.querySelectorAll(ANNOUNCER_ATTR)).toHaveLength(0);

        document.body.innerHTML = "";
      },
    );
  });
});

// What the app can give, and what the announcer then says of a page.
const GIVEN: Record<string, boolean | RouteAnnouncerOptions> = {
  off: false,
  on: true,
  "prefix en": { prefix: "Now on " },
  "prefix de": { prefix: "Jetzt auf " },
  "text en": { getAnnouncementText: (route) => `The page ${route.path}` },
  "text de": { getAnnouncementText: (route) => `Die Seite ${route.path}` },
};
const SAYS: Record<string, (name: string, path: string) => string> = {
  on: (name) => `Navigated to ${name}`,
  "prefix en": (name) => `Now on ${name}`,
  "prefix de": (name) => `Jetzt auf ${name}`,
  "text en": (_, path) => `The page ${path}`,
  "text de": (_, path) => `Die Seite ${path}`,
};
const READY_AFTER = 100;
const CLEARED_AFTER = 7000;
/** When a page under the heading of the last one is announced, or once more if that was off. */
const LATE_TURNS = [500, 1000];

/** The name of the route that shows the page: "a" of the pages "a" and "a/2". */
const nameOf = (page: string): string => page.split("/", 1)[0];

/** What the region has to say: the clock, the pages on their way, the options. */
class RegionModel {
  given = "on";
  said = "";
  page = "start";
  /** The one that the app shows over each of its pages, if it does. */
  readonly #heading: string;
  #path = "/start";
  #now = 0;
  #clearedAt = Infinity;
  /** A page that the reader comes back to is another visit. */
  #visit = 0;
  #visits: { visit: number; frames: number }[] = [];
  #held: number | undefined;
  #turns: { visit: number; at: number }[] = [];
  #heard: { page: string; visit: number } | undefined;

  constructor(heading: string) {
    this.#heading = heading;
  }

  navigate(page: string, query: string): void {
    this.#path = `/${page}${query}`;

    // A page that writes its query, or is opened again, is there already.
    if (page === this.page) {
      return;
    }

    // Back past pages that have said nothing: the text has its turn once more.
    if (page === this.#heard?.page) {
      this.said = "";
      this.#clearedAt = Infinity;
    }

    this.page = page;
    this.#visits.push({ visit: ++this.#visit, frames: 0 });
  }

  frame(): void {
    const landed = this.#visits.filter((visit) => ++visit.frames === 2);

    this.#visits = this.#visits.filter((visit) => visit.frames < 2);

    for (const { visit } of landed) {
      if (this.#now < READY_AFTER) {
        this.#held = visit;
      } else {
        this.#land(visit, this.#now);
      }
    }
  }

  wait(ms: number): void {
    const until = this.#now + ms;

    if (this.#held !== undefined && until >= READY_AFTER) {
      this.#land(this.#held, READY_AFTER);
      this.#held = undefined;
    }

    for (const { visit, at } of this.#turns) {
      if (at <= until && this.#heard?.visit !== visit) {
        this.#clear(at);
        // The app has been asked for a text of its own, and has given none.
        this.#say(visit, at, this.given.startsWith("text") ? "on" : this.given);
      }
    }

    this.#turns = this.#turns.filter(({ at }) => at > until);
    this.#clear(until);
    this.#now = until;
  }

  #clear(until: number): void {
    if (this.#clearedAt <= until) {
      this.said = "";
      this.#clearedAt = Infinity;
    }
  }

  /** The page is on the screen. */
  #land(visit: number, at: number): void {
    if (this.#heading === "" || this.given.startsWith("text")) {
      this.#say(visit, at, this.given);
    } else if (this.given !== "off") {
      this.#turns = LATE_TURNS.map((ms) => ({ visit, at: at + ms }));
    }
  }

  #say(visit: number, at: number, given: string): void {
    // The reader can have left the page before its turn.
    if (visit !== this.#visit || given === "off") {
      return;
    }

    const text = SAYS[given](this.#heading || nameOf(this.page), this.#path);

    this.#heard = { page: this.page, visit };

    // A page may have the text of the one before it.
    if (text !== this.said) {
      this.said = text;
      this.#clearedAt = at + CLEARED_AFTER;
    }
  }
}

const arbStep = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom("to a", "to a/2", "to b") },
  { weight: 3, arbitrary: fc.constantFrom("on a", "on a/2", "on b") },
  { weight: 3, arbitrary: fc.constant("query") },
  { weight: 5, arbitrary: fc.constant("frame") },
  {
    weight: 5,
    arbitrary: fc.constantFrom(
      "20 ms",
      "90 ms",
      "450 ms",
      "3500 ms",
      "7000 ms",
    ),
  },
  { weight: 4, arbitrary: fc.constantFrom("off", ...Object.keys(GIVEN)) },
);

describe("RouteAnnouncer — what the app gives now", () => {
  let frames: (() => void)[] = [];

  beforeAll(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => frames.push(cb));
  });

  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe("Invariant 5: an announcement speaks the options of its own moment (#3335)", () => {
    test.prop(
      [
        fc.constantFrom("", "Acme"),
        fc.array(arbStep, { minLength: 4, maxLength: 30 }),
      ],
      { numRuns: 1000 },
    )(
      "the region says what the options given now say of the page",
      (heading, steps) => {
        document.body.innerHTML = heading && `<h1>${heading}</h1>`;
        document.title = "";
        frames = [];

        const { router, trigger } = createMockRouter();
        const model = new RegionModel(heading);
        let query = 0;

        trigger(model.page);

        const announcer = createRouteAnnouncer(
          router,
          () => GIVEN[model.given],
        );
        const region = document.querySelector(ANNOUNCER_ATTR)!;

        const go = (page: string, search = "") => {
          trigger(nameOf(page), page.slice(nameOf(page).length) + search);
          model.navigate(page, search);
        };
        const paint = () => {
          for (const frame of frames.splice(0)) {
            frame();
          }

          model.frame();
        };

        for (const step of steps) {
          if (/^(?:to|on) /.test(step)) {
            go(step.slice(3));

            // "on": the page is painted, so its announcement is due.
            if (step.startsWith("on ")) {
              paint();
              paint();
            }
          } else if (step === "query") {
            go(model.page, `?q=${++query}`);
          } else if (step === "frame") {
            paint();
          } else if (step.endsWith(" ms")) {
            vi.advanceTimersByTime(Number.parseInt(step, 10));
            model.wait(Number.parseInt(step, 10));
          } else {
            model.given = step;
          }

          expect(region.textContent).toBe(model.said);
        }

        announcer.destroy();
      },
    );
  });
});

const CONTROLS = ["field", "choice"] as const;
const PLACES = [...CONTROLS, "button"] as const;
/** What the reader presses. The option is a part of the choice. */
const PRESSED = [...PLACES, "option"] as const;
const arbDeed = fc.oneof(
  {
    weight: 2,
    arbitrary: fc.constantFrom(...PLACES.map((id) => `focus ${id}`)),
  },
  {
    weight: 4,
    arbitrary: fc.constantFrom(...CONTROLS.map((id) => `input ${id}`)),
  },
  {
    weight: 3,
    arbitrary: fc.constantFrom(
      ...PRESSED.flatMap((id) => [
        `pointerdown ${id}`,
        `mousedown ${id}`,
        `click ${id}`,
      ]),
    ),
  },
  { weight: 2, arbitrary: fc.constantFrom("keydown Enter", "keydown Home") },
  { weight: 4, arbitrary: fc.constantFrom("page", "twin", "query") },
  { weight: 2, arbitrary: fc.constantFrom("leave", "redraw", "wait") },
);

/** Where the focus is after what the reader and the app have done. */
class FocusModel {
  /** What has the focus. Nothing has it: `""`. */
  place = "field";
  page = 0;
  title = "Page 0";
  /** The control that the reader is changing. */
  #changed = "";
  /** The heading that the region still speaks of. */
  #said = "";

  do(deed: string, what: string): void {
    switch (deed) {
      case "focus": {
        this.place = what;

        break;
      }
      case "input": {
        this.place = what;
        this.#changed = what;

        break;
      }
      case "pointerdown":
      case "mousedown":
      case "click": {
        if ((what === "option" ? "choice" : what) !== this.#changed) {
          this.#changed = "";
        }

        break;
      }
      case "keydown": {
        if (what === "Enter") {
          this.#changed = "";
        }

        break;
      }
      case "page": {
        this.page++;
        this.title = `Page ${this.page}`;
        this.#announce();

        break;
      }
      case "twin": {
        this.page++;

        // The heading goes with its page.
        if (this.place === "heading") {
          this.place = "";
        }

        this.#announce();

        break;
      }
      case "leave": {
        this.#changed = "";
        this.place = "";

        break;
      }
      case "redraw": {
        // A new element is there under the id of the one that was changed.
        if (this.place === this.#changed) {
          this.#changed = "";
        }

        this.place = "";

        break;
      }
      case "wait": {
        this.#said = "";

        break;
      }
    }
  }

  /** The focus moves with an announcement, and a text that has just been said has none. */
  #announce(): void {
    if (this.title === this.#said) {
      return;
    }

    this.#said = this.title;

    if (this.place === "" || this.place !== this.#changed) {
      this.place = "heading";
    }
  }
}

describe("RouteAnnouncer — the focus", () => {
  beforeAll(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
      cb();
    });
  });

  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe("Invariant 6: a new page takes the focus, except from the control that the reader is changing (#3349)", () => {
    test.prop([fc.array(arbDeed, { minLength: 3, maxLength: 30 })], {
      numRuns: 500,
    })("the focus is where the reader and the pages have left it", (deeds) => {
      document.body.innerHTML =
        '<input id="field"><select id="choice"><option id="option"></option></select><button id="button"></button><h1 id="heading"></h1>';

      const { router, trigger } = createMockRouter();
      const model = new FocusModel();
      const find = (id: string) =>
        document.querySelector<HTMLElement>(`#${id}`)!;
      let query = 0;

      trigger("page-0");

      const announcer = createRouteAnnouncer(router, () => true);

      vi.advanceTimersByTime(READY_AFTER);
      find(model.place).focus();

      for (const step of deeds) {
        const [deed, what = ""] = step.split(" ", 2);
        const active = document.activeElement as HTMLElement;

        model.do(deed, what);

        switch (deed) {
          case "focus": {
            find(what).focus();

            break;
          }
          case "page": {
            trigger(`page-${model.page}`, "", () => {
              find("heading").textContent = model.title;
            });

            break;
          }
          case "twin": {
            // Its heading is another element, and says what the one before it said.
            trigger(`page-${model.page}`, "", () => {
              const heading = document.createElement("h1");

              heading.id = "heading";
              heading.textContent = model.title;
              find("heading").replaceWith(heading);
            });

            break;
          }
          case "query": {
            trigger(`page-${model.page}`, `?q=${++query}`);

            break;
          }
          case "leave": {
            document.body.dispatchEvent(new Event("pointerdown"));
            active.blur();

            break;
          }
          case "redraw": {
            // The page draws the element with the focus anew, and that loses it.
            if (active !== document.body) {
              active.replaceWith(active.cloneNode(true));
            }

            break;
          }
          case "wait": {
            vi.advanceTimersByTime(CLEARED_AFTER);

            break;
          }
          case "keydown": {
            active.dispatchEvent(
              new KeyboardEvent(deed, { key: what, bubbles: true }),
            );

            break;
          }
          case "input": {
            find(what).focus();
            find(what).dispatchEvent(new Event(deed, { bubbles: true }));

            break;
          }
          default: {
            // The app keeps the focus where it is, as a list of suggestions does.
            find(what).dispatchEvent(new MouseEvent(deed, { bubbles: true }));
          }
        }

        expect(document.activeElement?.id).toBe(model.place);
      }

      announcer.destroy();
    });
  });
});
