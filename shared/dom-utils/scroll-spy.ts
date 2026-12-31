import { UNKNOWN_ROUTE } from "@real-router/core";
import { getTransitionSource } from "@real-router/sources";

import { completesHydration, hasSamePath, pathnameOf } from "./page-load.js";
import { leaveContainer, resolveContainer } from "./scroll-container.js";

import type { NavigationOptions, Router, State } from "@real-router/core";

/**
 * Router-coordinated scroll spy (#575).
 *
 * On `IntersectionObserver` notifications the utility picks the anchor that
 * the reader has come to inside the configured scroll container and emits a
 * forced same-route transition with `{ hash, replace: true, force: true,
 * hashChange: true }` through `router.navigate(...)`. The URL plugin
 * (`@real-router/browser-plugin` or `@real-router/navigation-plugin`) updates
 * `state.context.url.hash` so sibling hash-aware `<Link hash>` re-highlights
 * via the standard `createActiveRouteSource` pipeline.
 *
 * **Until the reader scrolls, the address decides** (#3369, #3370): the place
 * that a link or an opened address names is the current one, and no emit
 * replaces it. An address may name none — its hash is empty, or no element on
 * the page has it (`/page#nonexistent`, RFC §7.3) — and then the anchor in the
 * zone is the current one, and the emit corrects the URL. See
 * `createNamedPlace`.
 *
 * **From then on the zone decides**: an anchor that has come into it takes over.
 * With none, the current one goes on while it is in the zone, and gives way to
 * the next one when it has left. An anchor that the page adds while the current
 * one stays where it was counts as on a page that opens with both (#3428). See
 * `pick` of `ObserverPair`.
 *
 * **The anchors are those of the container that the app names now** (#3346): the
 * next page may bring a scroll box of its own, and a tab may hide the one before.
 * See `follow` of `ObserverPair`.
 *
 * **Anti-flicker gates** (RFC §5.2):
 * 1. `getTransitionSource(router).getSnapshot().isTransitioning` — no emit
 *    while a transition is in-flight (re-entrant lock), nor before the router has
 *    a state. What it holds back is emitted when it is over.
 * 2. The cooldown — no emit while a navigation may still be scrolling the page
 *    (e.g. `<Link hash>` click + smooth `scrollIntoView`). Spy's own emits are
 *    excluded via the synchronous `selfEmitting` mark — required so the spy
 *    doesn't rate-limit itself.
 * 3. `commitsAhead` — the page on screen is not the one the router shows yet.
 *    Only a view layer that gives `onShown` has such a time.
 * 4. `awaitReports` — the page has drawn an anchor, and the browser has not told
 *    yet whether it is in the zone. It tells that in the next frame, and the spy
 *    waits for two at most.
 *
 * **Hash-only transition pipeline cost** (RFC §5.3): for same-route same-
 * params hash-only navigations, `getTransitionPath` returns empty
 * `toDeactivate` / `toActivate` arrays, so `runGuards` is a no-op. The only
 * work is the URL plugin's `onTransitionSuccess` write and the
 * `getTransitionSource` flip — cheap.
 *
 * **Architecture**: decomposed into private subsystem closure factories
 * (`createUrlPluginDetector`, `createCooldown`, `createDebouncer`,
 * `createObserverPair`, `createNamedPlace`, `createContainerQuestion`). The main
 * `createScrollSpy` wires them together around the shared `silenced` / `destroyed`
 * flags and the `flush()` emit logic. Each subsystem owns its state + cleanup;
 * `destroy()` delegates to each. See section banners below.
 *
 * @returns A `ScrollSpy` handle whose `destroy()` is idempotent.
 */
export interface ScrollSpyOptions {
  /**
   * CSS selector for anchor candidates. Empty string `""` or `undefined`
   * disables the spy (returns a NOOP handle). Common values:
   * `"[id]"`, `"[id]:is(h1,h2,h3)"`, `"section[id]"`.
   */
  selector: string;

  /**
   * `IntersectionObserver` `rootMargin`. Default
   * `"-20% 0px -60% 0px"` — an anchor is considered "active" while it is in the
   * band between 20 % and 40 % of the height of the viewport (or scroll
   * container).
   */
  rootMargin?: string | undefined;

  /**
   * Names the box that scrolls. `null` is the window, and so are the root element
   * and a box that has left the page. The spy asks again at every look at the page,
   * and when the answer may have changed.
   */
  scrollContainer?: (() => HTMLElement | null) | undefined;
}

export interface ScrollSpy {
  /** The app may name another container now: it has given other options. */
  askContainer: () => void;
  /** Tear down observer + listeners. Idempotent. */
  destroy: () => void;
}

const NOOP_INSTANCE: ScrollSpy = Object.freeze({
  askContainer: () => {
    /* no-op */
  },
  destroy: () => {
    /* no-op */
  },
});

// Hardcoded internals (RFC §5.1 — promote only with evidence).
const RAF_DEBOUNCE_MS = 150;
const RECONCILE_MS = 250;
const COOLDOWN_TIMEOUT_MS = 500;
const STOP_MS = 150;
const DEFAULT_ROOT_MARGIN = "-20% 0px -60% 0px";

// Local extension type — browser-plugin / navigation-plugin augment
// `NavigationOptions` with `hash` and `hashChange`, but `shared/dom-utils`
// is plugin-agnostic and cannot rely on the augmentation. Mirrors the
// `HashAwareNavigationOptions` pattern in `link-utils.ts`.
type HashAwareNavigationOptions = NavigationOptions & {
  hash?: string;
  hashChange?: boolean;
};

// The `url` namespace contract is owned by browser-env: both URL plugins
// (browser-plugin, navigation-plugin) write `{ hash: string; hashChanged }` on
// every transition. This is a local mirror (keeps dom-utils independent of
// browser-env) and must match that canonical shape — `hash` is always present,
// never a partial slice.
interface UrlContextSlice {
  hash: string;
  hashChanged: boolean;
}

const getUrlContext = (state: {
  context?: unknown;
}): UrlContextSlice | undefined =>
  (state.context as { url?: UrlContextSlice } | undefined)?.url;

const hashOf = (state: { context?: unknown }): string =>
  getUrlContext(state)?.hash ?? "";

// =============================================================================
// Picker — pure, no state. RFC §5.2 selection rule.
// =============================================================================

type Box = Pick<DOMRectReadOnly, "top" | "right" | "bottom" | "left">;

/** An anchor as the spy sees it when it looks at the page. */
interface Sight {
  anchor: Element;
  box: Box;
  isInZone: boolean;
  /** It ends above the zone. */
  isAbove: boolean;
}

/** A page that the router has opened. The same path is another page later. */
interface Page {
  path: string;
}

/** What the spy knows of a box that the app has gone over from, as it leaves it. */
interface Stay {
  /** What it has seen there at its last look. `null` for a box without sections. */
  seen: WeakMap<Element, Sight> | null;
  /** The page of that look. `null` when there has been none. */
  page: Page | null;
  /** Whether the page is on the screen still, beside the next box or under it. */
  isShown: boolean;
  /** The hash of the address, for a section of the box or for none. */
  hash: string;
  /** Whether a link names that section, and the page has yet to come to it. */
  isNamed: boolean;
  /** How far down the box may be when the app comes back to it. */
  tops: readonly number[];
  /** Whether the reader has scrolled it since. */
  hasScrolled: boolean;
  /** How many boxes are open under it. */
  depth: number;
}

