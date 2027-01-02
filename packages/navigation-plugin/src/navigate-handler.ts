import { errorCodes, RouterError, UNKNOWN_ROUTE } from "@real-router/core";

import {
  normalizeHashInput,
  urlToPathAndHash,
  watchNewerNavigations,
} from "./browser-env";
import { buildEntryUrl, isSameHref } from "./href-utils";
import { PLUGIN_SYNC_INFO } from "./navigation-browser";

import type { NewerNavigations } from "./browser-env";
import type {
  CurrentEntry,
  NavigationBrowser,
  NavigationDirection,
  NavigationMeta,
} from "./types";
import type { Router, State } from "@real-router/core";
import type { PluginApi } from "@real-router/core/api";

// Hoisted noop intercept options — reused on every plugin-originated
// navigate event (the hot path). `event.intercept` reads `handler` once per
// call per Navigation API spec, so a shared function is safe and saves an
// allocation per intercepted event.
//
// `scroll: "manual"` is critical for plugin-originated re-emits: by the time
// the navigate event fires for a router-driven mutation (e.g. scroll-spy's
// hash-only nav, scroll-restoration's URL sync), the router has already
// committed the transition and the app owns scroll position. Default
// `scroll: "after-transition"` would auto-scroll the new URL fragment into
// view, fighting against the user's own scroll motion (concrete bug:
// scroll-spy + slow user scroll → viewport jump on every emit).
// Aligns with browser-plugin (History API has no auto-scroll on
// programmatic URL changes). Apps that want hash-anchor auto-scroll opt
// in via `createScrollRestoration({ anchorScrolling: true })`.
const NOOP_ASYNC = async (): Promise<void> => {};
const NOOP_INTERCEPT: NavigationInterceptOptions = {
  handler: NOOP_ASYNC,
  scroll: "manual",
};
/** The option of a navigation the browser does not scroll (#3036). */
const MANUAL_SCROLL: NavigationInterceptOptions = { scroll: "manual" };

/**
 * The key of a flag of the page: whether the call under way has ended a
 * navigation before the browser reset the focus after it. Another router of
 * the page can handle the event of the navigation that ends it, one of a
 * second bundle too, which has a copy of this module of its own.
 */
const RESET_SKIPPED: unique symbol = Symbol.for(
  "@real-router/navigation-plugin/reset-skipped",
);

const page = globalThis as { [RESET_SKIPPED]?: boolean };

/** A navigation the handler took. */
interface Taken {
  readonly signal: AbortSignal;
  /** The key of the entry the router stood on. */
  readonly from: string | undefined;
  /** That entry's URL: a `replace` keeps an entry's key and changes its URL. */
  readonly fromUrl: string | null | undefined;
  /** The router's state then; a navigation committed since owns the URL. */
  readonly state: State | undefined;
  /**
   * Whether its handler waits for the router's own navigation that has
   * cancelled it: the end of that one decides (#2802).
   */
  waits: boolean;
}

interface NavigateHandlerDeps {
  router: Router;
  api: PluginApi;
  browser: NavigationBrowser;
  /** Stages `meta` for the transition `start` begins (`NavigationPlugin`). */
  stage: <T>(meta: NavigationMeta, start: () => T) => T;
  /** Stages `meta` for the commit `commit` makes without a transition. */
  stageCommit: <T>(meta: NavigationMeta, commit: () => T) => T;
  base: string;
  transitionOptions: {
    source: string;
    replace: true;
    forceDeactivate?: boolean;
  };
}

export function computeDirection(
  navigationType: NavigationMeta["navigationType"],
  destinationIndex: number,
  currentIndex: number,
): NavigationDirection {
  if (navigationType === "traverse") {
    if (destinationIndex === currentIndex) {
      return "unknown";
    }

    return destinationIndex > currentIndex ? "forward" : "back";
  }

  return navigationType === "push" ? "forward" : "unknown";
}

