import { errorCodes, RouterError, UNKNOWN_ROUTE } from "@real-router/core";

import { distanceBetween, readPosition } from "./history-position.js";
import { watchNewerNavigations } from "./newer-navigations.js";
import { getRouteFromEvent, updateBrowserState } from "./popstate-utils.js";
import { encodeHashFragment, normalizeHashInput } from "./url-context.js";

import type { EntryPosition, EntryPositions } from "./history-position.js";
import type { NewerNavigations } from "./newer-navigations.js";
import type { Browser, SharedFactoryState } from "./types.js";
import type {
  NavigationOptions,
  PathReading,
  Plugin,
  Router,
  State,
} from "@real-router/core";
import type { PluginApi } from "@real-router/core/api";

const isPopstate = (
  evt: PopStateEvent | HashChangeEvent,
): evt is PopStateEvent => "state" in evt;

/**
 * Navigation options used by the popstate handler to trigger a
 * router.navigate() call from a back/forward event. `source` identifies
 * the origin of the transition to downstream context consumers;
 * `replace: true` keeps the history stack in sync with the browser.
 */
export interface PopstateTransitionOptions {
  source: string;
  replace: true;
  forceDeactivate?: boolean;
}

export interface PopstateHandlerDeps {
  router: Router;
  api: PluginApi;
  browser: Browser;
  transitionOptions: PopstateTransitionOptions;
  loggerContext: string;
  /**
   * Path to URL — the plugin's own base prefixing, and NOTHING that re-derives
   * the path. It is handed `currentState.path`, which the pipeline already
   * canonicalised; the same shape `createReplaceHistoryState` takes (#2087).
   *
   * ⚠ **One argument, because a slot is a place to reslot (#1586).** `{ hash }`
   * is structurally a `SearchParams`, so a name-based dep whose arity drifts
   * from the injected builder's accepts the call, lands the fragment in the
   * query slot and loses both. A `path` has no slots.
   */
  pathToUrl: (path: string) => string;
  /**
   * The URL fragment, for a plugin that tracks it apart from the route (#532).
   * hash-plugin, where `#` is the route delimiter, wires none, and its
   * traversals carry no fragment options.
   */
  fragment?: {
    /** Decoded hash of the browser location (no leading "#"). */
    readonly read: () => string;
    /**
     * Decoded hash the router published with its state
     * (`state.context.url.hash`): a traversal to another fragment of the
     * router's path adds `force: true, hashChange: true` to pass SAME_STATES.
     */
    readonly published: () => string;
  };
  /**
   * The positions the plugin's writes stamp — the same object its `browser`
   * was wrapped with by `withEntryPositions`. A refused traversal returns to
   * the entry it started from through them (#2740); without them it rewrites
   * the entry the browser landed on.
   */
  positions?: EntryPositions;
}

/**
 * The fragment a traversal reached, read when its event fired (#1210), with
 * the reader of the one the router published.
 */
interface FragmentRead {
  readonly hash: string;
  readonly published: () => string;
}

/**
 * Hash augmentation for popstate-driven navigateToState (#532).
 * Returns a partial options object that the caller spreads on top of
 * `deps.transitionOptions`. A handler wired without `fragment` (hash-plugin)
 * reads none, and contributes no hash options.
 */
function resolveHashOptions(
  router: Router,
  matchedPath: string,
  fragment: FragmentRead | undefined,
): { hash?: string; force?: true; hashChange?: true } {
  if (fragment === undefined) {
    return {};
  }

  const hashChange =
    fragment.hash !== fragment.published() &&
    router.getState()?.path === matchedPath;

  return hashChange
    ? { hash: fragment.hash, force: true, hashChange: true }
    : { hash: fragment.hash };
}

/** Core's answer for the page it shows: the entry gets that page's state. */
function refuseAsShown(): Promise<State> {
  return Promise.reject(new RouterError(errorCodes.SAME_STATES));
}

/**
 * The popstate listener, plus the two pieces of its state that outlive a
 * single event: the slot holding an event queued behind an in-flight
 * transition, and the wait of a traversal a newer navigation cancelled until
 * that navigation ends (#2802).
 *
 * ⚠ Zero listeners is not an empty queue. The in-flight transition's `finally`
 * drains this slot unconditionally, so a queued event outlives teardown unless
 * a lifecycle empties it through {@link PopstateHandler.discard} (#1922).
 */
