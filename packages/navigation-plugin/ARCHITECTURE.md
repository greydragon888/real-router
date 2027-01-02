# Architecture

> Detailed architecture for AI agents and contributors

## Overview

`@real-router/navigation-plugin` synchronizes router state with the browser URL via the Navigation API (`globalThis.navigation`). It's a drop-in replacement for `browser-plugin` with the same options and compatible extensions, plus exclusive history-inspection extensions that the History API cannot provide.

**Core role:** A thin adapter between the Navigation API and the platform-agnostic router core.
Contains no navigation business logic — only URL synchronization and navigate event handling.

**Integration points with the core:**

- `addInterceptor("start", ...)` — makes `path` in `router.start()` optional
- `extendRouter()` — formally registers all its extensions on the router instance with conflict detection and automatic cleanup
- `claimContextNamespace("navigation")` — claims the `navigation` namespace on `state.context` for writing `NavigationMeta`
- `declare module "@real-router/core/types"` — augments `StateContext` with `navigation?: NavigationMeta`
- `declare module "@real-router/core"` — adds compile-time types for extension methods to the `Router` interface
- Plugin hooks (`onStart`, `onStop`, `onTransitionStart`, `onTransitionError`, `onTransitionSuccess`, `teardown`) — react to router events

## Package Structure

```
navigation-plugin/
├── src/
│   ├── index.ts               — Public API + module augmentation; exports PLUGIN_SYNC_INFO sentinel
│   ├── factory.ts             — navigationPluginFactory (validation, normalization, instance creation)
│   ├── plugin.ts              — NavigationPlugin class (runtime behavior); same-URL guard in onTransitionSuccess
│   ├── types.ts               — Types (NavigationPluginOptions, NavigationBrowser, NavigationMeta, NavigationDirection, NavigationSharedState)
│   ├── history-extensions.ts  — Navigation API history extensions (peekBack, peekForward, hasVisited, etc.)
│   ├── navigate-handler.ts    — Navigate event handler (createNavigateHandler, withRecovery); plugin-event detection via `event.info === PLUGIN_SYNC_INFO`
│   ├── navigation-browser.ts  — NavigationBrowser implementation (createNavigationBrowser tags every router-driven nav.navigate / nav.traverseTo call with `info: PLUGIN_SYNC_INFO`); exports the sentinel constant
│   ├── href-utils.ts          — buildEntryUrl(path, hash, base), the URL onTransitionSuccess, a recovery and the precommit redirect use; isSameHref(target, currentHref), the URL-canonical equality behind the same-URL guard
│   ├── ssr-fallback.ts        — createNavigationFallbackBrowser (no-op fallback for SSR)
│   ├── validation.ts          — Options validation (delegates to browser-env)
│   ├── constants.ts           — Constants (defaultOptions = sharedUrlPluginDefaults from browser-env, source, LOGGER_CONTEXT)
│   └── browser-env/           — Symlink → shared/browser-env (extractPath, buildUrl, urlToPath, safeParseUrl, shouldReplaceHistory, createStartInterceptor, createReplaceHistoryState, createPluginBuildUrl, hash encoding helpers, etc.)
```

> **Note:** `plugin-utils.ts` is **not** a local file — `createStartInterceptor`, `createReplaceHistoryState`, and `createPluginBuildUrl` live in `shared/browser-env/plugin-utils.ts` and are imported via the `./browser-env` symlink.

## Module Dependency Graph

```
index.ts
    └── factory.ts
            ├── plugin.ts
            │       ├── history-extensions.ts
            │       │       └── browser-env (extractPath)
            │       ├── navigate-handler.ts
            │       │       ├── browser-env (normalizeHashInput, urlToPathAndHash)
            │       │       ├── href-utils.ts (buildEntryUrl, isSameHref)
            │       │       └── navigation-browser.ts (PLUGIN_SYNC_INFO)
            │       ├── href-utils.ts (buildEntryUrl, isSameHref)
            │       │       └── browser-env (buildUrl, encodeHashFragment)
            │       ├── plugin-utils.ts
            │       ├── constants.ts
            │       └── browser-env (shouldReplaceHistory)
            ├── navigation-browser.ts
            │       └── browser-env (createHeldWrites, safelyEncodePath, extractPath)
            ├── ssr-fallback.ts
            │       └── browser-env (createWarnOnce)
            ├── validation.ts
            │       ├── constants.ts
            │       └── browser-env (createOptionsValidator, safeBaseRule)
            ├── constants.ts
            │       └── browser-env (sharedUrlPluginDefaults)
            └── browser-env (isBrowserEnvironment, normalizeBase)

types.ts  ← imported by factory.ts, plugin.ts, navigate-handler.ts, navigation-browser.ts, plugin-utils.ts, ssr-fallback.ts
```

External dependencies:

| Dependency           | What it provides                                                                                                                                                                                                      | Used in                                                                                                                                |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `@real-router/core`  | `getPluginApi`, types (`Router`, `PluginApi`, `State`, `Plugin`, etc.)                                                                                                                                                | `factory.ts`, `plugin.ts`, `navigate-handler.ts`, `index.ts`                                                                           |
| `@real-router/core/types` | `StateContext` interface (for module augmentation)                                                                                                                                                                    | `index.ts`                                                                                                                             |
| `browser-env`        | `createHeldWrites`, `normalizeBase`, `safelyEncodePath`, `safeParseUrl`, `shouldReplaceHistory`, `isBrowserEnvironment`, `createWarnOnce`, `createOptionsValidator`, `extractPath`, `buildUrl`, `urlToPath`, `extractPathFromAbsoluteUrl` | `factory.ts`, `plugin.ts`, `navigate-handler.ts`, `navigation-browser.ts`, `ssr-fallback.ts`, `validation.ts`, `history-extensions.ts` |