// Pick the anchor closest to the active zone top in viewport coordinates.
// `zone` already reflects `rootMargin` (per W3C IO spec §3.3) — for
// `rootMargin: "-20% 0px -60% 0px"` its top is at 20% of root height, for
// `"-50% 0px -50% 0px"` at the center, etc. Distance = the anchor's top −
// the zone's top in viewport pixels: positive = anchor below zone top (just
// entered), negative = anchor above zone top (body crossing zone from above).
// We prefer smallest non-negative; fall back to least-negative when no anchor
// has crossed yet.
const pickTopmost = (sights: Sight[], zone: Box): Element | undefined => {
  let bestPositive: Element | undefined;
  let bestPositiveDist = Number.POSITIVE_INFINITY;
  let bestNegative: Element | undefined;
  let bestNegativeDist = Number.NEGATIVE_INFINITY;

  for (const { anchor, box } of sights) {
    const distance = box.top - zone.top;

    if (distance >= 0) {
      if (distance < bestPositiveDist) {
        bestPositive = anchor;
        bestPositiveDist = distance;
      }
    } else if (distance > bestNegativeDist) {
      bestNegative = anchor;
      bestNegativeDist = distance;
    }
  }

  return bestPositive ?? bestNegative;
};

// =============================================================================
// Subsystem: URL plugin detector (RFC §5.5)
// Calls `onMissing` if `state.context` is published but `url` key is missing
// (i.e. no URL plugin installed). Either synchronous on start, or deferred
// via a one-shot `router.subscribe` if the router has not started yet.
// `silenced` flag itself lives in main scope — detector signals via callback
// (per Oracle Q1 — `silenced` has multiple unrelated triggers; main scope
// owns the kill switch).
// =============================================================================

interface UrlPluginDetector {
  destroy: () => void;
}

const createUrlPluginDetector = (
  router: Router,
  onMissing: () => void,
): UrlPluginDetector => {
  let detectionUnsub: (() => void) | null = null;

  const verify = (state: { context?: unknown }): void => {
    const context = state.context as
      (Record<string, unknown> & { url?: unknown }) | undefined;

    if (context && context.url === undefined) {
      console.warn(
        "[real-router] scroll-spy: state.context.url is not claimed. " +
          "Spy requires browser-plugin or navigation-plugin. Disabling.",
      );
      onMissing();
    }
  };

  const peekState = router.getState();

  if (peekState) {
    verify(peekState);
  } else {
    // Re-entry guard: `router.subscribe` MAY invoke the callback synchronously
    // from inside `.subscribe(...)` before the function returns. In that case
    // `detectionUnsub` is still `null` when the callback fires. Without this
    // boolean, a hypothetical multi-fire would double-warn.
    let detectionConsumed = false;

    detectionUnsub = router.subscribe(({ route }) => {
      /* v8 ignore next 3 -- @preserve: the multi-fire is hypothetical (see above) — the real router never invokes a subscriber synchronously twice before unsub; defensive guard, not testable without a contract-violating fake */
      if (detectionConsumed) {
        return;
      }

      detectionConsumed = true;
      verify(route);

      detectionUnsub?.();
      detectionUnsub = null;
    });
  }

  return {
    destroy(): void {
      detectionUnsub?.();
      detectionUnsub = null;
    },
  };
};

// =============================================================================
// Subsystem: Cooldown gate (RFC §5.2)
// Holds the emits back while a navigation may still be scrolling the page. Ends
// a moment after the page has stopped, or by its timeout: a page may have
// nothing to scroll, and Safari before 26.2 has no `scrollend`.
// =============================================================================

interface Cooldown {
  readonly active: boolean;
  /** Starts the wait, or starts it over. */
  start: () => void;
  /** The page has stopped. */
  endSoon: () => void;
  destroy: () => void;
}

const createCooldown = (onEnd: () => void): Cooldown => {
  let timeout: ReturnType<typeof setTimeout> | null = null;

  const clear = (): void => {
    if (timeout !== null) {
      clearTimeout(timeout);
      timeout = null;
    }
  };

  const wait = (ms: number): void => {
    clear();
    timeout = setTimeout(() => {
      timeout = null;
      onEnd();
    }, ms);
  };

  return {
    get active(): boolean {
      return timeout !== null;
    },
    start(): void {
      wait(COOLDOWN_TIMEOUT_MS);
    },
    endSoon(): void {
      // An app may animate the scroll itself, and each step of it ends.
      if (timeout !== null) {
        wait(STOP_MS);
      }
    },
    destroy: clear,
  };
};

// =============================================================================
// Subsystem: rAF + trailing debounce (RFC §5.1)
// Coalesces a burst of IO events into ≤ 1 callback per debounce window.
// rAF reduces N setTimeout creations to 1 per animation frame; the trailing
// 150ms setTimeout waits for the IO stream to quiesce.
// =============================================================================

interface Debouncer {
  schedule: () => void;
  /** Schedules it anew: what has been scheduled before comes too soon. */
  restart: () => void;
  /** The callback has come too early, and waits for `goOn`. */
  holdBack: () => void;
  /**
   * Schedules what has been held back, and nothing else: each call puts the
   * callback off.
   */
  goOn: () => void;
  destroy: () => void;
}

const createDebouncer = (
  callback: () => void,
  trailingMs: number,
): Debouncer => {
  let raf: number | null = null;
  let timeout: ReturnType<typeof setTimeout> | null = null;
  let isHeldBack = false;

  const schedule = (): void => {
    if (raf !== null) {
      return;
    }

    raf = requestAnimationFrame(() => {
      raf = null;

      if (timeout !== null) {
        clearTimeout(timeout);
      }

      timeout = setTimeout(() => {
        timeout = null;
        callback();
      }, trailingMs);
    });
  };

  const destroy = (): void => {
    if (raf !== null) {
      cancelAnimationFrame(raf);
      raf = null;
    }

    if (timeout !== null) {
      clearTimeout(timeout);
      timeout = null;
    }
  };

  return {
    schedule,
    restart(): void {
      destroy();
      schedule();
    },
    holdBack(): void {
      isHeldBack = true;
    },
    goOn(): void {
      if (isHeldBack) {
        isHeldBack = false;
        schedule();
      }
    },
    destroy,
  };
};

// Browsers round positions, and a scripted scroll creeps up to its end. No
// reader scrolls by so little.
const SLACK_PX = 4;

// No scroll moves an element by less.
const HALF_PX = 0.5;

// =============================================================================
// Subsystem: Observer pair (IntersectionObserver + MutationObserver)
// IO + MO genuinely form one subsystem — both write/read the `observed` map, and
// reconcile flow couples them. Per Oracle Q10, splitting would force
// cross-subsystem references that re-introduce the wiring problem we're trying
// to solve.
//
// The IO callback writes its reports into `observed`, and `flush()` in the main
// scope compares them through `pick()` with what it saw the last time.
// =============================================================================