export interface PopstateHandler {
  (evt: PopStateEvent | HashChangeEvent): void;

  /**
   * Drops an event queued behind an in-flight transition, so the transition's
   * `finally` has nothing to replay, a cancelled traversal's wait for the
   * navigation that cancelled it, so that navigation's end moves nothing
   * (#2802), and the writes a return in flight holds (#2879). Idempotent, and
   * scoped to this handler — in a factory pool each
   * plugin instance owns its own queue, so this never touches another
   * router's (#758 / #1213).
   */
  discard: () => void;
}

/** Where a traversal started: the router's entry and the state it held. */
interface TraversalStart {
  readonly position: EntryPosition | undefined;
  readonly state: State | undefined;
}

export function createPopstateHandler(
  deps: PopstateHandlerDeps,
): PopstateHandler {
  let isTransitioning = false;
  // Snapshot the route location alongside the event: a deferred popstate is
  // replayed only after the in-flight navigation's onTransitionSuccess →
  // replaceState has overwritten the live location, so re-reading it at
  // replay time would resolve the wrong target (#757).
  let deferred: {
    evt: PopStateEvent | HashChangeEvent;
    location: string;
    fragment: FragmentRead | undefined;
  } | null = null;
  // The watch the last cancelled traversal is left to: the end of the
  // navigations it watches decides that traversal (#2802). Stopping a watch
  // that has settled, or one the router refused, does nothing, so nothing
  // clears the slot.
  let waitedOn: NewerNavigations | undefined;

  function processDeferredEvent(): void {
    if (deferred) {
      const { evt, location, fragment } = deferred;

      deferred = null;
      console.warn(
        `[${deps.loggerContext}] Processing deferred popstate event`,
      );
      void onPopState(evt, location, fragment);
    }
  }

  function rollbackUrlToCurrentState(): void {
    const currentState = deps.router.getState();

    // A router whose first page did not open shows none, and has no URL of its
    // own to write (#3294).
    if (!currentState) {
      return;
    }

    // Preserve hash on rollback so guard rejection / unmatched URL on
    // popstate doesn't strip the fragment from the visible URL (#532).
    const ctxHash = (
      currentState.context as { url?: { hash?: string } } | undefined
    )?.url?.hash;
    // ⚑ The committed state's OWN path, prefixed — never a rebuild from its name
    // (#2250). `currentState` leaves the pipeline resolved, so a name-based
    // builder would run the `forwardState` seam a SECOND time on a state that
    // passed it once — the objection `createReplaceHistoryState` records one
    // file over (#2087), and here a throwing seam takes the recovery with it.
    //
    // ⚠ **The 404 arm is where the two answers differ, not merely duplicate.**
    // A state named `@@router/UNKNOWN_ROUTE` has no route to build from, so a
    // name rebuild yields the bare base while `path` still holds the address
    // that did not match. Owned by "keeps the address of a not-found the
    // router shows" in `packages/browser-plugin/tests/functional/popstate.test.ts`.
    const url = ctxHash
      ? `${deps.pathToUrl(currentState.path)}#${encodeHashFragment(
          normalizeHashInput(ctxHash),
        )}`
      : deps.pathToUrl(currentState.path);

    // ⚑ The four-channel PROJECTION, through the owner `popstate-utils`
    // exports (#1837). The committed `State` carries two more members, and
    // neither belongs in `history.state`.
    //
    // ⚠ `context` is the half that BREAKS rather than bloats: it is a public
    // plugin slot whose contents this plugin does not control, and a real
    // `replaceState` runs StructuredSerializeForStorage. A non-cloneable value
    // there throws into the empty `catch {}` around the call — the URL is not
    // rolled back, and nothing is reported.
    //
    // ⚠ No jsdom test can observe that: measured, its `replaceState` does not
    // throw on a function and hands the SAME object back from `history.state`.
    // This member's exclusion is held by review, not by the suite.
    //
    // ⚠ `transition` is per-navigation metadata about a navigation that already
    // finished; persisting it means a Back to this entry restores a
    // `transition` describing a different one.
    //
    // ⚑ `updateBrowserState` rather than a fresh inline `{ name, params,
    // search, path }`. The projection already has more than one writer —
    // `createUpdateBrowserState`'s reused buffer spells it, and so does
    // `plugin-utils`' `createReplaceHistoryState`, which writes history without
    // going through this function at all. Calling the owner is worth it because
    // every copy is a place the four channels drift apart, not because it is
    // the only writer.
    updateBrowserState(currentState, url, true, deps.browser);
  }

  /**
   * After the router refused the entry a traversal landed on: back to the
   * entry the traversal started from, every entry left where it was (#2740).
   * Without two positions of one run to measure the distance, or when the
   * browser does not travel, the entry it stands on is rewritten with the
   * router's URL instead. A navigation the router committed since the
   * traversal began owns the URL, and nothing is written.
   */
  function returnOrRollback(start: TraversalStart): void {
    if (deps.router.getState() !== start.state) {
      return;
    }

    const { positions, browser } = deps;
    const origin = start.position;

    if (positions && browser.go && origin) {
      // From where the browser stands now: a traversal queued behind the
      // refused one may have moved it further.
      const distance = distanceBetween(
        readPosition(browser.getState?.()),
        origin,
      );

      if (distance !== undefined && distance !== 0) {
        positions.returnTo(origin);

        try {
          browser.go(distance);
        } catch {
          // No traversal will arrive.
          positions.settleReturn();
          rollbackUrlToCurrentState();

          return;
        }

        // A queued event describes a traversal from an entry the browser is
        // about to leave.
        deferred = null;

        return;
      }
    }

    rollbackUrlToCurrentState();
  }

  /**
   * Whether this event belongs to the return `returnOrRollback` started. It
   * lands on the entry it was sent to, where the router already stands, and
   * the writes that waited for it run. A `hashchange` on another entry of the
   * run is the refused traversal's, past the dedup of
   * `createHashSyncLifecycle` (measured on Chromium 153 and Firefox 155). A
   * traversal that lands anywhere else is taken as one of its own — the user's,
   * or one the browser made in place of the return. It decides, and those
   * writes are dropped.
   */
  function belongsToReturn(evt: PopStateEvent | HashChangeEvent): boolean {
    const { positions, browser } = deps;

    if (positions?.awaited === undefined) {
      return false;
    }

    const distance = distanceBetween(
      readPosition(browser.getState?.()),
      positions.awaited,
    );

    if (distance === 0) {
      positions.settleReturn();

      return true;
    }

    if (distance !== undefined && !isPopstate(evt)) {
      return true;
    }

    positions.abandonReturn();

    return false;
  }

  /**
   * After a traversal that failed; what there is to say of the failure itself
   * is said by then. A refusal returns to the entry the traversal started from.
   * A cancellation waits for the navigations the router announced while the
   * traversal ran to end: one that commits owns the URL, and with none — a
   * guard's quiet cancel (#2796), or a newer one refused or cancelled in turn
   * (#2802) — the traversal returns as a refused one does. `SAME_STATES` (URL
   * and state agree) refuses nothing, and only resyncs the entry the browser
   * stands on; so does a cancellation under a router that refused the watch.
   */
  function recover(
    error: unknown,
    start: TraversalStart,
    newer: NewerNavigations,
  ): void {
    const returnToStart = (): void => {
      returnOrRollback(start);
    };

    const code = error instanceof RouterError ? error.code : undefined;

    if (
      code === errorCodes.TRANSITION_CANCELLED &&
      leaveToNewer(newer, returnToStart)
    ) {
      return;
    }

    reportingFailure(
      code === errorCodes.SAME_STATES ||
        code === errorCodes.TRANSITION_CANCELLED
        ? rollbackUrlToCurrentState
        : returnToStart,
    );
  }

  /**
   * Leaves a cancelled traversal to the navigations the router announced
   * while it ran — `decide` runs once a look finds none of them running — and
   * answers whether the router let the plugin watch them.
   */
  function leaveToNewer(newer: NewerNavigations, decide: () => void): boolean {
    waitedOn = newer;

    return newer.whenSettled(() => {
      reportingFailure(decide);
    });
  }

  /** Safari refuses a burst of history writes, for one, and the URL stays. */
  function reportingFailure(write: () => void): void {
    try {
      write();
    } catch (error) {
      reportOwnFailure(error);
    }
  }

  /** A failure of the handler itself: core reports those of its navigation. */
  function reportOwnFailure(error: unknown): void {
    console.error(
      `[${deps.loggerContext}] Critical error in onPopState`,
      error,
    );
  }

  function optionsFor(
    path: string,
    fragment: FragmentRead | undefined,
  ): NavigationOptions {
    return {
      ...deps.transitionOptions,
      ...resolveHashOptions(deps.router, path, fragment),
    };
  }

  /**
   * Shows the not-found page for an entry that recorded one, at the address the
   * browser shows, and leaves the page the router shows there in place (#1448).
   * What the 404 door throws rejects.
   */
  function restoreNotFound(path: string): Promise<State> {
    return new Promise((resolve) => {
      const shown = deps.router.getState();

      resolve(
        shown?.name === UNKNOWN_ROUTE && shown.path === path
          ? shown
          : deps.router.navigateToNotFound(path),
      );
    });
  }

  /**
   * The navigation of an address that could not be read, which rejects. A call
   * core refuses, from inside a router notification, takes the refusal of the
   * address with it, so the line is written here.
   */
  function refuse(reading: PathReading, refused: Error): Promise<State> {
    // eslint-disable-next-line sonarjs/no-try-promise -- the try captures the SYNC throw alone; the caller awaits the navigation
    try {
      return reading.navigate();
    } catch (error) {
      reportOwnFailure(refused);

      throw error;
    }
  }

  /**
   * Whether an event at the address of the page the router shows leaves that
   * page alone, though the entry records another one or the address opens it:
   * the 404 a page showed in its place, the parent of an index route (#3320).
   * It is a Back or a Forward between the entries of the address, a dialog's
   * among them, or a link to the fragment the page has.
   *
   * ⚑ A link to the address asks for the page it opens. One loads the document
   * under browser-plugin. Under hash-plugin it is a `popstate` with a null
   * state, which Firefox does not fire. A step onto an entry another script
   * wrote with a null state looks the same, so the address decides there too.
   */
  function keepsPage(
    opens: State,
    arrivedState: unknown,
    fragment: FragmentRead | undefined,
  ): boolean {
    const shown = deps.router.getState();

    return (
      shown?.path === opens.path &&
      shown.name !== opens.name &&
      (fragment === undefined
        ? arrivedState !== null
        : fragment.hash === fragment.published())
    );
  }

  /**
   * The navigation an event leads to. The page an entry of this plugin recorded
   * is restored with no callback of a route; core reads any other address. A
   * step within the address of the page shown leads to none.
   *
   * ⚑ The not-found page is restored without a look at its address: an
   * application shows one at a route's address too, for a record its API does
   * not have, and the address would open the route.
   *
   * ⚑ With `allowNotFound: false` a recorded not-found page is not restored,
   * and its address is read (#1837). Under `true` this plugin writes one for
   * every unmatched URL: turn the option off in the next deploy, and Back to
   * that entry has to report `ROUTE_NOT_FOUND`, not commit the page the option
   * now forbids.
   */
  function enter(
    evt: PopStateEvent | HashChangeEvent,
    arrivedState: unknown,
    location: string,
    fragment: FragmentRead | undefined,
  ): Promise<State> {
    const recorded = getRouteFromEvent(evt, deps.api);

    if (
      recorded !== undefined &&
      (recorded.name !== UNKNOWN_ROUTE || deps.api.getOptions().allowNotFound)
    ) {
      if (keepsPage(recorded, arrivedState, fragment)) {
        return refuseAsShown();
      }

      return recorded.name === UNKNOWN_ROUTE
        ? restoreNotFound(location)
        : deps.api.navigateToState(
            recorded,
            optionsFor(recorded.path, fragment),
          );
    }

    const reading = deps.api.readPath(location);
    const { state, refused } = reading;

    if (refused !== undefined) {
      return refuse(reading, refused);
    }

    // The not-found page is a commit without a transition, which takes no
    // options.
    if (state === undefined || state.name === UNKNOWN_ROUTE) {
      return reading.navigate();
    }

    return keepsPage(state, arrivedState, fragment)
      ? refuseAsShown()
      : reading.navigate(optionsFor(state.path, fragment));
  }

  async function onPopState(
    evt: PopStateEvent | HashChangeEvent,
    location: string,
    fragment: FragmentRead | undefined,
  ): Promise<void> {
    if (belongsToReturn(evt)) {
      return;
    }

    if (isTransitioning) {
      console.warn(
        `[${deps.loggerContext}] Transition in progress, deferring popstate event`,
      );
      deferred = { evt, location, fragment };

      return;
    }

    isTransitioning = true;
    // The browser has left the entry a cancelled traversal reached, and this
    // traversal's own end decides.
    waitedOn?.stop();

    // Where the traversal started: the router's entry, and its state there.
    const start: TraversalStart = {
      position: deps.positions?.current,
      state: deps.router.getState(),
    };
    // The entry this traversal arrived at: the event's own state, since the
    // browser may have moved on by the time the transition lands (#757). A
    // `hashchange` carries none — its entry is the one the browser stands on.
    const arrivedState = isPopstate(evt)
      ? (evt.state as unknown)
      : deps.browser.getState?.();
    // The router now stands on the entry the traversal reached; a write skipped
    // as a no-op (#1353) did not record it.
    const adoptLanded = (): void => {
      deps.positions?.adopt(arrivedState);
    };
    const newer = watchNewerNavigations(deps.api);

    deps.positions?.arrive(arrivedState);

    // Whether the navigation has begun: core reports what it fails with.
    let navigating = false;

    try {
      const navigation = enter(evt, arrivedState, location, fragment);

      navigating = true;
      await navigation;
      adoptLanded();
    } catch (error) {
      if (!navigating && !(error instanceof RouterError)) {
        reportOwnFailure(error);
      }

      recover(error, start, newer);
    } finally {
      // A cancelled traversal's watch outlives it, until the newer
      // navigation's end decides it.
      if (waitedOn !== newer) {
        newer.stop();
      }

      deps.positions?.depart();
      isTransitioning = false;
      processDeferredEvent();
    }
  }

  // Snapshot the location AND fragment the instant the event fires — before any
  // in-flight navigation can overwrite them via replaceState (#757 for the
  // path/query location; #1210 for the fragment). A deferred replay must resolve
  // the target the event referred to, not the live URL a since-committed
  // in-flight navigation rewrote.
  const handler: PopstateHandler = (evt: PopStateEvent | HashChangeEvent) => {
    const { fragment } = deps;

    void onPopState(
      evt,
      deps.browser.getLocation(),
      fragment && { hash: fragment.read(), published: fragment.published },
    );
  };

  handler.discard = () => {
    deferred = null;
    waitedOn?.stop();
    deps.positions?.abandonReturn();
  };

  return handler;
}

