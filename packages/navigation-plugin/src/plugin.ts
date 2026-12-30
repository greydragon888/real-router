import { UNKNOWN_ROUTE } from "@real-router/core";
import { reportUnawaited } from "@real-router/core/utils";

import {
  shouldReplaceHistory,
  buildUrl,
  createAddressHold,
  ownUrlToPath,
  urlToPath,
  createPluginBuildUrl,
  createStartInterceptor,
  createReplaceHistoryState,
  getDecodedHash,
  normalizeHashInput,
  safeParseUrl,
  decodeHashFragment,
} from "./browser-env";
import { LOGGER_CONTEXT } from "./constants";
import {
  peekBack,
  peekForward,
  hasVisited,
  getVisitedRoutes,
  getRouteVisitCount,
  findLastEntryForRoute,
  canGoBack,
  canGoForward,
  canGoBackTo,
} from "./history-extensions";
import { buildEntryUrl, isSameHref } from "./href-utils";
import { createNavigateHandler } from "./navigate-handler";

import type {
  AddressHold,
  AddressHoldVerdict,
  UrlContext,
} from "./browser-env";
import type {
  NavigationBrowser,
  NavigationMeta,
  NavigationPluginOptions,
  NavigationSharedState,
} from "./types";
import type {
  NavigationOptions,
  Router,
  State,
  Plugin,
} from "@real-router/core";
import type { PluginApi } from "@real-router/core/api";

/** Captured like the deciding seven, but this one BUILDS the guarantee (#2073). */
const freeze = Object.freeze;

/**
 * What a navigation hands the transition or the commit its router call makes:
 * the metadata it publishes and, for `traverseToLast`, the entry the browser
 * traverses to and that entry's fragment.
 */
interface NavigationRecord {
  readonly meta: NavigationMeta;
  readonly traverse?: { readonly key: string; readonly hash: string };
}

export function deriveNavigationType(
  navOptions: NavigationOptions,
  toState: State,
  fromState: State | undefined,
): NavigationMeta["navigationType"] {
  if (navOptions.reload && toState.path === fromState?.path) {
    return "reload";
  }

  if (shouldReplaceHistory(navOptions, toState, fromState)) {
    return "replace";
  }

  return "push";
}