export function createNavigateHandler(deps: NavigateHandlerDeps) {
  const { router, api, browser, stage, stageCommit, base, transitionOptions } =
    deps;
  // The last navigation the router has not brought to its destination, or the
  // one the browser performs over it, until the plugin next writes the router's
  // own URL.
  let taken: Taken | undefined;

  /** That navigation, unless the router has committed another since. */
  const held = (): Taken | undefined =>
    taken?.state === router.getState() ? taken : undefined;

  /**
   * Takes the browser back to the entry the router stands on, unless a
   * navigation newer than `record`'s comes by the next task: the browser
   * announces what has ended a navigation within the task of the abort, often
   * after its microtasks (measured on Chromium 159, Firefox 159 and WebKit
   * 27.2).
   */
  const goBack = (record: Taken | undefined): void => {
    setTimeout(() => {
      if (record === taken && record?.waits === false) {
        returnToOrigin(router, browser, record, base);
      }
    }, 0);
  };

  /**
   * Goes back when the browser ends the navigation of `event`, `record`'s:
   * `window.stop()`, a download, a navigation a listener cancels. One that a
   * later listener of its own event cancels never was, and `earlier` is the
   * last again. Answers how to stop listening.
   */
  const follow = (
    event: NavigateEvent,
    record: Taken,
    earlier: Taken | undefined,
  ): (() => void) => {
    const ended = (): void => {
      if (event.defaultPrevented) {
        taken = earlier;
      }

      goBack(event.defaultPrevented ? earlier : record);
    };

    event.signal.addEventListener("abort", ended);

    return () => {
      event.signal.removeEventListener("abort", ended);
    };
  };

  /**
   * Leaves `event`'s navigation to the browser. It takes the place of one the
   * router still holds, whose entry the browser has committed.
   *
   * A push leaves that entry behind, and one that loads nothing — `mailto:`, a
   * file the server answers with — keeps the page: the browser is asked back
   * to the entry the router stands on. It is asked within the event, the one
   * moment that ends the new load in no engine: a microtask later WebKit drops
   * the load of a `location.assign()`, a task later Chromium drops any (measured
   * on Chromium 159, Firefox 159 and WebKit 27.2). WebKit gives that return up
   * for the load. On the next task it takes one and keeps the load, when a link
   * or a form has started it (`sourceElement`), so the browser is asked again
   * then. After any other push that loads nothing, the URL of the held one stays
   * in WebKit.
   *
   * A write drops the load in every engine even within the event, so the URL
   * stays when there is no entry to go back to. A replace, a reload and a
   * traversal leave nothing behind.
   *
   * A download keeps the page as well. With no entry to go back to its return
   * is a write, which would cancel it within its event, so that one is asked
   * for on the next task alone. In WebKit a download ends a load too, whose
   * signal does not say so (measured on WebKit 27.2).
   */
  const leave = (event: NavigateEvent): void => {
    const earlier = held();

    if (earlier === undefined || earlier.waits) {
      return;
    }

    taken = { ...earlier, signal: event.signal };
    follow(event, taken, earlier);

    if (event.downloadRequest != null) {
      goBack(taken);
    } else if (event.navigationType === "push" && originOf(browser, taken)) {
      returnToOrigin(router, browser, taken, base);

      if (event.sourceElement != null) {
        goBack(taken);
      }
    }
  };

  /**
   * Whether another navigation than `record`'s owns the URL, once a look finds
   * none the router announced since running: a newer one this handler took or
   * left to the browser, or one the router committed, while the handler waited
   * or after (#2796, #2802). A `stop()` that cancels them commits none, and a
   * router that refused the watch leaves the URL to them.
   */
  const ownedElsewhere = async (
    record: Taken,
    newer: NewerNavigations,
  ): Promise<boolean> => {
    record.waits = true;

    // `undefined` when the router refused the watch.
    const committed = await new Promise<boolean | undefined>((resolve) => {
      if (!newer.whenSettled(resolve)) {
        resolve(undefined);
      }
    });

    record.waits = false;

    const state = router.getState();

    return (
      committed !== false ||
      taken !== record ||
      (state !== undefined && state !== record.state)
    );
  };

  return function handleNavigateEvent(event: NavigateEvent): void {
    // `intercept()` throws on a navigation an earlier listener has cancelled.
    if (event.defaultPrevented || !router.isActive()) {
      return;
    }

    if (!event.canIntercept) {
      leave(event);

      return;
    }

    const earlier = held();

    // The plugin's own navigation, or the one it would make: the user goes back
    // to the entry the router stands on. The router shows that page, and asked
    // for it, it would tell the application of a `SAME_STATES`.
    if (
      event.info === PLUGIN_SYNC_INFO ||
      (earlier && originOf(browser, earlier)?.key === event.destination.key)
    ) {
      taken = undefined;

      // Plugin-originated navigate event after its own successful transition
      // (onTransitionSuccess calls browser.navigate to sync URL). We must still
      // intercept — a bare `return` leaves the event un-intercepted, and
      // Chromium falls back to a cross-document navigation (full page reload).
      // The noop handler cancels the fallback without running router logic;
      // state is already committed.
      //
      // Detection by `event.info` (identity) instead of a synchronous flag
      // (timing) so this works under Safari 26.2 WKWebView, which delivers
      // navigate events on a subsequent task — by then a `finally`-cleared
      // flag would already be false and the handler would loop (#580).
      //
      // NOOP_INTERCEPT is module-level so the handler is not re-allocated per
      // navigation (hot path).
      intercept(event, NOOP_INTERCEPT);

      return;
    }

    // The browser performs these itself: a download, a POST whose body the
    // router has no channel for, and a reload of the document (#2724).
    if (
      event.downloadRequest != null ||
      event.formData != null ||
      event.navigationType === "reload"
    ) {
      leave(event);

      return;
    }

    const { path, hash } = urlToPathAndHash(event.destination.url, base);
    // Read before `intercept()`, which has to be decided within the event; the
    // reading's own navigation runs inside the intercept.
    const reading = api.readPath(path);
    const matchedState =
      reading.state?.name === UNKNOWN_ROUTE ? undefined : reading.state;

    // A URL with no route is the router's only while the navigation stays in
    // this document; otherwise the browser loads that page (#2724). A route
    // whose URL could not be read keeps the navigation, and refuses it.
    if (!matchedState && !reading.refused && !event.destination.sameDocument) {
      leave(event);

      return;
    }

    const navType = event.navigationType;
    // The event fires before the commit: the browser still stands on the
    // entry the navigation starts from.
    const origin = browser.currentEntry;
    const state = router.getState();
    const record = take(event.signal, earlier, origin, state);
    const onPage = isOfPage(event.destination.url, state, base);
    const hashChange =
      matchedState !== undefined &&
      bringsFragment(
        event,
        { hash, onPage },
        record.fromUrl,
        matchedState,
        state,
      );

    // The router answers a navigation at the path and the query it shows at
    // once, and holds nothing. A link there that opens another page is a
    // request for it, and the router takes that one as any other. What stays in
    // the document is no request: a write of the history, the Back that closes
    // the dialog it opened, a link to the fragment of the URL.
    const atPage = onPage && !hashChange;
    const another = opensAnother(matchedState, state);
    const stays = atPage && another && event.destination.sameDocument;

    taken = atPage && (stays || !another) ? undefined : record;

    const unfollow = follow(event, record, earlier);

    // Read off the event, whose origin entry the commit replaces; staged by the
    // handler, right before the transition that publishes it. A navigation a
    // redirect holds commits a microtask later (#2751), and a router
    // navigation started in between must not take its metadata.
    const meta: NavigationMeta = {
      navigationType: navType,
      userInitiated: event.userInitiated,
      info: event.info,
      direction: computeDirection(
        navType,
        event.destination.index,
        origin?.index ?? -1,
      ),
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Chromium 102–134 has the Navigation API without this field
      sourceElement: event.sourceElement ?? null,
    };
    const browserScrolls = getsBrowserScroll(event, origin);

    // The matched state's transition takes `meta` as it starts, and the
    // not-found page's commit, which starts none, as it lands. That commit
    // takes no options, so no signal either: it lands whatever aborts the
    // navigation.
    const navigate = (): Promise<State> =>
      matchedState
        ? stage(meta, () =>
            // Hash extraction (#532): pass through the destination's hash so
            // onTransitionSuccess sets state.context.url.hash. A fragment
            // change adds force+hashChange to bypass SAME_STATES —
            // subscribers disambiguate via state.context.url.hashChanged, not
            // via the overloaded force flag.
            reading.navigate({
              ...transitionOptions,
              hash,
              ...(hashChange && { force: true, hashChange: true }),
              signal: event.signal,
            }),
          )
        : stageCommit(meta, () => reading.navigate());

    intercept(event, {
      // A router still starting gets the navigation committed within the
      // call: its start can settle in the microtask a redirect holds the
      // commit, and the navigation would no longer supersede it.
      ...(state &&
        matchedState &&
        redirectBeforeCommit(event, matchedState.path, hash, base)),
      ...(!browserScrolls && MANUAL_SCROLL),
      handler: async () => {
        // The not-found page lands for a navigation a newer one aborted before
        // this handler ran as well, and that one owns the scroll.
        const superseded = event.signal.aborted;
        const newer = watchNewerNavigations(api);

        const arrived = await withRecovery(
          () => (stays ? undefined : begin(navigate, reading.refused)),
          router,
          browser,
          record,
          base,
          () => ownedElsewhere(record, newer),
        ).finally(() => {
          newer.stop();
          // A refusal aborts the signal as well, and has returned already.
          unfollow();
        });

        if (arrived) {
          // Its own record only: a navigation the browser started after the
          // commit, before this resumed, is the one in the slot now.
          if (taken === record) {
            taken = undefined;
          }

          if (!superseded && browserScrolls) {
            scrollIfAborted(event);
          }
        }
      },
    });
  };
}