export interface PopstateLifecycleDeps {
  browser: Browser;
  shared: SharedFactoryState;
  handler: PopstateHandler;
  cleanup: () => void;
}

export function createPopstateLifecycle(
  deps: PopstateLifecycleDeps,
): Pick<Plugin, "onStart" | "onStop" | "teardown"> {
  // Captured at onStart so onStop/teardown clear the shared slot ONLY while we
  // still own it. In a factory pool a later router's onStart replaces the slot
  // (last-wins, #758); clearing it unconditionally on the earlier router's
  // stop/dispose would disconnect the LIVE router (#1213).
  let myRemover: (() => void) | undefined;

  return {
    onStart: () => {
      if (deps.shared.removePopStateListener) {
        deps.shared.removePopStateListener();
      }

      myRemover = deps.browser.addPopstateListener(deps.handler);
      deps.shared.removePopStateListener = myRemover;
    },

    onStop: () => {
      if (myRemover && deps.shared.removePopStateListener === myRemover) {
        deps.shared.removePopStateListener();
        deps.shared.removePopStateListener = undefined;
      }

      myRemover = undefined;
      // Unconditional, unlike the listener slot above: the queue is OURS in a
      // factory pool, whoever currently owns the shared listener (#1922).
      deps.handler.discard();
    },

    teardown: () => {
      if (myRemover && deps.shared.removePopStateListener === myRemover) {
        deps.shared.removePopStateListener();
        deps.shared.removePopStateListener = undefined;
      }

      myRemover = undefined;
      deps.handler.discard();
      deps.cleanup();
    },
  };
}

