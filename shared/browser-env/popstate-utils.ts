import { adoptChannel } from "@real-router/core/utils";

import { readPosition } from "./history-position";
import { isStateStrict as isState } from "./state-guard";

import type { Browser } from "./types.js";
import type { State, Params, SearchParams } from "@real-router/core";
import type { PluginApi } from "@real-router/core/api";

/**
 * The state a popstate event restores, when this plugin recorded the entry it
 * lands on.
 *
 * `history.state` in the shape browser-plugin and hash-plugin write —
 * `{ name, params, search, path }` — is the source of truth: `api.makeState`
 * builds a full `State` of it, which the caller hands to
 * `api.navigateToState(state, opts)`, and no callback of the route runs (#525).
 * Its `transition` and `context` are placeholders the navigation replaces.
 *
 * `undefined` for any other entry: a URL typed by hand, an entry another
 * script wrote, and a `hashchange`, which carries no history `state` (#759).
 * The address is then the source of truth, and `api.readPath` reads it.
 */
export function getRouteFromEvent(
  evt: PopStateEvent | HashChangeEvent,
  api: PluginApi,
): State | undefined {
  const raw: unknown = "state" in evt ? evt.state : undefined;

  // ⚑ ONE read per member, and the snapshot is what gets both VALIDATED and
  // COMMITTED (#1837). Reading each member twice — once through `isState`, once
  // again building the `makeState` arguments — lets an entry that answers
  // differently between them have the guard's verdict describe one state while
  // the router commits another. Measured with a drifting payload: the guard
  // approved `users.view` / `/users/view/1` and `home` / `/TOTALLY/OTHER`
  // landed.
  //
  // ⚠ Reachability, stated rather than implied: a real browser runs
  // StructuredSerializeForStorage on `pushState`, so a genuine `history.state`
  // comes back plain and cannot drift. It is reachable from a SYNTHETIC
  // `PopStateEvent` and under jsdom, which stores the entry by identity — the
  // same reachability as the accessor escape the guard's boundary closes, and
  // the reason both are closed together rather than one of them.
  //
  // The snapshot is itself a read, so it sits inside a `try`: a throwing
  // accessor here leaves the address to be read, as an unreadable entry does,
  // instead of escaping into the handler.
  let snapshot: unknown = raw;

  if (raw !== null && typeof raw === "object") {
    const entry = raw as Record<string, unknown>;

    try {
      snapshot = {
        name: entry.name,
        // ⚠ SHAPE-PRESERVING, which is why this is `adoptChannel` and not a
        // spread. `isStateStrict` screens both bags by VALUE, so the guard walks
        // the caller's object and `makeState` walks it again; a key inside
        // either could answer one thing to the verdict and another to the
        // commit. An unconditional copy would also turn every shape the guard
        // exists to refuse into an acceptable one — the laundering the
        // registration walk met in #2139. `restore-nested-read-once-2141` owns
        // the row per refused shape.
        params: adoptChannel(entry.params as Record<string, unknown>),
        search: adoptChannel(entry.search as Record<string, unknown>),
        path: entry.path,
      };
    } catch {
      snapshot = undefined;
    }
  }

  if (isState(snapshot)) {
    // Restore the query channel too (RFC-4 M2 / #1548). Entries written before
    // M2 have no `search` — `makeState` reuses the frozen empty bag for them.
    return api.makeState(
      snapshot.name,
      snapshot.params,
      snapshot.search,
      snapshot.path,
    );
  }

  return undefined;
}

/**
 * Updates browser state (pushState or replaceState)
 *
 * @param state - Router state
 * @param url - URL to set
 * @param replace - Whether to replace instead of push
 * @param browser - Browser API instance
 */
export function updateBrowserState(
  state: State,
  url: string,
  replace: boolean,
  browser: Browser,
): void {
  const historyState = {
    name: state.name,
    params: state.params,
    // Persist the query channel so a popstate/refresh restores it (RFC-4 M2).
    search: state.search,
    path: state.path,
  };

  if (replace) {
    browser.replaceState(historyState, url);
  } else {
    browser.pushState(historyState, url);
  }
}