export class NavigationPlugin {
  readonly #router: Router;
  readonly #api: PluginApi;
  readonly #options: Required<NavigationPluginOptions>;
  readonly #browser: NavigationBrowser;
  readonly #removeStartInterceptor: () => void;
  readonly #addressHold: AddressHold;
  readonly #removeExtensions: () => void;
  readonly #claim: {
    write: (state: State, value: NavigationMeta) => void;
    release: () => void;
  };
  readonly #urlClaim: {
    write: (state: State, value: UrlContext) => void;
    release: () => void;
  };
  readonly #lifecycle: NavigateLifecycle;

  // The record of the navigation whose router call is running, for the
  // transition that call starts or for the commit it makes without one — see
  // `#stage` and `#stageCommit`.
  #staged: NavigationRecord | undefined;
  #stagedCommit: NavigationRecord | undefined;
  // The activation's record, for the router's first transition or commit.
  #activation: NavigationRecord | undefined;
  // While `#activation` waits, whether a start has begun and has not failed:
  // see `#takesActivation`.
  #isLoadPending = false;
  // The record each transition this plugin heard start took, by that
  // transition's `toState.context` — see `#takeRecord`.
  readonly #transitions = new WeakMap<object, NavigationRecord | undefined>();
  // Reusable buffer for the {name, params, search, path} payload passed to
  // browser.navigate / browser.updateCurrentEntry. The Navigation API
  // structured-clones state synchronously inside the call and a held write
  // keeps a copy, so this object never escapes — same trick
  // createReplaceHistoryState uses.
  readonly #historyStateBuffer: {
    name: string;
    params: object;
    search: object;
    path: string;
  } = {
    name: "",
    params: {},
    search: {},
    path: "",
  };

  constructor(
    router: Router,
    api: PluginApi,
    options: Required<NavigationPluginOptions>,
    browser: NavigationBrowser,
    transitionOptions: {
      source: string;
      replace: true;
      forceDeactivate?: boolean;
    },
    shared: NavigationSharedState,
  ) {
    this.#router = router;
    this.#api = api;
    this.#options = options;
    // The navigate handler short-circuits re-entrant events from plugin-
    // initiated writes by checking `event.info === PLUGIN_SYNC_INFO`. The
    // built-in `createNavigationBrowser` tags every mutation with that
    // sentinel; consumer-supplied browsers must do the same — see CLAUDE.md
    // "Router-driven mutations re-enter the navigate handler".
    this.#browser = browser;

    this.#claim = api.claimContextNamespace("navigation");
    this.#urlClaim = api.claimContextNamespace("url");
    this.#removeStartInterceptor = createStartInterceptor(api, this.#browser);
    // A release of the address hold leaves the activation's record to no
    // later navigation (#3234).
    this.#addressHold = createAddressHold(router, () => {
      this.#activation = undefined;
    });

    // Cross-document load priming (#531). On F5, browser back/forward across
    // a page boundary, or a fresh URL bar entry, the prior JS context is
    // discarded — the navigate event handler never sees the activation.
    // Without this, deriveNavigationType in onTransitionSuccess falls through
    // to "replace" for every initial transition, breaking scroll restore on
    // reload (#497) and any consumer branching on navigationType.
    // navigation.activation reflects the cross-document navigation that
    // activated this document; it stays constant across same-document
    // navigations, so this only affects the FIRST transition — and a plugin
    // installed on a router that holds a current or a previous state has none
    // left.
    const activationType = this.#browser.getActivationType();

    if (
      activationType &&
      router.getState() === undefined &&
      router.getPreviousState() === undefined
    ) {
      this.#activation = {
        meta: {
          navigationType: activationType,
          userInitiated: false,
          direction: activationType === "push" ? "forward" : "unknown",
          sourceElement: null,
        },
      };
    }

    // Hash for the first transition (#532) is read lazily inside
    // onTransitionSuccess via `getDecodedHash(browser)` — capturing in the
    // constructor is too eager (in tests, the mock URL is set after the
    // plugin is constructed). The lazy read still covers F5 / fresh URL
    // bar entry: by the time onTransitionSuccess fires the browser already
    // reflects the destination URL.

    const pluginBuildUrl = createPluginBuildUrl(router, options.base);

    this.#removeExtensions = api.extendRouter({
      buildUrl: pluginBuildUrl,
      matchUrl: (url: string) => api.matchPath(urlToPath(url, options.base)),
      urlToPath: (url: string) => ownUrlToPath(url, options.base),
      getLocation: () => this.#browser.getLocation(),
      holdAddress: this.#addressHold.holdAddress,
      replaceHistoryState: createReplaceHistoryState(
        api,
        this.#browser,
        // The prefixing half of `pluginBuildUrl`, without the `buildPath` that
        // would ask the `forwardState` seam a second time (#2087).
        (path) => buildUrl(path, options.base),
      ),

      peekBack: () => peekBack(this.#browser, api, options.base),
      peekForward: () => peekForward(this.#browser, api, options.base),
      hasVisited: (routeName: string) =>
        hasVisited(this.#browser, api, options.base, routeName),
      getVisitedRoutes: () =>
        getVisitedRoutes(this.#browser, api, options.base),
      getRouteVisitCount: (routeName: string) =>
        getRouteVisitCount(this.#browser, api, options.base, routeName),
      traverseToLast: (routeName: string) => this.traverseToLast(routeName),
      canGoBack: () => canGoBack(this.#browser),
      canGoForward: () => canGoForward(this.#browser),
      canGoBackTo: (routeName: string) =>
        canGoBackTo(this.#browser, api, options.base, routeName),
    });

    const handler = createNavigateHandler({
      router,
      api,
      browser: this.#browser,
      stage: (meta, start) => this.#stage({ meta }, start),
      stageCommit: (meta, commit) => this.#stageCommit({ meta }, commit),
      base: options.base,
      transitionOptions,
    });

    this.#lifecycle = createNavigateLifecycle({
      browser: this.#browser,
      shared,
      handler,
      removeStartInterceptor: this.#removeStartInterceptor,
      removeExtensions: this.#removeExtensions,
      releaseClaim: () => {
        this.#claim.release();
        this.#urlClaim.release();
      },
    });
  }

  /**
   * Hands back the promise the reading's `navigate()` returns as it is, so a
   * call nobody awaits keeps core's policy for a navigation's promise (#2848): an
   * `async` body would hand back a promise of its own, without it.
   *
   * A throw before that promise exists — a refusal of the plugin's own, or of
   * what it calls, `navigate()`'s synchronous ones included — leaves as a
   * rejection through `reportUnawaited`, `start()`'s policy, and never as a
   * synchronous throw. `traverse-to-last-unawaited-2848.test.ts` holds both.
   */
  traverseToLast(routeName: string): Promise<State> {
    try {
      const entries = this.#browser.entries();
      const currentKey = this.#browser.currentEntry?.key;
      const found = findLastEntryForRoute(
        entries,
        routeName,
        this.#api,
        this.#options.base,
        currentKey,
        this.#router.getState()?.path,
      );

      if (!found) {
        throw new Error(`No history entry for route "${routeName}"`);
      }

      const { entry, url: entryUrl, reading } = found;

      const currentEntry = this.#browser.currentEntry;

      if (!currentEntry) {
        // Without a current entry there is no index to take the direction
        // from: a fallback `-1` would read every entry as "forward" and hide
        // a broken browser, so the call refuses.
        throw new Error(
          `[navigation-plugin] Cannot determine direction for traverseToLast("${routeName}"): browser.currentEntry is null. The plugin must be started before calling traverseToLast.`,
        );
      }

      const record: NavigationRecord = {
        meta: {
          navigationType: "traverse",
          userInitiated: false,
          direction: entry.index > currentEntry.index ? "forward" : "back",
          sourceElement: null,
        },
        // The destination entry's fragment, which onTransitionSuccess publishes
        // in state.context.url — as navigate-handler passes navOptions.hash for
        // a browser-initiated navigation.
        traverse: { key: entry.key, hash: extractHashFromEntryUrl(entryUrl) },
      };

      // The state the entry's URL matches, committed as is — the state a
      // browser traversal onto that entry commits (#3051). The browser is about
      // to traverse to that very entry, and the matched path keeps its query
      // (#1586) and a trailing slash `trailingSlash: "preserve"` keeps, which a
      // navigation rebuilding the path from the route drops.
      return this.#stage(record, () => reading.navigate());
    } catch (error: unknown) {
      return reportUnawaited(
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the value the body threw, handed to the caller unchanged
        Promise.reject(error),
        this.#api.logger,
        LOGGER_CONTEXT,
        "Unexpected traverseToLast error",
      );
    }
  }

  getPlugin(): Plugin {
    const lifecycle = this.#lifecycle;

    return {
      ...lifecycle,

      onStart: () => {
        // A router that starts during a staging call was restarted from code
        // that call ran before its own transition started. Core refuses a
        // restart from a router notification and from the logger's callback
        // there (#2778, #2786); the drop does not rely on it. Its start
        // transition is not the call's.
        this.#staged = undefined;
        this.#isLoadPending = true;
        lifecycle.onStart();
      },

      onTransitionError: () => {
        this.#isLoadPending = false;
      },

      onTransitionStart: (toState: State) => {
        // The router's first transition uses up the activation's record, and
        // publishes it when `#takesActivation` says so and its call staged none
        // of its own. While the address is held, the transition that moves the
        // router to the state the address shows gets it, and the commit that
        // ends the hold takes it: a transition that does not commit leaves it to
        // the next move (#3234).
        const hold = this.#addressHold.peek(toState);
        const takes = this.#takesActivation(toState, hold);
        const record = this.#staged ?? (takes ? this.#activation : undefined);

        this.#staged = undefined;

        if (hold === undefined) {
          this.#activation = undefined;
        }

        this.#transitions.set(toState.context, record);

        if (record) {
          this.#claim.write(toState, record.meta);
        }
      },

      onTransitionSuccess: (
        toState: State,
        fromState: State | undefined,
        navOptions: NavigationOptions,
      ) => {
        const hold = this.#addressHold.verdict(toState);
        const held = hold === "hold";
        const record = this.#takeRecord(toState, hold);
        let meta = record?.meta;

        if (!meta) {
          const navigationType = deriveNavigationType(
            navOptions,
            toState,
            fromState,
          );

          meta = {
            navigationType,
            userInitiated: false,
            direction: navigationType === "push" ? "forward" : "unknown",
            sourceElement: null,
          };
        }

        this.#claim.write(toState, freeze(meta));

        const publishedPrevHash = readPublishedHash(fromState);

        if (record?.traverse) {
          const { key, hash } = record.traverse;

          // Mirror the urlClaim.write the `else` branch does for non-traverse
          // navigations — without this, `router.traverseToLast(name)` leaves
          // state.context.url undefined for subscribers (#urlClaim was set in
          // navigate-handler for browser-driven traverse, but programmatic
          // traverseToLast bypasses that path).
          this.#urlClaim.write(
            toState,
            freeze({
              hash,
              hashChanged: hash !== publishedPrevHash,
            }),
          );
          this.#browser.traverseTo(key);
        } else {
          // Tri-state hash resolution (#532).
          //   navOptions.hash === undefined → preserve current browser hash
          //   navOptions.hash === ""        → explicitly clear
          //   navOptions.hash === "value"   → explicitly set
          //
          // The "preserve" branch reads location.hash from the browser, not
          // fromState.context.url.hash — this captures dynamic fragment
          // changes the user makes outside the plugin (anchor clicks,
          // manual location.hash assignment) instead of replaying the
          // last-published value.
          //
          // hashChanged compares the chosen hash against the *published*
          // previous hash (fromState.context.url.hash), so subscribers see
          // a true signal regardless of whether the value came from
          // navOptions or the browser.
          const browserHash = getDecodedHash(this.#browser);

          const hash =
            navOptions.hash === undefined
              ? browserHash
              : normalizeHashInput(navOptions.hash);

          this.#urlClaim.write(
            toState,
            freeze({
              hash,
              hashChanged: navOptions.hashChange ?? hash !== publishedPrevHash,
            }),
          );

          // A held address keeps its entry as the browser opened it (#3234).
          if (held) {
            return;
          }

          const finalUrl = buildEntryUrl(
            toState.path,
            hash,
            this.#options.base,
          );

          this.#historyStateBuffer.name = toState.name;
          this.#historyStateBuffer.params = toState.params;
          this.#historyStateBuffer.search = toState.search;
          this.#historyStateBuffer.path = toState.path;

          // Two cases route through `updateCurrentEntry` (state-only mutation
          // of the current history entry, no navigate event):
          //
          // 1. UNKNOWN_ROUTE — URL stays as the browser had it; we only need
          //    to tag the entry's state with the router's
          //    `name/params/search/path`.
          // 2. Same-URL transition (#580) — the target URL is what the
          //    browser already shows, so a `nav.navigate(url,
          //    {history:"replace"})` would either be a no-op (Chromium fires
          //    a navigate event we short-circuit via `event.info ===
          //    PLUGIN_SYNC_INFO`) or — on Safari 26.2 WKWebView under custom
          //    protocols (`tauri://`, `app://`) — a *cross-document*
          //    navigation that discards the JS context. The bootstrap then
          //    re-runs the plugin which re-issues the same call, and the
          //    cycle becomes a render loop the user perceives as flicker.
          //    `updateCurrentEntry` is the spec-correct primitive for a
          //    state-only mutation and avoids both behaviours.
          if (
            toState.name === UNKNOWN_ROUTE ||
            isSameHref(finalUrl, this.#browser.currentEntry?.url)
          ) {
            this.#browser.updateCurrentEntry({
              state: this.#historyStateBuffer,
            });
          } else {
            // The write follows the transition's options, as in browser-plugin
            // and hash-plugin, and not `navigationType`: a push the browser
            // started reports `"push"`, while its entry is already committed
            // and its transition carries `replace: true`. A push
            // there would add a second entry wherever the router lands on
            // another URL (#2744). `start()` passes `replace: true` as well.
            this.#browser.navigate(finalUrl, {
              state: this.#historyStateBuffer,
              history: shouldReplaceHistory(navOptions, toState, fromState)
                ? "replace"
                : "push",
            });
          }
        }
      },
    };
  }

  /**
   * Stages `record` for the transition `start` begins, for the length of the
   * call, and then puts back what the slot held. Core announces that
   * transition within the call, so a record still staged when the call
   * returns belongs to a navigation core refused without starting one — at
   * the facade (#1802), as `SAME_STATES`, on an aborted signal or a router
   * that has not started, among others — and a call nested in another, such
   * as a navigation the browser handles synchronously inside a hook, leaves
   * the outer call's record in place.
   */
  #stage<T>(record: NavigationRecord, start: () => T): T {
    const outer = this.#staged;

    this.#staged = record;

    try {
      return start();
    } finally {
      this.#staged = outer;
    }
  }

  /**
   * `#stage` for the commit `commit` makes without a transition —
   * `navigateToNotFound()`. `onTransitionStart` never reads it, and core
   * refuses a navigation a `canDeactivate` guard of the current route starts
   * inside that call (#2786), so the call's own commit is the one to read it.
   */
  #stageCommit<T>(record: NavigationRecord, commit: () => T): T {
    const outer = this.#stagedCommit;

    this.#stagedCommit = record;

    try {
      return commit();
    } finally {
      this.#stagedCommit = outer;
    }
  }

  /**
   * The record a success publishes. Every navigation's state gets a
   * `context` of its own, and the state a transition commits carries the one
   * its start hook received — `completeTransition` spreads it — so a
   * transition publishes the record it took at its start (#2754) and no other.
   * A success this plugin heard no start for — a commit that starts no
   * transition, `navigateToNotFound()` among others, or a transition whose
   * start core did not deliver to it — takes the record `#stageCommit` holds,
   * or the activation's when {@link NavigationPlugin.#takesActivation} gives
   * it the record. A commit that ends the address hold leaves the activation's
   * record to no later navigation (#3234).
   */
  #takeRecord(
    toState: State,
    hold: AddressHoldVerdict,
  ): NavigationRecord | undefined {
    const context = toState.context;

    if (this.#transitions.has(context)) {
      if (hold === "end") {
        this.#activation = undefined;
      }

      return this.#transitions.get(context);
    }

    if (hold === "hold") {
      return this.#stagedCommit;
    }

    const record =
      this.#stagedCommit ??
      (this.#takesActivation(toState, hold) ? this.#activation : undefined);

    this.#activation = undefined;

    return record;
  }

  /**
   * Whether a transition or a commit of `toState` gets the activation's
   * record, while there is one to give. The router's first does. Once the start
   * has failed before it and no other has begun, the first does only if it stays
   * at the address (#3364): a not-found page, which writes no URL, or the state
   * the address shows. While the address is held, a held commit does not, and of
   * the rest only the one that moves the router to the state the address shows,
   * the move `completeHydration()` makes (#3234). An address no route can read
   * shows no state.
   */
  #takesActivation(toState: State, hold: AddressHoldVerdict): boolean {
    if (this.#activation === undefined || hold === "hold") {
      return false;
    }

    if (
      hold === undefined &&
      (this.#isLoadPending || toState.name === UNKNOWN_ROUTE)
    ) {
      return true;
    }

    const location = this.#browser.getLocation();
    const { state: shown, refused } = this.#api.readPath(location);

    if (refused !== undefined) {
      return false;
    }

    return shown === undefined || shown.name === UNKNOWN_ROUTE
      ? toState.name === UNKNOWN_ROUTE && toState.path === location
      : this.#router.areStatesEqual(toState, shown, false);
  }
}