/**
 * A navigation the handler takes, from the entry the router stands on: the
 * origin, unless the router has not brought an earlier navigation to its
 * destination: the browser has committed that one's entry, and the router has
 * not moved.
 */
function take(
  signal: AbortSignal,
  earlier: Taken | undefined,
  origin: CurrentEntry | null,
  state: State | undefined,
): Taken {
  const { from, fromUrl } = earlier ?? {
    from: origin?.key,
    fromUrl: origin?.url,
  };

  return { signal, from, fromUrl, state, waits: false };
}

/**
 * Whether the navigation brings the page the router shows another fragment,
 * which takes a transition: `SAME_STATES` would refuse it.
 *
 * At the router's own path and query that is another than the one of `fromUrl`,
 * the URL of the entry the router stands on; one a {@link writesHistory write}
 * changes is the page's own. `hashChange` compares with the entry the browser
 * leaves, another one while the router holds a navigation, and is `false` for a
 * URL without a fragment, which would load the document (measured on Chromium
 * 159 and Firefox 159; WebKit 27.2 reports `true`). It answers alone where the
 * browser names no current entry.
 *
 * At an alias of the route it is one the router has not published, a write's
 * too: the entry gets the router's own URL (#2744).
 */
function bringsFragment(
  event: NavigateEvent,
  { hash, onPage }: { hash: string; onPage: boolean },
  fromUrl: string | null | undefined,
  matched: State,
  state: State | undefined,
): boolean {
  if (onPage) {
    return fromUrl == null
      ? event.hashChange
      : fragmentOf(event.destination.url) !== fragmentOf(fromUrl) &&
          !writesHistory(event);
  }

  const published = (state?.context as { url?: { hash?: string } } | undefined)
    ?.url?.hash;

  return state?.path === matched.path && hash !== (published ?? "");
}

