// @vitest-environment jsdom

/**
 * The scroll spy on a page of random sections, in a window of a random height:
 * a link or an opened address decides which section is the current one, and the
 * zone does when they name none, or once the reader has scrolled (#3369, #3370).
 * The page is the one of `tests/page/helpers`, and it comes to rest after every
 * step.
 */
import { fc, test } from "@fast-check/vitest";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { afterEach, beforeEach, describe, expect, vi } from "vitest";

import {
  createScrollRestoration,
  createScrollSpy,
  navigateWithHash,
} from "../../../src/dom-utils";
import {
  layOut,
  openPage,
  page,
  REST_MS,
  scrollPage,
} from "../../page/helpers";
import { NUM_RUNS } from "./helpers";

import type { Router } from "@real-router/core";

type Behavior = "auto" | "smooth" | "steps" | "none";

type Step =
  | { kind: "link"; section: number }
  | { kind: "bare link"; hash: string }
  | { kind: "permalink" }
  | { kind: "query"; replace: boolean; isRedrawn: boolean }
  | { kind: "scroll"; distance: number };

/** A finger that rests on a trackpad moves the page by less, and that is no scroll. */
const LEAST_SCROLL = 10;
/** As near to a place as makes no difference. */
const NEAR = 4;

const arbStep: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("link" as const),
      section: fc.nat(11),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("scroll" as const),
      // As often as not the section stays on the screen.
      distance: fc
        .constantFrom(200, 1500)
        .chain((max) => fc.integer({ min: LEAST_SCROLL, max }))
        .chain((distance) => fc.constantFrom(distance, -distance)),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("query" as const),
      replace: fc.boolean(),
      isRedrawn: fc.boolean(),
    }),
  },
  fc.record({
    kind: fc.constant("bare link" as const),
    hash: fc.constantFrom("", "nowhere"),
  }),
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant("permalink" as const) }),
  },
);

const arbPage = fc.record({
  window: fc.integer({ min: 400, max: 1200 }),
  // Few positions in a page are whole pixels.
  heights: fc.array(
    fc.integer({ min: 40, max: 1800 }).map((height) => height / 2),
    { minLength: 2, maxLength: 12 },
  ),
  // A heading opens each block, or a section fills it.
  isHeading: fc.boolean(),
  // How a link scrolls the page: at once, as the browser or an animation of the
  // app does it, or not at all.
  behavior: fc.constantFrom<Behavior>("auto", "smooth", "steps", "none"),
  opened: fc.option(fc.nat(11), { nil: undefined }),
});

const rest = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(REST_MS);
};

const hash = (): string => globalThis.location.hash.slice(1);

/** A link of the browser to the address itself, which the router never hears of. */
function clickPermalink(): void {
  const link = document.createElement("a");

  link.href = globalThis.location.hash;
  document.body.append(link);
  link.click();
  link.remove();
  [...page.places.keys()].find(({ id }) => id === hash())?.scrollIntoView();
}

const boxOf = (id: string): DOMRect => {
  const section = [...page.places.keys()].find((place) => place.id === id);

  return section!.getBoundingClientRect();
};

/** The sections, by their order on the page. */
const allIds = (): string[] => Array.from(page.places.keys(), ({ id }) => id);

const firstElement = (): Element => [...page.places.keys()][0];

const zone = {
  top: () => page.window * 0.2,
  bottom: () => page.window * 0.4,
};

/** Those that reach into the zone. */
const standing = (): string[] =>
  allIds().filter((id) => {
    const { top, bottom } = boxOf(id);

    return top <= zone.bottom() && bottom >= zone.top();
  });

/** Those that have gone up past the zone, whether or not they were seen in it. */
const passed = (distance: number): string[] =>
  allIds().filter((id) => {
    const { bottom } = boxOf(id);

    return bottom < zone.top() && bottom + distance >= zone.top();
  });

/** The first of the sections that begins in the zone, or else the last. */
const firstOf = (ids: string[]): string | undefined =>
  ids.find((id) => boxOf(id).top >= zone.top()) ?? ids.at(-1);

function isOnScreen(id: string): boolean {
  const { top, bottom } = boxOf(id);

  return top < page.window && bottom > NEAR;
}

/** Whether the page is at the section, or at its end on the way there. */
function isAsNearAsItGoes(id: string): boolean {
  const { top } = boxOf(id);
  const { scrollHeight, clientHeight } = document.documentElement;
  const toGo =
    top > 0 ? scrollHeight - clientHeight - page.scrolled : page.scrolled;

  return Math.min(Math.abs(top), toGo) <= NEAR;
}

/** The same, but a page that has not scrolled may have yet to grow. */
const isRightAt = (id: string): boolean =>
  isAsNearAsItGoes(id) && (boxOf(id).top <= NEAR || page.scrolled > 0);

