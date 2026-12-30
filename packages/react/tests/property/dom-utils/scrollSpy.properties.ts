// @vitest-environment jsdom

/**
 * The scroll spy on a page of random sections, in a window of a random height:
 * a link or an opened address decides which section is the current one, and the
 * zone does when they name none, or once the reader has scrolled (#3369, #3370).
 * It makes no difference when the page comes, which elements it is drawn into and
 * whether it ever stops changing (#3428). The page is the one of
 * `tests/page/helpers`, and nothing scrolls it at the end of a step.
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

import type { Place } from "../../page/helpers";
import type { Router } from "@real-router/core";

type Behavior = "auto" | "smooth" | "steps" | "none";

/**
 * What changes on the page all the time: nothing, a text, an element far below or
 * one that has no box, which the selector matches, or the whole page.
 */
type Change = "none" | "text" | "far" | "hidden" | "elements";

/** What comes long after the spy. */
type Last = "nothing" | "router" | "page";

type Step =
  | { kind: "link"; section: number }
  | { kind: "bare link"; hash: string }
  | { kind: "permalink" }
  | { kind: "page"; isInPlace: boolean }
  | { kind: "query"; replace: boolean; isRedrawn: boolean }
  | { kind: "reply"; height: number }
  | { kind: "scroll"; distance: number };

/** A finger that rests on a trackpad moves the page by less, and that is no scroll. */
const LEAST_SCROLL = 10;
/** As near to a place as makes no difference. */
const NEAR = 4;
/** How often a page changes that never stops. */
const CHANGE_MS = 200;
/** A box around the sections begins above the first of them. */
const BOX_Y = -1;

// The first screen may show a whole page. Few positions in it are whole pixels.
const arbHeight = fc
  .constantFrom(200, 1800)
  .chain((max) => fc.integer({ min: 40, max }))
  .map((height) => height / 2);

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
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("page" as const),
      isInPlace: fc.boolean(),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("reply" as const),
      height: arbHeight,
    }),
  },
);