/**
 * Whether the URL is of the page the router shows: at its path and query,
 * whatever the fragment. Both are read as the browser spells them, which
 * writes the `'` of a query as `%27` where the router prints it as it is.
 */
function isOfPage(
  url: string,
  state: State | undefined,
  base: string,
): boolean {
  return (
    state !== undefined &&
    isSameHref(buildEntryUrl(state.path, undefined, base), withoutFragment(url))
  );
}

/**
 * Whether an address opens another page than `shown`, the one the router shows
 * at it: the 404 a page showed in its place, the parent of an index route
 * (#3320).
 */
function opensAnother(
  opens: State | undefined,
  shown: State | undefined,
): boolean {
  return opens !== undefined && opens.name !== shown?.name;
}

/**
 * The router lands on the matched state's path: `forwardTo` and the defaults
 * are already applied. A navigation that leaves the document gets that URL
 * before its commit, so the plugin's write after the transition has nothing to
 * rewrite (#2751). That write is a navigation of its own: it aborts this one,
 * and the browser skips the scroll it applies when a navigation finishes.
 *
 * A same-document navigation commits without a redirect: with a precommit
 * handler, `history.pushState()` returns before the URL changes, and
 * `redirect()` refuses a traversal, which the handler takes only within the
 * document (measured on Chromium 153, Firefox 155 and WebKit 26.6). So does
 * every navigation in a browser without precommit handlers, which ignores the
 * option.
 */