/**
 * Lifecycle for hash-plugin (#759): syncs the router with the URL fragment on
 * BOTH `popstate` and `hashchange`. A traversal and a fragment navigation — a
 * native anchor, `location.hash = ...` — fire the two in that order (measured
 * on Chromium 153, Firefox 155 and WebKit 26.6). browser-plugin keeps
 * `createPopstateLifecycle` (popstate only) — for it a path change is a full
 * navigation, and `hashchange` would be noise.
 *
 * Dedup: a hash-changing history traversal fires the `popstate`+`hashchange`
 * pair in ONE browser task — but a microtask checkpoint runs BETWEEN the two
 * listeners (Chromium order: `[popstate, microtask, hashchange, macrotask]`), so
 * the second still lands in the same task. Handling both double-navigates, so the
 * second of the pair is dropped. The two `saw*` flags are **type-scoped** and
 * **order-independent** — whichever of the pair arrives first is handled and
 * blocks the other, no matter which the browser fires first. They reset on a
 * **macrotask** (`setTimeout 0`), which fires AFTER the pair completes, never on
 * the microtask checkpoint mid-pair (#1228): the guard spans the whole
 * pair, distinct user gestures land in later macrotasks and are never coalesced,
 * and same-type bursts (two rapid `popstate`s → the deferred-event path) are
 * unaffected because a `popstate` only blocks a following `hashchange`, never
 * another `popstate`. A refused traversal's `hashchange` can come after the
 * reset (measured on Chromium 153 and Firefox 155): while a return travels,
 * `belongsToReturn` takes one on an entry of the return's run.
 *
 * Both listeners are stored under the single `shared.removePopStateListener`
 * slot as a combined remover, under the factory-pool last-wins cleanup (#758).
 */
