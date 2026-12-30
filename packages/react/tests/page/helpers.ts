/**
 * A page for jsdom, which has no layout. `openPage` gives an empty one, `layOut`
 * puts an element on it, `scrollPage` scrolls it and `relayOut` changes its
 * layout, both with the events of a browser. `layBox` puts a box on it that
 * scrolls by itself, and `scrollBox` scrolls that. The `IntersectionObserver` reports
 * as a browser does: an element once, a frame after `observe()`, and again when
 * it enters or leaves the zone that the `rootMargin` describes.
 *
 * Everything runs on timers, so a test takes the fake ones, and unstubs the
 * globals and restores the mocks when it is done.
 */
import { vi } from "vitest";

export const FRAME_MS = 16;

/** Longer than a smooth scroll and all that the scroll spy waits for after it. */
export const REST_MS = 2000;

export interface Place {
  /** From the start of what scrolls: its top, or its left side. */
  y: number;
  height: number;
  /** Where the block that the element opens ends; the last one ends the page. */
  end: number;
  position?: "hidden" | "sticky" | "fixed";
  /** It stands in a column of its own, to the right of the text. */
  isBeside?: boolean;
  /** How far it stands from the left side of its column. */
  indent?: number;
}

/** A box that scrolls by itself. A page may have several, one over the other. */
export interface Box {
  /** From the top of the window. */
  top: number;
  height: number;
  scrolled: number;
}

export const page = {
  /** The height of the window. */
  window: 0,
  /** What scrolls: the document, or a box that starts `top` px below its top. */
  scroller: document as Node,
  top: 0,
  /** A deck: the content goes on to the right, and nothing scrolls down. */
  isSideways: false,
  /** In a frame of another origin a browser does not tell where the zone is. */
  isFramed: false,
  scrolled: 0,
  /** What has loaded above every element but the first, in px. */
  above: 0,
  /** What follows the last block, in px. */
  below: 0,
  /** How far a transform has moved the content up. No event tells of that. */
  shifted: 0,
  places: new Map<HTMLElement, Place>(),
  boxes: new Map<Element, Box>(),
  observers: new Set<PageObserver>(),
};

const WIDTH = 800;
const SIDES = { left: 0, right: WIDTH };
/** The text and what stands beside it. Firefox rounds the end of a column past the
 * start of the next one. */
const COLUMNS = {
  text: { left: 0, right: 600.00001 },
  beside: { left: 600, right: WIDTH },
};

/** What a browser gives for an element that is not rendered. */
const NOWHERE = { top: 0, bottom: 0, left: 0, right: 0 } as DOMRect;

/** The box of `layBox` that scrolls the element. */
const boxAround = (element: Element): Element | undefined =>
  [...page.boxes.keys()].find(
    (box) => box !== element && box.contains(element),
  );

/** Where an element stands in the window; `null` for one that is not rendered. */
function boxOf(element: Element): DOMRect | null {
  if (!element.isConnected || element.closest("[hidden]")) {
    return null;
  }

  const own = page.boxes.get(element);

  if (own) {
    return { ...SIDES, top: own.top, bottom: own.top + own.height } as DOMRect;
  }

  const place = page.places.get(element as HTMLElement);

  if (!place || place.position === "hidden") {
    return null;
  }

  const around = page.boxes.get(boxAround(element)!);
  let top = place.y;

  if (around) {
    top += around.top - around.scrolled;
  } else if (place.position !== "fixed") {
    top +=
      page.top + (place.y > 0 ? page.above : 0) - page.scrolled - page.shifted;
  }

  if (place.position === "sticky") {
    top = Math.max(page.top, top);
  }

  const bottom = top + place.height;
  const column = COLUMNS[place.isBeside ? "beside" : "text"];
  const left = column.left + (place.indent ?? 0);

  return (
    page.isSideways
      ? { left: top, right: bottom, top: 0, bottom: page.window }
      : // An empty anchor has no width either.
        {
          left,
          right: place.height === 0 ? left : column.right,
          top,
          bottom,
        }
  ) as DOMRect;
}

/** Where the last of the blocks that `box` scrolls ends, or the page with none. */
const endOf = (box?: Element): number =>
  Math.max(
    0,
    ...[...page.places]
      .filter(([element]) => boxAround(element) === box)
      .map(([, { end }]) => end),
  );

/** How long what scrolls is, and how much of it is in view. */
const lengths = {
  scroll: () => endOf() + page.above + page.below,
  client: () => (page.isSideways ? WIDTH : page.window - page.top),
};

