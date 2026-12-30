/**
 * A page for jsdom, which has no layout: boxes that scroll by themselves, below
 * the zone of the window. A box is a `<main>`, and its sections are its children.
 * It is on the screen while it is on the page and not hidden, and the
 * `IntersectionObserver` of that box alone sees the section that the reader has
 * come to.
 */
import { act } from "@testing-library/preact";

const page = {
  /** Which section the reader has come to, in every box. */
  reading: 0,
  observers: new Set<BoxObserver>(),
};

/** Reports as a browser does: an element once, and then its changes. */
class BoxObserver {
  readonly #report: (entries: object[]) => void;
  readonly #root: Element | null;
  readonly #inZone = new Map<Element, boolean | undefined>();

  constructor(
    report: (entries: object[]) => void,
    options?: { root: Element | null },
  ) {
    this.#report = report;
    this.#root = options?.root ?? null;
    page.observers.add(this);
  }

  public observe(target: Element): void {
    this.#inZone.set(target, undefined);
  }

  public unobserve(target: Element): void {
    this.#inZone.delete(target);
  }

  public disconnect(): void {
    this.#inZone.clear();
  }

  public look(): void {
    const entries: object[] = [];

    for (const [target, before] of this.#inZone) {
      const isIntersecting =
        target.isConnected &&
        target.closest("[hidden]") === null &&
        (target.matches("main") ||
          (target.closest("main") === this.#root &&
            target.parentElement?.children[page.reading] === target));

      if (isIntersecting !== before) {
        this.#inZone.set(target, isIntersecting);
        entries.push({ target, isIntersecting, rootBounds: null });
      }
    }

    if (entries.length > 0) {
      this.#report(entries);
    }
  }
}

/** Gives an empty page. The clock of the test is a fake one from here on. */
export function openPage(): void {
  page.reading = 0;
  page.observers.clear();
  vi.stubGlobal("IntersectionObserver", BoxObserver);
  vi.useFakeTimers();
}

/** The box that the selector finds, as an app names it. */
export const boxAt = (selector: string) => (): HTMLElement | null =>
  document.querySelector(selector);

/** Names the box that the selector finds, and the last one where it finds none. */
export const lastBoxAt = (selector: string) => {
  let box: HTMLElement | null = null;

  return (): HTMLElement | null => {
    box = document.querySelector<HTMLElement>(selector) ?? box;

    return box;
  };
};

export const url = (): string =>
  globalThis.location.pathname + globalThis.location.hash;

/** Lets a second pass. A browser looks at the page in every frame. */
export async function rest(): Promise<void> {
  for (let frame = 0; frame < 60; frame++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(17);

      for (const observer of page.observers) {
        observer.look();
      }
    });
  }
}

/** Hides the box while the text in the zone is under none of its headings. */
export async function hideBetweenHeadings(selector: string): Promise<void> {
  page.reading = -1;
  await rest();
  document.querySelector(selector)?.setAttribute("hidden", "");
  page.reading = 0;
  await rest();
}

/** Shows it again. None of its headings is in the zone still. */
export async function showBetweenHeadings(selector: string): Promise<void> {
  page.reading = -1;
  document.querySelector(selector)?.removeAttribute("hidden");
  await rest();
}

/** The address as it is, and once the reader has come to the second section. */
export async function read(): Promise<string[]> {
  const before = url();

  page.reading = 1;
  await rest();
  // The next page opens at its top.
  page.reading = 0;

  return [before, url()];
}
