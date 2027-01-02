# Architecture

> Detailed architecture for AI agents and contributors

## Overview

`@real-router/browser-plugin` synchronizes router state with the browser URL and handles back/forward navigation using the History API (`pushState`/`replaceState`).

**Core role:** A thin adapter between the browser environment and the platform-agnostic router core.
Contains no navigation business logic — only URL synchronization and browser event handling.

**Integration points with the core:**

- `addInterceptor("start", ...)` — makes `path` in `router.start()` optional
- `extendRouter()` — formally registers `buildUrl`, `matchUrl`, `urlToPath`, `getLocation`, `holdAddress`, `replaceHistoryState` on the router instance with conflict detection and automatic cleanup
- `declare module "@real-router/core"` — adds compile-time types for the above methods to the `Router` interface
- Plugin hooks (`onStart`, `onStop`, `onTransitionSuccess`, `teardown`) — react to router events

## Package Structure

```
browser-plugin/
├── src/
│   ├── index.ts           — Public API + module augmentation (StateContext.browser, NavigationOptions.source)
│   ├── factory.ts         — browserPluginFactory + internal createDefaultBrowser (cached getLocation) + createBrowserPlugin (extends router, wires popstate, onTransitionSuccess)
│   ├── types.ts           — Types (BrowserPluginOptions, BrowserContext, BrowserSource)
│   ├── browser-env/       — Symlink → shared/browser-env (extractPath, buildUrl, urlToPath, popstate, validation, createUpdateBrowserState, …)
│   ├── validation.ts      — Options validation (delegates to browser-env)
│   └── constants.ts       — Constants (defaultOptions = sharedUrlPluginDefaults from browser-env, POPSTATE_SOURCE, LOGGER_CONTEXT)
```

## Module Dependency Graph

```
index.ts
    └── factory.ts
            ├── browser-env (shared abstractions: URL utils, popstate, validation, createUpdateBrowserState)
            ├── validation.ts
            │       └── constants.ts
            └── constants.ts
                    └── browser-env (sharedUrlPluginDefaults)

types.ts  ← imported by factory.ts, validation.ts, index.ts
```

External dependencies:

| Dependency          | What it provides                                                                                       | Used in                               |
| ------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| `@real-router/core` | `getPluginApi`, types (`Router`, `PluginApi`, `State`, etc.)                                           | `factory.ts`, `index.ts`              |
| `browser-env`       | Browser abstraction, popstate handling, validation, URL parsing, URL utils, `createUpdateBrowserState` | `factory.ts`, `validation.ts`         |
| `browser-env`       | `isStateStrict` and `RestorableEntry` from `state-guard.ts` (`history.state` validation)               | `index.ts` (the guard re-exported as `isState`) |

## Factory Pattern

### Separation of Concerns

`browserPluginFactory()` is the only public entry. Two internal helpers in the same `factory.ts` file split the work:

```
browserPluginFactory(opts?, browser?)         ← public
        │
        │  Runs once per factory call:
        │  - validateOptions()
        │  - base path normalization (normalizeBase from browser-env)
        │  - createDefaultBrowser(base) if no browser provided
        │      └── memoized getLocation: caches extractPath + safelyEncodePath
        │          keyed by (location.pathname, location.search) — sentinel "\0"
        │          for first-call miss
        │  - transitionOptions construction
        │  - SharedFactoryState creation
        │
        └── returns PluginFactory (closure)
                │
                │  Called by the router on router.usePlugin():
                │
                └── createBrowserPlugin(router, api, options, browser, ...)   ← internal function
                            │
                            │  Per-plugin-instance setup:
                            │  - REGISTERED.has(router)? → throws, nothing registered
                            │  - api.claimContextNamespace("browser")
                            │  - createUpdateBrowserState() — closure with reusable
                            │    mutable {name, params, search, path} buffer (the
                            │    History API gets a stamped copy, so reuse is safe)
                            │  - createStartInterceptor (via browser-env)
                            │  - api.extendRouter({buildUrl, matchUrl, urlToPath, getLocation, holdAddress, replaceHistoryState})
                            │  - createPopstateHandler + createPopstateLifecycle
                            │  - REGISTERED.add(router); teardown deletes it
                            │
                            └── returns Plugin { onStart, onStop, teardown, onTransitionSuccess }
```

