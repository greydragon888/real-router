import { hasSamePath } from "./page-load.js";
import { isRendered } from "./scroll-spy.js";

import type { Router, State } from "@real-router/core";

const CLEAR_DELAY = 7000;
const SAFARI_READY_DELAY = 100;
// The heading of a new page has a second to come. One of the page before that stays on
// the screen for half of it is taken for a heading that the two share.
const LOOK_INTERVAL = 50;
const MAX_LOOKS = 20;
const SHARED_LOOKS = 10;
const ANNOUNCER_ATTR = "data-real-router-announcer";
const INTERNAL_ROUTE_PREFIX = "@@";
const VISUALLY_HIDDEN =
  "position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);clip-path:inset(50%);white-space:nowrap;border:0";

export interface RouteAnnouncerOptions {
  prefix?: string;
  getAnnouncementText?: (route: State) => string;
}

const NOOP_INSTANCE: { destroy: () => void } = Object.freeze({
  destroy: () => {
    /* no-op */
  },
});

// Live (non-NOOP) instances sharing the single `[data-real-router-announcer]`
// aria-live element. The element is created once by the first instance
// (`getOrCreateAnnouncer`) and reused by the rest; it must be removed only when
// the LAST holder is destroyed. Without this count the first provider's
// destroy() would detach the shared node while sibling providers (micro-
// frontends — the same multi-provider scenario `scroll-restore`'s `storageKey`
// exists for) keep writing to the now-orphaned node → silent screen reader (#783).
// ⚑ The ref-count lives ON THE ELEMENT (#1924). The element is found with
// `document.querySelector`, so it is document-scoped, while a module variable
// is bundle-scoped — and a page carrying a second adapter bundle, the
// micro-frontend case the ref-count exists for, shares the element and not the
// scope.
//
// ⚠ A module-scoped counter reaches #783 verbatim through that seam: the
// second bundle takes the `existing` branch, decrements its own count to zero
// and removes the live element.
//
// An instance acts on the element it captured, never on a selector's answer: a
// host that wipes the element leaves its instances counting down a detached
// node, and a fresh element keeps its own count (#1217).
const REFS_ATTR = "data-rr-announcer-refs";

function readCount(element: HTMLElement): number {
  // `Number(null)` is 0, so an absent attribute needs no fallback term.
  return Number(element.getAttribute(REFS_ATTR));
}

function writeCount(element: HTMLElement, value: number): void {
  element.setAttribute(REFS_ATTR, String(value));
}

/**
 * Whether the reader is on one page still. Another route is another page, also at the
 * same path: a 404 may take the path of the page that it stands in for (#3349).
 */
const isSamePage = (route: State, previousRoute: State): boolean =>
  route.name === previousRoute.name && hasSamePath(route, previousRoute);

/**
 * Announces a new page and gives the focus to its `<h1>`, as soon as it is on the
 * screen (#3351). A navigation that leaves the reader on the page says nothing and
 * moves no focus, and a control that the reader is changing keeps the focus on the new
 * page, too (#3349). So does a field that the page has put the focus in ahead of its
 * heading, and on a page that opens without an `<h1>` whatever has got it by then.
 * The page load is no navigation: `skipPageLoadCommits(router)` leaves it out.
 *
 * `getOptions` answers with the app's `announceNavigation` as it is now. Each
 * announcement asks for it anew, so its text follows a language switch (#3335).
 */