interface ObserverPair {
  /**
   * Waits for the report of an anchor, if the browser has not given one yet, and
   * tells whether it does. `onReady` ends the wait: with a report, or two frames
   * later. A second wait does not follow it: a page may be drawn anew faster than
   * the browser reports it.
   */
  awaitReports: () => boolean;
  /**
   * The hash of the section that is the current one now, if one is. Until this look
   * it was `named`, which is `null` when the address names no place on the page. With
   * none, a box that the app has uncovered gives the hash that it had.
   */
  pick: (named: Element | null) => string | undefined;
  /** The container that the anchors are in, or the root. */
  readonly box: Element;
  /**
   * Whether the app has come back to the box, and the spy has yet to find what was
   * the current section there. The address names one of another box then.
   */
  readonly isBack: boolean;
  /** Whether the reader has scrolled that box while the app was at another one. */
  readonly wasScrolled: boolean;
  /** Goes over to the container that the app names now, if it is another one. */
  follow: () => void;
  /**
   * `box` has scrolled. Two boxes may both be on the screen when the app goes over
   * from one to the other, and the reader's scroll tells then.
   */
  followScroll: (box: Element | null) => void;
  /** The router may have gone on to another page. */
  turnPage: () => void;
  /** Takes note of the page as it is now. What `pick` finds is news since then. */
  look: () => void;
  /** Whether `box` scrolls anchors up and down. */
  scrollsAnchors: (box: Element) => boolean;
  destroy: () => void;
}

/** Whether more than a rounding of `start`–`end` is within `from`–`to`. */
const isWithin = (
  start: number,
  end: number,
  from: number,
  to: number,
): boolean =>
  // An empty anchor has no size.
  Math.max(start + SLACK_PX, end - SLACK_PX) > from && start < to;

const isIn = (box: Box, zone: Box): boolean =>
  isWithin(box.top, box.bottom, zone.top, zone.bottom) &&
  isWithin(box.left, box.right, zone.left, zone.right);

// In a frame of another origin the browser does not tell where the zone is: an
// anchor leaves it through the top of the window.
const UNKNOWN_ZONE: Box = {
  top: 0,
  right: Number.POSITIVE_INFINITY,
  bottom: Number.POSITIVE_INFINITY,
  left: 0,
};

/** A browser gives this for an element that is not rendered. */
const isNowhere = ({ right, bottom }: Box): boolean =>
  right === 0 && bottom === 0;

const rootBox = (): Element =>
  document.scrollingElement ?? document.documentElement;

/** The part of the window that shows what `box` scrolls. */
const viewOf = (box: Element): Box =>
  box === rootBox()
    ? { top: 0, right: innerWidth, bottom: innerHeight, left: 0 }
    : box.getBoundingClientRect();

export const isRendered = (element: Element): boolean =>
  // Safari before 17.4 has no `checkVisibility`.
  (element as Partial<Element>).checkVisibility?.() !== false;

/** Whether `box` is one around `place`, and a scroll of it moves the place. */
const isAround = (box: Element | null, place: Element | null): boolean =>
  box !== place && box?.contains(place) === true;

const hasMoved = (from: Box, to: Box): boolean =>
  Math.abs(to.top - from.top) + Math.abs(to.left - from.left) >= HALF_PX;

/** Whether the two stand side by side, each in a column of its own. */
const isBeside = (one: Box, other: Box): boolean =>
  // Two empty anchors at the start of a line do not.
  Math.abs(one.left - other.left) >= HALF_PX &&
  // A browser may round the end of a column past the start of the next one.
  (one.right < other.left + HALF_PX || other.right < one.left + HALF_PX);

/** Whether the reader has gone from the section at `from` to the one at `to`. */
const hasGivenWay = (from: Box, to: Box, zone: Box): boolean =>
  !isIn(from, zone) &&
  // A column beside the text starts above the section, and goes on.
  (to.top >= from.top || to.bottom <= from.top + SLACK_PX);

