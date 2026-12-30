import { hasSamePath } from "./page-load.js";

import type { Router, State } from "@real-router/core";

const CLEAR_DELAY = 7000;
const SAFARI_READY_DELAY = 100;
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
 * Announces a new page and gives the focus to its `<h1>`. A navigation that leaves
 * the reader on the page says nothing and moves no focus, and a control that the
 * reader is changing keeps the focus on the new page, too (#3349).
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
  let isDestroyed = false;
  let lastAnnouncedText = "";
  let pendingRoute: State | null = null;
  let latestRoute: State;
  let clearTimeoutId: ReturnType<typeof setTimeout> | undefined;

  const announcer = getOrCreateAnnouncer();
  const edits = watchEdits();

  writeCount(announcer, readCount(announcer) + 1);

  // The text is of the page as it is now: it may have written its query since it
  // opened. A page that the reader has left by now says nothing.
  const announce = (opened: State): void => {
    const given = getOptions();

    if (!given || !isSamePage(opened, latestRoute)) {
      return;
    }

    const { prefix, getAnnouncementText } = readOptions(given);
    const h1 = document.querySelector<HTMLElement>("h1");
    const text = resolveText(
      latestRoute,
      prefix ?? "Navigated to ",
      getAnnouncementText,
      h1,
    );

    if (!text || text === lastAnnouncedText) {
      return;
    }

    lastAnnouncedText = text;
    clearTimeout(clearTimeoutId);
    announcer.textContent = text;
    clearTimeoutId = setTimeout(() => {
      announcer.textContent = "";
      lastAnnouncedText = "";
    }, CLEAR_DELAY);

    if (!edits.isEditing()) {
      manageFocus(h1);
    }
  };

  // Safari-ready delay: announcing before VoiceOver wires up the aria-live region
  // causes the first announcement to be silently dropped. Wait SAFARI_READY_DELAY ms
  // before marking the announcer "ready" — a page that opens during that window is
  // buffered in pendingRoute and announced once the delay expires.
  const safariTimeoutId = setTimeout(() => {
    isReady = true;

    if (pendingRoute !== null) {
      const route = pendingRoute;

      pendingRoute = null;
      announce(route);
    }
  }, SAFARI_READY_DELAY);

  // The initial page load is the commit with no previous route — `start()`'s,
  // or, when its page did not open, that of the navigation that opens one — of a
  // router that shows no state when the announcer is created. The
  // canonical mount order creates it after that commit; a `start()` after
  // `stop()` changes the page with no load, and is announced.
  let initialLoadPending = router.getState() === undefined;

  const unsubscribe = router.subscribe(({ route, previousRoute }) => {
    if (previousRoute === undefined && initialLoadPending) {
      initialLoadPending = false;

      return;
    }

    latestRoute = route;

    if (previousRoute && isSamePage(route, previousRoute)) {
      return;
    }

    // Double rAF: waits for two paint frames so the incoming route's DOM
    // (including the new <h1>) is fully rendered before resolveText reads it.
    // Single rAF fires before the new route's template has been attached,
    // which would cause resolveText to pick up the OLD h1 or fall back to
    // document.title / route.name prematurely.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (isDestroyed) {
          return;
        }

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
      isDestroyed = true;
      edits.stop();
      unsubscribe();
      clearTimeout(clearTimeoutId);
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

function resolveText(
  route: State,
  prefix: string,
  getCustomText: ((route: State) => string) | undefined,
  h1: HTMLElement | null,
): string {
  if (getCustomText) {
    try {
      const customText = getCustomText(route);

      // Mini-sprint E.4 (audit-5 §4.2 #4) — empty-string fallback.
      // A consumer pattern like
      //   getAnnouncementText: (route) => myMap[route.name] ?? ""
      // returns `""` for routes outside the map. The subscribe loop
      // then sees an empty text and silently no-announces — screen
      // readers stay quiet without any signal to the developer. Treat
      // a falsy custom result (`""` / `null` / `undefined`) as
      // "consumer doesn't have a name for this route" and fall through
      // to the default resolution chain (h1 → title → route name).
      if (customText) {
        return customText;
      }
    } catch (error) {
      // A throwing consumer callback inside the router's subscribe loop
      // would tear down sibling listeners — log and fall through to the
      // built-in resolution chain so the announcer keeps working.
      console.error(
        "[real-router] getAnnouncementText threw; falling back to default resolution.",
        error,
      );
    }
  }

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
function watchEdits(): { isEditing: () => boolean; stop: () => void } {
  const listening = new AbortController();
  const options = { capture: true, signal: listening.signal };
  let control: Element | null = null;

  const onPress = (event: Event): void => {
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
      // An Enter of the code 229 is the input method's: it ends a composition, and the
      // reader types on.
      // eslint-disable-next-line @typescript-eslint/no-deprecated, unicorn/prefer-keyboard-event-key -- in Safari nothing else tells it
      if (event.key === "Enter" && event.keyCode !== 229) {
        control = null;
      }
    },
    options,
  );

  return {
    isEditing: () =>
      control !== null &&
      (control.getRootNode() as Document | ShadowRoot).activeElement ===
        control,
    stop: () => {
      listening.abort();
    },
  };
}

function manageFocus(h1: HTMLElement | null): void {
  if (!h1) {
    return;
  }

  if (!h1.hasAttribute("tabindex")) {
    h1.setAttribute("tabindex", "-1");
  }

  h1.focus({ preventScroll: true });
}