function redirectBeforeCommit(
  event: NavigateEvent,
  path: string,
  hash: string,
  base: string,
): Pick<NavigationInterceptOptions, "precommitHandler"> | undefined {
  // The fragment as `onTransitionSuccess` publishes it, so the write finds the
  // entry at its own URL.
  const url = buildEntryUrl(path, normalizeHashInput(hash), base);

  if (
    event.destination.sameDocument ||
    isSameHref(url, event.destination.url)
  ) {
    return undefined;
  }

  return {
    precommitHandler: (controller) => {
      // A precommit handler that throws cancels the navigation outright
      // (measured on Chromium 153, Firefox 155 and WebKit 26.6). A refused
      // redirect leaves it to commit the URL it was given, and the plugin's
      // write after the transition rewrites that URL.
      try {
        controller.redirect(url);
      } catch {
        // The URL it was given commits.
      }
    },
  };
}

/**
 * Whether the page declares that it restores this navigation's scroll itself:
 * a traversal in a document whose `history.scrollRestoration` is `"manual"`,
 * as `createScrollRestoration` sets it in modes `"restore"` and `"top"`.
 * Chromium and Firefox scroll an intercepted traversal whatever the mode,
 * Chromium after the page's own scroll (measured on Chromium 153 and Firefox
 * 157); only `scroll: "manual"` turns that off (#3036). The mode governs
 * restoring a position: a push and a replace keep the browser's scroll to the
 * top or to the fragment, unless they only write the history
 * ({@link writesHistoryOnly}), and the plugin intercepts no reload. A custom
 * `NavigationBrowser` can run where there is no `history`; nothing declares
 * the mode there.
 */
function pageRestoresScroll(event: NavigateEvent): boolean {
  return (
    event.navigationType === "traverse" &&
    (globalThis as { history?: History }).history?.scrollRestoration ===
      "manual"
  );
}

/**
 * Whether the navigation is `history.pushState()` or `replaceState()`. The
 * event shows a write by what it lacks: it stays in the document, is no
 * fragment navigation (`hashChange`) and comes from no link (`sourceElement`).
 * A link to the URL with the fragment it has differs from a write in
 * `sourceElement` alone. `location.href` or `navigation.navigate()` to that
 * URL differs in nothing (measured on Chromium 153, Firefox 157 and WebKit
 * 27.2).
 */
function writesHistory(event: NavigateEvent): boolean {
  return (
    event.navigationType !== "traverse" &&
    event.destination.sameDocument &&
    !event.hashChange &&
    event.sourceElement == null
  );
}

/**
 * Whether the navigation only writes the history: `history.pushState()` or
 * `replaceState()` at the path and the query of the entry it leaves — the
 * state of a history-backed modal, the fragment a scroll-spy writes. The
 * History API scrolls no such write, and the browser scrolls a navigation the
 * plugin intercepts, to the top or to the fragment (#3036).
 */