## Factory + Class Pattern

### Separation of Concerns

`navigationPluginFactory()` in `factory.ts` and `NavigationPlugin` in `plugin.ts` are intentionally separate:

```
navigationPluginFactory(opts?, browser?)   ← factory.ts
        │
        │  Runs once on call:
        │  - validateOptions()
        │  - base path normalization (normalizeBase from browser-env)
        │  - Navigation API availability check (throws if not supported)
        │  - createNavigationBrowser() or createNavigationFallbackBrowser()
        │  - transitionOptions construction
        │  - NavigationSharedState creation
        │
        └── returns PluginFactory (closure)
                │
                │  Called by the router on router.usePlugin():
                │
                ├── REGISTERED.has(router)? → throws, nothing registered
                ├── new NavigationPlugin(router, api, options, browser, ...)
                │           │
                │           │  Constructor:
                │           │  - registers start interceptor
                │           │  - calls api.extendRouter({buildUrl, matchUrl, urlToPath, getLocation, holdAddress, replaceHistoryState, ...9 exclusive})
                │           │  - creates navigate event handler and lifecycle
                │           │
                │           └── .getPlugin()  → Plugin { onStart, onStop, ... }
                │
                └── REGISTERED.add(router) → returns the plugin with a teardown
                    that deletes the router from REGISTERED, then runs its own
```

`REGISTERED` is a module-level `WeakSet` of the routers the plugin is registered on. A clone carries its base's plugins, so a registration there is refused too.

**Why this split instead of a single object?**

- `factory.ts` runs once — expensive operations (validation, browser creation, API check) don't repeat on every `usePlugin()` call
- `NavigationPlugin` wires together NavigationBrowser with plugin-specific URL logic — a class encapsulates the setup cleanly
- Testability: `NavigationPlugin` can be instantiated directly with a mock `NavigationBrowser` and `PluginApi`
- Lifecycle: the constructor registers the interceptor and extends the router via `api.extendRouter()`; `teardown` calls the returned unsubscribe to remove extensions

### Creation Flow

```typescript
// factory.ts
export function navigationPluginFactory(opts?, browser?): PluginFactory {
  if (!browser && isBrowserEnvironment() && !("navigation" in globalThis)) {
    throw new Error(
      "[navigation-plugin] Navigation API is not supported. Use @real-router/browser-plugin instead.",
    );
  }

  validateOptions(opts);
  const options = { ...defaultOptions, ...opts };
  options.base = normalizeBase(options.base);

  const resolvedBrowser = browser ?? createBrowser(options.base);
  const transitionOptions = { forceDeactivate, source, replace: true as const };
  const shared: NavigationSharedState = { removeNavigateListener: undefined };

  return function navigationPlugin(routerBase) {
    if (REGISTERED.has(routerBase)) {
      throw new Error("[navigation-plugin] is already registered on this router — …");
    }

    const plugin = new NavigationPlugin(
      routerBase as Router,
      getPluginApi(routerBase),
      options,
      resolvedBrowser,
      transitionOptions,
      shared,
    ).getPlugin();

    REGISTERED.add(routerBase); // after the last call that may throw

    return {
      ...plugin,
      teardown: () => {
        REGISTERED.delete(routerBase);

        return plugin.teardown?.();
      },
    };
  };
}

function createBrowser(base: string): NavigationBrowser {
  if ("navigation" in globalThis) {
    return createNavigationBrowser(base);
  }

  return createNavigationFallbackBrowser("navigation-plugin");
}
```

## Option Defaults

`defaultOptions` is `sharedUrlPluginDefaults` from `browser-env` — the single value of `forceDeactivate` and `base` for every URL-owning plugin (`browser`, `hash`, `navigation`). Those two options describe **router behaviour**: whether browser Back consults `canDeactivate` is one question about the app, not about a URL encoding, and the three plugins answer it identically or not at all. Identifiers (`source`, `LOGGER_CONTEXT`) stay in this package — they differ by construction.

The `Required<NavigationPluginOptions>` annotation is what keeps the split honest: an option this package adds and the shared object does not carry fails to type-check here.

A repo-level guard — `scripts/tests/url-plugin-defaults-parity.test.mjs`, run by repo-lints — fails when any of the three plugins re-types a shared option locally (whether or not the value still agrees), or when two of them grow the same new option outside the shared object. The single object stops the copies from drifting; the guard stops a copy from being created.

## Browser API Abstraction

The `NavigationBrowser` interface wraps `globalThis.navigation` and provides a testable seam:

```typescript
interface NavigationBrowser {
  getLocation: () => string;
  getHash: () => string;
  navigate: (
    url: string,
    options: { state: unknown; history: "push" | "replace" },
  ) => void;
  replaceState: (state: unknown, url: string) => void;
  updateCurrentEntry: (options: { state: unknown }) => void;
  traverseTo: (key: string) => void;
  addNavigateListener: (fn: (evt: NavigateEvent) => void) => () => void;
  entries: () => NavigationHistoryEntry[];
  /** `key`, `id`, `index`, `url`: while a traversal travels, of the entry it goes to. */
  currentEntry: CurrentEntry | null;
  /**
   * Type of the cross-document navigation that activated this document.
   * Reads `navigation.activation.navigationType`. Returns `undefined` when
   * unavailable (older browsers, SSR fallback). Read once by the plugin's
   * constructor to stage the record of the router's first transition or commit.
   */
  getActivationType: () => NavigationMeta["navigationType"] | undefined;
}
```