const createObserverPair = (
  options: ScrollSpyOptions,
  getPlace: () => Pick<NamedPlace, "hash" | "isAwaited" | "isTold" | "named">,
  onIntersection: () => void,
  onReady: () => void,
  onInvalidSelector: () => void,
  isStopped: () => boolean,
): ObserverPair => {
  // An empty selector is the documented opt-out (RFC §5.4); the adapters
  // create no spy for it.
  const { selector } = options;
  const rootMargin = options.rootMargin ?? DEFAULT_ROOT_MARGIN;

  // The anchors on the page, and whether each is in the zone, by the last report
  // of the browser. It reports an anchor in the first frame after `observe()`, and
  // then its changes only (W3C IO, "Run the Update Intersection Observations
  // Steps").
  const observed = new Map<Element, boolean | undefined>();
  // Where the zone is, by the last report: the window may have changed since the
  // one before it.
  let zone = UNKNOWN_ZONE;
  // The page that the router shows.
  let page: Page = { path: pathnameOf(location.pathname) };
  // What the spy has seen at the last look, and on which page. It keeps no page that
  // has left.
  let seen = new WeakMap<Element, Sight>();
  let seenOn: Page | null = null;
  // How far down the box is at that look, and the last place where it is not at its very
  // top: an app may hold the page there as long as a dialog is open over it.
  let seenAt = 0;
  let lastTop = 0;
  // The boxes that the app has gone over from. It may come back to one, when a
  // dialog closes say.
  const stays = new WeakMap<Element, Stay>();
  // How many boxes are open under this one. The app opens each over the others, and
  // closes those over the one that it comes back to.
  let depth = 0;
  let isUncovered = false;
  // The one that it has come back to, until a look finds the section there.
  let back: Stay | null = null;
  // How far down the box was at the first look. Until it scrolls, the boxes before
  // it may be on the screen still: a dialog may take its time to close.
  let backAt: number | null = null;
  // The frame that ends the wait of a look for its reports, if they do not.
  let lastFrame: number | null = null;

  let duplicateIdWarned = false;
  let mutationTimer: ReturnType<typeof setTimeout> | null = null;

  const handleIntersection: IntersectionObserverCallback = (entries) => {
    // Defensive: IO callback may fire AFTER `destroy()` if a queued event
    // was already scheduled by the browser before `disconnect()`. Cheap
    // belt-and-suspenders.
    if (isStopped()) {
      return;
    }

    for (const { target, isIntersecting, rootBounds } of entries) {
      // The report of one that has just gone may be on its way still.
      if (observed.has(target)) {
        observed.set(target, isIntersecting);
      }

      const bounds = rootBounds ?? UNKNOWN_ZONE;

      if (!isNowhere(bounds)) {
        zone = bounds;
      }
    }

    if (lastFrame !== null) {
      onReady();
    }

    onIntersection();
  };

  /** The container that the app names now. The root is the window. */
  const askForContainer = (): HTMLElement | null => {
    const container = resolveContainer(options);

    return container === rootBox() ? null : container;
  };

  // The container that the observers are built for. It may come after the spy:
  // Angular makes the spy at bootstrap, before any component renders.
  let observerContainer: HTMLElement | null;
  let io: IntersectionObserver;

  const getBox = (): Element => observerContainer ?? rootBox();

  /** The elements in the container that an address can name. */
  const findAnchors = (): Element[] =>
    [...(observerContainer ?? document).querySelectorAll(selector)].filter(
      ({ id }) => id !== "",
    );

  /** `gone` is what the spy has seen of the anchors that have left, by `id`. */
  const observeMatches = (gone: Map<string, Sight[]>): void => {
    let candidates: Element[];

    try {
      candidates = findAnchors();
    } catch {
      onInvalidSelector();

      return;
    }

    const seenIds = new Set<string>();

    for (const element of candidates) {
      // Detect duplicate ids once (RFC §7.7). The DOM permits duplicate ids
      // even though it is a markup bug; the spy keeps working but picks the
      // first one deterministically via the topmost-visible rule.
      const { id } = element;

      if (!duplicateIdWarned) {
        if (seenIds.has(id)) {
          duplicateIdWarned = true;

          console.warn(
            `[real-router] scroll-spy: duplicate id "${id}" observed. ` +
              "Selection picks the topmost visible match deterministically.",
          );
        }

        seenIds.add(id);
      }

      if (observed.has(element)) {
        continue;
      }

      io.observe(element);
      observed.set(element, undefined);

      // Two elements may have one `id`, and come back in the same order.
      const sight = gone.get(id)?.shift();

      // The same section, drawn anew.
      if (sight) {
        seen.set(element, sight);
      }
    }
  };

  // `childList: true, subtree: true` catches structural changes;
  // `attributes: true, attributeFilter: ["id"]` catches anchor id renames
  // (typical for client-rendered docs).
  const MUTATION_OBSERVE_INIT: MutationObserverInit = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["id"],
    attributeOldValue: true,
  };

  const watchChanges = (isOnScreen: boolean): void => {
    mo.disconnect();

    if (observerContainer) {
      mo.observe(observerContainer, MUTATION_OBSERVE_INIT);
    }

    // The next container comes outside of one that has left the screen, with its
    // page or hidden.
    if (!observerContainer || !isOnScreen) {
      mo.observe(document.body, MUTATION_OBSERVE_INIT);
    }
  };

  let presence: IntersectionObserver | null = null;

  /** Watches whether the container is on the screen. */
  const watchPresence = (): void => {
    presence?.disconnect();

    if (!observerContainer) {
      return;
    }

    presence ??= new IntersectionObserver((entries) => {
      if (isStopped()) {
        return;
      }

      watchChanges(entries.at(-1)?.isIntersecting === true);
      follow();
    });
    presence.observe(observerContainer);
  };

  /**
   * Builds the observers for the container. The root of an IntersectionObserver
   * never changes (W3C), so another container takes another one (#780).
   */
  const enter = (container: HTMLElement | null): void => {
    observerContainer = container;
    watchPresence();
    io = new IntersectionObserver(handleIntersection, {
      root: container,
      rootMargin,
      threshold: 0,
    });
    watchChanges(true);
  };

  const clearTimer = (): void => {
    if (mutationTimer !== null) {
      clearTimeout(mutationTimer);
      mutationTimer = null;
    }
  };

  const noteTop = (): void => {
    // A box that has hidden is at 0, too.
    lastTop = getBox().scrollTop || lastTop;
  };

  /** Whether the box has not scrolled since it was `top` down. */
  const isAt = (top: number): boolean =>
    Math.abs(getBox().scrollTop - top) < HALF_PX;

  /** Whether the box is where it was, or where a link has taken it since. */
  const isAsLeft = (stay: Stay): boolean =>
    stay.seen !== null &&
    (stay.isNamed ? !stay.hasScrolled : stay.tops.some((top) => isAt(top)));

  const goOver = (container: HTMLElement | null): void => {
    const from = getBox();
    const { hash, named } = getPlace();

    // What is around the next box or in it is no section of this one.
    const isOwn = (element: Element): boolean =>
      from.contains(element) &&
      !element.contains(container) &&
      container?.contains(element) !== true;
    const sections = findAnchors().filter((anchor) => isOwn(anchor));
    const hasSections = sections.length > 0;

    // The app names the window until its box is there.
    if (hasSections || observerContainer) {
      const isNamed =
        named !== null &&
        isOwn(named) &&
        // A hidden page of an earlier visit may have a section of the same name.
        (isRendered(named) || page === seenOn);

      noteTop();

      const now = {
        seen,
        page: seenOn,
        hash,
        isNamed,
        tops: [seenAt, lastTop],
        hasScrolled: false,
      };
      const stay = isNamed
        ? { ...now, page, hash: named.id }
        : // With no look since the app has come back to it, the box is as it was.
          (back ?? now);

      stays.set(from, {
        ...stay,
        // The page may have yet to come into the box, or have left it.
        seen: hasSections ? stay.seen : null,
        isShown: (hasSections ? sections : [from]).some((element) =>
          isRendered(element),
        ),
        depth,
      });
    } else {
      stays.delete(from);
    }

    io.disconnect();
    observed.clear();
    endWait();
    enter(container);
    back = stays.get(getBox()) ?? null;
    backAt = null;
    seen = back?.seen ?? new WeakMap();
    seenOn = back?.page ?? null;
    seenAt = 0;
    lastTop = 0;
    isUncovered = back !== null && back.depth < depth;
    depth = back && isUncovered ? back.depth : depth + 1;
  };

  /**
   * The stay that the app has come back to. Another page may have come into the box,
   * with a section of the same name. A page that has stayed on the screen under a
   * dialog with a path of its own is the same one. One that has been away begins anew,
   * unless the box is as the app has left it.
   */
  const getStay = (): Stay | null => {
    if (!back) {
      return null;
    }

    const { seen: known, page: stayedOn, hash, isShown } = back;
    const section = findRendered(hash);
    const isSamePath = stayedOn?.path === page.path;
    const isKept = section !== null && known?.has(section) === true;
    const isThere =
      stayedOn === page ||
      (isSamePath && (isShown || hash === "")) ||
      (isAsLeft(back) && (isSamePath || isKept));

    return isThere ? back : null;
  };

  /**
   * Whether `element` is in a box that was open over this one, and `current` is not in
   * that one.
   */
  const isOnTop = (element: Element, current: Element | null): boolean => {
    let node: Element | null = element;

    while (node && node !== getBox()) {
      const stay = stays.get(node);

      if (stay && stay.depth > depth && !node.contains(current)) {
        return true;
      }

      node = node.parentElement;
    }

    return false;
  };

  /**
   * The section that was the current one during the `stay`. Drawn anew, it is that one
   * still where the box has not scrolled.
   */
  const findAgain = (stay: Stay): Element | null => {
    const section = findRendered(stay.hash);
    const isHere =
      section !== null &&
      (stay.seen?.has(section) === true || isAsLeft(stay)) &&
      // The title of a page may stand outside of its box. A box that opens anew has
      // no part in the hash of the page under it.
      (getBox().contains(section) || (isUncovered && !isOnTop(section, null)));

    return isHere ? section : null;
  };

  const reconcile = (): void => {
    const gone = new Map<string, Sight[]>();

    clearTimer();

    // Drop observed elements that left the DOM. Avoids observer holding
    // strong refs to detached nodes, and keeps them from being picked.
    for (const element of observed.keys()) {
      if (element.isConnected) {
        continue;
      }

      const { id } = element;
      const sight = seen.get(element);

      // On another page the same `id` names another section.
      if (sight && seenOn?.path === page.path) {
        gone.set(id, [...(gone.get(id) ?? []), sight]);
      }

      io.unobserve(element);
      observed.delete(element);
    }

    // `observeMatches` below fills `observed` from the new container. The reports
    // of the old one, in its geometry, are dropped.
    const nextContainer = askForContainer();
    const isNext = nextContainer !== observerContainer;

    if (isNext) {
      goOver(nextContainer);
    }

    // A page may be drawn anew together with its container: the sections in `gone`
    // are the same. For one that the app has come back to, what counts is how they
    // were in it.
    observeMatches(back ? new Map<string, Sight[]>() : gone);

    // With no anchors in it the browser reports nothing.
    if (isNext && observed.size === 0) {
      onIntersection();
    }
  };

  const endWait = (): void => {
    if (lastFrame !== null) {
      cancelAnimationFrame(lastFrame);
      lastFrame = null;
    }
  };

  const follow = (): void => {
    if (!isStopped() && askForContainer() !== observerContainer) {
      reconcile();
    }
  };

  /** Reconciles now if the page has changed, or the app names another container. */
  const catchUp = (): void => {
    if (mutationTimer === null) {
      follow();
    } else {
      reconcile();
    }
  };

  const look = (): Sight[] => {
    catchUp();

    // The app has just come back to the box, and the browser has yet to tell what is in
    // the zone there.
    if (
      back &&
      observed.size > 0 &&
      [...observed.values()].every((report) => report === undefined)
    ) {
      return [];
    }

    if (getStay()) {
      backAt ??= getBox().scrollTop;
    }

    if (backAt !== null && !isAt(backAt)) {
      backAt = null;
    }

    const sights = [...observed].map(([anchor, report]) => {
      const box = anchor.getBoundingClientRect();

      return {
        anchor,
        box,
        // The report of one that has just come may be missing.
        isInZone:
          report ??
          (zone !== UNKNOWN_ZONE && !isNowhere(box) && isIn(box, zone)),
        isAbove: box.bottom < zone.top,
      };
    });

    seen = new WeakMap(sights.map((sight) => [sight.anchor, sight]));
    seenOn = page;
    seenAt = getBox().scrollTop;
    noteTop();
    back = null;

    return sights;
  };

  /** The section to go on with. Until this look it was `current`. */
  const choose = (
    current: Element | null,
    before: typeof seen,
    sights: Sight[],
  ): Element | undefined => {
    const isAnchor = current !== null && observed.has(current);
    const now = sights.filter(
      ({ anchor }) =>
        (backAt === null || !isOnTop(anchor, current)) &&
        // A box around the current section is none that the reader comes to.
        (!isAnchor || !isAround(anchor, current)),
    );
    const inZone = now.filter(({ isInZone }) => isInZone);
    const place = current?.getBoundingClientRect();
    const last = current ? before.get(current) : undefined;
    const isMoved = !place || !last || hasMoved(last.box, place);
    // What grows above it does so, and a reader who scrolls up.
    const isPushedDown = !!place && !!last && place.top > last.box.top;
    const come = inZone.filter((sight) => {
      const { anchor, box } = sight;
      const from = before.get(anchor);

      // A section that is drawn anew has not come again.
      if (from) {
        return !from.isInZone;
      }

      // While the current section stays where it was, what the page adds counts
      // as on a page that opens. But a box gives way to what comes into it, for it
      // may be one around the page, and a title to the text beside it.
      return (
        isMoved ||
        isAround(current, anchor) ||
        isBeside(last.box, box) ||
        pickTopmost([last, sight], zone) === anchor
      );
    });

    if (current && come.length > 0) {
      return pickTopmost(come, zone);
    }

    // A long section goes on when its heading has left through the top.
    const passed = now.filter(
      ({ anchor, isAbove }) =>
        isAbove &&
        before.get(anchor)?.isAbove === false &&
        // What is not rendered has its top and its bottom at 0.
        isRendered(anchor),
    );
    const next = pickTopmost(
      // Of two that begin at one line the first in the list is picked: a section
      // that has come, and not the box around it.
      [...come, ...inZone, ...passed].filter(({ anchor, box }) => {
        const from = before.get(anchor);

        return (
          // What stands still while the page scrolls is no section. One that is
          // drawn anew may have grown, and moved the current one.
          (!from ||
            hasMoved(from.box, box) ||
            (from.anchor !== anchor && isPushedDown)) &&
          (!place ||
            // A link may name what is no anchor: a part of a section, or a box
            // around the sections.
            (!isAnchor &&
              (isAround(anchor, current) || isAround(current, anchor))) ||
            hasGivenWay(place, box, zone))
        );
      }),
      zone,
    );

    // Nothing may have scrolled, and then there is no telling what stands still.
    return next ?? current ?? pickTopmost(inZone, zone);
  };

  const mo = new MutationObserver((records) => {
    if (isStopped()) {
      return;
    }

    // The `id` that each had: an app may write the same one again.
    const ids = new Map<Node, string | null>();

    for (const { type, target, oldValue } of records) {
      if (type === "attributes" && !ids.has(target)) {
        ids.set(target, oldValue);
      }
    }

    // A new `id` makes another section of the element, and changes no
    // intersection, so nothing would be reported under it. This is how a
    // framework that reuses its nodes draws the next page.
    for (const [target, id] of ids) {
      const element = target as Element;

      if (id !== element.id && observed.delete(element)) {
        io.unobserve(element);
        seen.delete(element);
      }
    }

    // Not started over: a page may never stop changing.
    mutationTimer ??= setTimeout(catchUp, RECONCILE_MS);
  });

  const first = askForContainer();

  enter(first);
  // Nothing calls for a look at a box with no sections.
  seenOn = first && page;
  observeMatches(new Map());

  return {
    get box(): Element {
      return getBox();
    },
    awaitReports(): boolean {
      catchUp();

      const isOver = lastFrame !== null;

      endWait();

      if (isOver || ![...observed.values()].includes(undefined)) {
        return false;
      }

      // The page may be drawn anew before the next frame, which reports what is
      // observed in its callbacks, too.
      lastFrame = requestAnimationFrame(() => {
        catchUp();
        lastFrame = requestAnimationFrame(onReady);
      });

      return true;
    },
    pick(named): string | undefined {
      const stay = getPlace().isTold ? null : getStay();
      const before = seen;
      const current = named ?? (stay && findAgain(stay));
      const sights = look();
      // What the spy has seen tells nothing of a page that has come to the section
      // since, or has been drawn anew.
      const isUntold =
        stay !== null &&
        current?.id === stay.hash &&
        isAsLeft(stay) &&
        (stay.isNamed || !before.has(current));
      const section = isUntold ? current : choose(current, before, sights);

      if (section) {
        return section.id;
      }

      // It may come with the rest of the page.
      if (backAt !== null && stay?.hash) {
        back = stay;
      }

      return isUncovered ? stay?.hash : undefined;
    },
    get isBack(): boolean {
      return getStay() !== null;
    },
    get wasScrolled(): boolean {
      return back?.hasScrolled === true;
    },
    follow,
    followScroll(box): void {
      // The container itself may scroll in every frame.
      if (box === getBox()) {
        noteTop();

        return;
      }

      const stay = box && stays.get(box);

      // Until the page has come to rest the scroll is the one of the navigation.
      if (stay && !getPlace().isAwaited) {
        stay.hasScrolled = true;
      }

      follow();
    },
    turnPage(): void {
      const path = pathnameOf(location.pathname);

      if (page.path !== path) {
        page = { path };
      }
    },
    look,
    scrollsAnchors: (box: Element): boolean =>
      box.scrollTop > 0 &&
      [...observed.keys()].some(
        (element) => box !== element && box.contains(element),
      ),
    destroy(): void {
      io.disconnect();
      mo.disconnect();
      presence?.disconnect();

      clearTimer();
      endWait();
      observed.clear();
    },
  };
};

