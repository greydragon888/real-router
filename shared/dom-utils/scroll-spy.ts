import { getTransitionSource } from "@real-router/sources";

import { completesHydration } from "./page-load.js";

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
 * `createObserverPair`, `createNamedPlace`). The main `createScrollSpy` wires
 * them together around the shared `silenced` / `destroyed` flags and the
 * `flush()` emit logic. Each subsystem owns its state + cleanup;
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
   * Lazy getter for the scrollable container. Consulted at creation and
   * re-consulted on every reconcile (DOM mutation), so a container that
   * MOUNTS or CHANGES after the spy is created is honoured: the
   * `IntersectionObserver` root and `MutationObserver` target — both immutable
   * once constructed — are rebuilt to match (#780). `null` (or a missing
   * getter) falls back to the window viewport (`root: null` on the
   * `IntersectionObserver`).
   */
  scrollContainer?: (() => HTMLElement | null) | undefined;
}

export interface ScrollSpy {
  /** Tear down observer + listeners. Idempotent. */
  destroy: () => void;
}

const NOOP_INSTANCE: ScrollSpy = Object.freeze({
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

const pathnameOf = ({ path }: State): string => path.split("?", 1)[0];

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
   * The anchor of the section that has taken over from `current` since the last
   * look, if any has. `current` is `null` when the address names no place on the
   * page.
   */
  pick: (current: Element | null) => Element | undefined;
  /** True when a resolved container has since detached from the DOM (#1216). */
  isContainerDetached: () => boolean;
  /** Re-resolve the container + re-observe matches (rebuilds the pair on change). */
  reconcile: () => void;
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

const isRendered = (element: Element): boolean =>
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
  selector: string,
  rootMargin: string,
  getContainer: () => HTMLElement | null,
  onIntersection: () => void,
  onReady: () => void,
  onInvalidSelector: () => void,
  isStopped: () => boolean,
): ObserverPair => {
  // The anchors on the page, and whether each is in the zone, by the last report
  // of the browser. It reports an anchor in the first frame after `observe()`, and
  // then its changes only (W3C IO, "Run the Update Intersection Observations
  // Steps").
  const observed = new Map<Element, boolean | undefined>();
  // Where the zone is, by the last report: the window may have changed since the
  // one before it.
  let zone = UNKNOWN_ZONE;
  // What the spy has seen at the last look, and on which page. It keeps no page
  // that has left.
  let seen = new WeakMap<Element, Sight>();
  let seenOn = "";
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

  // Build (and rebuild) the IntersectionObserver for a given root. A root is
  // immutable once its IO is constructed, so `reconcile` recreates the IO via
  // this same factory when the resolved container changes (#780) — one
  // definition, two call sites.
  const makeIo = (container: HTMLElement | null): IntersectionObserver =>
    new IntersectionObserver(handleIntersection, {
      root: container,
      rootMargin,
      threshold: 0,
    });

  // Container the IntersectionObserver root + MutationObserver target are
  // built with. Both are immutable once the observer is constructed (W3C), so
  // a `scrollContainer` that resolves to a different element after creation —
  // most importantly one that MOUNTS after the spy starts (Angular wires the
  // spy at bootstrap, before any component renders; a docs route's container
  // mounts on navigation) — is only honoured by rebuilding the pair in
  // `reconcile`. Tracked here so `reconcile` can compare on every run (#780).
  let observerContainer = getContainer();

  let io = makeIo(observerContainer);

  /** `gone` is what the spy has seen of the anchors that have left, by `id`. */
  const observeMatches = (gone: Map<string, Sight[]>): void => {
    const scope = getContainer() ?? document;
    let candidates: NodeListOf<Element>;

    try {
      candidates = scope.querySelectorAll(selector);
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

      // No address can name it.
      if (!id) {
        continue;
      }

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

  // MutationObserver init — reused when the observer is re-pointed at a new
  // container in `reconcile`. `childList: true, subtree: true` catches
  // structural changes; `attributes: true, attributeFilter: ["id"]` catches
  // anchor id renames (typical for client-rendered docs). The MO targets the
  // scroll container (or document.body for the window viewport).
  const MUTATION_OBSERVE_INIT: MutationObserverInit = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["id"],
    attributeOldValue: true,
  };

  // Null-then-assigned — the same forward-reference idiom as `flush` in the
  // main scope. `reconcile` re-points it on a container change, so it must be
  // in scope above its assignment; it is non-null by the time any async
  // mutation callback (or `reconcile`) runs.
  let mo: MutationObserver | null = null;

  const reconcile = (): void => {
    const gone = new Map<string, Sight[]>();

    // Drop observed elements that left the DOM. Avoids observer holding
    // strong refs to detached nodes, and keeps them from being picked.
    for (const element of observed.keys()) {
      if (element.isConnected) {
        continue;
      }

      const { id } = element;
      const sight = seen.get(element);

      // On another page the same `id` names another section.
      if (sight && location.pathname === seenOn) {
        gone.set(id, [...(gone.get(id) ?? []), sight]);
      }

      io.unobserve(element);
      observed.delete(element);
    }

    // Honour a container that mounted (or changed) after construction (#780).
    // The IntersectionObserver root and MutationObserver target cannot be
    // mutated in place, so rebuild the pair under the new container.
    // `observeMatches` below re-populates `observed` from the new container's
    // scope, and the stale reports (computed against the old root's geometry) are
    // dropped. A page may be drawn anew together with its container: the sections
    // in `gone` are the same.
    const nextContainer = getContainer();

    if (nextContainer !== observerContainer) {
      observerContainer = nextContainer;

      io.disconnect();
      io = makeIo(nextContainer);
      observed.clear();
      seen = new WeakMap();

      mo?.disconnect();
      mo?.observe(nextContainer ?? document.body, MUTATION_OBSERVE_INIT);
    }

    observeMatches(gone);
  };

  const endWait = (): void => {
    if (lastFrame !== null) {
      cancelAnimationFrame(lastFrame);
      lastFrame = null;
    }
  };

  /** Reconciles now if the page has changed. */
  const catchUp = (): void => {
    if (mutationTimer !== null) {
      clearTimeout(mutationTimer);
      mutationTimer = null;
      reconcile();
    }
  };

  const look = (): Sight[] => {
    catchUp();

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
    seenOn = location.pathname;

    return sights;
  };

  observeMatches(new Map());

  mo = new MutationObserver((records) => {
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

  mo.observe(observerContainer ?? document.body, MUTATION_OBSERVE_INIT);

  return {
    awaitReports(): boolean {
      const isOver = lastFrame !== null;

      endWait();
      catchUp();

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
    pick(current): Element | undefined {
      const before = seen;
      const isAnchor = current !== null && observed.has(current);
      const now = look().filter(
        // A box around the current section is none that the reader comes to.
        ({ anchor }) => !isAnchor || !isAround(anchor, current),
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
      return next ?? (current ? undefined : pickTopmost(inZone, zone));
    },
    // #1216: the MutationObserver is pointed at the container's OWN subtree, so
    // the container's removal (a mutation of its PARENT) is invisible — reconcile
    // never fires on it and a remounted container is never re-observed. Expose a
    // detach check + reconcile so the router.subscribe callback can re-resolve on
    // navigation (exactly when route-tied containers mount/die). When
    // `observerContainer` is null the MO already watches `document.body`, which
    // sees container mounts directly — so only a resolved-then-detached container
    // needs this nav-time nudge.
    isContainerDetached: (): boolean =>
      observerContainer !== null && !observerContainer.isConnected,
    reconcile,
    look,
    scrollsAnchors: (box: Element): boolean =>
      box.scrollTop > 0 &&
      [...observed.keys()].some(
        (element) => box !== element && box.contains(element),
      ),
    destroy(): void {
      io.disconnect();
      mo.disconnect();

      if (mutationTimer !== null) {
        clearTimeout(mutationTimer);
        mutationTimer = null;
      }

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
  /** The element that the address names. */
  find: () => Element | null;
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
  /** The section in the zone is the current one now, and the spy writes its `hash`. */
  passTo: (hash: string) => void;
  destroy: () => void;
}

const rootBox = (): Element =>
  document.scrollingElement ?? document.documentElement;

const px = (length: string): number => Number(length.replace("px", "")) || 0;

/** The element a hash names. A page kept alive beside this one has its own. */
const findRendered = (hash: string): Element | null => {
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
  getContainer: () => HTMLElement | null,
  observers: ObserverPair,
  judgeSoon: () => void,
): NamedPlace => {
  let page: Whereabouts = "away";
  // What has scrolled since the navigation.
  let scroller: Element | null = null;
  // How far up the page has gone since then, when the address names no place.
  let highest = Number.POSITIVE_INFINITY;
  let rest: Position = { offset: 0, room: 0, at: 0, isOnScreen: false };
  // Nothing has scrolled since the navigation, and the page is not at the place.
  let isOverdue = false;

  const addressed = (): string => hashOf(router.getState() ?? {});

  const findPlace = (): Element | null => findRendered(addressed());

  // At the very top it is as if nothing had: an app may take the page there
  // first, and then to the place.
  const hasScrolled = (): boolean =>
    scroller !== null && scroller.scrollTop !== 0;

  const measure = (place: Element): Position => {
    const box = place.getBoundingClientRect();
    const view = getContainer()?.getBoundingClientRect() ?? {
      top: 0,
      right: innerWidth,
      bottom: innerHeight,
      left: 0,
    };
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
      isOnScreen: isIn(box, view),
    };
  };

  // Where `scrollIntoView()` and a fragment take the page, or as near to it as
  // it goes.
  const isRightAt = (place: Element): boolean => {
    const root = rootBox();
    const box = scroller ?? getContainer() ?? root;
    const edge = box === root ? 0 : box.getBoundingClientRect().top;
    const gap =
      place.getBoundingClientRect().top -
      edge -
      px(getComputedStyle(place).scrollMarginTop) -
      px(getComputedStyle(box).scrollPaddingTop);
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
    rest = measure(place);
    isOverdue = !hasScrolled();
    listen();
    observers.look();
  };

  /** Whether the page, now at rest, has come to the place. */
  const arrive = (place: Element): boolean => {
    const isHere =
      isRightAt(place) ||
      (page === "asked" && (!hasScrolled() || measure(place).isOnScreen));

    if (isHere) {
      settle(place);
    }

    return isHere;
  };

  const cooldown = createCooldown(() => {
    const place = findPlace();

    if (place && arrive(place)) {
      return;
    }

    if (place) {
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
    spent.set(router, addressed());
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
    box === (getContainer() ?? rootBox()) || observers.scrollsAnchors(box);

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
        ask(getContainer() ?? rootBox());
      }
    },
    follow(route, previousRoute): void {
      const isHashNew = getUrlContext(route)?.hashChanged === true;
      const isSamePage = pathnameOf(route) === pathnameOf(previousRoute);

      // An app that replaces the query goes on with the same visit.
      if (!isHashNew && isSamePage && isRewritten(route)) {
        return;
      }

      // A hash that stays in the address names the place still, unless the
      // reader has left it, or a link has led to another page.
      const isNamed =
        hashOf(route) !== "" &&
        (isHashNew || (page !== "away" && (isSamePage || isReplace(route))));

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
    passTo(hash): void {
      destroy();
      spent.set(router, hash);
    },
    destroy,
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

  // An empty selector is the documented opt-out (RFC §5.4); the adapters
  // create no spy for it.
  const { selector } = options;

  const rootMargin = options.rootMargin ?? DEFAULT_ROOT_MARGIN;
  const getContainer = options.scrollContainer;
  const resolveContainer = (): HTMLElement | null => getContainer?.() ?? null;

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
    selector,
    rootMargin,
    resolveContainer,
    debouncer.schedule,
    judge,
    () => {
      if (silenced) {
        return;
      }

      silenced = true;

      console.warn(
        `[real-router] scroll-spy: invalid selector "${selector}". Disabling.`,
      );
    },
    isStopped,
  );

  const place = createNamedPlace(
    router,
    resolveContainer,
    observers,
    debouncer.restart,
  );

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

    // So does the end of this one.
    if (place.isAwaited) {
      return;
    }

    if (place.isCurrent()) {
      observers.look();

      return;
    }

    // With no anchor in the zone the last hash stays (RFC §10 #5).
    const newHash = observers.pick(place.find())?.id;

    if (!newHash || newHash === hashOf(state)) {
      return;
    }

    place.passTo(newHash);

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

  // Spy's own emits are distinguished via the synchronous `selfEmitting` mark
  // (see `flush`).
  const unsubscribeRouter = router.subscribe(({ route, previousRoute }) => {
    if (selfEmitting.has(router) || silenced) {
      return;
    }

    commitsAhead += 1;
    (onShown ?? lookNow)(() => {
      commitsAhead -= 1;

      if (destroyed) {
        return;
      }

      // #1216: a route-tied scroll container may have unmounted since the last
      // navigation. The container-scoped MutationObserver can't observe its own
      // removal (a mutation of its parent), so re-resolve + re-observe here —
      // navigation is exactly when such containers mount / die.
      if (observers.isContainerDetached()) {
        observers.reconcile();
      }

      // The commit that ends hydration belongs to the opening of the page (#3234).
      if (previousRoute && !completesHydration(route)) {
        place.follow(route, previousRoute);
      } else {
        place.meet(route);
      }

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

  return {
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

      place.destroy();
      observers.destroy();
      debouncer.destroy();
      detector.destroy();
    },
  };
}