const sizes = {
  scrollTop: () => (page.isSideways ? 0 : page.scrolled),
  scrollHeight: () => (page.isSideways ? page.window : lengths.scroll()),
  clientHeight: () => page.window - page.top,
  scrollLeft: () => (page.isSideways ? page.scrolled : 0),
  scrollWidth: () => (page.isSideways ? lengths.scroll() : WIDTH),
  clientWidth: () => WIDTH,
};

class PageObserver implements IntersectionObserver {
  public readonly root: Element | Document | null;
  public readonly rootMargin: string;
  public readonly scrollMargin: string = "";
  public readonly thresholds: readonly number[] = [];

  readonly #report: IntersectionObserverCallback;
  readonly #inZone = new Map<Element, boolean | undefined>();

  constructor(
    report: IntersectionObserverCallback,
    options: IntersectionObserverInit = {},
  ) {
    this.#report = report;
    this.root = options.root ?? null;
    this.rootMargin = options.rootMargin ?? "0px";
    page.observers.add(this);
  }

  public observe(element: Element): void {
    if (this.#inZone.has(element)) {
      return;
    }

    this.#inZone.set(element, undefined);
    // A frame runs its callbacks first.
    setTimeout(() => {
      this.look();
    }, FRAME_MS + 1);
  }

  public unobserve(element: Element): void {
    this.#inZone.delete(element);
  }

  public disconnect(): void {
    this.#inZone.clear();
  }

  public takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  /** What it observes now. */
  public targets(): Element[] {
    return [...this.#inZone.keys()];
  }

  /** Reports what has entered or left the zone since the last look. */
  public look(): void {
    const zone = this.#zone();
    const entries: IntersectionObserverEntry[] = [];

    for (const [target, before] of this.#inZone) {
      const box = boxOf(target);
      // The box that scrolls it cuts it off.
      const cut = boxOf(boxAround(target) ?? target);
      const isIntersecting =
        box !== null &&
        cut !== null &&
        // One that only touches the zone is in it.
        Math.max(box.top, cut.top) <= zone.bottom &&
        Math.min(box.bottom, cut.bottom) >= zone.top &&
        box.top <= cut.bottom &&
        box.bottom >= cut.top &&
        box.left <= zone.right &&
        box.right >= zone.left;

      // It is empty, too, for an element that is not rendered.
      const rootBounds = box ? zone : NOWHERE;

      if (isIntersecting !== before) {
        this.#inZone.set(target, isIntersecting);
        entries.push({
          target,
          isIntersecting,
          boundingClientRect: box ?? NOWHERE,
          rootBounds: page.isFramed ? null : rootBounds,
        } as IntersectionObserverEntry);
      }
    }

    if (entries.length > 0) {
      this.#report(entries, this);
    }
  }

  #zone(): DOMRect {
    const box = page.boxes.get(this.root as Element);
    let start = box?.top ?? (this.root === null ? 0 : page.top);
    let end = box ? box.top + box.height : page.window;

    // The root element clips nothing: it is as high as the page, and scrolls up.
    if (this.root === document.documentElement) {
      start = -page.scrolled;
      end = start + lengths.scroll();
    }

    const [top = 0, right = 0, bottom = 0, left = 0] = this.rootMargin
      .split(" ")
      .map((margin) => Number.parseFloat(margin) / 100);
    const height = end - start;

    return {
      top: start - top * height,
      right: WIDTH + right * WIDTH,
      bottom: end + bottom * height,
      left: -left * WIDTH,
    } as DOMRect;
  }
}

/** Starts an empty page in a window of `height` px. */
export function openPage(height: number): void {
  Object.assign(page, {
    window: height,
    scroller: document,
    top: 0,
    isSideways: false,
    isFramed: false,
    scrolled: 0,
    above: 0,
    below: 0,
    shifted: 0,
  });
  page.places.clear();
  page.boxes.clear();
  page.observers.clear();

  const root = document.documentElement;

  for (const [size, get] of Object.entries(sizes)) {
    vi.spyOn(root, size as keyof typeof sizes, "get").mockImplementation(() =>
      page.scroller === document ? get() : 0,
    );
  }

  vi.spyOn(globalThis, "scrollY", "get").mockImplementation(
    () => root.scrollTop,
  );
  vi.stubGlobal("IntersectionObserver", PageObserver);
  vi.stubGlobal("innerHeight", height);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    setTimeout(callback, FRAME_MS),
  );
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("scrollTo", scrollTo);
  root.style.scrollPaddingTop = "";
}

function scrollTo({ top = 0, behavior }: ScrollToOptions): void {
  scrollPage(top, behavior);
}