type NavigateLifecycle = Required<
  Pick<Plugin, "onStart" | "onStop" | "teardown">
>;

interface NavigateLifecycleDeps {
  browser: NavigationBrowser;
  handler: (event: NavigateEvent) => void;
  removeStartInterceptor: () => void;
  removeExtensions: () => void;
  releaseClaim: () => void;
  shared: NavigationSharedState;
}

/**
 * Reads the previously published hash from `fromState.context.url`.
 * Returns `""` for the initial transition (no `fromState`), for states whose
 * `context.url` namespace was not claimed yet, or for the documented `{ hash:
 * "" }` cleared form. Extracted from `onTransitionSuccess` to share between
 * the traverse and non-traverse branches.
 */
function readPublishedHash(fromState: State | undefined): string {
  return (
    (fromState?.context as { url?: { hash?: string } } | undefined)?.url
      ?.hash ?? ""
  );
}

/**
 * Decodes the URL fragment from a NavigationHistoryEntry's url string.
 * Returns `""` when no fragment is present.
 */
function extractHashFromEntryUrl(entryUrl: string): string {
  const rawHash = safeParseUrl(entryUrl).hash;

  return rawHash ? decodeHashFragment(rawHash.slice(1)) : "";
}

function createNavigateLifecycle(
  deps: NavigateLifecycleDeps,
): NavigateLifecycle {
  // Captured at onStart so onStop/teardown clear the shared slot ONLY while we
  // still own it — a later router's onStart replaces it (last-wins, #758);
  // clearing it unconditionally on the earlier router's stop/dispose
  // disconnects the LIVE router (#1213).
  let myRemover: (() => void) | undefined;

  return {
    onStart() {
      deps.shared.removeNavigateListener?.();
      myRemover = deps.browser.addNavigateListener(deps.handler);
      deps.shared.removeNavigateListener = myRemover;
    },

    onStop() {
      if (myRemover && deps.shared.removeNavigateListener === myRemover) {
        deps.shared.removeNavigateListener();
        deps.shared.removeNavigateListener = undefined;
      }

      myRemover = undefined;
    },

    teardown() {
      if (myRemover && deps.shared.removeNavigateListener === myRemover) {
        deps.shared.removeNavigateListener();
        deps.shared.removeNavigateListener = undefined;
      }

      myRemover = undefined;
      deps.removeStartInterceptor();
      deps.removeExtensions();
      deps.releaseClaim();
    },
  };
}