function writesHistoryOnly(
  event: NavigateEvent,
  origin: CurrentEntry | null,
): boolean {
  const from = origin?.url;

  return (
    from != null &&
    writesHistory(event) &&
    isSameHref(withoutFragment(event.destination.url), withoutFragment(from))
  );
}

/**
 * Whether the browser applies its scroll when the navigation finishes: not to
 * a traversal the page restores, nor to a write (#3036).
 */
function getsBrowserScroll(
  event: NavigateEvent,
  origin: CurrentEntry | null,
): boolean {
  return !pageRestoresScroll(event) && !writesHistoryOnly(event, origin);
}

/**
 * Intercepts the navigation and leaves the focus where it is, as the History
 * API does: by default the browser resets it after every navigation, and a
 * search field that navigates on input loses it at the first letter (#3354).
 *
 * Two navigations keep the reset. One is that after which the browser would
 * move the focus by itself ({@link movesFocus}). The other is a write that ends
 * such a one before its reset, as a guard's redirect does: the browser resets
 * nothing after a navigation it has aborted. `navigation.navigate()` and
 * `history.pushState()` abort the running navigation and dispatch the event of
 * the new one within the call, no microtask between them; before the event of
 * a traversal the browser runs the microtasks, and a traversal takes no reset
 * over (measured on Chromium 159, Firefox 159 and WebKit 27.2).
 *
 * They leave the option out rather than name it: `"after-transition"` would
 * override a `"manual"` that a listener of the app asked for earlier.
 */
function intercept(
  event: NavigateEvent,
  options: NavigationInterceptOptions,
): void {
  if (!movesFocus(event) && !page[RESET_SKIPPED]) {
    event.intercept({ ...options, focusReset: "manual" });

    return;
  }

  event.intercept(options);
  event.signal.addEventListener("abort", () => {
    page[RESET_SKIPPED] = true;
    queueMicrotask(() => {
      page[RESET_SKIPPED] = false;
    });
  });
}

/**
 * Whether the browser, left to itself, would move the focus. A navigation that
 * leaves the document opens the new one with the focus on its `<body>` or on
 * its first `autofocus` element; the plugin's own writes only write the
 * history. A link to a fragment takes the focus to the element it scrolls to,
 * and leaves it when the page has none: the `#` of a link that is a button,
 * among others. The reset gives way to the scroll. In an intercepted
 * navigation Firefox scrolls to the first fragment alone (measured on
 * Firefox 159), and there the reset takes the focus off the link.
 */
function movesFocus(event: NavigateEvent): boolean {
  if (event.info === PLUGIN_SYNC_INFO) {
    return false;
  }

  return (
    !event.destination.sameDocument ||
    (event.sourceElement != null && hasTarget(event.destination.url))
  );
}

/**
 * Whether the fragment of `url` names an element, looked up as the browser
 * does: by `id` or the `name` of an `<a>`, as the URL writes it, then decoded.
 */
function hasTarget(url: string): boolean {
  const written = fragmentOf(url).slice(1);

  return [written, urlToPathAndHash(url, "").hash].some(
    (name) =>
      // eslint-disable-next-line unicorn/prefer-query-selector -- ids may contain CSS-unsafe chars
      document.getElementById(name) !== null ||
      [...document.querySelectorAll("a[name]")].some(
        (anchor) => anchor.getAttribute("name") === name,
      ),
  );
}

/** The URL up to its fragment. */
function withoutFragment(url: string): string {
  const at = url.indexOf("#");

  return at === -1 ? url : url.slice(0, at);
}

/** The fragment with its `#`: an empty one is another than none. */
function fragmentOf(url: string): string {
  return url.slice(withoutFragment(url).length);
}