export function createRouteAnnouncer(
  router: Router,
  getOptions: () => boolean | RouteAnnouncerOptions | undefined,
): { destroy: () => void } {
  // Defensive SSR / non-browser guard: in SSR (Node.js) or non-DOM
  // environments, `document` is undefined and the announcer cannot
  // attach its aria-live region. Return a frozen NOOP_INSTANCE — same
  // pattern as `createDirectionTracker`, `createScrollRestoration`, and
  // `createViewTransitions`. Without this guard, `NavigationAnnouncer`
  // component construction would throw `ReferenceError: document is not
  // defined` under `@angular/ssr` rendering, tearing down the whole SSR
  // bootstrap. Closes review-2026-05-10 §5.10 ⛔ "NavigationAnnouncer
  // SSR mode" MED.
  if (typeof document === "undefined") {
    return NOOP_INSTANCE;
  }

  let isReady = false;
  let lastAnnouncedText = "";
  let pendingRoute: State | null = null;
  let latestRoute: State;
  // The page that has opened, and the one that the reader has heard of last.
  let opened: State | undefined;
  let heard: State | undefined;
  let clearTimeoutId: ReturnType<typeof setTimeout> | undefined;
  let lookTimeoutId: ReturnType<typeof setTimeout> | undefined;

  const announcer = getOrCreateAnnouncer();
  const edits = watchEdits();
  const headings = watchHeadings(router);

  writeCount(announcer, readCount(announcer) + 1);

  const forget = (): void => {
    announcer.textContent = "";
    lastAnnouncedText = "";
  };

  /** Says the text, unless it is the one that the reader has just heard. */
  const say = (text: string): boolean => {
    heard = opened;

    if (text === lastAnnouncedText) {
      return false;
    }

    lastAnnouncedText = text;
    clearTimeout(clearTimeoutId);
    announcer.textContent = text;
    clearTimeoutId = setTimeout(forget, CLEAR_DELAY);

    return true;
  };

  // The text is of the page as it is now: it may have written its query since it
  // opened. A page that the reader has left by now says nothing.
  const announce = (page: State): void => {
    const given = page === opened && getOptions();

    if (!given) {
      return;
    }

    const { getAnnouncementText } = readOptions(given);
    const customText = askText(latestRoute, getAnnouncementText);
    // Only the focus waits for the heading then.
    const isTextSaid = !!customText && say(customText);
    let hasStayed = edits.mark();
    // An app that has shown no heading is not waited for.
    const atFirst = headings.areUsed() ? MAX_LOOKS : 0;
    const { keeper, find } = headings.since(page);

    /** Whether the page is news to the reader: the focus goes to its heading then. */
    const tell = (h1: HTMLElement | undefined): boolean => {
      const now = getOptions();

      if (!now) {
        return false;
      }

      if (customText) {
        return isTextSaid;
      }

      const { prefix } = readOptions(now);

      return say(resolveText(latestRoute, prefix ?? "Navigated to ", h1));
    };

    const look = (looks: number): void => {
      // A reader who has heard of the page and gone on is left alone.
      if (page !== opened || (page === heard && !hasStayed())) {
        return;
      }

      const { own, other, blank } = find();
      const isOver = looks === 0;

      if (
        own ||
        (looks === SHARED_LOOKS && other) ||
        (isOver && (customText || page !== heard))
      ) {
        const h1 = own ?? other ?? blank;

        if (
          tell(h1) &&
          hasStayed() &&
          !edits.isEditing() &&
          (looks === atFirst || getFocused() !== keeper)
        ) {
          manageFocus(h1);
          hasStayed = edits.mark();
        }
      }

      if (!own && !isOver) {
        lookTimeoutId = setTimeout(look, LOOK_INTERVAL, looks - 1);
      }
    };

    look(atFirst);
  };

  // Safari-ready delay: announcing before VoiceOver wires up the aria-live region
  // causes the first announcement to be silently dropped. Wait SAFARI_READY_DELAY ms
  // before marking the announcer "ready" — a page that opens during that window is
  // buffered in pendingRoute and announced once the delay expires.
  const safariTimeoutId = setTimeout(() => {
    isReady = true;

    if (pendingRoute === null) {
      headings.keep();
    } else {
      const route = pendingRoute;

      pendingRoute = null;
      announce(route);
    }
  }, SAFARI_READY_DELAY);

  const unsubscribe = router.subscribe(({ route, previousRoute }) => {
    latestRoute = route;

    if (previousRoute && isSamePage(route, previousRoute)) {
      return;
    }

    // The reader is back, past pages that have said nothing: its text is no repeat.
    if (heard && isSamePage(route, heard)) {
      forget();
    }

    opened = route;

    // Double rAF: waits for two paint frames so the incoming route's DOM
    // (including the new <h1>) is fully rendered before the first look at it.
    // Single rAF fires before the new route's template has been attached: a page
    // with no <h1> would be announced by the document.title of the one before it.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!isReady) {
          // Defer announcement until Safari-ready window elapses (see safariTimeoutId).
          pendingRoute = route;

          return;
        }

        announce(route);
      });
    });
  });

  return {
    destroy() {
      opened = undefined;
      edits.stop();
      headings.stop();
      unsubscribe();
      clearTimeout(clearTimeoutId);
      clearTimeout(lookTimeoutId);
      clearTimeout(safariTimeoutId);

      const remaining = readCount(announcer) - 1;

      writeCount(announcer, remaining);

      // Only the last holder tears down the shared element — via our captured
      // ref, not a selector query (which would delete whoever's element is
      // currently in the DOM).
      if (remaining === 0) {
        removeAnnouncer(announcer);
      }
    },
  };
}

