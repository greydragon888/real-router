import { UNKNOWN_ROUTE } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { adoptThenable } from "@real-router/core/utils";

import {
  GHOST_EVENT_THRESHOLD,
  LISTENER_OPTIONS,
  LOGGER_CONTEXT,
  TOUCH_PRELOAD_DELAY,
  TOUCH_SCROLL_THRESHOLD,
} from "./constants";
import { isSlowConnection } from "./network";

import type {
  PreloadFn,
  PreloadFnFactory,
  PreloadPluginOptions,
  PreloadTarget,
} from "./types";
import type {
  Params,
  Plugin,
  PluginFactory,
  Router,
  SearchParams,
  State,
  TreeChangedEvent,
} from "@real-router/core";
import type { PluginApi } from "@real-router/core/api";

/**
 * What this plugin asks of the members a URL plugin adds, any of which may be
 * absent. Not `Router`: where a URL plugin's types are in the program, that
 * type holds them as always present.
 */
type UrlRouter = Pick<Router, "getState"> & {
  readonly urlToPath?: (url: string) => string | undefined;
  readonly matchUrl?: unknown;
};

const STATE_CACHE_LIMIT = 32;

/** The reaction to a rejection the plugin drops: a preload is fire-and-forget. */
const ignoreRejection = (): undefined => undefined;

export class PreloadPlugin {
  readonly #router: Router;
  readonly #url: UrlRouter;
  readonly #api: PluginApi;
  readonly #options: Required<PreloadPluginOptions>;
  readonly #getDependency: Parameters<PluginFactory>[1];
  readonly #removeExtensions: () => void;
  readonly #removeChangesSubscription: () => void;
  readonly #compiledPreloads = new Map<
    string,
    { fn: PreloadFn; factory: PreloadFnFactory }
  >();
  // Pre-resolved State cache keyed by anchor href. Populated when a hover/touch
  // reads a route off the link, consumed once via
  // router.getPreloadedState(href). Single-use semantics (delete-on-read) keep
  // the cache from drifting out of sync with current world state — once the
  // consumer commits the snapshot via api.navigateToState, the entry is gone.
  // Bounded with insertion-order eviction (#562).
  readonly #stateCache = new Map<string, State>();

  #currentAnchor: HTMLAnchorElement | null = null;
  #hoverTimer: ReturnType<typeof setTimeout> | null = null;
  #touchTimer: ReturnType<typeof setTimeout> | null = null;
  #touchStartY = 0;
  #lastTouchTarget: EventTarget | null = null;
  #lastTouchTimeStamp = Number.NaN;

