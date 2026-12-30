// @vitest-environment jsdom

/**
 * The scroll spy in an app whose pages have scroll boxes of their own (#3346). A
 * visitor walks among them, and it makes no difference where they come from: the
 * last page gets the hashes that it gets when it is opened directly. On the way
 * each hash names a section of the box that the app names at that moment. And a
 * page has its hash back when what has opened over it closes, and still when the
 * visitor goes back to it. Beside a panel it gets the one that it gets without the
 * panel. The page is the one of `tests/page/helpers`.
 */
import { fc, test } from "@fast-check/vitest";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { afterEach, beforeEach, describe, expect, vi } from "vitest";

import { createScrollSpy } from "../../../src/dom-utils";
import {
  boxAt,
  fire,
  FRAME_MS,
  layBox,
  layOut,
  openPage,
  page,
  relayOut,
  REST_MS,
  scrollBox,
  scrollPage,
} from "../../page/helpers";
import { NUM_RUNS } from "./helpers";

import type { ScrollSpy } from "../../../src/dom-utils";
import type { NavigationOptions, Router } from "@real-router/core";

const WINDOW = 600;
const HEADING = 30;
/** No reader scrolls by so little. */
const SLACK = 4;

/** A page of the app. `LAST` is the one that the walk ends on. */
const NAMES = ["guide", "api", "news", "last"] as const;
const LAST = "last";

type Name = (typeof NAMES)[number];

interface Content {
  heights: number[];
  /** Its anchors are headings, with the text of each section below. */
  isText: boolean;
  /** Where its box stands in the window, and how high it is. */
  top: number;
  height: number;
  /** It has no box, and scrolls the window. */
  isPlain: boolean;
  /** How long it waits for its data. */
  late: number;
}

/**
 * How the last page opens. If no link leads to it, the app shows it as another tab.
 * It may write that to the query, or give the spy other options. If it does neither,
 * the router and the spy hear of nothing.
 */
type Opening = "by a link" | "by the query" | "with other options" | "silently";

const arbOpening = fc.constantFrom<Opening>(
  "by a link",
  "by the query",
  "with other options",
  "silently",
);

interface App {
  pages: Record<Name, Content>;
  /**
   * What becomes of the box of a page that the visitor leaves: it goes, the next
   * page takes it, or it hides.
   */
  boxes: "go" | "stay" | "hide";
  /** How long a page takes to leave. */
  leave: number;
  opens: Opening;
  /** The last page opens over the one before it, as a dialog does. */
  isOver: boolean;
  /** The app keeps the last box in a variable, also when it has gone. */
  isKept: boolean;
}

/** What the visitor or the app does, and how long it is until the next thing. */
interface Step {
  act:
    | "open"
    | "read"
    | "close"
    | "close all"
    | "draw anew"
    | "load again"
    | "lead to";
  /** Which dialog, which section, or how far. */
  value: number;
  wait: number;
}

/** A page, and two dialogs that open over it, or one over the other. */
interface Layers {
  page: Content;
  /** The page has a box, and no sections: a form say. */
  isBare: boolean;
  dialogs: [Content, Content];
  /** What becomes of a dialog that closes: it goes, hides, or loses its text too. */
  closed: "goes" | "hides" | "empties";
  /** How long it takes to close. */
  leave: number;
  /**
   * How the app tells of it: by the query, with `replace` or not, by a path that each
   * dialog has, or as above.
   */
  tells: "by a link to the query" | "by a path" | Exclude<Opening, "by a link">;
}

/** What becomes of the page while a panel stands beside it. */
interface Move {
  /** The reader scrolls the page by so much, or it grows by so much above them. */
  by: number;
  isGrowing: boolean;
}

interface Visit {
  to: number;
  /** How long the visitor stays, and how far they scroll then. */
  stay: number;
  scroll: number;
}