function getOrCreateAnnouncer(): HTMLElement {
  const existing = document.querySelector<HTMLElement>(`[${ANNOUNCER_ATTR}]`);

  if (existing) {
    return existing;
  }

  // Creating a FRESH element means no live instance is validly sharing one, so
  // the ref-count restarts from zero (the caller increments immediately after).
  // Without this, an element removed out from under live instances — a host
  // wiping the subtree, or a consumer test whose teardown clears the DOM
  // without calling every instance's destroy() — would leave a stale positive
  // count that prevents the new element from ever being torn down (#783).
  const element = document.createElement("div");

  element.setAttribute("style", VISUALLY_HIDDEN);
  element.setAttribute("aria-live", "assertive");
  element.setAttribute("aria-atomic", "true");
  element.setAttribute(ANNOUNCER_ATTR, "");
  // A fresh element restarts the count at zero (the caller increments straight
  // after). The count lives on the node, so every bundle reads the same value.
  writeCount(element, 0);
  document.body.prepend(element);

  return element;
}

function removeAnnouncer(element: HTMLElement): void {
  element.remove();
}

// The fields are the app's as well: a getter over a user who has signed out can
// throw. The page is announced all the same.
function readOptions(given: true | RouteAnnouncerOptions): {
  prefix?: string | undefined;
  getAnnouncementText?: ((route: State) => string) | undefined;
} {
  if (given === true) {
    return {};
  }

  try {
    const { prefix, getAnnouncementText } = given;

    return { prefix, getAnnouncementText };
  } catch (error) {
    console.error(
      "[real-router] announceNavigation threw; falling back to the default text.",
      error,
    );

    return {};
  }
}

/** The text that the app gives for the page. A falsy one: it has no name for the route. */
function askText(
  route: State,
  getCustomText: ((route: State) => string) | undefined,
): string | undefined {
  try {
    return getCustomText?.(route);
  } catch (error) {
    // The page is announced all the same.
    console.error(
      "[real-router] getAnnouncementText threw; falling back to default resolution.",
      error,
    );

    return undefined;
  }
}

function resolveText(
  route: State,
  prefix: string,
  h1: HTMLElement | undefined,
): string {
  const h1Text = (h1?.textContent ?? "").trim();
  const routeName = route.name.startsWith(INTERNAL_ROUTE_PREFIX)
    ? ""
    : route.name;
  const rawText =
    h1Text || document.title || routeName || globalThis.location.pathname;

  return `${prefix}${rawText}`;
}

/**
 * The control that the reader is changing: a field they type into, a `<select>`
 * they choose from. Enter, or a press outside of it, ends the change.
 */
function watchEdits(): {
  isEditing: () => boolean;
  /** Answers later whether the reader has pressed nothing since, and the focus is where it was. */
  mark: () => () => boolean;
  stop: () => void;
} {
  const listening = new AbortController();
  const options = { capture: true, signal: listening.signal };
  let control: Element | null = null;
  let presses = 0;

  const onPress = (event: Event): void => {
    presses++;

    if (!control?.contains(event.composedPath()[0] as Node)) {
      control = null;
    }
  };

  document.addEventListener(
    "input",
    (event) => {
      control = event.composedPath()[0] as Element;
    },
    options,
  );
  // A list of suggestions opens its page on any of the three, and may be gone before
  // the next one. For a press of a screen reader Firefox sends no `pointerdown`.
  document.addEventListener("pointerdown", onPress, options);
  document.addEventListener("mousedown", onPress, options);
  document.addEventListener("click", onPress, options);
  document.addEventListener(
    "keydown",
    (event) => {
      const { key } = event;

      // A screen reader falls silent on a modifier.
      if (!/^(?:Alt|Control|Meta|Shift)$/.test(key)) {
        presses++;
      }

      // An Enter of the code 229 is the input method's: it ends a composition, and the
      // reader types on.
      // eslint-disable-next-line @typescript-eslint/no-deprecated, unicorn/prefer-keyboard-event-key -- in Safari nothing else tells it
      if (key === "Enter" && event.keyCode !== 229) {
        control = null;
      }
    },
    options,
  );

  return {
    // A web component may tell of the change itself: then the control is its host.
    isEditing: () =>
      control !== null &&
      (control.getRootNode() as Document | ShadowRoot).activeElement ===
        control,
    mark: () => {
      const focused = getFocused();
      const before = presses;

      return () =>
        presses === before &&
        // The link that had it may have left the document with its page.
        [focused, document.body].includes(getFocused());
    },
    stop: () => {
      listening.abort();
    },
  };
}