`createNavigationBrowser(base)` in `navigation-browser.ts` creates the real implementation wrapping `globalThis.navigation`. Only called when `"navigation" in globalThis` is true.

`createNavigationFallbackBrowser(context)` in `ssr-fallback.ts` creates a no-op implementation for SSR. The first call that warns logs the browser's one warning (`createWarnOnce` from `browser-env`); `getActivationType`, which answers that no activation is known, and `traverseTo`, which no server reaches — `traverseToLast()` rejects first — never warn.

Tests pass a mock `NavigationBrowser` as the factory's second argument, or install `MockNavigation` as `globalThis.navigation` to run the plugin's own browser (`navigationPluginOver` in `tests/helpers/testUtils.ts`).

## Start Interceptor Integration

### The Problem

`router.start(path)` in the core requires `path` as a mandatory argument — the core is platform-agnostic and knows nothing about the browser.
The plugin needs to make `path` optional without changing the core's signature.

### Solution: addInterceptor

```typescript
// plugin-utils.ts
export function createStartInterceptor(
  api: PluginApi,
  browser: NavigationBrowser,
): () => void {
  return api.addInterceptor("start", (next, path) =>
    next(path ?? browser.getLocation()),
  );
}
```

If `path` is not provided, the interceptor substitutes the current browser URL via `browser.getLocation()`.
If provided, it passes it through as-is.

`#removeStartInterceptor` stores the unsubscribe function — called in `teardown`.

## Router Augmentation

### Three Layers

Router extension involves three layers:

1. **State Context types** — `declare module "@real-router/core/types"` in `index.ts` augments the `StateContext` interface so TypeScript knows about `state.context.navigation`.
2. **Router method types** — `declare module "@real-router/core"` in `index.ts` augments the `Router` interface so TypeScript knows about all 12 extension methods.
3. **Runtime registration** — `api.extendRouter({...})` in `plugin.ts` adds the extension methods; `api.claimContextNamespace("navigation")` claims the context namespace for writing `NavigationMeta`.

### Type Augmentation (index.ts)

```typescript
declare module "@real-router/core/types" {
  interface StateContext {
    navigation?: NavigationMeta;
  }
}

declare module "@real-router/core" {
  interface Router {
    buildUrl: (
      name: string,
      params?: Params,
      search?: SearchParams,
      options?: { hash?: string },
    ) => string;
    matchUrl: (url: string) => State | undefined;
    urlToPath: (url: string) => string | undefined;
    replaceHistoryState: (
      name: string,
      params?: Params,
      search?: SearchParams,
      options?: { hash?: string },
    ) => void;
    peekBack: () => State | undefined;
    peekForward: () => State | undefined;
    hasVisited: (routeName: string) => boolean;
    getVisitedRoutes: () => string[];
    getRouteVisitCount: (routeName: string) => number;
    traverseToLast: (routeName: string) => Promise<State>;
    canGoBack: () => boolean;
    canGoForward: () => boolean;
    canGoBackTo: (routeName: string) => boolean;
    start(path?: string): Promise<State>; // overload — makes path optional
  }
}
```

### Runtime Registration via extendRouter + claimContextNamespace (plugin.ts)

```typescript
// plugin.ts, constructor
this.#claim = api.claimContextNamespace("navigation");

this.#removeExtensions = api.extendRouter({
  buildUrl: pluginBuildUrl,
  matchUrl: (url: string) => api.matchPath(urlToPath(url, options.base)),
  urlToPath: (url: string) => ownUrlToPath(url, options.base),
  getLocation: () => browser.getLocation(),
  holdAddress: this.#addressHold.holdAddress,
  replaceHistoryState: createReplaceHistoryState(
    api,
    browser,
    (path) => buildUrl(path, options.base), // the resolved state's path, prefixed
  ),
  peekBack: () => peekBack(browser, api, options.base),
  peekForward: () => peekForward(browser, api, options.base),
  hasVisited: (routeName) => hasVisited(browser, api, options.base, routeName),
  getVisitedRoutes: () => getVisitedRoutes(browser, api, options.base),
  getRouteVisitCount: (routeName) =>
    getRouteVisitCount(browser, api, options.base, routeName),
  traverseToLast: (routeName) => this.traverseToLast(routeName),
  canGoBack: () => canGoBack(browser),
  canGoForward: () => canGoForward(browser),
  canGoBackTo: (routeName) =>
    canGoBackTo(browser, api, options.base, routeName),
});
```

`extendRouter()` validates that no property with the same name already exists on the router (throws `PLUGIN_CONFLICT` if it does), adds the properties, and returns an unsubscribe function that removes them.

`claimContextNamespace("navigation")` returns `{ write, release }` — the plugin calls `claim.write(state, meta)` to attach frozen `NavigationMeta` to `state.context.navigation`, and `claim.release()` in `teardown` to free the namespace.

## Plugin Lifecycle