// =============================================================================
// Subsystem: the place the address names (#3369, #3370)
// A link or an opened address names a place, and it is the current one until
// the reader scrolls. A scroll event does not tell whose the scroll is: it is
// taken for the navigation's until the page has come to rest, and for the
// reader's from then on.
// =============================================================================

/**
 * Where the page is, seen from the place:
 * - `asked` — a link or an opened address names it, and the page may be on its
 *   way there;
 * - `unasked` — the navigation names none and has kept the hash. The page is at
 *   the place only if it comes right to it;
 * - `there` — the page has come to rest, and the reader has not scrolled;
 * - `away` — the reader has scrolled, or nothing has named a place.
 */
type Whereabouts = "asked" | "unasked" | "there" | "away";

/** The page at rest, seen from the place. */
interface Position {
  /** How far down everything around the place is scrolled, and can be. */
  offset: number;
  room: number;
  /** Where the place stands in what scrolls. */
  at: number;
  isOnScreen: boolean;
}

/**
 * The hash that names no place any more, for each router: a spy has written it,
 * or the reader has scrolled away. A spy that an adapter creates anew finds it
 * in the address.
 */
const spent = new WeakMap<Router, string>();

interface NamedPlace {
  /** The element that the address names, on the page that is in the box now. */
  find: () => Element | null;
  /** The hash that the address had after the last look, or before a navigation since. */
  readonly hash: string;
  /**
   * Whether the last navigation tells where the page in the box is: at a place that it
   * has yet to come to, or at none.
   */
  readonly isTold: boolean;
  /** That place. The app may have hidden the page since. */
  readonly named: Element | null;
  /** The page may still be on its way. */
  readonly isAwaited: boolean;
  /** The reader has clicked a link to the address itself. */
  again: () => void;
  /** The spy meets a page that the router has opened. */
  meet: (state: State) => void;
  /** The router has committed another navigation. */
  follow: (route: State, previousRoute: State) => void;
  /** Whether the place is the current one still. */
  isCurrent: () => boolean;
  /**
   * The spy has looked, and `hash` is what the address should have. Tells whether it
   * has to write it.
   */
  passTo: (hash: string) => boolean;
  destroy: () => void;
}