const arbContent: fc.Arbitrary<Content> = fc.record({
  heights: fc.array(fc.integer({ min: 60, max: 900 }), {
    minLength: 3,
    maxLength: 8,
  }),
  isText: fc.boolean(),
  top: fc.nat(300),
  height: fc.integer({ min: 240, max: WINDOW }),
  isPlain: fc.nat(3).map((side) => side === 0),
  late: fc.constantFrom(0, 0, 0, 120, 400, 1000),
});

const arbApp: fc.Arbitrary<App> = fc
  .record({
    pages: fc.record({
      guide: arbContent,
      api: arbContent,
      news: arbContent,
      last: arbContent,
    }),
    boxes: fc.constantFrom<App["boxes"]>("go", "stay", "hide"),
    leave: fc.constantFrom(0, 0, 0, 300, 700, 1200),
    opens: arbOpening,
    isOver: fc.boolean(),
    isKept: fc.boolean(),
  })
  .map(({ pages: { guide, api, news, last }, ...app }) => {
    // With the others such a variable names a box that is hidden or covered.
    const isKept = app.isKept && app.boxes !== "hide" && !app.isOver;
    // Nobody sees a box that comes and goes within a frame, and in the variable it
    // looks like one that is yet to come.
    const seen = isKept ? { late: 0 as const } : {};

    return {
      ...app,
      isKept,
      pages: {
        guide: { ...guide, ...seen },
        api: { ...api, ...seen },
        news: { ...news, ...seen },
        last: {
          ...last,
          // With nothing in the zone the hash of the page before would stay.
          isText: false,
          isPlain: last.isPlain && !app.isOver,
          // The app names a box that is there.
          late: app.isOver && app.opens !== "by a link" ? 0 : last.late,
        },
      },
    };
  });

const arbVisit: fc.Arbitrary<Visit> = fc.record({
  to: fc.nat(2),
  stay: fc.constantFrom(30, 200, 450, 900, 1500),
  scroll: fc.nat(3000),
});

const arbLayers: fc.Arbitrary<Layers> = fc
  .record({
    page: arbContent.map((content) => ({ ...content, late: 0 })),
    isBare: fc.nat(4).map((side) => side === 0),
    dialogs: fc.tuple(arbContent, arbContent),
    closed: fc.constantFrom<Layers["closed"]>("goes", "hides", "empties"),
    leave: fc.constantFrom(0, 0, 300, 700),
    tells: fc.constantFrom<Layers["tells"]>(
      "by a link to the query",
      "by a path",
      "by the query",
      "with other options",
      "silently",
    ),
  })
  .map(({ isBare, ...layers }) => ({
    ...layers,
    // The window with no sections may be waiting for a page.
    isBare: isBare && !layers.page.isPlain,
  }));

const arbMove: fc.Arbitrary<Move> = fc.oneof(
  fc.record({
    by: fc.integer({ min: -1500, max: 1500 }),
    isGrowing: fc.constant(false),
  }),
  fc.record({
    by: fc.integer({ min: 20, max: 600 }),
    isGrowing: fc.constant(true),
  }),
);

const arbStep: fc.Arbitrary<Step> = fc.record({
  act: fc.constantFrom<Step["act"]>(
    "open",
    "open",
    "read",
    "read",
    "close",
    "close all",
    "draw anew",
    "load again",
    "lead to",
  ),
  value: fc.nat(3000),
  wait: fc.constantFrom(0, 30, 120, 300, 700, REST_MS),
});

/** How long a page takes to load its data again. */
const LOADING_MS = 500;

const shortSections: Content = {
  heights: [60, 60, 60],
  isText: false,
  top: 0,
  height: 301,
  isPlain: false,
  late: 0,
};

/** The page is there again in the very frame in which the spy looks at it. */
const seenAsItComes: [Layers, number, Step[]] = [
  {
    page: shortSections,
    isBare: false,
    dialogs: [shortSections, shortSections],
    closed: "hides",
    leave: 300,
    tells: "by the query",
  },
  0,
  [
    { act: "load again", value: 0, wait: 300 },
    { act: "open", value: 0, wait: 30 },
    { act: "open", value: 0, wait: 120 },
  ],
];