/** A page on its way out: `motion` and Svelte make it `inert`, Vue gives it a class. */
const LEAVING = '[inert], [class*="-leave-active"]';

/** Where the reader may be about to type. A frame does not tell what they do in it. */
const FIELD = "input, select, textarea, iframe, [contenteditable]";

/** What has the focus, in a web component, too. The body, while nothing else does. */
const getFocused = (): Element => {
  let focused = document.activeElement ?? document.body;

  while (focused.shadowRoot?.activeElement) {
    focused = focused.shadowRoot.activeElement;
  }

  return focused;
};

// The text of a heading may come with the data. An image or a label has none to come.
const isFilled = (h1: HTMLElement): boolean =>
  h1.textContent.trim() !== "" ||
  h1.matches("[aria-label]") ||
  h1.querySelector("img, svg, [aria-label]") !== null;

/** What a look at the screen finds for a new page. */
interface Found {
  /** Its own heading: an `<h1>` that was not there, with that text, at the last leave. */
  own: HTMLElement | undefined;
  /** The best there is until that comes. */
  other: HTMLElement | undefined;
  /** An `<h1>`, though it may have nothing in it yet. */
  blank: HTMLElement | undefined;
}

function watchHeadings(router: Router): {
  since: (route: State) => {
    /** What a heading that comes late does not take the focus from. */
    keeper: Element | undefined;
    find: () => Found;
  };
  areUsed: () => boolean;
  keep: () => void;
  stop: () => void;
} {
  // The headings with their texts, and what had the focus. Weakly: a page that has left
  // is not held.
  let seen = new WeakMap<Element, string | undefined>();
  // A leave and its commit share the `context` of their state. `navigateToNotFound()`
  // has no leave: the headings seen last answer for it.
  const left = new WeakMap<State["context"], typeof seen>();
  let areUsed = false;

  const look = (): HTMLElement[] => {
    const headings = [...document.querySelectorAll<HTMLElement>("h1")].filter(
      (h1) => isRendered(h1),
    );

    areUsed ||= headings.length > 0;
    seen = new WeakMap<Element, string | undefined>([
      [getFocused(), undefined],
      ...headings.map((h1): [Element, string] => [h1, h1.textContent]),
    ]);

    return headings;
  };

  return {
    since(route) {
      const before = left.get(route.context) ?? seen;
      const focused = getFocused();
      const isKept =
        focused !== document.body &&
        !before.has(focused) &&
        // With an `<h1>` on the screen the heading of the page is due there, and takes it
        // from all but a field, as soon as it is known.
        (focused.matches(FIELD) || look().length === 0);

      return {
        keeper: isKept ? focused : undefined,
        find: () => {
          const onScreen = look().filter((h1) => h1.closest(LEAVING) === null);
          const headings = onScreen.filter((h1) => isFilled(h1));

          return {
            own: headings.find((h1) => h1.textContent !== before.get(h1)),
            other: headings.at(0),
            blank: onScreen.at(0),
          };
        },
      };
    },
    areUsed: () => areUsed,
    keep: look,
    stop: router.subscribeLeave(({ nextRoute }) => {
      look();
      left.set(nextRoute.context, seen);
    }),
  };
}

function manageFocus(h1: HTMLElement | undefined): void {
  if (!h1) {
    return;
  }

  if (!h1.hasAttribute("tabindex")) {
    h1.setAttribute("tabindex", "-1");
  }

  h1.focus({ preventScroll: true });
}