const px = (length: string): number => Number(length.replace("px", "")) || 0;

/** The element a hash names. A page kept alive beside this one has its own. */
const findRendered = (hash: string): Element | null => {
  if (hash === "") {
    return null;
  }

  // eslint-disable-next-line unicorn/prefer-query-selector -- ids may contain CSS-unsafe chars
  const first = document.getElementById(hash);

  return !first || isRendered(first)
    ? first
    : ([...document.querySelectorAll("[id]")].find(
        (element) => element.id === hash && isRendered(element),
      ) ?? null);
};

/** What an event tells has scrolled. */
const scrolledBy = ({ target }: Event): Element | null => {
  if (target === document) {
    return rootBox();
  }

  // An app may fire at `window`, which is no element.
  return target instanceof Element ? target : null;
};

const isReplace = ({ transition }: State): boolean =>
  transition.replace === true;

/**
 * Whether an app has rewritten the address where it stands. Both URL plugins
 * commit what the browser starts with `replace` too.
 */
const isRewritten = (state: State): boolean => {
  const { browser, navigation } = state.context as {
    browser?: { source?: string };
    navigation?: { navigationType?: string };
  };

  return (
    isReplace(state) &&
    browser?.source !== "popstate" &&
    (navigation?.navigationType ?? "replace") === "replace"
  );
};