const shortPage: Content = { ...shortSections, height: 240, isPlain: true };

/** The page comes back as the wait for a link ends, and goes in the next frame. */
const goneAsItCame: [Layers, number, Step[]] = [
  {
    page: shortPage,
    isBare: false,
    dialogs: [shortPage, { ...shortPage, heights: [60, 60, 121] }],
    closed: "hides",
    leave: 300,
    tells: "with other options",
  },
  0,
  [
    { act: "lead to", value: 0, wait: 120 },
    { act: "open", value: 0, wait: 300 },
    { act: "close all", value: 0, wait: 30 },
    { act: "open", value: 327, wait: 0 },
    { act: "read", value: 1, wait: 0 },
  ],
];

const hash = (): string => globalThis.location.hash.slice(1);

describe("ScrollSpy among boxes — Property Tests", () => {
  let router: Router;
  let spy: ScrollSpy;
  let close = (): void => {};
  let getBox: () => HTMLElement | null;
  let show: (name: Name) => void;
  // The hashes that name no section of the box of that moment.
  let astray: string[];

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** The box that the app names now, if it is on the page. */
  function box(): HTMLElement | null {
    const named = getBox();

    return named?.isConnected ? named : null;
  }

  function forget(host: HTMLElement): void {
    for (const section of host.children) {
      page.places.delete(section as HTMLElement);
    }
  }

  function draw(
    name: Name,
    host: HTMLElement,
    { heights, isText }: Content,
  ): void {
    let y = 0;

    forget(host);
    host.replaceChildren();

    for (const [index, height] of heights.entries()) {
      const section = document.createElement("section");

      section.id = `${name}-${index}`;
      host.append(section);
      layOut(section, {
        y,
        height: isText ? HEADING : height,
        end: y + height,
      });
      y += height;
    }
  }

  /** The pages, as the app shows them one after another. */
  function pagesOf({
    pages,
    boxes,
    leave,
    isOver,
    isKept,
  }: App): (name: Name) => void {
    const hosts = new Map<Name, HTMLElement>();
    const leaving = new Map<Name, ReturnType<typeof setTimeout>>();
    let coming: ReturnType<typeof setTimeout> | undefined;
    let kept: HTMLElement | null = null;

    const shown = boxAt(isOver ? "main.current" : "main:not([hidden])");

    getBox = isKept ? () => kept : shown;

    const takeOff = (name: Name): void => {
      const host = hosts.get(name)!;

      if (boxes === "hide" && !pages[name].isPlain) {
        host.hidden = true;
      } else {
        // Its sections leave with it, as a framework takes a page away.
        forget(host);
        hosts.delete(name);
        host.remove();
      }

      // The window goes back to its top when the page is short.
      relayOut({});
    };

    const put = (name: Name): void => {
      const content = pages[name];
      const host =
        hosts.get(name) ??
        document.createElement(content.isPlain ? "div" : "main");

      if (!hosts.has(name)) {
        hosts.set(name, host);
        document.body.append(host);

        if (content.isPlain) {
          scrollPage(0);
        } else {
          layBox(host, content);
        }

        draw(name, host, content);
      }

      host.hidden = false;
      host.className = "current";

      if (!content.isPlain) {
        kept = host;
      }
    };

    /** The next page is drawn into the box of the one before it. */
    const redraw = (name: Name): void => {
      const content = pages[name];
      const before = hosts.entries().next().value;

      if (before && !pages[before[0]].isPlain && !content.isPlain) {
        const [, host] = before;

        hosts.clear();
        hosts.set(name, host);
        layBox(host, content);
        draw(name, host, content);
      } else {
        for (const other of hosts.keys()) {
          takeOff(other);
        }
      }

      put(name);
    };

    const after = (ms: number, act: () => void) => {
      if (ms > 0) {
        return setTimeout(act, ms);
      }

      act();

      return undefined;
    };

    return (name) => {
      const opensOver = isOver && name === LAST;
      const takesBox = boxes === "stay" && !opensOver;

      clearTimeout(coming);
      clearTimeout(leaving.get(name));
      leaving.delete(name);

      for (const [other, host] of hosts) {
        host.className = "";

        if (other === name || takesBox || opensOver || leaving.has(other)) {
          continue;
        }

        leaving.set(
          other,
          after(leave, () => {
            leaving.delete(other);
            takeOff(other);
          })!,
        );
      }

      coming = after(pages[name].late, () => {
        (takesBox ? redraw : put)(name);
      });
    };
  }

  /**
   * Opens the app at the address of the page, in a new tab. The address may end with a
   * slash: the links of the app have none there (#3349).
   */
  async function start(name: Name, slash = ""): Promise<void> {
    close();
    openPage(WINDOW);
    globalThis.history.replaceState(null, "", `/${name}${slash}`);
    router = createRouter(
      NAMES.map((name) => ({ name, path: `/${name}?tab` })),
    );
    router.usePlugin(browserPluginFactory());
    await router.start();
  }

  function watch(): void {
    spy = createScrollSpy(router, {
      selector: "section",
      scrollContainer: () => getBox(),
    });
    close = () => {
      spy.destroy();
      router.stop();
      vi.clearAllTimers();
      document.body.replaceChildren();
    };
  }

  async function open(app: App, name: Name): Promise<void> {
    await start(name);

    // The hashes that the address has had with each path. It may have them back.
    const had = new Set([`${name}#`]);

    astray = [];
    show = pagesOf(app);
    show(name);
    watch();
    // An app draws the next page once every listener has heard of it.
    router.subscribe(({ route, previousRoute }) => {
      const { tab } = route.search;
      const address = `${route.name}#${hash()}`;

      if (
        route.name !== previousRoute?.name ||
        tab !== previousRoute.search.tab
      ) {
        show((tab ?? route.name) as Name);
      } else if (
        !had.has(address) &&
        !(box() ?? document.body).querySelector(`[id="${hash()}"]`)
      ) {
        astray.push(hash());
      }

      had.add(address);
    });
  }

  /** The reader scrolls what the app names, or the window. */
  function scroll(to: number, element = box()): void {
    if (element) {
      const { scrollHeight, clientHeight } = element;

      scrollBox(
        element,
        Math.max(0, Math.min(to, scrollHeight - clientHeight)),
      );
    } else {
      scrollPage(to);
    }
  }

  /** The same, by a wheel: every heading on the way comes into the zone. */
  async function wheel(to: number): Promise<void> {
    const { scrollTop } = box() ?? document.documentElement;
    const step = to < scrollTop ? -40 : 40;

    for (let y = scrollTop + step; (to - y) * step > 0; y += step) {
      scroll(y);
      await vi.advanceTimersByTimeAsync(FRAME_MS);
    }

    scroll(to);
    await vi.advanceTimersByTimeAsync(FRAME_MS);
  }

  async function stay(visit: Visit): Promise<void> {
    await vi.advanceTimersByTimeAsync(visit.stay);
    scroll(visit.scroll);
    await vi.advanceTimersByTimeAsync(2 * FRAME_MS);
  }

  /** The app goes over to the page, and tells of it as it does. */
  async function goOver(name: Name, opens: Opening): Promise<void> {
    if (opens === "by a link") {
      await router.navigate(name);
    } else if (opens === "by the query") {
      const shown = router.getState()!.name;

      await router.navigate(shown, {}, name === shown ? {} : { tab: name }, {
        replace: true,
      });
    } else {
      show(name);

      if (opens === "with other options") {
        spy.askContainer();
      }
    }
  }

  /** The hash of the last page at rest, and once the reader has scrolled it. */
  async function read(app: App, to: number): Promise<string[]> {
    await vi.advanceTimersByTimeAsync(
      app.leave + app.pages[LAST].late + REST_MS,
    );

    const before = hash();

    scroll(to);
    await vi.advanceTimersByTimeAsync(REST_MS);

    return [before, hash()];
  }

  /**
   * The hash once the spy has looked at the page where the reader has left it. A scroll
   * that brings no heading into the zone, and takes none out, calls for no look.
   */
  async function lookedAt(): Promise<string> {
    await router.navigate("guide", {}, {}, { reload: true });
    await vi.advanceTimersByTimeAsync(REST_MS);

    return hash();
  }

  test.prop(
    [
      arbApp,
      fc.array(arbVisit, { minLength: 1, maxLength: 4 }),
      // A look at the page before may still be due when the last one opens.
      fc.constantFrom(0, REST_MS),
      fc.nat(3000),
    ],
    { numRuns: NUM_RUNS.standard },
  )(
    "the last page of a walk gets the hashes that it gets when it is opened directly",
    async (app, visits, rest, to) => {
      const [first, ...others] = visits;

      await open(app, LAST);

      const direct = await read(app, to);

      expect(astray).toStrictEqual([]);

      await open(app, NAMES[first.to]);
      await stay(first);

      for (const visit of others) {
        // The router refuses a visit to the page that is shown.
        await router.navigate(NAMES[visit.to]).catch(() => {});
        await stay(visit);
      }

      await vi.advanceTimersByTimeAsync(rest);
      await goOver(LAST, app.opens);

      if (app.isOver && app.opens === "silently") {
        // Of two boxes on the screen nothing tells but the touch of the reader.
        scroll(0);
      }

      await expect(read(app, to)).resolves.toStrictEqual(direct);

      expect(astray).toStrictEqual([]);
      expect(direct).not.toContain("");
    },
  );

  test.prop(
    [
      arbContent,
      // The window has the sections of what is closing, too.
      fc.boolean(),
      arbContent,
      fc.constantFrom<App["boxes"]>("go", "hide"),
      fc.constantFrom(0, 300, 700),
      arbOpening,
      fc.nat(3000),
      fc.nat(3000),
    ],
    { numRuns: NUM_RUNS.standard },
  )(
    "a page has its hash back when what has opened over it closes",
    async (content, isPlain, over, boxes, leave, opens, to, toOver) => {
      const app: App = {
        pages: {
          guide: { ...content, isPlain, late: 0 },
          api: content,
          news: content,
          last: { ...over, isPlain: false, late: 0 },
        },
        boxes,
        leave,
        opens,
        isOver: true,
        isKept: false,
      };

      await open(app, "guide");
      await read(app, to);

      const before = await lookedAt();

      // A page with no heading in the zone leaves the address as it is.
      fc.pre(before !== "");

      await goOver(LAST, opens);
      await read(app, toOver);
      await goOver("guide", opens);
      await vi.advanceTimersByTimeAsync(leave + REST_MS);

      expect(hash()).toBe(before);
      expect(astray).toStrictEqual([]);
    },
  );

  test.prop(
    [
      arbContent,
      arbContent,
      // The page between has no sections, and leaves the hash as it is.
      fc.boolean(),
      fc.constantFrom<App["boxes"]>("go", "stay", "hide"),
      fc.constantFrom(30, 300, 700, REST_MS),
      fc.nat(3000),
      // The reader goes back up by so much. Of two sections in the zone the current
      // one may be the upper then, and a page that opens there names the lower.
      fc.nat(400),
    ],
    { numRuns: NUM_RUNS.standard },
  )(
    "a page has the hash that it had when the visitor goes back to it",
    async (content, between, isBare, boxes, stays, to, up) => {
      // Pages that are there at once: until one is, the address would name a section of
      // the one that leaves.
      const guide = { ...content, late: 0 };
      const app: App = {
        pages: {
          guide,
          api: {
            ...between,
            heights: isBare ? [] : between.heights,
            late: 0,
          },
          news: guide,
          last: guide,
        },
        boxes,
        leave: 0,
        opens: "by a link",
        isOver: false,
        isKept: false,
      };

      const readGuide = async (): Promise<void> => {
        await open(app, "guide");
        await vi.advanceTimersByTimeAsync(REST_MS);
        await wheel(to);
        await vi.advanceTimersByTimeAsync(REST_MS);

        const { scrollTop } = box() ?? document.documentElement;

        await wheel(Math.max(0, scrollTop - up));
        await vi.advanceTimersByTimeAsync(REST_MS);
      };

      await readGuide();

      const before = await lookedAt();

      // One more look would tell the spy what it has to keep by itself.
      await readGuide();

      fc.pre(hash() === before);

      const { scrollTop } = box() ?? document.documentElement;

      await router.navigate("api");
      await vi.advanceTimersByTimeAsync(stays);

      const hashes: string[] = [];

      router.subscribe(() => {
        hashes.push(hash());
      });
      globalThis.history.back();
      await vi.advanceTimersByTimeAsync(2 * FRAME_MS);
      // The browser takes the page to where it was, or the app does.
      scroll(scrollTop);
      await vi.advanceTimersByTimeAsync(REST_MS);

      expect(globalThis.location.pathname).toBe("/guide");
      expect(hashes).toStrictEqual([before]);
    },
  );

  /** The page, with the dialogs that the visitor opens over it and closes. */
  function layersOf({
    page: content,
    isBare,
    dialogs,
    closed,
    leave,
    tells,
  }: Layers) {
    const host = document.createElement(content.isPlain ? "div" : "main");
    const hosts: (HTMLElement | undefined)[] = [];
    const leaving: (ReturnType<typeof setTimeout> | undefined)[] = [];
    const opened: number[] = [];
    // The dialogs that are at their top, and that the reader has not scrolled since their
    // text has come.
    const fresh = new Set<number>();
    let links = 0;

    const top = (): number | undefined => opened.at(-1);

    getBox = () => {
      const dialog = top();

      if (dialog !== undefined) {
        return hosts[dialog]!;
      }

      return content.isPlain || host.hidden ? null : host;
    };

    const follow = async (options: NavigationOptions): Promise<void> => {
      const name = tells === "by a path" ? NAMES[(top() ?? -1) + 1] : "guide";

      links += 1;
      await router.navigate(name, {}, { tab: String(links) }, options);
    };

    /** The app tells the spy of a change, or does not. */
    const tell = async (): Promise<void> => {
      if (tells === "with other options") {
        spy.askContainer();
      } else if (tells !== "silently") {
        await follow({ replace: tells === "by the query" });
      }
    };

    /** The same links lead nowhere: the app has no dialogs. */
    const pass = async (): Promise<void> => {
      if (tells === "by a link to the query" || tells === "by the query") {
        await tell();
      }
    };

    const takeOff = (dialog: number): void => {
      const box = hosts[dialog]!;

      leaving[dialog] = undefined;

      if (closed !== "hides") {
        // Hidden at once, a box keeps its place, and the browser tells of nothing.
        forget(box);
        box.replaceChildren();
      }

      if (closed === "goes") {
        box.remove();
        hosts[dialog] = undefined;
      } else {
        box.hidden = true;
      }

      relayOut({});
    };

    const put = (dialog: number): void => {
      const box = hosts[dialog] ?? document.createElement("main");

      clearTimeout(leaving[dialog]);
      leaving[dialog] = undefined;

      if (!hosts[dialog]) {
        hosts[dialog] = box;
        document.body.append(box);
        layBox(box, dialogs[dialog]);
      }

      box.hidden = false;
      opened.push(dialog);

      if (box.childElementCount === 0) {
        draw(NAMES[dialog + 1], box, dialogs[dialog]);

        if (box.scrollTop === 0) {
          fresh.add(dialog);
        }
      }
    };

    const drawPage = (): void => {
      if (!isBare) {
        draw("guide", host, content);
      }
    };

    const closeTop = async (count: number): Promise<void> => {
      for (const dialog of opened.splice(Math.max(0, opened.length - count))) {
        if (leave === 0) {
          takeOff(dialog);
        } else {
          leaving[dialog] = setTimeout(takeOff, leave, dialog);
        }
      }

      await tell();
    };

    document.body.append(host);

    if (!content.isPlain) {
      layBox(host, content);
    }

    drawPage();

    return {
      top,
      pass,
      drawPage,
      close: closeTop,
      isFresh: (dialog: number): boolean => fresh.has(dialog),

      /** The spy looks at the page: a section comes that nobody sees, and goes. */
      async look(): Promise<string> {
        const section = document.createElement("section");

        section.id = "unseen";
        layOut(section, { y: 0, height: 0, end: 0, position: "hidden" });
        host.append(section);
        await vi.advanceTimersByTimeAsync(REST_MS);
        page.places.delete(section);
        section.remove();
        await vi.advanceTimersByTimeAsync(REST_MS);

        return hash();
      },

      /** The page moves, whatever is open beside it. */
      move({ by, isGrowing }: Move): void {
        const inPage = content.isPlain ? page : page.boxes.get(host)!;

        if (!isGrowing) {
          const { scrollHeight, clientHeight } = content.isPlain
            ? document.documentElement
            : host;
          const to = Math.max(
            0,
            Math.min(inPage.scrolled + by, scrollHeight - clientHeight),
          );

          if (Math.abs(to - inPage.scrolled) > SLACK) {
            scroll(to, content.isPlain ? null : host);
          }

          return;
        }

        for (const section of host.children) {
          const place = page.places.get(section as HTMLElement)!;

          layOut(section as HTMLElement, {
            ...place,
            y: place.y + by,
            end: place.end + by,
          });
        }

        // The browser keeps what is on the screen where it was, but at the very top of
        // the page.
        if (inPage.scrolled > 0) {
          inPage.scrolled += by;
          fire("scroll", content.isPlain ? page.scroller : host);
        }
      },

      async open(dialog: number): Promise<void> {
        if (opened.includes(dialog)) {
          return;
        }

        if (closed !== "hides") {
          // At once it would be the same one, drawn anew.
          await vi.advanceTimersByTimeAsync(leave + LOADING_MS + 700);
        } else if (tells === "silently") {
          // Nobody hears of it as long as another one is on its way out.
          await vi.advanceTimersByTimeAsync(leave);
        }

        put(dialog);
        await tell();

        if (tells === "silently" && opened.length > 1) {
          // Of two boxes on the screen nothing tells but the touch of the reader.
          scroll(0);
        }

        // No visitor closes it before it is on the screen, and the spy has seen the
        // change of the page if nothing tells of it.
        await vi.advanceTimersByTimeAsync(
          tells === "silently" ? 300 : 2 * FRAME_MS,
        );
      },

      /** A link leads to a section of the page, and closes the dialogs. */
      async leadTo(section: string): Promise<void> {
        if (host.hidden) {
          // No reader follows a link to what is not on the screen.
          await vi.advanceTimersByTimeAsync(LOADING_MS + 2 * FRAME_MS);
        }

        await closeTop(opened.length);
        await follow({ hash: section, replace: tells === "by the query" });
        // The path of a dialog that opens at once makes another page of it, and the
        // spy has yet to see this one.
        await vi.advanceTimersByTimeAsync(
          tells === "by a path" ? 700 : 2 * FRAME_MS,
        );
      },

      async read(to: number): Promise<void> {
        const dialog = top();

        if (dialog !== undefined) {
          fresh.delete(dialog);
          await wheel(to);
        }
      },

      async loadPage(): Promise<void> {
        // A page in the window would lose its place, and nothing tells of a box that
        // shows itself beside another one. Without it a dialog that is on its way out
        // would be all that the window has.
        if (
          content.isPlain ||
          tells === "silently" ||
          leaving.some((timer) => timer !== undefined)
        ) {
          return;
        }

        host.hidden = true;
        setTimeout(() => {
          host.hidden = false;
          void tell();
        }, LOADING_MS);
        await tell();
      },

      /** The sections of the dialog on top that are in its zone. */
      inZone(dialog: number): string[] {
        const { top: start, height } = dialogs[dialog];

        return [...hosts[dialog]!.children]
          .filter((section) => {
            const place = section.getBoundingClientRect();

            return (
              place.top <= start + 0.4 * height &&
              place.bottom >= start + 0.2 * height
            );
          })
          .map(({ id }) => id);
      },
    };
  }

  test.prop(
    [
      arbLayers,
      fc.nat(3000),
      fc.array(arbStep, { minLength: 1, maxLength: 8 }),
    ],
    { numRuns: NUM_RUNS.standard, examples: [seenAsItComes, goneAsItCame] },
  )(
    "a page keeps its hash whatever opens over it and closes",
    async (layers, to, steps) => {
      await start("guide");

      const app = layersOf(layers);

      watch();
      await vi.advanceTimersByTimeAsync(REST_MS);
      await wheel(to);

      const last = { hash: await lookedAt(), isNamed: false };

      const take: Record<Step["act"], (value: number) => Promise<void> | void> =
        {
          open: (dialog) => app.open(dialog % 2),
          read: app.read,
          close: () => app.close(1),
          "close all": () => app.close(2),
          "draw anew": app.drawPage,
          "load again": app.loadPage,
          "lead to": (section) => {
            if (layers.isBare) {
              return;
            }

            last.hash = `guide-${section % 3}`;
            last.isNamed = true;

            return app.leadTo(last.hash);
          },
        };

      for (const { act, value, wait } of steps) {
        await take[act](value);
        await vi.advanceTimersByTimeAsync(wait);

        const top = app.top();

        if (wait < REST_MS) {
          continue;
        }

        if (top === undefined) {
          expect(hash()).toBe(last.hash);
        } else if (app.isFresh(top) && layers.tells !== "silently") {
          const inZone = app.inZone(top);
          const isRight =
            inZone.length > 0
              ? inZone.includes(hash())
              : !hash().startsWith(NAMES[top + 1]);

          // What a link has named is the current one until the reader scrolls.
          expect(isRight || (last.isNamed && hash() === last.hash)).toBe(true);
        }
      }

      await app.close(2);
      await vi.advanceTimersByTimeAsync(layers.leave + REST_MS);

      expect(hash()).toBe(last.hash);
    },
  );

  test.prop(
    [
      arbLayers,
      // The panel has sections, or none: a list of filters say.
      fc.boolean(),
      fc.nat(3000),
      // How far the visitor has read a dialog that they have closed before.
      fc.option(fc.nat(3000), { nil: undefined }),
      arbMove,
      fc.constantFrom(700, REST_MS),
      fc.constantFrom("", "/"),
    ],
    { numRuns: NUM_RUNS.standard },
  )(
    "a page beside a panel gets the hash that it gets without one",
    async (layers, isEmpty, to, before, move, wait, slash) => {
      const [panel, other] = layers.dialogs;
      const dialogs: Layers["dialogs"] = [
        { ...panel, heights: isEmpty ? [] : panel.heights },
        other,
      ];
      const hashes: string[] = [];

      for (const isOpen of [false, true]) {
        await start("guide", slash);

        const app = layersOf({ ...layers, dialogs });
        const open = (dialog: number): Promise<void> =>
          isOpen ? app.open(dialog) : app.pass();
        const closeTop = (): Promise<void> =>
          isOpen ? app.close(1) : app.pass();

        watch();
        await vi.advanceTimersByTimeAsync(REST_MS);
        await wheel(to);
        await app.look();

        if (before !== undefined) {
          await open(1);
          await app.read(before);
          await vi.advanceTimersByTimeAsync(REST_MS);
          await closeTop();
          await vi.advanceTimersByTimeAsync(layers.leave + REST_MS);
        }

        await open(0);
        await vi.advanceTimersByTimeAsync(wait);
        app.move(move);
        await vi.advanceTimersByTimeAsync(wait);
        await closeTop();

        await vi.advanceTimersByTimeAsync(layers.leave + REST_MS);
        hashes.push(await app.look());
      }

      const [alone, beside] = hashes;

      expect(beside).toBe(alone);
    },
  );
});
