import { getPluginApi } from "@real-router/core/api";

import { encodeHashFragment, normalizeHashInput } from "./url-context.js";
import { buildUrl } from "./url-utils.js";

import type {
  NavigationOptions,
  Params,
  Router,
  SearchParams,
  State,
} from "@real-router/core";
import type { PluginApi } from "@real-router/core/api";

export interface LocationSource {
  getLocation: () => string;
}

/**
 * Minimal browser surface needed by `createReplaceHistoryState`.
 *
 * Both `Browser` (History API) and navigation-plugin's `NavigationBrowser`
 * (Navigation API) satisfy this structurally — the function never needs
 * `pushState`/`addPopstateListener`, only the replace path.
 */
export interface ReplaceStateBrowser {
  replaceState: (state: unknown, url: string) => void;
  getHash: () => string;
}

/**
 * Hash override option for `replaceHistoryState` (#532). Tri-state semantics:
 *   `undefined`  — preserve the current browser hash (legacy behavior, default)
 *   `""`         — explicitly clear the fragment
 *   non-empty    — explicitly set the fragment (decoded form, no leading "#")
 */
export interface ReplaceHistoryStateOptions {
  hash?: string;
}

export function createStartInterceptor(
  api: PluginApi,
  browser: LocationSource,
): () => void {
  return api.addInterceptor("start", (next, path) =>
    next(path ?? browser.getLocation()),
  );
}

// Shared `buildUrl` extension for browser-plugin and navigation-plugin.
// Composes the resolving URL door + base prefixing + tri-state hash (#532) into
// the single function the plugins register via `api.extendRouter({ buildUrl })`.
// ⚑ The door is `forwardState` + `buildPathResolved`: the chain
// `buildNavigationState` resolves — `forwardTo` and both channels (#1585 /
// #1574) — without its undeclared-key report, which a URL built for rendering
// must not raise. `createReplaceHistoryState` below writes a state, and takes
// `buildNavigationState` itself.
/** One frozen bag for the optional-slot default below, minted once. */
const NO_PARAMS: Params = Object.freeze({});

export function createPluginBuildUrl(
  router: Router,
  base: string,
): (
  route: string,
  params?: Params,
  search?: SearchParams,
  opts?: { hash?: string },
) => string {
  // Hoisted: the factory runs once per registration, and the surface is cached
  // and frozen (#1805).
  const api = getPluginApi(router);

  return (route, params, search, opts) => {
    // Search-aware buildUrl (RFC-4 M2 / #1548): the explicit query channel is
    // threaded through, so a colliding name resolves and the URL query comes from
    // the query channel alone — `search`, the route's `defaultSearch` and what a
    // `forwardState` interceptor injects. A key in `params` that names no path
    // slot prints nothing, and a declared query key there throws (below).
    // ⚑ RESOLVE, then print (#2250). This builder is what every `<Link>` in an
    // application reaches — `buildHref` prefers `router.buildUrl` and only falls
    // back to its own pair when no URL plugin is installed — so a fix that lands
    // on the fallback alone is green in tests and dead in production.
    //
    // ⚠ **The channel guard travels the other way (#1572), and that is a
    // REFUSAL this door now makes.** A route's declared query name handed in the
    // PATH bag throws here where `buildPath` answers the literal path — so this
    // builder refuses exactly what `navigate` refuses, which is the agreement
    // #2250 is about. Pinned beside the forwarding cells.
    // ⚠ **`forwardState`, not `buildNavigationState`** — same chain resolved,
    // same URL, and the refusal above is unchanged because it lives on this
    // seam. What differs is `reportUndeclaredParamKey`, which the committing
    // door opts into and a URL built for rendering must not raise: the advice
    // is about a state you are about to persist (#2248 / #1581).
    // No `??` fallback: `buildNavigationState` answers `undefined` for an
    // unknown route, while this pair throws for one, as `buildPath` does.
    // `?? NO_PARAMS` rather than a literal: the slot is optional here while
    // `forwardState` declares it required, and a fresh `{}` per call would mint
    // a throwaway object on every `<Link>` render (#1589).
    //
    // ⚑ **`buildPathResolved`, not `router.buildPath` — ONE URL is ONE pass of
    // the chain (#2260).** The facade's printer runs the `forwardState` seam a
    // door lower (#2087), which is right for a caller holding a raw intent and a
    // SECOND pass for this one, which just resolved. Counted, because nothing in
    // either door's source says "twice".
    //
    // ⚠ This arm is why the count matters more here than at the fallback: the
    // note at the top of this block — a fix landing on the fallback alone is
    // dead in production — applies to the seam pass exactly as it applied to
    // forwarding, and the first pass at #2260 fixed only `shared/dom-utils`.
    const forwarded = api.forwardState(route, params ?? NO_PARAMS, search);
    const path = api.buildPathResolved(
      forwarded.name,
      forwarded.params,
      forwarded.search,
    );
    const url = buildUrl(path, base);

    // ⚑ ONE read of the caller's slot (#2141). The gate and the value came
    // from two reads of an object the APPLICATION owns, so a slot answering
    // differently between them was admitted on one value and printed from the
    // other. Measured: the gate saw `FIRST` and the URL carried `SECOND`.
    const fragment = opts?.hash;

    if (fragment === undefined) {
      return url;
    }

    const norm = normalizeHashInput(fragment);

    return norm ? `${url}#${encodeHashFragment(norm)}` : url;
  };
}