const createNamedPlace = (
  router: Router,
  observers: ObserverPair,
  judgeSoon: () => void,
): NamedPlace => {
  let page: Whereabouts = "away";
  // What has scrolled since the navigation.
  let scroller: Element | null = null;
  // The box of the page that the place is on. `null` when the address names what is
  // in no box: a page may have a title above its box, and may draw the box later.
  let home: Element | null = null;
  let currentHash = hashOf(router.getState() ?? {});
  // How far up the page has gone since then, when the address names no place.
  let highest = Number.POSITIVE_INFINITY;
  let rest: Position = { offset: 0, room: 0, at: 0, isOnScreen: false };
  // Nothing has scrolled since the navigation, and the page is not at the place.
  let isOverdue = false;

  const addressed = (): string => hashOf(router.getState() ?? {});

  /** The element that the address names, on the page that is in the box now. */
  const findPlace = (): Element | null => {
    const { box } = observers;
    const place = findRendered(addressed());
    const isHere =
      home === null ||
      box === home ||
      (box.contains(place) && !observers.isBack);

    return isHere ? place : null;
  };

  /** Whether the page in the box has yet to come to the place. */
  const isAsked = (): boolean =>
    page === "asked" && (home === null || home === observers.box);

  /** The box of the app that `place` is in, if it is in one. */
  const findHome = (place: Element): Element | null => {
    const { box } = observers;

    return box !== rootBox() && box.contains(place) ? box : null;
  };

  // At the very top it is as if nothing had: an app may take the page there
  // first, and then to the place.
  const hasScrolled = (): boolean =>
    scroller !== null && scroller.scrollTop !== 0;

  const measure = (place: Element): Position => {
    const box = place.getBoundingClientRect();
    let offset = 0;
    let room = 0;

    for (let node = place.parentElement; node; node = node.parentElement) {
      offset += node.scrollTop;
      room += node.scrollHeight - node.clientHeight;
    }

    return {
      offset,
      room,
      at: box.top + offset,
      isOnScreen: isIn(box, viewOf(findHome(place) ?? rootBox())),
    };
  };

  /** How far the page is from where `scrollIntoView()` and a fragment take it. */
  const gapTo = (place: Element): number => {
    const box = scroller ?? observers.box;
    const edge = box === rootBox() ? 0 : box.getBoundingClientRect().top;

    return (
      place.getBoundingClientRect().top -
      edge -
      px(getComputedStyle(place).scrollMarginTop) -
      px(getComputedStyle(box).scrollPaddingTop)
    );
  };

  /** Whether the page is there, or as near to it as it goes. */
  const isRightAt = (place: Element): boolean => {
    const box = scroller ?? observers.box;
    const gap = gapTo(place);
    const toGo =
      gap > 0
        ? box.scrollHeight - box.clientHeight - box.scrollTop
        : box.scrollTop;

    return (
      Math.abs(gap) <= SLACK_PX ||
      // A page that does not scroll may have yet to grow.
      (toGo <= SLACK_PX && (gap < 0 || box.scrollTop > 0))
    );
  };

  const settle = (place: Element): void => {
    page = "there";
    currentHash = addressed();
    rest = measure(place);
    home = findHome(place) ?? home;
    isOverdue = !hasScrolled();
    listen();
    observers.look();
  };

  /** Whether the page, now at rest, has come to the place. */
  const arrive = (place: Element): boolean => {
    // The reader may have scrolled it beside another box, to its end say.
    const isBrought = observers.wasScrolled
      ? scroller !== null && Math.abs(gapTo(place)) <= SLACK_PX
      : isRightAt(place);
    const isHere =
      isBrought ||
      (page === "asked" && (!hasScrolled() || measure(place).isOnScreen));

    if (isHere) {
      settle(place);
    }

    return isHere;
  };

  const cooldown = createCooldown(() => {
    // The app may have opened another box over the place.
    observers.follow();

    const place = findPlace();

    if (place && arrive(place)) {
      return;
    }

    // With another box open over the place, or beside its page, `ObserverPair` keeps
    // what the reader was at.
    if (findRendered(addressed())) {
      leave();
    }

    judgeSoon();
  });

  const destroy = (): void => {
    page = "away";
    cooldown.destroy();
    globalThis.removeEventListener("scroll", onScroll, { capture: true });
    globalThis.removeEventListener("scrollend", onScrollEnd, { capture: true });
  };

  /** The reader has scrolled away from the place, or it is on the page no more. */
  const leave = (): void => {
    currentHash = addressed();
    spent.set(router, currentHash);
    destroy();
  };

  /** Whether the reader has not scrolled since the page came to rest. */
  const hasStayed = (place: Element): boolean => {
    const now = measure(place);
    const isLaidAnew = now.room !== rest.room;
    const isLost = rest.isOnScreen && !now.isOnScreen;
    const isHere =
      Math.abs(now.offset - rest.offset) <= SLACK_PX
        ? // A deck goes sideways, a transform moves slides, and nothing tells of
          // a scroll in a shadow tree.
          isLaidAnew || !isLost
        : // The browser makes up for a change of the layout. The place then
          // stands elsewhere in the page, or the page is too short to stay
          // where it was.
          isLaidAnew &&
          !isLost &&
          (Math.abs(now.at - rest.at) > SLACK_PX || rest.offset > now.room);

    if (isHere) {
      rest = isLaidAnew ? now : { ...rest, isOnScreen: now.isOnScreen };
    }

    return isHere;
  };

  /** Whether the browser, or a handler of the app, has been late. */
  const hasCome = (place: Element): boolean => {
    const now = measure(place);

    return (
      isOverdue &&
      hasScrolled() &&
      now.isOnScreen &&
      // One that sticks to the window comes nowhere.
      Math.abs(now.at - rest.at) <= SLACK_PX &&
      (!rest.isOnScreen || isRightAt(place))
    );
  };

  /** Whether `box` scrolls the page. A log or a ticker has a box of its own. */
  const scrollsPage = (box: Element): boolean =>
    box === observers.box || observers.scrollsAnchors(box);

  const onScroll = (event: Event): void => {
    const box = scrolledBy(event);

    if (!box) {
      return;
    }

    const place = findPlace();

    if (!place) {
      // A navigation that names none takes the page to its top.
      if (cooldown.active && box.scrollTop < highest && scrollsPage(box)) {
        highest = box.scrollTop;
        cooldown.start();
      }

      return;
    }

    if (isAround(box, place)) {
      scroller = box;

      if (page !== "there") {
        cooldown.start();

        return;
      }

      if (hasStayed(place)) {
        return;
      }

      if (hasCome(place)) {
        settle(place);

        return;
      }
    } else if (cooldown.active || !observers.scrollsAnchors(box)) {
      // A table of contents may scroll in a box of its own.
      return;
    }

    leave();
    judgeSoon();
  };

  const onScrollEnd = (event: Event): void => {
    const box = scrolledBy(event);
    const place = findPlace();

    if (
      place
        ? isAround(box, place) &&
          (page === "unasked" || hasScrolled() || isRightAt(place))
        : // Each turn of a wheel may end, and on the way down would put the end off.
          page === "unasked" &&
          box !== null &&
          box.scrollTop <= highest &&
          scrollsPage(box)
    ) {
      cooldown.endSoon();
    }
  };

  // Both events reach the window in its capture phase, from any box.
  const listen = (): void => {
    globalThis.addEventListener("scroll", onScroll, { capture: true });
    globalThis.addEventListener("scrollend", onScrollEnd, { capture: true });
  };

  const start = (next: Whereabouts): void => {
    page = next;
    scroller = null;
    highest = Number.POSITIVE_INFINITY;
    listen();

    if (next === "asked") {
      spent.delete(router);
    }
  };

  /** The address names the place anew, whatever has `scrolled` before. */
  const ask = (scrolled: Element | null): void => {
    home = null;
    start("asked");
    scroller = scrolled;

    const place = findPlace();

    if (place && isRightAt(place)) {
      settle(place);
    } else {
      cooldown.start();
    }
  };

  return {
    find: findPlace,
    get hash(): string {
      return currentHash;
    },
    get isTold(): boolean {
      return isAsked() || (page === "unasked" && addressed() === "");
    },
    get named(): Element | null {
      const hash = addressed();

      return isAsked()
        ? // eslint-disable-next-line unicorn/prefer-query-selector -- ids may contain CSS-unsafe chars
          (findRendered(hash) ?? document.getElementById(hash))
        : null;
    },
    get isAwaited(): boolean {
      return cooldown.active;
    },
    again(): void {
      ask(null);
    },
    meet(state): void {
      const hash = hashOf(state);

      if (hash === "") {
        return;
      }

      if (hash === spent.get(router)) {
        page = "unasked";
      } else {
        // The browser may have scrolled the page before the router.
        ask(observers.box);
      }
    },
    follow(route, previousRoute): void {
      const isHashNew = getUrlContext(route)?.hashChanged === true;
      const isPageKept = hasSamePath(route, previousRoute);

      // An app that replaces the query goes on with the same visit.
      if (!isHashNew && isPageKept && isRewritten(route)) {
        return;
      }

      currentHash = hashOf(previousRoute);

      // A hash that stays in the address names the place still, unless the
      // reader has left it, or a link has led to another page.
      const isNamed =
        hashOf(route) !== "" &&
        (isHashNew || (page !== "away" && (isPageKept || isReplace(route))));

      if (isHashNew) {
        home = null;
      } else if (!isNamed) {
        // It has only come along, and names a place on the page before, which may
        // stay on the screen under this one.
        home ??= observers.box;
      }

      start(isNamed ? "asked" : "unasked");
      cooldown.start();
    },
    isCurrent(): boolean {
      const place = findPlace();

      // It may come with the rest of the page.
      if (!place) {
        return false;
      }

      const isHere =
        page === "there" ? hasStayed(place) : page !== "away" && arrive(place);

      if (!isHere) {
        leave();
      }

      return isHere;
    },
    passTo(hash): boolean {
      currentHash = hash;

      if (hash === addressed()) {
        return false;
      }

      destroy();
      home = observers.box;
      spent.set(router, hash);

      return true;
    },
    destroy,
  };
};

// =============================================================================
// Subsystem: the question which container the app names now (#3346)
// The observers ask it at each look, and when the container leaves the screen. They
// see nothing of a navigation, of other options, and of a reader who goes over to
// another box on the screen.
// =============================================================================

interface ContainerQuestion {
  /** The app may name another container now. */
  ask: () => void;
  destroy: () => void;
}