```
router.usePlugin(navigationPluginFactory(opts))
        │
        ▼
  navigationPlugin(router)  ← called by the core
        │
        ├── REGISTERED.has(router)? → throws, nothing registered
        ├── new NavigationPlugin(...)
        │     ├── api.claimContextNamespace("navigation") → stores #claim
        │     ├── Registers start interceptor
        │     ├── browser.getActivationType() → if defined, and getState() and
        │     │     getPreviousState() are both undefined, stages the record of
        │     │     the router's first transition or commit
        │     │     (cross-document load: F5/back-forward/typed URL — see C9)
        │     └── api.extendRouter({buildUrl, matchUrl, urlToPath, getLocation, holdAddress, replaceHistoryState, ...9 exclusive})
        │           → stores returned unsubscribe as #removeExtensions
        │
        ├── plugin.getPlugin() → { onStart, onStop, onTransitionStart, onTransitionError, onTransitionSuccess, teardown }
        └── REGISTERED.add(router) → returns that plugin with a teardown that
            deletes the router from REGISTERED, then runs its own

router.start()
        │
        ▼
  Plugin.onStart()
        ├── Drops a staged transition record: a start during a staging call is
        │   a restart from code that call ran
        ├── Notes that a load goes on (#isLoadPending)
        ├── Removes previous navigate listener (if any, via shared.removeNavigateListener)
        └── Registers new navigate listener

router.navigate() → transition starts
        │
        ▼
  Plugin.onTransitionStart(toState)
        ├── Takes the record staged for the transition, or the activation's,
        │   and files it under toState.context
        └── If it has one: claim.write(toState, record.meta)
            (makes meta available in guards via toState.context.navigation)

router.navigate() → success
        │
        ▼
  Plugin.onTransitionSuccess(toState, fromState)
        ├── Takes the record filed under toState.context — the committed state
        │   carries its start's context — or, for a success the plugin heard no
        │   start for, the record staged for the commit, or the activation's
        ├── claim.write(toState, Object.freeze(meta)) — final meta on state
        └── navigation.navigate() or navigation.updateCurrentEntry() or navigation.traverseTo()

router.navigate() → cancelled
        │
        ▼
  No hook: the transition's record is never looked up again

router.navigate() or router.start() → error
        │
        ▼
  Plugin.onTransitionError()
        └── Notes that the load is over (#isLoadPending); the transition's
            record is never looked up again

router.stop()
        │
        ▼
  Plugin.onStop()
        └── Removes navigate listener

unsubscribe() or router.dispose()
        │
        ▼
  Plugin.teardown()
        ├── Removes navigate listener
        ├── Unregisters start interceptor (#removeStartInterceptor)
        ├── Removes router extensions (#removeExtensions)
        └── Releases context namespace claim (#claim.release())
```

## Data Flow: Navigation

```
router.navigate(name, params, search, opts)
        │
        ▼
  Transition completed successfully
        │
        ▼
  Plugin.onTransitionSuccess(toState, fromState, navOptions)
        │
        ├── Use the record's meta, or derive it (navigationType, userInitiated, info, direction, sourceElement)
        │     └── claim.write(toState, Object.freeze(meta)) → state.context.navigation
        │
        ├── Resolve hash via tri-state opts.hash:
        │     prevHash = fromState ? fromState.context.url?.hash : getDecodedHash(browser)
        │     hash     = navOptions.hash !== undefined ? normalizeHashInput(navOptions.hash) : prevHash
        │     urlClaim.write(toState, { hash, hashChanged: navOptions.hashChange ?? (hash !== prevHash) })
        │
        ├── finalUrl = buildEntryUrl(toState.path, hash, base)
        │              (buildUrl(path, base), and `#` + encodeHashFragment(hash) when hash)
        │
        ├── historyState = { name, params, search, path }
        │
        ├── record.traverse set?
        │     YES: browser.traverseTo(record.traverse.key)
        │          (createNavigationBrowser tags the call with info: PLUGIN_SYNC_INFO)
        │
        ├── toState.name === UNKNOWN_ROUTE
        │   ── OR ── isSameHref(finalUrl, browser.currentEntry?.url) === true
        │     YES: browser.updateCurrentEntry({ state: historyState })
        │          (no navigate event fires; URL stays as-is — a navigation the
        │           handler redirected before its commit arrives here)
        │
        └── otherwise:
              replace = shouldReplaceHistory(navOptions, toState, fromState)
                (a transition the navigate handler starts carries replace: true)
              browser.navigate(finalUrl, { state: historyState, history: replace ? "replace" : "push" })
              (createNavigationBrowser tags the call with info: PLUGIN_SYNC_INFO so the
               re-entrant navigate event is short-circuited by the handler)