export function createReplaceHistoryState(
  api: PluginApi,
  browser: ReplaceStateBrowser,
  /**
   * Path to URL — the plugin's own prefixing, and NOTHING that re-derives the
   * path. It is handed `state.path`, which the resolution above already
   * canonicalised (#2087).
   */
  pathToUrl: (path: string) => string,
  preserveHash = true,
): (
  name: string,
  params?: Params,
  search?: SearchParams,
  options?: ReplaceHistoryStateOptions,
) => void {
  // Reusable buffer. No entry holds it: browser-plugin and hash-plugin write
  // through `withEntryPositions`, which hands the History API a copy, and the
  // Navigation API stores a structured clone of the state navigation-plugin
  // passes (#2741). (Mirrors createUpdateBrowserState.)
  const buffer = {
    name: "",
    params: {} as Params,
    search: {} as SearchParams,
    path: "",
  };

  return (
    name: string,
    params: Params = {},
    search?: SearchParams,
    options?: ReplaceHistoryStateOptions,
  ) => {
    // buildNavigationState resolves forwardTo and existence in one call
    // (undefined = unknown route) and canonicalizes BOTH channels — so the
    // caller's `search` goes IN (#1571's third slot) and the resolved channels
    // come back out. Passing it is not a formality: the seam is where a
    // `forwardState` interceptor (`search-schema`, `persistent-params`) reads the
    // query channel, and where each hop of the forwarding chain layers its
    // defaults, its `defaultSearch` under the query channel — a value that
    // exists only in `state.search`, never in the caller's bag, so a record
    // rebuilt from the raw `search` would drop it (#1574).
    const state = api.buildNavigationState(name, params, search);

    if (!state) {
      throw new Error(
        `[real-router] Cannot replace state: route "${name}" is not found`,
      );
    }

    // `state` IS the record (#1585). `buildNavigationState` already returns a
    // state carrying the path that same canonicalization produced, so re-making
    // it through `makeState` with a freshly built path is byte-identical — same
    // name, same channels, same string — and therefore redundant work. It buys
    // no seam pass either: `makeState` reaches none, on either arm
    // (`seam-coverage-authority-1938` owns the two rows).
    //
    // The channel guarantee holds regardless, because it is a property of
    // `state` itself rather than of any re-make: `state.search` is the caller's
    // `search` after the seam layered the forwarding chain's query-channel
    // defaults under it, so the record cannot carry a half-resolved query
    // (#1574). Omitted by the caller and contributed by no hop → the frozen
    // empty search bag. ⚠ An explicit value still outranks a hop default: the
    // chain's fold merges each channel's caller value over that channel's hop
    // defaults and never looks into the other bag.
    //
    // The extra fields `buildNavigationState` returns (`context`, `transition`)
    // never reach the browser: only the four channels below are copied into the
    // buffer that `replaceState` structured-clones.

    // Tri-state hash semantics (#532):
    //   options.hash === undefined → preserve (legacy behavior, controlled by
    //                                preserveHash flag — true for browser/
    //                                navigation plugins, false for hash-plugin)
    //   options.hash === ""        → explicitly clear
    //   options.hash === "value"   → explicitly set
    let hashSegment: string;

    // ⚑ ONE read here too, and for the same reason as `createPluginBuildUrl`
    // above (#2141): the tri-state below is a DECISION, and it must be taken on
    // the value that is then normalised.
    const requested = options?.hash;

    if (requested !== undefined) {
      const norm = normalizeHashInput(requested);

      hashSegment = norm ? `#${encodeHashFragment(norm)}` : "";
    } else if (preserveHash) {
      hashSegment = browser.getHash();
    } else {
      hashSegment = "";
    }

    // The fragment is appended separately as `+ hashSegment`. For
    // browser/navigation-plugin it carries the explicit or preserved fragment;
    // for hash-plugin it is always "" (preserveHash=false), and the plugin
    // strips { hash } before this runs (#1230), so no stray fragment is spliced
    // into a hash-route URL.
    //
    // ⚑ The RESOLVED path, prefixed — never a second derivation from the
    // channels (#1585, #2087). A rebuild asks the `forwardState` seam again with
    // channels this call has already resolved, so an injector that is not
    // idempotent contributes twice and the URL contradicts the record beside it.
    // Taking `state.path` makes the two one string by construction, which is
    // what `navigate` has always done. Pinned by "agrees even when the
    // interceptor is NOT idempotent" in `replace-history-state-agreement`.
    const url = pathToUrl(state.path) + hashSegment;

    buffer.name = state.name;
    buffer.params = state.params;
    buffer.search = state.search;
    buffer.path = state.path;

    browser.replaceState(buffer, url);
  };
}

/**
 * Whether a commit writes over the entry the browser stands on instead of
 * adding one after it. A navigation to another page of the URL in view does,
 * the parent of an index route for one, as a link to that URL does in the
 * browser (#3320). Another fragment makes another URL.
 */
export function shouldReplaceHistory(
  navOptions: NavigationOptions,
  toState: State,
  fromState: State | undefined,
): boolean {
  if (navOptions.replace === true) {
    return true;
  }

  if (!fromState) {
    return navOptions.replace !== false;
  }

  if (toState.path !== fromState.path) {
    return false;
  }

  return (
    !!navOptions.reload ||
    (toState.name !== fromState.name && keepsFragment(navOptions, fromState))
  );
}

/** Whether a navigation from `fromState` leaves the fragment it published. */
function keepsFragment({ hash }: { hash?: string }, fromState: State): boolean {
  const published = (fromState.context as { url?: { hash?: string } }).url;

  return (
    hash === undefined || normalizeHashInput(hash) === (published?.hash ?? "")
  );
}
