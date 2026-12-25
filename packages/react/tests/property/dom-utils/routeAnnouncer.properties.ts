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

        trigger("skip");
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
  "text en": { getAnnouncementText: (route) => `The ${route.name} page` },
  "text de": { getAnnouncementText: (route) => `Die Seite ${route.name}` },
};
const SAYS: Record<string, (name: string) => string> = {
  on: (name) => `Navigated to ${name}`,
  "prefix en": (name) => `Now on ${name}`,
  "prefix de": (name) => `Jetzt auf ${name}`,
  "text en": (name) => `The ${name} page`,
  "text de": (name) => `Die Seite ${name}`,
};
const READY_AFTER = 100;
const CLEARED_AFTER = 7000;

/** What the region has to say: the clock, the pages on their way, the options. */
class RegionModel {
  given = "on";
  said = "";
  #now = 0;
  #clearedAt = Infinity;
  #held: string | undefined;
  #pages: { name: string; frames: number }[] = [];

  navigate(name: string): void {
    this.#pages.push({ name, frames: 0 });
  }

  frame(): void {
    const landed = this.#pages.filter((page) => ++page.frames === 2);

    this.#pages = this.#pages.filter((page) => page.frames < 2);

    for (const { name } of landed) {
      if (this.#now < READY_AFTER) {
        this.#held = name;
      } else {
        this.#say(name, this.#now);
      }
    }
  }

  wait(ms: number): void {
    const until = this.#now + ms;

    if (this.#held !== undefined && until >= READY_AFTER) {
      this.#say(this.#held, READY_AFTER);
      this.#held = undefined;
    }

    if (this.#clearedAt <= until) {
      this.said = "";
      this.#clearedAt = Infinity;
    }

    this.#now = until;
  }

  #say(name: string, at: number): void {
    const text = this.given === "off" ? this.said : SAYS[this.given](name);

    if (text !== this.said) {
      this.said = text;
      this.#clearedAt = at + CLEARED_AFTER;
    }
  }
}

const arbStep = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom("to a", "to b") },
  { weight: 3, arbitrary: fc.constantFrom("on a", "on b") },
  { weight: 5, arbitrary: fc.constant("frame") },
  {
    weight: 3,
    arbitrary: fc.constantFrom("20 ms", "90 ms", "3500 ms", "7000 ms"),
  },
  { weight: 3, arbitrary: fc.constantFrom(...Object.keys(GIVEN)) },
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
    test.prop([fc.array(arbStep, { minLength: 4, maxLength: 30 })], {
      numRuns: 500,
    })(
      "the region says what the options given now say of the page",
      (steps) => {
        document.body.innerHTML = "";
        document.title = "";
        frames = [];

        const { router, trigger } = createMockRouter();
        const model = new RegionModel();

        trigger("start");

        const announcer = createRouteAnnouncer(
          router,
          () => GIVEN[model.given],
        );
        const region = document.querySelector(ANNOUNCER_ATTR)!;

        const paint = () => {
          for (const frame of frames.splice(0)) {
            frame();
          }

          model.frame();
        };

        for (const step of steps) {
          if (/^(?:to|on) /.test(step)) {
            trigger(step.slice(3));
            model.navigate(step.slice(3));

            // "on": the page is painted, so its announcement is due.
            if (step.startsWith("on ")) {
              paint();
              paint();
            }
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
