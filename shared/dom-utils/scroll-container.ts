import type { State } from "@real-router/core";

/** Options that name the box that scrolls. */
interface NamesContainer {
  scrollContainer?: (() => HTMLElement | null) | undefined;
}

// The boxes that have been on the page when the app named them, and those of a page
// that the router has left.
const known = new WeakSet<Element>();

/**
 * The box that the app names now, or `null` for the window. A box that has left the
 * page counts as `null`, too: Solid keeps it in the variable of its `ref`.
 *
 * Solid also writes the box of the next page there before the page has it. That one
 * is the answer: nothing scrolls yet, and the window does not stand in for it.
 */
export const resolveContainer = (
  options: NamesContainer | undefined,
): HTMLElement | null => {
  // It gets no receiver, so an unbound method fails aloud instead of falling back.
  const scrollContainer = options?.scrollContainer;
  const container = scrollContainer?.() ?? null;

  if (container?.isConnected) {
    known.add(container);
  }

  const hasLeft =
    container !== null && !container.isConnected && known.has(container);

  return hasLeft ? null : container;
};

const pathnameOf = ({ path }: State): string => path.split("?", 1)[0];

/** Whether both are of one page: a new query or a new hash leaves the reader on it. */
export const isSamePage = (route: State, previousRoute: State): boolean =>
  pathnameOf(route) === pathnameOf(previousRoute);

/**
 * The router goes from the page of `box`, the last answer of the app, to another one.
 * A box that still waits for the data of its page never comes then.
 */
export const leaveContainer = (box: Element | null): void => {
  if (box) {
    known.add(box);
  }
};