const arbPage = fc.record({
  window: fc.integer({ min: 400, max: 1200 }),
  heights: fc.array(arbHeight, { minLength: 1, maxLength: 12 }),
  // A heading opens each block, or a section fills it.
  isHeading: fc.boolean(),
  // How a link scrolls the page: at once, as the browser or an animation of the
  // app does it, or not at all.
  behavior: fc.constantFrom<Behavior>("auto", "smooth", "steps", "none"),
  opened: fc.option(fc.nat(11), { nil: undefined }),
  // What the opened path ends with. The links of the app have no slash (#3349).
  slash: fc.constantFrom("", "/"),
  change: fc.constantFrom<Change>("none", "text", "far", "hidden", "elements"),
  // The selector may match a box around the sections, too.
  isBoxed: fc.boolean(),
  last: fc.constantFrom<Last>("nothing", "router", "page"),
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
const sections = (): HTMLElement[] =>
  [...page.places.keys()].filter(({ id }) => /\d/.test(id));

const allIds = (): string[] => sections().map(({ id }) => id);

const firstElement = (): Element => sections()[0];

/** Whether the hash names a section of the page that is shown. */
const isSection = (hash: string): boolean => allIds().includes(hash);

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

/** The page of a route, `name`: its sections, and maybe a box around them. */
interface Content {
  name: string;
  heights: number[];
  isHeading: boolean;
  isBoxed: boolean;
}

function add(id: string, host: Element, place: Place): HTMLElement {
  const element = document.createElement("section");

  element.id = id;
  host.append(element);
  layOut(element, place);

  return element;
}

function addSection({ name, isHeading }: Content, height: number): void {
  const before = sections();
  const y = before.length > 0 ? page.places.get(before.at(-1)!)!.end : 0;
  const end = y + height;
  const box = document.querySelector<HTMLElement>("#box");

  if (box) {
    page.places.set(box, { y: BOX_Y, height: end - BOX_Y, end });
  }

  add(`${name}${before.length}`, box ?? document.body, {
    y,
    height: isHeading ? Math.min(40, height) : height,
    end,
  });
}

function draw(content: Content): void {
  document.body.innerHTML = "";
  page.places.clear();

  if (content.isBoxed) {
    add("box", document.body, { y: BOX_Y, height: 0, end: 0 });
  }

  for (const height of content.heights) {
    addSection(content, height);
  }
}

/** The next page takes the elements of the page before it. */
function drawInPlace({ name }: Content): void {
  for (const [index, element] of sections().entries()) {
    element.id = `${name}${index}`;
  }
}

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
  change: Change;
  firstElement: Element;
  ids: string[];
  inZone: string[];
  isOnScreen: boolean;
  pathname: string;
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
 * another comes into the zone, or until it leaves the zone itself. One that is
 * drawn anew is the same, and one that the page adds has not come to a reader who
 * stays where a page that opens with both would name the one before it.
 */
function byLook(
  { ids, inZone, looked, ...before }: Moment,
  hash = before.hash,
): Outcome {
  const distance = page.scrolled - looked;
  const come = standing().filter(
    (id) =>
      !inZone.includes(id) &&
      (ids.includes(id) ||
        !isSection(hash) ||
        distance !== 0 ||
        firstOf([hash, id]) === id),
  );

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

/**
 * Whether a link to the hash that is shown is one to where the router is. The links
 * have no query, and no slash at the end, which an opened address may have.
 */
const isThere = ({ pathname, search }: Moment): boolean =>
  search === "" && !pathname.endsWith("/");

function afterLink(before: Moment, _: Step, way: Way): Outcome {
  const { target } = way;

  if (target !== before.hash) {
    return isSection(target)
      ? byAddress(target, before.scrolled)
      : byLook(before, target);
  }

  // The router refuses a link to where it is.
  return isThere(before) ? unchanged(before) : afterQuery(before, PUSH);
}

const afterPermalink = (before: Moment): Outcome =>
  isSection(before.hash)
    ? byAddress(before.hash, before.scrolled)
    : byLook(before);

function afterQuery(before: Moment, step: Step): Outcome {
  const { hash, isNamed, scrolled, change } = before;
  const { replace, isRedrawn } = step as Extract<Step, { kind: "query" }>;

  // An app that rewrites the address goes on with the same visit.
  if (replace && (isNamed || (!isRedrawn && change !== "elements"))) {
    return unchanged(before);
  }

  // A new entry leaves the address to decide where the page is at its section.
  return isSection(hash) && (isNamed || (!replace && isRightAt(hash)))
    ? byAddress(hash, scrolled)
    : byLook(before);
}

/** The address of the next page names no section, unless the reader has been there. */
const afterPage = ({ hash, scrolled }: Moment): Outcome =>
  isSection(hash) && isRightAt(hash)
    ? byAddress(hash, scrolled)
    : byZone(firstOf(standing()) ?? hash);

const afterReply = (before: Moment): Outcome =>
  before.isNamed ? unchanged(before) : byLook(before);

function afterScroll(before: Moment): Outcome {
  const { hash, isNamed, isOverdue, change } = before;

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

  // The browser tells the spy only of a change, and of every new element.
  return isNamed ||
    !["none", "text"].includes(change) ||
    String(standing()) !== String(before.inZone)
    ? byLook(before)
    : unchanged(before);
}

/** Whether a new entry has taken the page to its hash, or to its top. */
const isAtTarget = (target: string): boolean =>
  isSection(target) ? isAsNearAsItGoes(target) : page.scrolled === 0;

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
        isRedrawn === (step.isRedrawn || before.change === "elements")
      );
    }
    case "reply": {
      return allIds().length === before.ids.length + 1;
    }
    case "page": {
      return (
        globalThis.location.pathname !== before.pathname &&
        (behavior === "none" || isAtTarget(target))
      );
    }
    case "permalink": {
      return !isSection(target) || isAsNearAsItGoes(target);
    }
    default: {
      // The router refuses a link to where it is.
      const isRefused = target === before.hash && isThere(before);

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
  page: afterPage,
  query: afterQuery,
  reply: afterReply,
  scroll: afterScroll,
};

describe("ScrollSpy — Property Tests", () => {
  let router: Router;
  let close = (): void => {};
  // Every hash since the last step.
  let written: string[];

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function open(
    address: string,
    behavior: Behavior,
    last: Last,
  ): Promise<void> {
    globalThis.history.replaceState(null, "", address);
    router = createRouter([
      { name: "guide", path: "/guide?lang" },
      { name: "api", path: "/api?lang" },
    ]);
    router.usePlugin(browserPluginFactory());
    written = [];
    router.subscribe(() => {
      written.push(hash());
    });

    if (last !== "router") {
      await router.start();
    }

    const helpers: { destroy: () => void }[] = [
      createScrollSpy(router, { selector: "section" }),
    ];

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
      vi.clearAllTimers();
      document.body.innerHTML = "";
    };
    await rest();
  }

  let queries = 0;

  function targetOf(step: Step): string {
    if (step.kind === "link") {
      return allIds()[step.section % allIds().length];
    }

    return step.kind === "bare link" ? step.hash : hash();
  }

  async function take(
    step: Step,
    target: string,
    content: Content,
  ): Promise<void> {
    const { name } = router.getState()!;

    written = [];

    switch (step.kind) {
      case "scroll": {
        scrollPage(destinationOf(step.distance, page.scrolled));

        break;
      }
      case "permalink": {
        clickPermalink();

        break;
      }
      case "page": {
        content.name = name === "guide" ? "api" : "guide";
        await router.navigate(content.name);
        (step.isInPlace ? drawInPlace : draw)(content);

        break;
      }
      case "query": {
        const search = { lang: String(++queries) };

        await router.navigate(name, {}, search, { replace: step.replace });

        if (step.isRedrawn) {
          draw(content);
        }

        break;
      }
      case "reply": {
        content.heights.push(step.height);
        addSection(content, step.height);

        break;
      }
      default: {
        await navigateWithHash(router, name, {}, {}, target).catch(() => {});
      }
    }

    await rest();
  }

  test.prop([arbPage, fc.array(arbStep, { minLength: 1, maxLength: 6 })], {
    // Some faults show on one page and one order of steps in hundreds.
    numRuns: 5 * NUM_RUNS.standard,
  })(
    "a link or an opened address decides which section is the current one, until the reader scrolls",
    async (
      { window, behavior, opened, slash, change, last, ...app },
      steps,
    ) => {
      const content: Content = {
        ...app,
        name: "guide",
        heights: [...app.heights],
        // Between two headings a box around them is all there is in the zone.
        isBoxed: app.isBoxed && !app.isHeading,
      };

      // The example before this one may have failed.
      close();
      openPage(window);

      if (last !== "page") {
        draw(content);
      }

      const text = document.createElement("p");
      let other = document.createElement("section");
      const drawOther = (place: Place): void => {
        page.places.delete(other);
        other.remove();
        other = add("other", document.body, place);
      };
      const changeIt = {
        none: () => {},
        text: () => {
          document.body.append(text);
        },
        far: () => {
          drawOther({ y: 1e6, height: 40, end: 0 });
        },
        hidden: () => {
          drawOther({ y: 0, height: 0, end: 0, position: "hidden" });
        },
        elements: () => {
          if (sections().length > 0) {
            draw(content);
          }
        },
      }[change];
      const first =
        opened === undefined ? "" : `guide${opened % content.heights.length}`;

      const path = `/guide${slash}`;

      setInterval(changeIt, CHANGE_MS);
      await open(first ? `${path}#${first}` : path, behavior, last);

      if (last === "page") {
        draw(content);
        await rest();
      } else if (last === "router") {
        await router.start();
        await rest();
      }

      const seen = [hash()];
      const expected = [[first || (firstOf(standing()) ?? "")]];
      const passing = written.filter((id) => ![first, hash()].includes(id));
      let known: Knowledge =
        first === "" ? byZone() : byAddress(first, page.scrolled);

      for (const step of steps) {
        const before: Moment = {
          ...known,
          hash: hash(),
          change,
          firstElement: firstElement(),
          ids: allIds(),
          inZone: standing(),
          isOnScreen: isSection(hash()) && isOnScreen(hash()),
          pathname: globalThis.location.pathname,
          scrolled: page.scrolled,
          search: globalThis.location.search,
        };
        const target = targetOf(step);

        await take(step, target, content);

        expect(isTaken(step, before, { behavior, target })).toBe(true);
        expect(written.at(-1) ?? before.hash).toBe(hash());

        const outcome = after[step.kind](before, step, { behavior, target });

        known = outcome;
        seen.push(hash());
        expected.push(outcome.hashes);
        passing.push(
          ...written.filter(
            (id) => ![before.hash, target, hash()].includes(id),
          ),
        );
      }

      close();

      expect(passing).toStrictEqual([]);
      expect(seen).toHaveLength(steps.length + 1);
      expect(
        expected.map((hashes, i) =>
          hashes.includes(seen[i]) ? seen[i] : hashes,
        ),
      ).toStrictEqual(seen);
    },
  );
});