```

## Data Flow: Navigate Event

```
User clicks back/forward/link, submits a form, or navigation.navigate() fires
        │
        ▼
  navigate event → handleNavigateEvent(event)
        │
        ├── event.defaultPrevented, or router.isActive() === false? → return
        │
        ├── event.canIntercept === false? → leave() (cross-origin, traverse to another document)
        │
        ├── event.info === PLUGIN_SYNC_INFO, or event.destination.key is that of
        │   the entry held() started from (originOf())?
        │     YES: forget the last navigation taken;
        │          intercept(event, NOOP_INTERCEPT) — no router call
        │          (the first is a plugin-initiated event: an identity-based check,
        │          timing-independent; in the second the user goes back to the page
        │          the router shows, as the plugin would)
        │
        ├── downloadRequest or formData set, or navigationType === "reload"?
        │     YES: leave() — the browser downloads, submits or reloads
        │
        ├── Parse destination URL → path; reading = api.readPath(path);
        │     matchedState = reading.state, unless that is the not-found page
        │
        ├── !matchedState && !reading.refused && !event.destination.sameDocument?
        │     YES: leave() — the browser loads the page
        │
        ├── record = take(): { signal, from, fromUrl, state: router.getState(), waits: false }
        │     from / fromUrl: the key and the URL of the entry the router stands on —
        │     browser.currentEntry's (the event fires before the commit), or
        │     those of held(): that navigation was cancelled or is running, and
        │     the browser committed its entry
        │
        ├── hashChange = bringsFragment():
        │     at the router's own path and query (isOfPage()) — another fragment
        │     than that of record.fromUrl, unless history.pushState() or
        │     replaceState() writes it (writesHistory()); event.hashChange, when
        │     the browser names no current entry;
        │     at an alias of the route — a fragment the router has not published
        │
        ├── the last navigation taken = record
        │     none, at the router's own path and query without another fragment:
        │     the router holds nothing there — but for a navigation that leaves
        │     the document and opens another page than the one shown (opensAnother())
        │
        ├── follow(event, record, held()): the signal aborts while the handler has
        │     not finished? → goBack(record)
        │     A later listener of the event cancelled it → held() is the last
        │     navigation taken again, and goBack() goes for that one
        │
        ├── meta = { navigationType, userInitiated, info, direction, sourceElement }
        │     read off the event (direction needs the entry before the commit);
        │     each handler stages it for the router call it makes —
        │     deps.stage(meta, call) for a transition, deps.stageCommit(meta, call)
        │     for the not-found page's commit — so a transition that starts while
        │     a redirected navigation waits for its commit does not take it, and a
        │     call core refuses without starting a transition drops it.
        │     Written to toState.context.navigation in onTransitionStart
        │
        └── intercept(event, {
        │           precommitHandler — redirectBeforeCommit(): only for a navigation that
        │             leaves the document (!destination.sameDocument) to a URL the router
        │             rewrites, while the router has a state: redirect() to buildEntryUrl(matchedState.path,
        │             normalizeHashInput(hash), base), a throw caught; ignored by
        │             a browser without precommit handlers
        │           scroll: "manual" — unless getsBrowserScroll(): pageRestoresScroll(),
        │             a traversal in a document whose history.scrollRestoration is
        │             "manual", read at the event; writesHistoryOnly(), a push or a
        │             replace in the document with no hashChange and no sourceElement,
        │             at the path and the query of the entry it leaves
        │           focusReset: "manual" — added by intercept(), for the plugin's own
        │             events too; left out when the browser would move the focus by
        │             itself (movesFocus()), or when the call that starts this
        │             navigation has ended such a one before its reset (RESET_SKIPPED)
        │           handler: () => withRecovery(() => stays
        │             ? undefined
        │             : matchedState
        │               ? reading.navigate({ ...transitionOptions, hash, signal: event.signal })
        │               : reading.navigate())
        │             stays: an event within the document at the router's own path,
        │             query and fragment, whose address opens another page than the
        │             one shown (opensAnother()) — a 404 in its place, the parent
        │             of an index route: the page stays
        │         })
        │         (+ force and hashChange, when hashChange above)
        │         withRecovery: rejected, signal aborted → nothing: what has ended
        │                                     the navigation decides
        │                       resolved / SAME_STATES → the router stands on the
        │                                     destination: its own record is dropped,
        │                                     a newer one taken since stays; a write
        │                                     after the transition aborted the navigation
        │                                     → event.scroll() (scrollIfAborted), if
        │                                     getsBrowserScroll()
        │                       SAME_STATES → also syncUrlToRouterState() for an entry
        │                                     at another path or query
        │                       TRANSITION_CANCELLED → a task after a look — a
        │                                     microtask after the last end —
        │                                     finds no router navigation
        │                                     announced since running, or at the
        │                                     read when no look is queued
        │                                     (newer.whenSettled):
        │                                     another navigation owns the URL → nothing,
        │                                     the record stays; none → returnToOrigin(),
        │                                     rethrow (the intercept is pending meanwhile);
        │                                     a router that refused the watch → nothing,
        │                                     the record stays
        │                       other RouterError, or any other error
        │                                     → returnToOrigin(), rethrow
        │         An address with no route's state takes no options, so no signal:
        │         core commits the not-found page (allowNotFound), or rejects —
        │         ROUTE_NOT_FOUND, what reading the address threw, or a refusal
        │         of canDeactivate — and the rejection is recovered from as above.
        │         The page lands whatever aborts the navigation, and one a newer
        │         navigation aborted before the handler ran gets no event.scroll()
        │         (no silent navigateToDefault)

held(): the last navigation taken, unless the router has committed another since

goBack(record): on the next task, returnToOrigin(record), if it is still the
        last navigation taken — nothing newer has come: window.stop(), a
        download, a navigation a listener cancelled — and its handler does not
        wait for the router's own navigation (waits), whose end decides

leave(event): the browser performs this navigation itself
  │
  ├── held() answers nothing, or its handler waits for the router's own
  │   navigation? → return
  │
  ├── this navigation takes the place of the held one: the last navigation
  │   taken is held() with this event's signal, and follow() watches it
  │
  ├── a download?
  │     YES: goBack() — with no entry to go back to the return is a write,
  │          which would cancel the download within its event
  │
  └── a push, and originOf() finds the entry to go back to?
        YES: returnToOrigin(record), within the event: the traversal ends no
             load there, where a write would. After a link or a form
             (event.sourceElement) goBack() as well: WebKit gives the first
             return up for the load, and takes the second