/**
 * A write after the transition aborted this navigation: the plugin's, on one
 * {@link redirectBeforeCommit} left alone, or the app's, as the router lands.
 * The browser applies no scroll to an aborted navigation, so the plugin asks
 * for the one it skipped (#2751).
 *
 * A traversal gets its position back only in Chromium; Firefox and WebKit
 * end at the top (measured on Firefox 155 and WebKit 26.6).
 *
 * The scroll comes even when another listener intercepted the navigation
 * with `scroll: "manual"`, which the event does not report (measured on
 * Chromium 153, Firefox 155 and WebKit 26.6). A navigation scrolls once: that
 * listener's own `event.scroll()` afterwards throws. Its callers skip a
 * navigation the browser does not scroll: a traversal whose scroll the page
 * restores ({@link pageRestoresScroll}) and a write
 * ({@link writesHistoryOnly}).
 */
function scrollIfAborted(event: NavigateEvent): void {
  if (event.signal.aborted) {
    event.scroll();
  }
}

/**
 * Starts the router's navigation. What throws before it begins is a failure of
 * the call, which core never hears of, so the line is written here; core
 * reports what the navigation itself fails with.
 *
 * A call core refuses — from inside a router notification, for one — takes the
 * refusal of the address with it, and that is what the line carries: the
 * application has no other trace of what its codec threw.
 */
function begin(
  run: () => Promise<State>,
  refused: Error | undefined,
): Promise<State> {
  // eslint-disable-next-line sonarjs/no-try-promise -- the try captures the SYNC throw alone; the caller awaits the navigation
  try {
    return run();
  } catch (error) {
    const unheard = error instanceof RouterError ? refused : error;

    if (unheard !== undefined) {
      console.error(
        "[navigation-plugin] Critical error in navigate handler",
        unheard,
      );
    }

    throw error;
  }
}

/**
 * Runs the router's navigation for one the handler took — `run` answers
 * `undefined` for one that asks the router for none — and answers whether the
 * router stands on its destination: `false` when the browser has ended the
 * navigation, or the transition was cancelled and another navigation owns the
 * URL once a look finds none the router announced since running. A refusal, a
 * cancel nothing else owns the URL behind, or a crash rejects.
 */
async function withRecovery(
  run: () => Promise<State> | undefined,
  router: Router,
  browser: NavigationBrowser,
  taken: Taken,
  base: string,
  ownedElsewhere: () => Promise<boolean>,
): Promise<boolean> {
  try {
    await run();

    return true;
  } catch (error) {
    // The browser has ended this navigation, and a return from here would end
    // the one it is about to announce: what has ended it decides (`follow`).
    if (taken.signal.aborted) {
      return false;
    }

    if (!(error instanceof RouterError)) {
      returnToOrigin(router, browser, taken, base);

      throw error;
    }

    // TRANSITION_CANCELLED with another navigation owning the URL — one of the
    // router's that commits, or one the browser starts meanwhile — that one is
    // responsible for syncing URL/state, and our own sync would race against
    // it. A router navigation still running decides when it ends, and the
    // intercept waits for it (#2802). With none — a guard cancelled this
    // navigation quietly (#2796), or the newer one is refused or cancelled in
    // turn — the router stays put, and it returns as a refusal does.
    //
    // SAME_STATES: the router already shows the target state, but the entry
    // the browser committed can carry an alias of it — a `forwardTo` source,
    // a trailing slash the router strips. The entry gets the router's URL, as
    // the History API plugins resync it (#2744); a URL that differs only in
    // its fragment keeps it.
    if (
      error.code === errorCodes.TRANSITION_CANCELLED &&
      (await ownedElsewhere())
    ) {
      return false;
    }

    if (error.code === errorCodes.SAME_STATES) {
      if (standsOnAlias(router, browser, base)) {
        syncUrlToRouterState(router, browser, base);
      }

      return true;
    }

    // Other RouterError codes (CANNOT_DEACTIVATE, CANNOT_ACTIVATE,
    // ROUTE_NOT_FOUND, …) and a cancel nothing else owns the URL behind — the
    // router stayed, state is unchanged, but the Navigation API has already
    // committed the navigation, and it does not roll an intercepted navigation
    // back when the handler rejects.
    returnToOrigin(router, browser, taken, base);

    // The intercept rejects with the refusal: a navigation that finishes
    // has the browser apply its scroll to the page the router stayed on.
    throw error;
  }
}

