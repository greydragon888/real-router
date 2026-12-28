/**
 * A page for jsdom, which has no layout. `openPage` gives an empty one, `layOut`
 * puts an element on it, `scrollPage` scrolls it and `relayOut` changes its
 * layout, both with the events of a browser. The `IntersectionObserver` reports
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

/** Where an element stands in the window; `null` for one that is not rendered. */
function boxOf(element: Element): DOMRect | null {
  const place = page.places.get(element as HTMLElement);

  if (!place || place.position === "hidden" || !element.isConnected) {
    return null;
  }

  let top = place.y;

  if (place.position !== "fixed") {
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

/** How long what scrolls is, and how much of it is in view. */
const lengths = {
  scroll: () =>
    Math.max(0, ...Array.from(page.places.values(), ({ end }) => end)) +
    page.above +
    page.below,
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
    options: IntersectionObserverInit,
  ) {
    this.#report = report;
    this.root = options.root ?? null;
    this.rootMargin = options.rootMargin ?? "";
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

  /** Reports what has entered or left the zone since the last look. */
  public look(): void {
    const zone = this.#zone();
    const entries: IntersectionObserverEntry[] = [];

    for (const [target, before] of this.#inZone) {
      const box = boxOf(target);
      const isIntersecting =
        box !== null &&
        // One that only touches the zone is in it.
        box.top <= zone.bottom &&
        box.bottom >= zone.top &&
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
    const start = this.root === null ? 0 : page.top;
    const [top = 0, right = 0, bottom = 0, left = 0] = this.rootMargin
      .split(" ")
      .map((margin) => Number.parseFloat(margin) / 100);
    const height = page.window - start;

    return {
      top: start - top * height,
      right: WIDTH + right * WIDTH,
      bottom: page.window + bottom * height,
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