`REGISTERED` is a module-level `WeakSet` of the routers the plugin is registered on. A clone carries its base's plugins, so a registration there is refused too.

**Why no class?**

`createBrowserPlugin` is an internal function, not a class: the state the plugin keeps (`claim`, `urlClaim`, `updateState`, the `browser` it is handed) is captured by the closures of the plugin it returns, so the package has no source file and no `export class` for it.

### Creation Flow

```typescript
// factory.ts
export function browserPluginFactory(opts?, browser?): PluginFactory {
  validateOptions(opts);
  const options = { ...defaultOptions, ...opts };
  options.base = normalizeBase(options.base);

  const resolvedBrowser = browser ?? createDefaultBrowser(options.base);

  const transitionOptions = {
    forceDeactivate: options.forceDeactivate,
    source: POPSTATE_SOURCE,
    replace: true as const,
  };
  const shared: SharedFactoryState = {
    removePopStateListener: undefined,
    removeHashChangeListener: undefined,
  };

  return function browserPlugin(routerBase) {
    return createBrowserPlugin(
      routerBase as Router,
      getPluginApi(routerBase),
      options,
      resolvedBrowser,
      transitionOptions,
      shared,
    );
  };
}
```

## Browser API Abstraction

The `Browser` interface, `createSafeBrowser()`, `createHistoryFallbackBrowser()`, `safelyEncodePath()`, and all SSR fallback logic live in `shared/browser-env/`, symlinked into this package as `src/browser-env/`; the "Symlink Consumers" table of the root `CLAUDE.md` lists every package that shares it. Sources:

- `shared/browser-env/types.ts` — `Browser`, `HistoryBrowser`, `SharedFactoryState`
- `shared/browser-env/safe-browser.ts` — `createSafeBrowser` (real History API binding)
- `shared/browser-env/ssr-fallback.ts` — `createHistoryFallbackBrowser` (no-op fallback for SSR/Node)
- `shared/browser-env/detect.ts` — `isBrowserEnvironment()`
- `shared/browser-env/history-api.ts` — `pushState`, `replaceState`, `addPopstateListener`, `getHash`, `getState` (`getState` reads `history.state` so `onTransitionSuccess` can skip a no-op popstate `replaceState`)

**Key points for browser-plugin:**

- `browserPluginFactory(opts, browser)` accepts an optional `browser` argument for DI / testing
- If not provided, `createDefaultBrowser(base)` (in `factory.ts`) wraps `createSafeBrowser()` with a memoized `getLocation` callback (caches `extractPath + safelyEncodePath` keyed by `pathname + search`)
- `createSafeBrowser` checks `typeof globalThis.window !== "undefined" && !!globalThis.history` once at construction and returns either the real `Browser` or the SSR fallback. Subsequent calls do not repeat the environment check
- Tests pass a mock `Browser` object directly — no need to mock globals

## Start Interceptor Integration

### The Problem

`router.start(path)` in the core requires `path` as a mandatory argument — the core is platform-agnostic and knows nothing about the browser.
The plugin needs to make `path` optional without changing the core's signature.

### Solution: addInterceptor

```typescript
// factory.ts — createBrowserPlugin
const removeStartInterceptor = createStartInterceptor(api, browser);
```

`createStartInterceptor` from `browser-env` registers an interceptor that intercepts calls to `router.start(path?)`.
If `path` is not provided, it substitutes the current browser URL via `browser.getLocation()`.
If provided, it passes it through as-is.

**Why not monkey-patching?**

- `addInterceptor` is an official core API designed for plugins
- Interceptors execute in LIFO order (last-registered wraps first); multiple plugins can intercept the same method
- `removeStartInterceptor` is closure-captured and invoked in `cleanup` (called by `teardown`)

## Router Augmentation

### Two layers

Router extension involves two layers:

1. **Compile-time types** — `declare module "@real-router/core"` in `index.ts` augments the `Router` interface so TypeScript knows about the new methods.
2. **Runtime registration** — `api.extendRouter({...})` in `factory.ts` (inside `createBrowserPlugin`) adds the actual methods to the router instance with conflict detection and automatic cleanup.

### Type Augmentation (index.ts)

TypeScript allows extending existing interfaces via `declare module`. The plugin adds methods to the `Router` interface from the core:

```typescript
// index.ts, lines 35-57
declare module "@real-router/core" {
  interface Router {
    buildUrl: (name: string, params?: Params) => string;
    matchUrl: (url: string) => State | undefined;
    urlToPath: (url: string) => string | undefined;
    replaceHistoryState: (name: string, params?: Params) => void;
    start(path?: string): Promise<State>; // overload — makes path optional
  }
}
```

### Runtime Registration via extendRouter (factory.ts)

TypeScript augmentation is type-level only. The actual methods are registered inside `createBrowserPlugin` via `api.extendRouter()`:

```typescript
// factory.ts — createBrowserPlugin
// forwardState() -> buildPathResolved() -> buildUrl(path, base)
const pluginBuildUrl = createPluginBuildUrl(router, options.base);

const replaceHistoryStateImpl = createReplaceHistoryState(
  api,
  browser,
  (path) => buildUrl(path, options.base), // the resolved state's path, prefixed
);

const removeExtensions = api.extendRouter({
  buildUrl: pluginBuildUrl,
  matchUrl: (url: string) => api.matchPath(urlToPath(url, options.base)),
  urlToPath: (url: string) => ownUrlToPath(url, options.base),
  getLocation: () => browser.getLocation(),
  holdAddress: addressHold.holdAddress,
  replaceHistoryState: (...args) => {
    replaceHistoryStateImpl(...args);
    syncHashFromBrowser(); // replaceState fires no hashchange
  },
});
```