/** Where a scroll of the reader takes the page from `scrolled`, if it is one. */
function destinationOf(distance: number, scrolled: number): number {
  const { scrollHeight, clientHeight } = document.documentElement;
  const end = Math.max(0, scrollHeight - clientHeight);
  const to = Math.round(Math.max(0, Math.min(scrolled + distance, end)));

  return Math.abs(to - scrolled) < LEAST_SCROLL ? scrolled : to;
}

function draw(heights: number[], isHeading: boolean): void {
  let end = 0;

  for (const [index, height] of heights.entries()) {
    const element = document.createElement("section");
    const y = end;

    end += height;
    element.id = `s${index}`;
    document.body.append(element);
    layOut(element, {
      y,
      height: isHeading ? Math.min(40, height) : height,
      end,
    });
  }
}

const isSection = (hash: string): boolean => hash.startsWith("s");

const PUSH: Step = { kind: "query", replace: false, isRedrawn: false };

/** What the spy knows of the page at rest. */
interface Knowledge {
  /** A link or the opening of the page has named the section, not the zone. */
  isNamed: boolean;
  /** Nothing has scrolled the page since. */
  isOverdue: boolean;
  /** How far the page was scrolled when the spy looked at it the last time. */
  looked: number;
}

/** The page at rest, before a step. */
interface Moment extends Knowledge {
  hash: string;
  firstElement: Element;
  inZone: string[];
  isOnScreen: boolean;
  scrolled: number;
  search: string;
}

/** What the hash may be after a step, and what the spy knows then. */
interface Outcome extends Knowledge {
  hashes: string[];
}

/** The app scrolls the page to the hash of a new entry, or to its top. */
interface Way {
  behavior: Behavior;
  target: string;
}

const byAddress = (hash: string, scrolled?: number): Outcome => ({
  hashes: [hash],
  isNamed: true,
  isOverdue: page.scrolled === scrolled || page.scrolled === 0,
  looked: page.scrolled,
});

const byZone = (...hashes: string[]): Outcome => ({
  hashes,
  isNamed: false,
  isOverdue: false,
  looked: page.scrolled,
});

/** Whether the section `from` has left the zone, and has given way to `to`. */
function hasGivenWay(from: string, to: string): boolean {
  const { top, bottom } = boxOf(from);
  const isOut =
    Math.max(top + NEAR, bottom - NEAR) <= zone.top() || top >= zone.bottom();

  return isOut && (boxOf(to).top >= top || boxOf(to).bottom <= top + NEAR);
}

/**
 * The spy looks at the page, and the address says `hash`. A section goes on until
 * another comes into the zone, or until it leaves the zone itself. Sections that
 * are drawn anew all come anew.
 */
function byLook(
  { inZone, looked, ...before }: Moment,
  hash = before.hash,
  isRedrawn = false,
): Outcome {
  const distance = isRedrawn ? 0 : page.scrolled - looked;
  const come = standing().filter((id) => isRedrawn || !inZone.includes(id));

  if (isSection(hash) && come.length > 0) {
    return byZone(firstOf(come)!);
  }

  const next = [...passed(distance), ...standing()].filter(
    (id) => !isSection(hash) || (distance !== 0 && hasGivenWay(hash, id)),
  );

  return byZone(firstOf(next) ?? hash);
}

const unchanged = ({ hash, isNamed, isOverdue, looked }: Moment): Outcome => ({
  hashes: [hash],
  isNamed,
  isOverdue,
  looked,
});

function afterLink(before: Moment, _: Step, way: Way): Outcome {
  const { target } = way;

  if (target !== before.hash) {
    return isSection(target)
      ? byAddress(target, before.scrolled)
      : byLook(before, target);
  }

  // The router refuses a link to where it is.
  return before.search === ""
    ? unchanged(before)
    : afterQuery(before, PUSH, way);
}

const afterPermalink = (before: Moment): Outcome =>
  isSection(before.hash)
    ? byAddress(before.hash, before.scrolled)
    : byLook(before);

function afterQuery(before: Moment, step: Step, { behavior }: Way): Outcome {
  const { hash, isNamed, scrolled } = before;
  const { replace, isRedrawn } = step as Extract<Step, { kind: "query" }>;

  // An app that rewrites the address goes on with the same visit.
  if (replace && (isNamed || !isRedrawn)) {
    return unchanged(before);
  }

  // The spy does not wait for the page when its hash was empty, and is still.
  if (hash === "" && !replace && ["smooth", "steps"].includes(behavior)) {
    return byZone("", ...allIds());
  }

  // A new entry leaves the address to decide where the page is at its section.
  return isSection(hash) &&
    (isNamed || (!replace && (behavior !== "none" || isRightAt(hash))))
    ? byAddress(hash, scrolled)
    : byLook(before, hash, isRedrawn);
}