returnToOrigin(record)
  │   The browser stands on the refused destination: the Navigation API
  │   commits before the handler runs and does not undo a rejected one.
  │
  ├── router.getState() !== record.state?
  │     YES: return — a navigation committed since owns the URL
  │
  ├── originOf(): record.from in browser.entries(), at record.fromUrl?
  │     YES: browser.traverseTo(record.from) — the return moves no entry;
  │          a refused push leaves its own entry ahead of the origin.
  │          Already the current entry → nothing: a redirected navigation a
  │          download cancelled before its commit never left it.
  │          The traversal carries PLUGIN_SYNC_INFO → NOOP_INTERCEPT.
  │          traverseTo throws → logged, then the branch below
  │
  └── otherwise (a replace kept origin's key or took its entry, a push removed
      it, or no origin is known):
        syncUrlToRouterState() — browser.navigate(router's URL, { history: "replace" }),
        the URL built by buildEntryUrl from state.path, as onTransitionSuccess builds it;
        an entry whose URL already is the router's (isSameHref) is left alone;
        a failure is logged, never thrown

  The handler rejects after it: a navigation that finishes has the browser
  apply its scroll to the page the router stayed on.
```

### Overlapping Navigations

The Navigation API keeps one ongoing navigation: a navigation that starts while another is in flight aborts it, whose `event.signal` aborts the router's transition (`TRANSITION_CANCELLED`). No deferred event queue is needed, unlike browser-plugin's popstate handling. The browser has committed the aborted navigation's entry, which the router never reached — unless a redirect held it before the commit, and the abort came first — so the next navigation inherits the aborted one's origin while the router is still in the state it took that navigation in.

What has ended a navigation decides about its URL, and its own handler does not. When the user starts the next navigation, the browser runs the microtasks between the abort and the `navigate` event, and the handler of the aborted one finishes in them: a return from there would end a navigation the plugin has not heard of. So the event of the next one decides — the router takes it and inherits the origin, or `leave()` asks the browser back — and with no event by the next task, the abort does. The rule asks the router's state, not whether the aborted navigation's handler is done. A Back or a Forward to the entry the router stands on is the return itself, made by the user. A navigation of the router's own that has cancelled the browser's comes before all of these: its write goes to the entry the browser stands on, so nothing takes the browser back until it has ended.

## URL Utilities

### browser-env URL helpers — pure functions

All URL helpers come from `shared/browser-env/url-utils.ts` (symlinked as
`src/browser-env/` into this package) and are pure (no side effects, no
direct access to globals).

**`extractPath(pathname, base)`**:

```
With base:
  pathname = "/app/users/123"
  base = "/app"
  → pathname.slice(base.length) = "/users/123"

Without base:
  → pathname as-is
```

Uses `String.startsWith()` + `String.slice()` — no regex needed for base path stripping.
The result is normalized to always start with `/`.

**`urlToPath(url, base)`**:

Delegates URL parsing to `safeParseUrl` from `browser-env`. The parser is
scheme-agnostic and total (never throws, never returns null) — see
[IMPLEMENTATION_NOTES#safeParseUrl](../../IMPLEMENTATION_NOTES.md#safeparseurl--scheme-agnostic-parser-496).
Preserves search params: the result is `extractPath(pathname, base) + search`.

**`buildUrl(path, base)`**:

Simple concatenation: `base + path`.

## NavigationMeta Storage (Claim-Based API)

Navigation metadata is delivered to `state.context.navigation` via the claim-based State Context API:

```
#claim = api.claimContextNamespace("navigation")
  — claim.write(state, meta) attaches NavigationMeta to state.context.navigation;
    the committed state's is frozen
  — claim.release() frees the namespace (called in teardown)

#staged: NavigationRecord | undefined   — NavigationRecord = { meta, traverse?: { key, hash } }
  — Set by #stage for the length of the router call that starts a transition
    (the navigate handler's, traverseToLast's); the call puts back what the
    slot held when it returns
  — Taken by onTransitionStart; dropped by onStart

#stagedCommit: NavigationRecord | undefined
  — Set by #stageCommit for the length of navigateToNotFound()'s call; the
    call puts back what the slot held when it returns
  — Read by the onTransitionSuccess of a commit made during the call, never
    by onTransitionStart

#activation: NavigationRecord | undefined
  — Set by the constructor when getState() and getPreviousState() are both
    undefined
  — Used up by the router's first transition or commit, which publishes it
    unless the start has failed before it, no other has begun, and its page
    leaves the address; while the address is held, published by the move to the
    state the address shows and taken by the commit that ends the hold
  — Dropped when the address hold is released

#isLoadPending: boolean
  — Set by onStart, taken away by onTransitionError
  — Read while #activation waits: whether the router's first transition or
    commit is that of a start, whatever page it opens

#transitions: WeakMap<object, NavigationRecord | undefined>
  — The record each transition the plugin heard start took, filed under its
    toState.context by onTransitionStart
  — Read by the onTransitionSuccess whose committed state carries that
    context; nothing else reads it
```

### Record Flow

```
Navigate event fires (browser-initiated)
  → meta = { navigationType, userInitiated, info, direction, sourceElement }  ← from event fields
  → intercept(event, { handler: async () => { stage(meta, () => reading.navigate(...)) } })
      → onTransitionStart(toState) → takes the record → claim.write(toState, meta)
      (core announces the transition within the call)
  → guards run → toState.context.navigation available
  → onTransitionSuccess → claim.write(toState, Object.freeze(meta))
```

For router-initiated navigation (no navigate event):

```
router.navigate() called
  → onTransitionStart → no record staged → no write
  → onTransitionSuccess
  → no record → derive from navOptions:
      reload && same path → "reload"
      shouldReplaceHistory → "replace" (another page of the same URL among others)
      otherwise → "push"
  → claim.write(toState, Object.freeze(derivedMeta))
```

Every navigation's state gets a `context` of its own, and `completeTransition`
commits a spread of the state the transition started with, so each success
finds the record filed under its own transition's context. A navigation that
supersedes another starts a transition with a context of its own: the
superseded transition's record is never looked up, and the newer one's success
publishes its own.

## History Extensions

The history extensions that answer about a route convert `NavigationHistoryEntry` objects to `State` with `entryToState()`; the lookup of `traverseToLast` makes the same reading through `readEntryUrl()`:

```typescript
function entryToState(entry, api, base): State | undefined {
  if (!entry?.url) return undefined;
  // api.readPath; a refusal is one warn and no reading
  const reading = readEntryUrl(entry.url, api, base);
  return routeStateOf(reading); // the not-found page is no route's state
}
```

An entry whose URL a callback of its route throws on — `decodeParams`, `forwardTo`, an interceptor, an `encodeParams` that cannot print what was read — is no route's: `peekBack` and `peekForward` answer `undefined` for it, and the others go on without it. Each reading of it writes one `warn` with the URL and the error. `api.readPath` hands the refusal back instead of throwing it, so no reader here has a `catch`.

`extractPathFromAbsoluteUrl` delegates to `safeParseUrl` — never throws,
returns a string path for any input (malformed URL → best-effort path the
matcher will then fail to resolve).

Search params are **preserved** — `extractPathFromAbsoluteUrl` returns `pathname + search`, which is needed for strict `queryParamsMode` matching. An entry like `/users?filter=active` is matched against routes declaring `?filter`; entries with undeclared search params fail the match.

**Why URL matching instead of `entry.getState()`?**

- Entries before plugin init have no state
- Entries after `getRoutesApi(router).replace(routes)` may have stale state
- Entries from other SPAs on the same origin have foreign state

**Why `safeParseUrl` instead of raw `new URL()`?** The Navigation API spec
guarantees absolute URLs, but (1) `new URL(url, globalThis.location.origin)`
throws `TypeError` on `file://` windows where `location.origin === "null"`
(the literal string), and (2) `new URL()` is 4–6× slower than a manual parser
on the hot path (`getVisitedRoutes` / `hasVisited` iterate every session-
history entry). `safeParseUrl` is scheme-agnostic and total — `entryToState`
composes cleanly without null-case branches. See
[IMPLEMENTATION_NOTES#safeParseUrl](../../IMPLEMENTATION_NOTES.md#safeparseurl--scheme-agnostic-parser-496).

URL matching is always authoritative — it reflects the current route config.

### traverseToLast

`traverseToLast(routeName)` finds the last history entry matching the route that is not the page the router shows: it skips the current entry, and every entry of that page. The page's path is read and printed as each entry's URL is — `readPath`, then `buildPathResolved` — and an entry whose state prints the same path is of the page, whatever trailing slash either URL keeps. A page that cannot be read so — no route matches its path, or a callback refuses it — keeps its own path, without a line. An entry that cannot be read is skipped, with one. It stages a record — `navigationType: "traverse"` metadata, the entry's key and its fragment — for the `navigate()` of the reading the lookup made of that entry, which commits the state a Back onto that entry commits. On `onTransitionSuccess` of the transition that call starts, the plugin calls `browser.traverseTo(key)` instead of `browser.navigate()`.

The call hands back the promise of that `navigate()` as it is, so once the navigation starts, a call nobody awaits leaves what `router.navigate()` leaves. Its body runs inside one `try`: anything thrown before that promise exists — among them no entry of the route, a browser without a current entry, a synchronous refusal of the call — rejects through `reportUnawaited` from `@real-router/core/utils`, which logs it once unless the caller handles it before yielding.

## NavigationSharedState

```typescript
interface NavigationSharedState {
  removeNavigateListener: (() => void) | undefined;
}
```

Created once in `navigationPluginFactory()` and passed to the lifecycle helpers.

**Why is it needed?**

The factory may be called again — for example, during HMR or when reusing the factory with different routers. Each new plugin instance registers its own navigate listener in `onStart`. Without `shared`, the previous listener would remain in memory.

`shared` is intentionally mutable. The instances of one factory share it, and every instance of the plugin shares the module's `REGISTERED` set.

**Factory pool — last-wins (concurrent-live caveat).** Because the single `removeNavigateListener` slot is shared — and there is a single global `window.navigation` — each `onStart` removes the previous instance's navigate listener before installing its own. The pattern is built for a pool where routers are created/destroyed **sequentially** (one live router at a time). If two routers from the same factory are live **at the same time**, only the **last-started** one receives `navigate` events; the earlier one silently desyncs. This mutual exclusivity is inherent to the single global Navigation API. For genuinely concurrent routers, give each its own factory instance. Locked by `tests/stress/listener-leak.stress.ts` (N12.3).

## Plugin-event detection (PLUGIN_SYNC_INFO sentinel)

`navigation.navigate({ history: "replace" })` fires a navigate event — unlike `history.replaceState()` which does not fire popstate. The plugin must mark its own events so the handler short-circuits them, otherwise the event loops back through `router.navigate()`.

The mechanism is identity-based: `createNavigationBrowser` tags every router-driven `nav.navigate` and `nav.traverseTo` call with `info: PLUGIN_SYNC_INFO` (a stable string sentinel exported from `navigation-browser.ts` and re-exported from the package barrel). The navigate-event handler checks `event.info === PLUGIN_SYNC_INFO` at entry and intercepts with a noop handler:

```typescript
// navigation-browser.ts (createNavigationBrowser)
writes.run(options.state, (state) => {
  nav.navigate(url, { ...options, state, info: PLUGIN_SYNC_INFO });
});

// navigate-handler.ts (createNavigateHandler)
if (event.info === PLUGIN_SYNC_INFO) {
  intercept(event, NOOP_INTERCEPT);
  return;
}
```

The bare `return` is not enough — per Navigation API spec, a same-origin `canIntercept` event left un-intercepted triggers Chromium's cross-document fallback (full reload). The noop intercept cancels that fallback without running router logic. Its `scroll: "manual"` keeps the browser from scrolling the page after the write, and the `focusReset: "manual"` that `intercept()` adds keeps it from resetting the focus: the History API does neither.

**Why identity, not a flag**: Chromium fires `navigate` events synchronously inside `nav.navigate(...)`, but Safari 26.2 WKWebView delivers them on a subsequent task. A flag raised around the call is lowered by then, so the handler would take the plugin's own write for a user navigation and re-issue it — a render-loop in Tauri releases on macOS 26.2. `event.info` travels with the event, so detection is timing-independent.

`updateCurrentEntry` is **not** tagged: it dispatches `currententrychange`, not `navigate`, so there is no event to short-circuit.

`writes` is the hold of a traversal: while a `traverseTo` travels, `navigate`, `replaceState` and `updateCurrentEntry` wait, each with a copy of its state, until `committed` settles or ten ticks of 100 ms pass (`createHeldWrites`). `currentEntry` answers a snapshot of the entry the traversal goes to meanwhile, at the URL the held writes leave it. A later `traverseTo` drops what was held before it, and so does removing the navigate listener.

Of the promises a call returns, the browser marks only `finished` of a navigation it starts as handled, and a call it refuses at once rejects both unmarked. `traverseTo` takes the `committed` of its own, whose key comes from `entries()`. A write's `committed` stays the browser's to report: it rejects only for a write that did not happen.

## Same-URL guard in onTransitionSuccess

When the destination URL of a transition is canonically equal to the browser's current URL, the plugin writes router state via `browser.updateCurrentEntry({ state })` instead of `browser.navigate(url, { history: "replace" })`. Both leave a single history entry with the new state, but `updateCurrentEntry` does not fire a navigate event — and does not trigger the cross-document fallback Safari WKWebView takes for a same-URL replace under a custom protocol.

```typescript
if (
  toState.name === UNKNOWN_ROUTE ||
  isSameHref(finalUrl, this.#browser.currentEntry?.url)
) {
  this.#browser.updateCurrentEntry({ state: historyState });
} else {
  this.#browser.navigate(finalUrl, {
    state: historyState,
    history: shouldReplaceHistory(navOptions, toState, fromState)
      ? "replace"
      : "push",
  });
}
```

`isSameHref(target, currentHref)` lives in `href-utils.ts` as a pure helper. It returns `true` when `new URL(target, currentHref).href === new URL(currentHref).href` — URL-canonical equality, so `scheme://host` and `scheme://host/` (special-scheme trailing-slash canonicalisation) compare equal. Returns `false` when `currentHref` is null/empty or either URL construction throws. The function is total over `string × (string | null | undefined)` and never throws. Property-tested in `tests/property/href-utils.properties.ts` (K1–K9 in INVARIANTS.md).

**Behavioural consequence**: same-URL transitions (initial transition to a route whose path equals the bootstrap URL; `router.navigate(name, params, search, { reload: true })` to current state; `forwardTo` redirects that don't change the path) fire no navigate event. `state.context.navigation.navigationType` still reports `"reload"` / `"replace"` for downstream consumers.

## Performance

| Optimization                      | Location                      | Effect                                                                      |
| --------------------------------- | ----------------------------- | --------------------------------------------------------------------------- |
| `String.startsWith` + `slice`     | `url-utils.ts`                | No regex needed for base path stripping                                     |
| Navigation API serialization      | Browser (native)              | No deferred queue needed — browser handles concurrency                      |
| `state.context.navigation`        | `plugin.ts`                   | Metadata lives on state — no separate storage needed                        |
| `Object.freeze(meta)`             | `plugin.ts`                   | Subscriber mutation protection without copies                               |
| `entryToState` via URL matching   | `history-extensions.ts`       | Always authoritative — no stale state issues                                |
| `createNavigationBrowser()` once  | `factory.ts`                  | Environment check and browser wrapping don't repeat                         |
| `PLUGIN_SYNC_INFO` identity check | `navigate-handler.ts`         | Constant-time, timing-independent detection of plugin-originated events     |
| Same-URL guard (`isSameHref`)     | `plugin.ts` + `href-utils.ts` | Same-URL transitions skip nav.navigate entirely → no event to short-circuit |

## Related Documents

- [ARCHITECTURE.md](../../ARCHITECTURE.md) — System architecture of the monorepo
- [core/ARCHITECTURE.md](../core/ARCHITECTURE.md) — Core architecture (Plugin API, addInterceptor)
- [browser-plugin/ARCHITECTURE.md](../browser-plugin/ARCHITECTURE.md) — History API equivalent
- [shared/browser-env/](../../shared/browser-env/) — Shared browser abstractions (source, symlinked as `src/browser-env`)
- [CLAUDE.md](CLAUDE.md) — Quick reference for AI agents