`createReplaceHistoryState` from `browser-env` creates the `replaceHistoryState` method — it resolves the target **and both channels** via `api.buildNavigationState` (the caller's `search` goes in, the resolved `params`/`search` come out), then writes that state as the record and builds the URL from it, both via `browser.replaceState`. Taking the query from the resolved state rather than the raw argument is what keeps a `forwardTo` hop's `defaultSearch` in `history.state` — and the URL is built from the same resolved triple, so the two halves of one `replaceState` call cannot describe different states. The record is the resolved state VERBATIM; there is no `api.makeState` re-make, because the resolved state already carries its path.

`extendRouter()` validates that no property with the same name already exists on the router (throws `PLUGIN_CONFLICT` if it does), adds the properties, and returns an unsubscribe function that removes them.

### Cleanup on teardown

Lifecycle hooks (`onStart`, `onStop`, `teardown`) are created by `createPopstateLifecycle` from `browser-env`:

```typescript
// factory.ts — createBrowserPlugin
const lifecycle = createPopstateLifecycle({
  browser,
  shared,
  handler,
  cleanup: () => {
    removeStartInterceptor();
    removeExtensions(); // ← removes buildUrl, matchUrl, urlToPath, getLocation, holdAddress, replaceHistoryState
    claim.release();
    urlClaim.release(); // ← releases the shared "url" hash namespace
  },
});
```

`teardown` removes the popstate listener (and the `hashchange` listener it owns), then calls the `cleanup` callback which unregisters the start interceptor, router extensions, and both context-namespace claims.

As a safety net, `router.dispose()` also cleans up any extensions that plugins failed to remove in their `teardown`.

**Why not Proxy?**

`Router` uses private fields (`#state`, `#routes`, etc.) — they're inaccessible through a `Proxy`.
Adding methods directly to the instance is the only way to give them access to the plugin's closure.

## Type System

### BrowserPluginOptions

```typescript
// types.ts
interface BrowserPluginOptions {
  forceDeactivate?: boolean;
  base?: string;
}
```

Options are validated at runtime via `validateOptions()` in `validation.ts`, which delegates to `createOptionsValidator` from `browser-env`.

Pure URL functions (`extractPath`, `buildUrl`, `urlToPath`) live in `browser-env/url-utils.ts` (symlink). They accept `base: string` directly rather than the full options object — the calling code in `factory.ts` already works with validated `Required<BrowserPluginOptions>` and passes the specific values needed.

Types shared between browser-plugin and hash-plugin (`Browser`, `SharedFactoryState`, etc.) live in `browser-env`.

## SharedFactoryState

`SharedFactoryState` is defined in `browser-env` and shared between browser-plugin and hash-plugin:

```typescript
interface SharedFactoryState {
  removePopStateListener: (() => void) | undefined;
  removeHashChangeListener: (() => void) | undefined;
}
```

The `shared` object is created once in `browserPluginFactory()` and passed to `createPopstateLifecycle` from `browser-env`.

**Why is it needed?**

The factory may be called again — for example, during hot module replacement (HMR) or when reusing the factory with different routers.
Each new plugin instance registers its own popstate listener in `onStart`. Without `shared`, the previous listener would remain in memory.

`shared` is intentionally mutable. The instances of one factory share it, and every instance of the plugin shares the module's `REGISTERED` set.

**Factory pool — last-wins (concurrent-live caveat).** Because the single `removePopStateListener` slot is shared, each `onStart` removes the previous instance's listener before installing its own. The pattern is built for a pool where routers are created/destroyed **sequentially** (one live router at a time). If two routers from the same factory are live **at the same time** on one window, only the **last-started** one tracks `popstate` — the earlier one silently desyncs from the URL. There is a single `popstate` stream and a single URL, so this mutual exclusivity is inherent (who owns the URL with two live routers?). For genuinely concurrent routers, give each its own factory instance. Locked by `tests/stress/factory-instance-cleanup.stress.ts` (B7.5).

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
        ├── shouldReplaceHistory(navOptions, toState, fromState)
        │     (from browser-env: (replace ?? !fromState) || path match &&
        │      (reload || another route, without another fragment))
        │
        ├── url = buildUrl(toState.path, options.base)
        │         (toState.path is already final — no re-buildPath in onTransitionSuccess)
        │
        ├── Resolve hash (tri-state): opts.hash===undefined → cached `currentHash`;
        │     ""→clear; "value"→set. finalUrl = hash ? `${url}#${encodeHashFragment(hash)}` : url
        │
        ├── urlClaim.write(toState, { hash, hashChanged })   ← shared "url" namespace
        │
        └── updateState(toState, finalUrl, shouldReplace, browser)   ← createUpdateBrowserState() closure
                  │
                   ├── Reuse mutable buffer { name, params, search, path } (overwritten in place)
                   └── browser.pushState() or browser.replaceState()  (withEntryPositions writes a stamped copy)
```

## Data Flow: popstate (back/forward buttons)

Popstate handling is fully delegated to `browser-env` via `createPopstateHandler` + `createPopstateLifecycle`. The flow is identical for browser-plugin and hash-plugin:

```
User clicks back or forward
        │
        ▼
  browser.addPopstateListener → handler(evt)  (from createPopstateHandler)
        │
        ├── location = browser.getLocation()   (snapshot at fire time)
        │
        ├── a return returnOrRollback started in flight?
        │     landing on its origin: positions.settleReturn() runs the writes
        │       it held; return — no transition
        │     landing anywhere else: positions.abandonReturn() drops them,
        │       and the event decides as a traversal of its own
        │
        ├── isTransitioning === true?
        │     YES: deferred = { evt, location }  (last-write-wins)
        │          return
        │
        ├── isTransitioning = true
        │
        ├── start = { position: positions.current, state: router.getState() }
        │
        ├── recorded = getRouteFromEvent(evt, api)
        │     isState(evt.state)? api.makeState(name, params, search, path) of it
        │                       : undefined
        │
        ├── recorded?
        │     at the path of the page shown and its fragment, where the entry
        │       recorded another page or the address opens one — a 404 in its
        │       place, the parent of an index route: the page stays, and the entry
        │       is taken as on a SAME_STATES (keepsPage)
        │     a route's state: await api.navigateToState(recorded, transitionOptions)
        │     the not-found page, under allowNotFound: restoreNotFound(location) —
        │       router.navigateToNotFound(), unless the router shows that page
        │     otherwise: await api.readPath(location).navigate(…) — core commits
        │       the route's state or the not-found page, or rejects
        │     a throw before the navigation begins, not a RouterError → its line,
        │       "Critical error in onPopState"
        │
        ├── catch (error):
        │     SAME_STATES → rollbackUrlToCurrentState() (nothing refused)
        │     TRANSITION_CANCELLED → newer.whenSettled(): a task after a look
        │       — a microtask after the last end — finds none of the navigations
        │       announced during the traversal running, or at the read when no
        │       look is queued →
        │       returnOrRollback(start), which writes nothing when one of them
        │       committed; a traversal the browser makes meanwhile, stop() and
        │       teardown drop the wait
        │       (a router that refused the watch → rollbackUrlToCurrentState())
        │     other RouterError → returnOrRollback(start)
        │     otherwise → returnOrRollback(start); core has logged the error
        │     a write that throws on the way → "Critical error in onPopState"
        │
        └── finally:
              newer.stop() unless the traversal waits on it
              isTransitioning = false
              processDeferredEvent()
```

### Return to the entry a refused traversal started from

```
returnOrRollback(start)
  │   distance = from the live entry's position to origin's
  │
  ├── router.getState() !== start.state?
  │     YES: return — a navigation committed since owns the URL
  │
  ├── browser.go present, one run, distance ≠ 0?
  │     YES: positions.returnTo(origin); browser.go(distance); deferred = null
  │          (a popstate landing on origin is the return: no transition;
  │           one landing elsewhere is a traversal of its own)
  │          go throws → the branch below
  │
  └── otherwise: rollbackUrlToCurrentState() — the live entry is rewritten
```

The positions come from `withEntryPositions`: every state the plugin writes carries `position: { run, index }` — a replace keeps the place of the entry it rewrites, a push follows it, and each write reads that place off the live entry first. The position goes onto a copy of the writer's state, so the History API receives an object no writer keeps, and an entry holds the state it was written with even where the host stores state by reference, as jsdom does. A run starts on an entry that carries no position — the one a document loads with, one the browser or other code wrote — so only two entries of one run are `index` apart. A plugin started on an entry that carries one, as after a reload, continues its run.

While a return travels, `withEntryPositions` holds every write, each with a copy of its state, until the return lands on its origin or ten ticks of 100 ms pass (`createHeldWrites`). A replace then takes the place of the entry the traversal started from, and a push comes after it; past the bound the writes go onto the entry the browser stands on. A traversal that lands anywhere else decides, and the writes are dropped, as `stop()` and teardown drop them.

### Deferred popstate Handling

Rapid back/forward clicks generate multiple popstate events in quick succession. Processing each one is pointless — only the final state matters.

The `isTransitioning` flag blocks concurrent processing.
New events are written to the single-slot `deferred = { evt, location }` queue — each one overwrites the previous (last-write-wins).
The `location` is snapshotted when the event fires, not when it is replayed: the in-flight navigation's `onTransitionSuccess → replaceState` overwrites the live location before `processDeferredEvent()` runs, so re-reading it then would resolve the wrong target.
After the current transition completes, `processDeferredEvent()` processes the last deferred event against its snapshotted location — unless the router refused the transition and the plugin travelled back, which drops it.

```
Click 1 → onPopState → isTransitioning=true → navigate("page1")...
Click 2 → onPopState → isTransitioning=true → deferred = evt2
Click 3 → onPopState → isTransitioning=true → deferred = evt3  (evt2 discarded)
navigate("page1") done → processDeferredEvent → navigate("page3")
```

The intermediate `page2` state is skipped — this is expected behavior.

See `shared/browser-env/popstate-handler.ts` (`createPopstateHandler`) for the implementation — `isTransitioning` flag, `deferredEvent` slot, `processDeferredEvent` continuation in `onSettle`.

## URL Utilities

### browser-env/url-utils.ts — pure functions

All functions in `browser-env/url-utils.ts` (symlink → `shared/browser-env/`) are pure (no side effects, no direct access to globals).

**`extractPath(pathname, base)`**:

```
With base:
  pathname = "/app/users/123"
  base = "/app"
  → pathname.slice(base.length) = "/users/123"

Without base:
  → pathname as-is
```

Uses `String.startsWith()` + `String.slice()` — no regex needed for history mode base stripping.
The result is normalized to always start with `/` (e.g. base `"/app"` with pathname `"/app"` → `"/"` not `""`).

**`urlToPath(url, base)`**:

Delegates URL parsing to `safeParseUrl` from `browser-env`. The parser is
scheme-agnostic (works with `http(s)://`, `app://`, `tauri://`, `file://`,
etc.) and total — never throws, never returns null. No protocol whitelist,
no `context` parameter. See
[IMPLEMENTATION_NOTES#safeParseUrl](../../IMPLEMENTATION_NOTES.md#safeparseurl--scheme-agnostic-parser-496).
Preserves search params: the result is `extractPath(pathname, base) + search`.

**`buildUrl(path, base)`**:

Concatenation: `base + path`. With an empty base, a path that would read as a host — a catch-all route prints `//evil.com` for `rest: "/evil.com"` — gets the `/.` prefix: the URL parser drops the dot segment, so the pathname stays the path and the host stays the page's.

## Popstate Utilities, Error Recovery

Popstate event handling, critical error recovery, and deferred event processing live in `shared/browser-env/`:

- `shared/browser-env/popstate-utils.ts` — `getRouteFromEvent` (restores the state `history.state` holds when `isStateStrict` admits it, `undefined` otherwise), `updateBrowserState` (the four-channel projection `{ name, params, search, path }` — hash-plugin's writer and the URL rollback's, so a rollback entry carries the same members every other write site does), `createUpdateBrowserState` (mutable-buffer factory used by browser-plugin on the hot path)
- `shared/browser-env/popstate-handler.ts` — `createPopstateHandler` (deferred-queue, last-write-wins, recovery by the error's code), `createPopstateLifecycle` (popstate listener add/remove + `cleanup` callback)
- `historyState` is a subset of `State`: only `{ name, params, search, path }` and the entry's `position` are stored in `history.state` — `transition`, `context`, etc. are not persisted across reloads
- Error categorization in `popstate-handler.ts`: a refusal — a `RouterError` other than `SAME_STATES` / `TRANSITION_CANCELLED` — and anything that is not a `RouterError` go through `returnOrRollback()`; a `TRANSITION_CANCELLED` goes through it once a look finds none of the navigations announced during the traversal running, and `returnOrRollback()` writes nothing when one of them committed; `SAME_STATES`, and a `TRANSITION_CANCELLED` under a router that refused the watch, refuse nothing and resync the live entry with `rollbackUrlToCurrentState()`

## Option Defaults

`defaultOptions` is `sharedUrlPluginDefaults` from `browser-env` — the single value of `forceDeactivate` and `base` for every URL-owning plugin (`browser`, `hash`, `navigation`). Those two options describe **router behaviour**, and a user asking "does Back honour `canDeactivate`" is asking one question about their app, not about a URL encoding: the three plugins answer it identically or not at all. URL mechanics (`hashPrefix`) and identifiers (`POPSTATE_SOURCE`, `LOGGER_CONTEXT`) stay in this package — they differ by construction.

The `Required<BrowserPluginOptions>` annotation is what keeps the split honest: an option this package adds and the shared object does not carry fails to type-check here.

A repo-level guard — `scripts/tests/url-plugin-defaults-parity.test.mjs`, run by repo-lints — fails when any of the three plugins re-types a shared option locally (whether or not the value still agrees), or when two of them grow the same new option outside the shared object. The single object stops the copies from drifting; the guard stops a copy from being created.

## Options Validation

`validation.ts` delegates to `createOptionsValidator` from `browser-env`. The validator iterates over the keys of the provided options, compares `typeof value` against `typeof defaultOptions[key]`.
On mismatch — throws a plain `Error` with a descriptive message (e.g., `[browser-plugin] Invalid type for 'base': expected string, got number`).

## Plugin Lifecycle

```
router.usePlugin(browserPluginFactory(opts))
        │
        ▼
  browserPlugin(router)  ← called by the core
        │
        └── createBrowserPlugin(router, api, options, browser, ...)   ← internal function
              ├── REGISTERED.has(router)? → throws, nothing registered
              ├── Claims context namespace ("browser")
              ├── Creates updateState = createUpdateBrowserState() (per-instance buffer)
              ├── Registers start interceptor (closure-captured removeStartInterceptor)
              ├── api.extendRouter({buildUrl, matchUrl, urlToPath, getLocation, holdAddress, replaceHistoryState})
              │     → closure-captured removeExtensions
              ├── REGISTERED.add(router); teardown deletes it
              └── Returns Plugin { onStart, onStop, onTransitionSuccess, teardown }

router.start()
        │
        ▼
  Plugin.onStart()
        ├── Removes previous popstate listener (if any)
        └── Registers new popstate listener

router.navigate() → success
        │
        ▼
  Plugin.onTransitionSuccess()
        ├── shouldReplaceHistory(navOptions, toState, fromState)
        ├── hash = navOptions.hash === undefined ? cached `currentHash` : normalizeHashInput(navOptions.hash)
        ├── urlClaim.write(toState, { hash, hashChanged: navOptions.hashChange ?? hash !== publishedPrevHash })
        ├── url = buildUrl(toState.path, base); finalUrl = hash ? `${url}#${encodeHashFragment(hash)}` : url
        ├── updateState(toState, finalUrl, replaceHistory, browser)  ← reuses buffer (skipped when canSkipPopstateHistoryWrite)
        └── claim.write(toState, FROZEN_POPSTATE | FROZEN_NAVIGATE)

router.stop()
        │
        ▼
  Plugin.onStop()
        ├── Removes popstate listener (lifecycle.onStop)
        └── Removes the hashchange listener if still owned

unsubscribe() or router.dispose()
        │
        ▼
  Plugin.teardown()
        ├── Removes the hashchange listener if still owned
        ├── Removes popstate listener (lifecycle.teardown)
        └── cleanup() — removeStartInterceptor(), removeExtensions(), claim.release(), urlClaim.release()
```

## History Mode

```
URL: https://example.com/app/users/123

base = "/app"

buildUrl("users.profile", { id: "123" })
  → forwardState() -> buildPath() = "/users/123"   // resolves forwardTo
  → buildUrl("/users/123", "/app") = "/app/users/123"

extractPath("/app/users/123", { base: "/app" })
  → "/users/123"
```

Requires a server-side fallback (all paths → `index.html`).

### Hash Fragment Support

URL fragments are first-class state via the `state.context.url` namespace, written by the plugin in `onTransitionSuccess` with tri-state semantics:

```typescript
// factory.ts — onTransitionSuccess
// "preserve" reads the cached `currentHash` (kept fresh by a hashchange listener
// + the plugin's own nav-writes), NOT a per-nav location.hash read.
const browserHash = currentHash;
const publishedPrevHash =
  (fromState?.context as { url?: { hash?: string } } | undefined)?.url?.hash ??
  "";

const hash =
  navOptions.hash === undefined
    ? browserHash
    : normalizeHashInput(navOptions.hash);

currentHash = hash; // keep the cache in sync with the fragment we are committing

urlClaim.write(
  toState,
  Object.freeze({
    hash,
    // hashChanged compares the chosen hash against the PUBLISHED previous hash
    hashChanged: navOptions.hashChange ?? hash !== publishedPrevHash,
  }),
);

const url = buildUrl(toState.path, options.base);
const finalUrl = hash ? `${url}#${encodeHashFragment(hash)}` : url;
```

- `opts.hash === undefined` (default): preserves the current fragment via the cached `currentHash` — seeded in `onStart` from `getDecodedHash(browser)` (F5 / cold-load), then kept fresh by the plugin's own nav-writes and the `hashchange` listener (external anchor clicks / `location.hash =`).
- `opts.hash === ""`: clears the hash explicitly.
- `opts.hash === "value"`: sets the hash; encoded via `encodeURI(s).replace(/#/g, "%23")` to preserve RFC-3986 sub-delims.

`hashChange: true` is set by the popstate handler on browser-driven hash-only navigation (paired with `force: true` to bypass `SAME_STATES`); otherwise `hashChanged` falls back to `hash !== publishedPrevHash`, so it is `true` for **any** committed hash change (including programmatic `navigate({ hash })`). Recovery paths (`syncUrlToRouterState`, `rollbackUrlToCurrentState`) read `currentState.context.url.hash` to preserve the fragment after guard rejection. See [Wiki › Hash](https://github.com/greydragon888/real-router/wiki/Hash) for the full surface.

## Performance

| Optimization                                               | Location                        | Effect                                                                                                                                                                |
| ---------------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `String.startsWith` + `slice`                              | `browser-env/url-utils.ts`      | No regex needed for base path stripping                                                                                                                               |
| `isTransitioning` flag                                     | `browser-env`                   | Blocks concurrent popstate processing without a queue                                                                                                                 |
| Last-write-wins for deferred events                        | `browser-env`                   | Intermediate states are skipped without accumulation                                                                                                                  |
| `historyState` as a subset of `State`                      | `browser-env`                   | Less data stored in `history.state`                                                                                                                                   |
| `createSafeBrowser()` called once                          | `factory.ts`                    | Environment check doesn't repeat                                                                                                                                      |
| `FROZEN_POPSTATE` / `FROZEN_NAVIGATE` constants            | `factory.ts`              | Pre-frozen `BrowserContext` literals — no `Object.freeze()` allocation per `onTransitionSuccess`                                                                      |
| Mutable `historyState` buffer (`createUpdateBrowserState`) | `browser-env/popstate-utils.ts` | Per-instance closure reuses one `{ name, params, search, path }` object across `pushState`/`replaceState` (`withEntryPositions` writes a stamped copy, so reuse is safe) |
| Memoized `getLocation` (`createDefaultBrowser`)            | `factory.ts`              | Skips `extractPath + safelyEncodePath` when `(pathname, search)` is unchanged since the last call (popstate-storm benefit)                                            |
| `buildUrl(toState.path, base)` instead of a name rebuild   | `factory.ts`                | `toState.path` is already final, so `onTransitionSuccess` only prefixes it — and a rebuild would ask the `forwardState` seam a second time. The rollback takes the same shape via its `pathToUrl` dep |

## Stress Test Coverage

Stress tests in `tests/stress/` validate behavior under extreme conditions:

| Category  | Tests                                                              | What they verify                                                                              |
| --------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| Popstate  | popstate-storm, popstate-navigate-interleave                       | Rapid back/forward, popstate during navigation                                                |
| Guards    | cannot-deactivate-storm, mixed-guards                              | canDeactivate guard blocking under rapid back/forward; mixed sync/async timing                |
| State     | corrupted-state-storm, history-state-accumulation, exotic-state    | Corrupted `history.state` recovery, history entry growth, non-cloneable state values          |
| Lifecycle | plugin-lifecycle-churn, teardown-mid-nav, factory-instance-cleanup | Rapid plugin register/unregister, teardown during in-flight navigation, factory pool disposal |
| Memory    | history-state-accumulation (10K + heap snapshot)                   | Heap stability across long-running session                                                    |
| Race      | replace-vs-navigate                                                | `replaceHistoryState` racing concurrent `navigate()` calls                                    |

## Related Documents

- [ARCHITECTURE.md](../../ARCHITECTURE.md) — System architecture of the monorepo
- [core/ARCHITECTURE.md](../core/ARCHITECTURE.md) — Core architecture (Plugin API, addInterceptor)
- [INVARIANTS.md](INVARIANTS.md) — Property-based test invariants
- [CLAUDE.md](CLAUDE.md) — Quick reference for AI agents