function afterScroll(before: Moment): Outcome {
  const { hash, isNamed, isOverdue } = before;

  if (page.scrolled === before.scrolled) {
    return unchanged(before);
  }

  // It may be the browser that brings the page to the section, and is late.
  if (
    isNamed &&
    isOverdue &&
    page.scrolled > 0 &&
    isOnScreen(hash) &&
    (!before.isOnScreen || isRightAt(hash))
  ) {
    return byAddress(hash);
  }

  // The browser tells the spy only of a change.
  return isNamed || String(standing()) !== String(before.inZone)
    ? byLook(before)
    : unchanged(before);
}

/**
 * Whether the page has done what the step says. One that stands still under an
 * address that does not change suits any spy.
 */
function isTaken(
  step: Step,
  before: Moment,
  { behavior, target }: Way,
): boolean {
  switch (step.kind) {
    case "scroll": {
      return page.scrolled === destinationOf(step.distance, before.scrolled);
    }
    case "query": {
      const isRedrawn = firstElement() !== before.firstElement;

      return (
        globalThis.location.search !== before.search &&
        isRedrawn === step.isRedrawn
      );
    }
    case "permalink": {
      return !isSection(target) || isAsNearAsItGoes(target);
    }
    default: {
      // The router refuses a link to where it is.
      const isRefused = target === before.hash && before.search === "";

      return (
        behavior === "none" ||
        !isSection(target) ||
        isRefused ||
        isAsNearAsItGoes(target)
      );
    }
  }
}

const after = {
  link: afterLink,
  "bare link": afterLink,
  permalink: afterPermalink,
  query: afterQuery,
  scroll: afterScroll,
};

describe("ScrollSpy — Property Tests", () => {
  let router: Router;
  let close: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function open(address: string, behavior: Behavior): Promise<void> {
    globalThis.history.replaceState(null, "", address);
    router = createRouter([{ name: "guide", path: "/guide?lang" }]);
    router.usePlugin(browserPluginFactory());
    await router.start();

    const helpers = [createScrollSpy(router, { selector: "section" })];

    if (behavior !== "none") {
      helpers.push(
        createScrollRestoration(router, {
          behavior: behavior as ScrollBehavior,
        }),
      );
    }

    close = () => {
      for (const helper of helpers) {
        helper.destroy();
      }

      router.stop();
      document.body.innerHTML = "";
    };
    await rest();
  }

  let queries = 0;

  function targetOf(step: Step): string {
    if (step.kind === "link") {
      return allIds()[step.section % page.places.size];
    }

    return step.kind === "bare link" ? step.hash : hash();
  }

  async function take(
    step: Step,
    target: string,
    redraw: () => void,
  ): Promise<void> {
    switch (step.kind) {
      case "scroll": {
        scrollPage(destinationOf(step.distance, page.scrolled));

        break;
      }
      case "permalink": {
        clickPermalink();

        break;
      }
      case "query": {
        const search = { lang: String(++queries) };

        await router.navigate("guide", {}, search, { replace: step.replace });

        if (step.isRedrawn) {
          redraw();
        }

        break;
      }
      default: {
        await navigateWithHash(router, "guide", {}, {}, target).catch(() => {});
      }
    }

    await rest();
  }

  test.prop([arbPage, fc.array(arbStep, { minLength: 1, maxLength: 6 })], {
    // Some faults show on one page and one order of steps in hundreds.
    numRuns: 5 * NUM_RUNS.standard,
  })(
    "a link or an opened address decides which section is the current one, until the reader scrolls",
    async ({ window, heights, isHeading, behavior, opened }, steps) => {
      openPage(window);

      draw(heights, isHeading);

      const redraw = (): void => {
        document.body.innerHTML = "";
        page.places.clear();
        draw(heights, isHeading);
      };
      const first =
        opened === undefined ? "" : allIds()[opened % heights.length];

      await open(first ? `/guide#${first}` : "/guide", behavior);

      const seen = [hash()];
      const expected = [[first || (firstOf(standing()) ?? "")]];
      let known: Knowledge =
        first === "" ? byZone() : byAddress(first, page.scrolled);

      for (const step of steps) {
        const before: Moment = {
          ...known,
          hash: hash(),
          firstElement: firstElement(),
          inZone: standing(),
          isOnScreen: isSection(hash()) && isOnScreen(hash()),
          scrolled: page.scrolled,
          search: globalThis.location.search,
        };
        const target = targetOf(step);

        await take(step, target, redraw);

        expect(isTaken(step, before, { behavior, target })).toBe(true);

        const outcome = after[step.kind](before, step, { behavior, target });

        known = outcome;
        seen.push(hash());
        expected.push(outcome.hashes);
      }

      close();

      expect(seen).toHaveLength(steps.length + 1);
      expect(
        expected.map((hashes, i) =>
          hashes.includes(seen[i]) ? seen[i] : hashes,
        ),
      ).toStrictEqual(seen);
    },
  );
});