  constructor(
    router: Router,
    api: PluginApi,
    options: Required<PreloadPluginOptions>,
    getDependency: Parameters<PluginFactory>[1],
  ) {
    this.#router = router;
    this.#url = router;
    this.#api = api;
    this.#options = options;
    this.#getDependency = getDependency;

    const cachedOptions = { ...options };

    this.#removeExtensions = api.extendRouter({
      getPreloadSettings: () => cachedOptions,
      getPreloadedState: (href: string): State | undefined => {
        const state = this.#stateCache.get(href);

        if (state) {
          this.#stateCache.delete(href);
        }

        return state;
      },
    });

    // Drop compiled-preload entries for routes removed from the tree. Without
    // this, `#resolvePreload` can never reach them again (no link reads as a
    // removed route), so the entry would be dead memory until teardown.
    // `add`/`update` need no `#compiledPreloads` handling — `#resolvePreload`
    // revalidates it lazily via the cached `factory` reference.
    // (`#stateCache` IS invalidated for them in `#onTreeChanged`'s `default`
    // branch — it has no lazy path; see #805.)
    this.#removeChangesSubscription = getRoutesApi(router).subscribeChanges(
      (event) => {
        this.#onTreeChanged(event);
      },
    );
  }

  getPlugin(): Plugin {
    return {
      onStart: () => {
        this.#reportMissingUrlToPath();

        document.addEventListener(
          "mouseover",
          this.#handleMouseOver,
          LISTENER_OPTIONS,
        );
        document.addEventListener(
          "touchstart",
          this.#handleTouchStart,
          LISTENER_OPTIONS,
        );
        document.addEventListener(
          "touchmove",
          this.#handleTouchMove,
          LISTENER_OPTIONS,
        );
      },

      onStop: () => {
        this.#cleanup();
      },

      teardown: () => {
        this.#cleanup();
        this.#removeChangesSubscription();
        this.#removeExtensions();
      },
    };
  }

  #onTreeChanged(event: TreeChangedEvent): void {
    switch (event.op) {
      case "remove": {
        for (const route of event.removedSubtree) {
          this.#compiledPreloads.delete(route.name);
        }

        this.#invalidateStateCache();

        break;
      }
      case "replace": {
        for (const route of event.removed) {
          this.#compiledPreloads.delete(route.name);
        }

        this.#invalidateStateCache();

        break;
      }
      case "clear": {
        this.#compiledPreloads.clear();
        this.#invalidateStateCache();

        break;
      }
      default: {
        // "add" / "update" / "rootPath" (and any future op): `#compiledPreloads`
        // is lazily revalidated in `#resolvePreload` (factory-reference compare)
        // so it needs no eager cleanup — but `#stateCache` has no lazy path; it
        // is read externally via `getPreloadedState`. Any structural mutation can
        // restale a cached href — `update` changes resolution, `add` can intercept
        // an already-cached href, `rootPath` moves every one — so drop the
        // snapshots wholesale. (#805)
        this.#invalidateStateCache();
      }
    }
  }

  /**
   * Drops all pre-resolved `State` snapshots. `#stateCache` is keyed by `href`,
   * not route name, so a removed/changed route cannot be pruned selectively —
   * clearing the whole (≤32-entry) cache prevents `getPreloadedState(href)` from
   * handing a consumer a `State` that points at a route no longer in the tree.
   * Entries repopulate on the next hover/touch.
   */
  #invalidateStateCache(): void {
    this.#stateCache.clear();
  }

  readonly #handleMouseOver = (event: MouseEvent): void => {
    if (this.#isGhostMouseEvent(event)) {
      return;
    }

    const anchor = this.#findAnchor(event.target);

    if (anchor === this.#currentAnchor) {
      return;
    }

    this.#cancelHover();
    this.#currentAnchor = anchor;

    const preload = this.#resolveAnchorPreload(anchor);

    if (!preload) {
      return;
    }

    this.#hoverTimer = setTimeout(() => {
      this.#hoverTimer = null;
      this.#runPreload(preload);
    }, this.#options.delay);
  };

  readonly #handleTouchStart = (event: TouchEvent): void => {
    this.#lastTouchTarget = event.target;
    this.#lastTouchTimeStamp = event.timeStamp;

    this.#cancelTouch();

    const anchor = this.#findAnchor(event.target);
    const preload = this.#resolveAnchorPreload(anchor);

    if (!preload || event.touches.length === 0) {
      return;
    }

    this.#touchStartY = event.touches[0].clientY;

    this.#touchTimer = setTimeout(() => {
      this.#touchTimer = null;
      this.#runPreload(preload);
    }, TOUCH_PRELOAD_DELAY);
  };

  readonly #handleTouchMove = (event: TouchEvent): void => {
    if (this.#touchTimer === null || event.touches.length === 0) {
      return;
    }

    const deltaY = Math.abs(event.touches[0].clientY - this.#touchStartY);

    if (deltaY > TOUCH_SCROLL_THRESHOLD) {
      this.#cancelTouch();
    }
  };

  // Fire-and-forget invocation of a resolved preload. The plugin is a transport
  // layer only — return values and errors are discarded. What the fn returned
  // is adopted by core's rule, `adoptThenable` (#3109): a thenable of any realm
  // is consumed and its rejection dropped, and any other value is ignored. The
  // `try/catch` holds the call and the adoption, so neither a fn that throws
  // nor a `then` that throws on its read escapes as an `uncaughtException` from
  // the timer callback with no user code in the stack (#806).
  #runPreload(preload: {
    fn: PreloadFn;
    params: Params;
    search: SearchParams;
  }): void {
    let pending: Promise<unknown> | undefined;

    try {
      // The declared `() => Promise<unknown>` is the happy-path contract; a JS
      // consumer can ignore it (the whole reason for this guard), so the result
      // is treated as `unknown` rather than assumed thenable.
      pending = adoptThenable(
        (preload.fn as (target: PreloadTarget) => unknown)({
          params: preload.params,
          search: preload.search,
        }),
      );
    } catch {
      // A throw of the fn, or of a `then` read — the same fire-and-forget
      // contract: `pending` stays `undefined`.
    }

    pending?.catch(ignoreRejection);
  }

  #findAnchor(target: EventTarget | null): HTMLAnchorElement | null {
    const anchor = target instanceof Element ? target.closest("a[href]") : null;

    // The `href` of an SVG link is an object, not a URL.
    return anchor instanceof HTMLAnchorElement ? anchor : null;
  }

  #resolveAnchorPreload(
    anchor: HTMLAnchorElement | null | undefined,
  ): { fn: PreloadFn; params: Params; search: SearchParams } | undefined {
    if (!anchor) {
      return undefined;
    }

    if ("noPreload" in anchor.dataset) {
      return undefined;
    }

    if (this.#options.networkAware && isSlowConnection()) {
      return undefined;
    }

    return this.#resolvePreload(anchor);
  }

  /**
   * A URL plugin that matches URLs and has no `urlToPath` leaves every link
   * unread, so the start says so once. Without a URL plugin there is nothing to
   * read a link with, by design, and the start says nothing.
   */
  #reportMissingUrlToPath(): void {
    if (this.#url.matchUrl !== undefined && this.#url.urlToPath === undefined) {
      this.#api.logger.warn(
        LOGGER_CONTEXT,
        "The URL plugin of this router adds no `urlToPath`, so no link is preloaded",
      );
    }
  }

  /**
   * The state of the route `href` leads to. A URL the application does not
   * print, and one no route matches, lead to none. An address whose reading a
   * callback of its route refuses leads to none either, and the refusal is
   * reported.
   */
  #readLink(href: string): State | undefined {
    const path = this.#url.urlToPath?.(href);

    if (path === undefined) {
      return undefined;
    }

    const { state, refused } = this.#api.readPath(path);

    if (refused !== undefined) {
      this.#api.logger.warn(
        LOGGER_CONTEXT,
        `The link "${href}" cannot be read, so it is not preloaded`,
        refused,
      );

      return undefined;
    }

    return state?.name === UNKNOWN_ROUTE ? undefined : state;
  }

  #resolvePreload(
    anchor: HTMLAnchorElement,
  ): { fn: PreloadFn; params: Params; search: SearchParams } | undefined {
    const state = this.#readLink(anchor.href);

    if (!state) {
      return undefined;
    }

    this.#cacheState(anchor.href, state);

    const config = this.#api.getRouteConfig(state.name);
    const factory =
      typeof config?.preload === "function"
        ? (config.preload as PreloadFnFactory)
        : undefined;

    if (!factory) {
      this.#compiledPreloads.delete(state.name);

      return undefined;
    }

    const cached = this.#compiledPreloads.get(state.name);

    if (cached?.factory === factory) {
      return { fn: cached.fn, params: state.params, search: state.search };
    }

    let fn: PreloadFn;

    try {
      fn = factory(this.#router, this.#getDependency);

      // An async function written in place of the factory (#3113), refused as
      // core's `compileGuardFactory` refuses one: a function is the preload
      // and is not read, and a thenable is consumed and refused as a factory's
      // throw is — not cached.
      const pending = typeof fn === "function" ? undefined : adoptThenable(fn);

      if (pending !== undefined) {
        pending.catch(ignoreRejection);

        return undefined;
      }
    } catch {
      return undefined;
    }

    this.#compiledPreloads.set(state.name, { fn, factory });

    return { fn, params: state.params, search: state.search };
  }

  #cacheState(href: string, state: State): void {
    // Re-insert to refresh recency ordering (Map iteration is insertion order).
    if (this.#stateCache.has(href)) {
      this.#stateCache.delete(href);
    } else if (this.#stateCache.size >= STATE_CACHE_LIMIT) {
      // Evict the oldest (first-inserted) entry. size >= LIMIT > 0, so the
      // iterator yields at least one key — destructuring it is safe. This is
      // an intentional single-eviction idiom, not a real loop; SonarJS S1751
      // flags this form (and the prior for-of+break) as a false positive (#971).
      const [oldest] = this.#stateCache.keys(); // NOSONAR -- intentional single-eviction LRU idiom, not a real loop

      this.#stateCache.delete(oldest);
    }

    this.#stateCache.set(href, state);
  }

  #isGhostMouseEvent(event: MouseEvent): boolean {
    const delta = event.timeStamp - this.#lastTouchTimeStamp;

    return (
      delta >= 0 &&
      delta < GHOST_EVENT_THRESHOLD &&
      event.target === this.#lastTouchTarget
    );
  }

  #cancelHover(): void {
    if (this.#hoverTimer !== null) {
      clearTimeout(this.#hoverTimer);
      this.#hoverTimer = null;
    }

    this.#currentAnchor = null;
  }

  #cancelTouch(): void {
    if (this.#touchTimer !== null) {
      clearTimeout(this.#touchTimer);
      this.#touchTimer = null;
    }
  }

  #cleanup(): void {
    document.removeEventListener(
      "mouseover",
      this.#handleMouseOver,
      LISTENER_OPTIONS,
    );
    document.removeEventListener(
      "touchstart",
      this.#handleTouchStart,
      LISTENER_OPTIONS,
    );
    document.removeEventListener(
      "touchmove",
      this.#handleTouchMove,
      LISTENER_OPTIONS,
    );

    this.#cancelHover();
    this.#cancelTouch();
    this.#lastTouchTarget = null;
    this.#lastTouchTimeStamp = Number.NaN;
    this.#stateCache.clear();
  }
}