/**
 * The entry the router stands on: `undefined` when a later push has removed it,
 * or a `replace` has put its own URL there.
 */
function originOf(
  browser: NavigationBrowser,
  taken: Taken,
): NavigationHistoryEntry | undefined {
  return browser
    .entries()
    .find((entry) => entry.key === taken.from && entry.url === taken.fromUrl);
}

/**
 * Takes the browser back to the entry the router stood on when it took a
 * navigation it refused (#2740). The browser stands on the refused
 * destination; rewriting that entry with the router's URL would replace the
 * page the user meant to reach with a copy of the one they stayed on, so it is
 * left in place.
 *
 * A `replace` keeps the key of the entry it replaces, so origin and
 * destination are one entry: that entry is rewritten with the router's URL. So
 * is the current one when the origin is unknown or gone ({@link originOf}), or
 * the browser does not travel. A navigation the router committed since owns the
 * URL, and nothing is written.
 */
function returnToOrigin(
  router: Router,
  browser: NavigationBrowser,
  taken: Taken,
  base: string,
): void {
  if (router.getState() !== taken.state) {
    return;
  }

  try {
    const origin = originOf(browser, taken);

    if (origin) {
      // The browser never left it when a redirect held the navigation and a
      // download cancelled it before its commit (#2751).
      if (origin.key !== browser.currentEntry?.key) {
        browser.traverseTo(origin.key);
      }

      return;
    }
  } catch (error) {
    console.error(
      "[navigation-plugin] Failed to return to the entry the navigation started from",
      error,
    );
  }

  syncUrlToRouterState(router, browser, base);
}

/**
 * Whether the browser stands on another path or query than the router's state
 * — an alias of it, such as a `forwardTo` source. A URL that differs only in
 * its fragment is not one, and neither is an entry whose URL is unknown.
 */
function standsOnAlias(
  router: Router,
  browser: NavigationBrowser,
  base: string,
): boolean {
  const url = browser.currentEntry?.url;

  return url != null && !isOfPage(url, router.getState(), base);
}

function syncUrlToRouterState(
  router: Router,
  browser: NavigationBrowser,
  base: string,
): void {
  const currentState = router.getState();

  if (!currentState) {
    return;
  }

  try {
    // The URL is the state's own path, query included (#1586), as
    // `onTransitionSuccess` writes it: a rebuild from the route name drops
    // the trailing slash `trailingSlash: "preserve"` keeps in `state.path`.
    // Preserve hash on recovery (#532): reading from state.context.url
    // keeps the visible URL fragment intact when a guard rejects a hash-
    // bearing navigation.
    const ctxHash = (
      currentState.context as { url?: { hash?: string } } | undefined
    )?.url?.hash;
    const url = buildEntryUrl(currentState.path, ctxHash, base);

    // An entry whose URL already is the router's is left alone, as
    // `onTransitionSuccess` leaves it (#580): the write would abort the
    // browser's navigation for nothing (#2751).
    if (isSameHref(url, browser.currentEntry?.url)) {
      return;
    }

    // browser.navigate inside `createNavigationBrowser` tags `info` with
    // PLUGIN_SYNC_INFO so the navigate event this fires is recognised by
    // the handler and short-circuited — no manual flag management here.
    browser.navigate(url, {
      state: {
        name: currentState.name,
        params: currentState.params,
        // The buffered entry state is two-channel since RFC-4 M2 (#1548) —
        // see the shape documented in CLAUDE.md. Omitting `search` here made
        // the recovery path the one writer producing a narrower entry than
        // every other, so a reader restoring from it saw a state the router
        // never held (#1586).
        search: currentState.search,
        path: currentState.path,
      },
      history: "replace",
    });
  } catch (syncError) {
    console.error(
      "[navigation-plugin] Failed to sync URL to router state",
      syncError,
    );
  }
}