export function createHashSyncLifecycle(
  deps: PopstateLifecycleDeps,
): Pick<Plugin, "onStart" | "onStop" | "teardown"> {
  let sawPopstate = false;
  let sawHashchange = false;
  let resetScheduled = false;

  // Reset on a MACROTASK, not a microtask (#1228). The pair fires in one browser
  // task, but a microtask checkpoint runs BETWEEN the two listeners — verified in
  // Chromium the order is [popstate, microtask, hashchange, macrotask]. A
  // `queueMicrotask` reset would therefore clear the flags before the pair's
  // second event, double-navigating on every hash back/forward. `setTimeout(0)`
  // fires AFTER the pair completes (same task, verified), so the guard spans the
  // whole pair; distinct gestures land in later macrotasks and are never
  // coalesced.
  const scheduleReset = (): void => {
    if (resetScheduled) {
      return;
    }

    resetScheduled = true;
    setTimeout(() => {
      sawPopstate = false;
      sawHashchange = false;
      resetScheduled = false;
    }, 0);
  };

  const onPopstate = (evt: PopStateEvent): void => {
    // The paired hashchange already handled this traversal — drop the popstate.
    if (sawHashchange) {
      return;
    }

    sawPopstate = true;
    scheduleReset();
    deps.handler(evt);
  };

  const onHashchange = (evt: HashChangeEvent): void => {
    // The paired popstate already handled this traversal — drop the hashchange.
    if (sawPopstate) {
      return;
    }

    sawHashchange = true;
    scheduleReset();
    deps.handler(evt);
  };

  // Captured at onStart so onStop/teardown clear the shared slot ONLY while we
  // still own the combined remover — a later router's onStart replaces it
  // (last-wins, #758); clearing it unconditionally on the earlier router's
  // stop/dispose disconnects the LIVE router (#1213).
  let myRemover: (() => void) | undefined;

  const removeOwnListeners = (): void => {
    if (myRemover && deps.shared.removePopStateListener === myRemover) {
      deps.shared.removePopStateListener();
      deps.shared.removePopStateListener = undefined;
    }

    myRemover = undefined;
    // Unconditional, unlike the listener slot above: the queue is OURS in a
    // factory pool, whoever currently owns the shared listener (#1922).
    deps.handler.discard();
  };

  return {
    onStart: () => {
      // Unconditional last-wins removal of whatever's installed (#758) — onStart
      // must displace the previous router regardless of ownership.
      if (deps.shared.removePopStateListener) {
        deps.shared.removePopStateListener();
      }

      const removePopstate = deps.browser.addPopstateListener(onPopstate);
      const removeHashchange = deps.browser.addHashChangeListener(onHashchange);

      myRemover = () => {
        removePopstate();
        removeHashchange();
      };
      deps.shared.removePopStateListener = myRemover;
    },

    onStop: removeOwnListeners,

    teardown: () => {
      removeOwnListeners();
      deps.cleanup();
    },
  };
}