/** The box that scrolls from now on, `top` px below the top of the window. */
export function scrollIn(box: HTMLElement, top: number): void {
  page.scroller = box;
  page.top = top;
  box.getBoundingClientRect = () =>
    ({ ...SIDES, top: page.top, bottom: page.window }) as DOMRect;
  // It is on the screen, and the window does not scroll.
  box.scrollIntoView = () => {};
  box.scrollTo = scrollTo as typeof box.scrollTo;

  for (const [size, get] of Object.entries(sizes)) {
    Object.defineProperty(box, size, { configurable: true, get });
  }
}

/** The box that the selector finds, as an app names it. */
export const boxAt =
  (selector: string, tree: ParentNode = document) =>
  (): HTMLElement | null =>
    tree.querySelector(selector);

/** Puts a box on the page that scrolls by itself. It starts at its top. */
export function layBox(
  element: HTMLElement,
  place: Pick<Box, "top" | "height">,
): void {
  const box: Box = { ...place, scrolled: 0 };

  page.boxes.set(element, box);
  setTimeout(look, FRAME_MS);
  element.checkVisibility = () => boxOf(element) !== null;
  element.getBoundingClientRect = () => boxOf(element) ?? NOWHERE;

  for (const [size, get] of [
    // A hidden box keeps its position to itself.
    ["scrollTop", () => (boxOf(element) ? box.scrolled : 0)],
    ["scrollHeight", () => endOf(element)],
    ["clientHeight", () => box.height],
  ] as const) {
    Object.defineProperty(element, size, { configurable: true, get });
  }
}

/** The reader scrolls such a box to `y`, in one frame. */
export function scrollBox(element: Element, y: number): void {
  setTimeout(() => {
    page.boxes.get(element)!.scrolled = y;
    fire("scroll", element);
    look();
    fire("scrollend", element);
  }, FRAME_MS);
}

/** What the page keeps clear above the element for a header that sticks. */
function headerOver(element: HTMLElement): number {
  const scroller =
    page.scroller === document ? document.documentElement : page.scroller;

  return (
    (Number.parseFloat(element.style.scrollMarginTop) || 0) +
    (Number.parseFloat((scroller as HTMLElement).style.scrollPaddingTop) || 0)
  );
}

/** Puts an element on the page. The observers see it in the next frame. */
export function layOut(element: HTMLElement, place: Place): void {
  page.places.set(element, place);
  setTimeout(look, FRAME_MS);
  element.checkVisibility = () => boxOf(element) !== null;
  element.getBoundingClientRect = () => boxOf(element) ?? NOWHERE;
  element.scrollIntoView = (options = {}) => {
    const box = boxOf(element);

    if (box && place.position !== "fixed") {
      const { behavior, block } = options as ScrollIntoViewOptions;
      const free = lengths.client() - place.height;
      const start = page.isSideways ? box.left : box.top - page.top;

      scrollPage(
        page.scrolled +
          start -
          (block === "center" ? free / 2 : headerOver(element)),
        behavior,
      );
    }
  };
}

/** Lets the observers see the page as it is now. */
export function look(): void {
  for (const observer of page.observers) {
    observer.look();
  }
}

/** A browser's event: the document's bubbles to the window, a box's does not. */
export function fire(type: "scroll" | "scrollend", target: Node): void {
  target.dispatchEvent(new Event(type, { bubbles: target === document }));
}

/** As near to `y` as the page goes: a browser scrolls by whole pixels. */
const withinEnds = (y: number): number =>
  Math.round(Math.max(0, Math.min(y, lengths.scroll() - lengths.client())));

/**
 * Scrolls the page to `target`, or as near as it goes: in one frame, or
 * smoothly, which takes longer than the cooldown of the scroll spy. An app that
 * animates the scroll itself goes by steps, and a browser ends each of them.
 */
export function scrollPage(
  target: number,
  behavior?: ScrollBehavior | "steps",
): void {
  const from = page.scrolled;
  const to = withinEnds(target);
  const frames = behavior === "smooth" || behavior === "steps" ? 60 : 1;

  if (to === from) {
    return;
  }

  for (let frame = 1; frame <= frames; frame++) {
    setTimeout(() => {
      page.scrolled = from + ((to - from) * frame) / frames;
      fire("scroll", page.scroller);
      look();

      if (frame === frames || behavior === "steps") {
        fire("scrollend", page.scroller);
      }
    }, frame * FRAME_MS);
  }
}

/**
 * Changes the layout. The browser keeps what is on the screen where it was when
 * the content above it grows, and the page within its ends.
 */
export function relayOut(
  change: Partial<Pick<typeof page, "window" | "above" | "below">>,
): void {
  const { above, scrolled } = page;

  Object.assign(page, change);
  vi.stubGlobal("innerHeight", page.window);
  page.scrolled = withinEnds(scrolled + page.above - above);

  if (page.scrolled !== scrolled) {
    fire("scroll", page.scroller);
  }

  look();
}