/**
 * Creates a `updateBrowserState` closure that reuses a single mutable buffer
 * across calls instead of allocating a fresh `{ name, params, search, path }`
 * object per push/replace.
 *
 * Why: the plugin writes through `withEntryPositions`, which hands the History
 * API a copy, so no entry holds the buffer and it can be overwritten before
 * the next call (#2741). That copy is the one allocation per write.
 *
 * Each plugin instance must own its own buffer (do not share across plugins).
 */
export function createUpdateBrowserState(): (
  state: State,
  url: string,
  replace: boolean,
  browser: Browser,
) => void {
  const buffer = {
    name: "",
    params: {} as Params,
    search: {} as SearchParams,
    path: "",
  };

  return (state, url, replace, browser) => {
    buffer.name = state.name;
    buffer.params = state.params;
    buffer.search = state.search;
    buffer.path = state.path;

    if (replace) {
      browser.replaceState(buffer, url);
    } else {
      browser.pushState(buffer, url);
    }
  };
}

/**
 * True when a popstate-success `replaceState` would be a value-level no-op and
 * can be skipped to avoid a redundant `updateForSameDocumentNavigation` Blink
 * event on back/forward (#1353).
 *
 * On a back/forward to an entry the plugin itself recorded, the browser has
 * ALREADY restored the identical `{name, params, search, path}` into
 * `history.state` and the matching URL before firing popstate — re-writing
 * them costs a full Blink history event for zero value change.
 *
 * Returns `false` (→ keep the write) for every divergence that makes the write
 * load-bearing, so the correctness cases stay covered:
 *   - redirect            → resolved name/params differ from the restored entry
 *   - path normalization  → resolved path differs (e.g. trailing slash)
 *   - corrupted / missing `history.state` → fails `isState`
 *   - an entry with no position → the write stamps one (#2740)
 *   - custom `Browser` without a state reader → `getState` absent (opt-in)
 *
 * URL equality is not re-checked: the resolved path is compared directly, and
 * the popstate fragment is sampled FROM the live location, so the committed URL
 * already matches by construction. The deferred-popstate replay (#757) is
 * unaffected too — it reads the event's own snapshotted state/location, never
 * the live entry this write would commit.
 */
export function canSkipPopstateHistoryWrite(
  toState: State,
  browser: Browser,
  areStatesEqual: (
    state1: State,
    state2: State,
    ignoreQueryParams: boolean,
  ) => boolean,
): boolean {
  if (!browser.getState) {
    return false;
  }

  const live = browser.getState();

  if (
    !isState(live) ||
    live.path !== toState.path ||
    readPosition(live) === undefined
  ) {
    return false;
  }

  // A history entry written before the M2 search channel existed (#1548) is a
  // structurally-valid State WITHOUT `search` — `isState` accepts it (query is
  // optional for backward-compat, matching `getRouteFromEvent`), but
  // `areStatesEqual` reads both channels and throws on a missing one. Backfill
  // the empty query bag so a back/forward to a legacy entry compares (and can
  // skip) instead of crashing the popstate handler.
  // ⚑ `isState` now promises a RESTORABLE ENTRY, not a full `State` (#1838) —
  // it validates `name` / `path` / `params`, plus `search` / `transition` /
  // `context` WHEN PRESENT, and a history entry may legitimately carry none of
  // the last three. The cast below is therefore what it always was in fact, and
  // is now honest about it: `areStatesEqual` reads `name`, `params` and (when
  // not ignoring the query channel) `search`, and never touches `transition` or
  // `context` — checked in `StateNamespace.areStatesEqual`.
  const liveState = (
    (live as Partial<State>).search === undefined
      ? { ...live, search: {} }
      : live
  ) as State;

  return areStatesEqual(toState, liveState, false);
}