const createContainerQuestion = (
  options: ScrollSpyOptions,
  observers: ObserverPair,
  isStopped: () => boolean,
): ContainerQuestion => {
  let frame: number | null = null;

  const onScroll = (event: Event): void => {
    observers.followScroll(scrolledBy(event));
  };

  return {
    // In a frame of its own: the page of a commit or of a render is there by then,
    // and an error of the app's function stops nothing of the app.
    ask(): void {
      if (isStopped()) {
        return;
      }

      if (options.scrollContainer) {
        // Added again, it is still the one listener.
        globalThis.addEventListener("scroll", onScroll, { capture: true });
      }

      frame ??= requestAnimationFrame(() => {
        frame = null;
        observers.follow();
      });
    },
    destroy(): void {
      globalThis.removeEventListener("scroll", onScroll, { capture: true });

      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    },
  };
};

// =============================================================================
// Main: compositional wiring
// =============================================================================

// The routers for which a spy is writing a hash just now. It is no navigation for
// any other spy of the router: an app may have two providers on one page.
const selfEmitting = new WeakSet<Router>();

/** For a view layer that shows the page of a commit before the spy can look. */
const lookNow = (look: () => void): void => {
  look();
};

/**
 * `onShown` calls back once the page of the commit is on screen, for a view
 * layer that can keep the page before it there for longer. The spy is silent
 * until then: the anchors it sees are not those of the router's state.
 */
export function createScrollSpy(
  router: Router,
  options: ScrollSpyOptions,
  onShown?: (look: () => void) => void,
): ScrollSpy {
  // Feature-detect IntersectionObserver — no polyfill ships (RFC §4). A
  // server has none either, so this is the SSR guard too (RFC §7.5).
  if (typeof IntersectionObserver === "undefined") {
    return NOOP_INSTANCE;
  }

  // Shared lifecycle flags (Oracle Q1 — `silenced` has multiple unrelated
  // triggers). Kept in main scope.
  let destroyed = false;
  let silenced = false;
  // The commits whose page `onShown` has not reported yet.
  let commitsAhead = 0;

  const isStopped = (): boolean => silenced || destroyed;

  // Symmetric late-binding (Oracle Q2): declare `flush` as nullable, wire
  // debouncer + observers, then assign the real implementation. Reads as
  // intentional wiring rather than accidental closure capture ordering.
  // The `flush?.()` call below safely no-ops if a callback somehow fires
  // before assignment (impossible in practice — IO/debounce are async).
  let flush: (() => void) | null = null;

  const transitionSource = getTransitionSource(router);

  const detector = createUrlPluginDetector(router, () => {
    silenced = true;
  });

  const judge = (): void => {
    flush?.();
  };

  const debouncer = createDebouncer(judge, RAF_DEBOUNCE_MS);

  const observers = createObserverPair(
    options,
    () => place,
    debouncer.schedule,
    judge,
    () => {
      if (silenced) {
        return;
      }

      silenced = true;

      console.warn(
        `[real-router] scroll-spy: invalid selector "${options.selector}". Disabling.`,
      );
    },
    isStopped,
  );

  const place = createNamedPlace(router, observers, debouncer.restart);

  flush = (): void => {
    // The end of the wait calls for a flush.
    if (silenced || observers.awaitReports()) {
      return;
    }

    const state = router.getState();

    // What has been reported stays for the next flush.
    if (
      !state ||
      transitionSource.getSnapshot().isTransitioning ||
      commitsAhead > 0
    ) {
      debouncer.holdBack();

      return;
    }

    // `navigate` refuses the route of the not-found page.
    if (state.name === UNKNOWN_ROUTE) {
      return;
    }

    // So does the end of this one.
    if (place.isAwaited) {
      return;
    }

    if (place.isCurrent()) {
      observers.look();

      return;
    }

    // With no anchor in the zone the last hash stays (RFC §10 #5).
    const newHash = observers.pick(place.find()) ?? hashOf(state);

    if (!place.passTo(newHash)) {
      return;
    }

    // Emit the same-route same-params hash-only transition. URL plugin
    // writes `state.context.url.hash = newHash` + `hashChanged = true` in
    // its `onTransitionSuccess` claim.
    const opts: HashAwareNavigationOptions = {
      hash: newHash,
      replace: true,
      force: true,
      hashChange: true,
    };

    // Self-emit guard (RFC §5.2): set synchronously around our own
    // `router.navigate()` so the `router.subscribe` callback skips the
    // cooldown setup for spy-emitted transitions — otherwise spy would
    // rate-limit itself to ≤ 2 emits/s, contradicting the ≤ 10/s benchmark
    // target. Test coupling (Q8): preserve exact `.catch(noop).finally(reset)`
    // chain — migrating to `try/finally` over `await router.navigate(...)`
    // changes microtask schedule and breaks "spy continues after rejection".
    selfEmitting.add(router);
    router
      // Both channels of the CURRENT state, not just the path bag (RFC-4 M2 /
      // #1548): this is a same-route re-navigation to move the hash, so
      // whatever query the user is already looking at has to survive it.
      // Passing `undefined` in slot 3 dropped it — scrolling a page at
      // `/docs?tab=api` silently rewrote the URL to `/docs`. Options stay at
      // slot 4.
      .navigate(state.name, state.params, state.search, opts)
      .catch(() => {
        // Fire-and-forget — suppress expected rejections (concurrent
        // navigate, router stopped, etc.) consistent with `<Link>` adapter
        // patterns.
      })
      .finally(() => {
        selfEmitting.delete(router);
      });
  };

  const question = createContainerQuestion(options, observers, isStopped);

  // Spy's own emits are distinguished via the synchronous `selfEmitting` mark
  // (see `flush`).
  const unsubscribeRouter = router.subscribe(({ route, previousRoute }) => {
    if (selfEmitting.has(router) || silenced) {
      return;
    }

    if (previousRoute && !hasSamePath(route, previousRoute)) {
      leaveContainer(observers.box);
    }

    commitsAhead += 1;
    (onShown ?? lookNow)(() => {
      commitsAhead -= 1;

      if (destroyed) {
        return;
      }

      observers.turnPage();

      // The commit that ends hydration belongs to the opening of the page (#3234).
      if (previousRoute && !completesHydration(route)) {
        place.follow(route, previousRoute);
      } else {
        place.meet(route);
      }

      question.ask();
      debouncer.goOn();
    });
  });

  const unsubscribeTransition = transitionSource.subscribe(debouncer.goOn);

  // The router refuses a link to where it is, and the page goes there all the
  // same: the browser takes it, or a handler of the app does.
  const onClick = (event: Event): void => {
    if (
      !isStopped() &&
      event
        .composedPath()
        .some(
          (node) => (node as Partial<HTMLAnchorElement>).href === location.href,
        )
    ) {
      place.again();
    }
  };

  globalThis.addEventListener("click", onClick, { capture: true });

  const opened = router.getState();

  if (opened && !isStopped()) {
    place.meet(opened);
  }

  question.ask();

  return {
    askContainer: question.ask,
    destroy(): void {
      // No `if (destroyed) return` idempotency guard: every subsystem teardown
      // below is itself idempotent (null-guarded timers, `set.delete` on the
      // router unsubscribe, spec-idempotent `IntersectionObserver.disconnect`),
      // and `destroy()` is not a hot path — so a redundant guard would only add
      // an unreachable branch. `destroyed = true` is still set to gate any
      // late-arriving callback of the IO, the router or a click.
      destroyed = true;

      unsubscribeRouter();
      unsubscribeTransition();
      globalThis.removeEventListener("click", onClick, { capture: true });

      question.destroy();
      place.destroy();
      observers.destroy();
      debouncer.destroy();
      detector.destroy();
    },
  };
}
