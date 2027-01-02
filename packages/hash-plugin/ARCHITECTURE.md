# Architecture

> Detailed architecture for AI agents and contributors

## Overview

`@real-router/hash-plugin` synchronizes router state with the browser URL using hash-based routing (`#/path`). All routing information lives in the URL hash fragment — no server configuration needed.

**Core role:** A thin adapter between the browser hash and the platform-agnostic router core.
Contains no navigation business logic — only hash URL synchronization and browser event handling.

**Integration points with the core:**

- `addInterceptor("start", ...)` — makes `path` in `router.start()` optional
- `extendRouter()` — formally registers `buildUrl`, `matchUrl`, `urlToPath`, `getLocation`, `holdAddress`, `replaceHistoryState` on the router instance with conflict detection and automatic cleanup
- `declare module "@real-router/core"` — adds compile-time types for the above methods to the `Router` interface
- Plugin hooks (`onStart`, `onStop`, `onTransitionSuccess`, `teardown`) — react to router events

## Package Structure

```
hash-plugin/
├── src/
│   ├── index.ts           — Public API + module augmentation
│   ├── factory.ts         — hashPluginFactory (validation, normalization, instance creation)
│   ├── plugin.ts          — HashPlugin class (runtime behavior)
│   ├── types.ts           — Types (HashPluginOptions)
│   ├── hash-utils.ts      — Hash URL utility functions (extractHashPath, hashUrlToPath, ownHashUrlToPath, createHashPrefixRegex)
│   ├── validation.ts      — Options validation (delegates to browser-env)
│   └── constants.ts       — Constants (defaultOptions = sharedUrlPluginDefaults from browser-env + local hashPrefix, source, LOGGER_CONTEXT)
```

## Module Dependency Graph

```
index.ts
    └── factory.ts
            ├── plugin.ts
            │       ├── hash-utils.ts
            │       │       └── constants.ts
            │       └── browser-env (shared abstractions)
            ├── validation.ts
            │       └── constants.ts
            ├── constants.ts
            │       └── browser-env (sharedUrlPluginDefaults)
            └── hash-utils.ts

types.ts  ← imported by factory.ts, plugin.ts, validation.ts
```

External dependencies:

| Dependency          | What it provides                                                        | Used in                                                     |
| ------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------- |
| `@real-router/core` | `getPluginApi`, types (`Router`, `PluginApi`, `State`, etc.)            | `factory.ts`, `plugin.ts`, `index.ts`                       |
| `browser-env`       | Browser abstraction, popstate + hashchange handling, validation, URL parsing helpers | `factory.ts`, `plugin.ts`, `validation.ts`, `hash-utils.ts` |
| `browser-env`       | `isStateStrict` and `RestorableEntry` from `state-guard.ts` (`history.state` validation) | `index.ts` (the guard re-exported as `isState`)             |

## Factory + Class Pattern

### Separation of Concerns

`hashPluginFactory()` in `factory.ts` and `HashPlugin` in `plugin.ts` are intentionally separate:

```
hashPluginFactory(opts?, browser?)   ← factory.ts
        │
        │  Runs once on call:
        │  - validateOptions()
        │  - base path normalization (normalizeBase from browser-env)
        │  - createHashPrefixRegex(hashPrefix) → RegExp | null (pre-computed once)
        │  - createSafeBrowser() if no browser provided
        │  - transitionOptions construction
        │  - SharedFactoryState creation
        │
        └── returns PluginFactory (closure)
                │
                │  Called by the router on router.usePlugin():
                │
                ├── REGISTERED.has(router)? → throws, nothing registered
                ├── new HashPlugin(router, api, options, browser, prefixRegex, ...)
                │           │
                │           │  Constructor:
                │           │  - registers start interceptor (via browser-env)
                │           │  - pre-computes urlPrefix = `${base}#${hashPrefix}`
                │           │  - calls api.extendRouter({buildUrl, matchUrl, urlToPath, getLocation, holdAddress, replaceHistoryState})
                │           │  - creates popstate handler + hash-sync lifecycle (popstate & hashchange, via browser-env)
                │           │
                │           └── .getPlugin()  → Plugin { onStart, onStop, ... }
                │
                └── REGISTERED.add(router) → returns the plugin with a teardown
                    that deletes the router from REGISTERED, then runs its own
```

`REGISTERED` is a module-level `WeakSet` of the routers the plugin is registered on. A clone carries its base's plugins, so a registration there is refused too.

**Why this split instead of a single object?**

- `factory.ts` runs once — expensive operations (validation, regex pre-computation, browser detection) don't repeat on every `usePlugin()` call
- `HashPlugin` wires together browser-env helpers with hash-specific URL logic — a class encapsulates the setup cleanly
- Testability: `HashPlugin` can be instantiated directly with mock `Browser` and `PluginApi` objects
- Lifecycle: the constructor registers the interceptor and extends the router via `api.extendRouter()`; `teardown` calls the returned unsubscribe to remove extensions

### Creation Flow

```typescript
// factory.ts
export function hashPluginFactory(opts?, browser?): PluginFactory {
  validateOptions(opts);
  const options = { ...defaultOptions, ...opts };
  options.base = normalizeBase(options.base);

  const prefixRegex = createHashPrefixRegex(options.hashPrefix);
  const resolvedBrowser =
    browser ??
    createSafeBrowser(
      () =>
        safelyEncodePath(
          extractHashPath(globalThis.location.hash, prefixRegex),
        ) + globalThis.location.search,
      "hash-plugin",
    );

  const transitionOptions = { forceDeactivate, source, replace: true };
  const shared: SharedFactoryState = { removePopStateListener: undefined };

  return function hashPlugin(routerBase) {
    if (REGISTERED.has(routerBase)) {
      throw new Error(`[${LOGGER_CONTEXT}] is already registered on this router — …`);
    }

    const plugin = new HashPlugin(
      routerBase,
      getPluginApi(routerBase),
      options,
      resolvedBrowser,
      prefixRegex,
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
```

## Browser API Abstraction

The `Browser` interface, `createSafeBrowser()`, `createHistoryFallbackBrowser()`, `safelyEncodePath()`, and all SSR fallback logic live in `shared/browser-env/`, symlinked into this package as `src/browser-env`; the "Symlink Consumers" table of the root `CLAUDE.md` lists every package that shares it.

See [`shared/browser-env/`](../../shared/browser-env/) — `types.ts` (`Browser`), `safe-browser.ts`, `ssr-fallback.ts` — for the Browser interface and its two implementations.

**Key points for hash-plugin:**

- `hashPluginFactory(opts, browser)` accepts an optional `browser` argument for DI / testing
- If not provided, `createSafeBrowser()` from `browser-env` is called once during factory creation
- The `getLocation` callback passed to `createSafeBrowser` uses `extractHashPath(hash, prefixRegex)` + `safelyEncodePath()` — plugin-specific hash URL logic
- Tests pass a mock `Browser` object directly — no need to mock globals

## Start Interceptor Integration

### The Problem

`router.start(path)` in the core requires `path` as a mandatory argument — the core is platform-agnostic and knows nothing about the browser.
The plugin needs to make `path` optional without changing the core's signature.

### Solution: addInterceptor

```typescript
// plugin.ts constructor
this.#removeStartInterceptor = createStartInterceptor(api, browser);
```

`createStartInterceptor` from `browser-env` registers an interceptor that intercepts calls to `router.start(path?)`.
If `path` is not provided, it substitutes the current browser URL via `browser.getLocation()`.
If provided, it passes it through as-is.

**Why not monkey-patching?**

- `addInterceptor` is an official core API designed for plugins
- Interceptors execute in FIFO order; multiple plugins can intercept the same method
- `#removeStartInterceptor` stores the unsubscribe function — called in `teardown`

## Router Augmentation

### Two layers

Router extension involves two layers:

1. **Compile-time types** — `declare module "@real-router/core"` in `index.ts` augments the `Router` interface so TypeScript knows about the new methods.
2. **Runtime registration** — `api.extendRouter({...})` in `plugin.ts` adds the actual methods to the router instance with conflict detection and automatic cleanup.

### Type Augmentation (index.ts)

TypeScript allows extending existing interfaces via `declare module`. The plugin adds methods to the `Router` interface from the core:

```typescript
// index.ts
declare module "@real-router/core" {
  interface Router {
    buildUrl: (name: string, params?: Params, search?: SearchParams) => string;
    matchUrl: (url: string) => State | undefined;
    urlToPath: (url: string) => string | undefined;
    replaceHistoryState: (
      name: string,
      params?: Params,
      search?: SearchParams,
    ) => void;
    start(path?: string): Promise<State>; // overload — makes path optional
  }
}
```

### Runtime Registration via extendRouter (plugin.ts)

TypeScript augmentation is type-level only. The actual methods are registered in the `HashPlugin` constructor via `api.extendRouter()`:

```typescript
// plugin.ts, constructor
this.#urlPrefix = `${options.base}#${options.hashPrefix}`;

const pluginBuildUrl = (
  route: string,
  params?: Params,
  search?: SearchParams,
  opts?: { hash?: string },
) => {
  if (opts?.hash !== undefined) {
    warnHashIgnored();
  }

  const forwarded = api.forwardState(route, params ?? NO_PARAMS, search);
  const path = api.buildPathResolved(
    forwarded.name,
    forwarded.params,
    forwarded.search,
  );

  return this.#urlPrefix + path;
};

const replaceHistoryStateImpl = createReplaceHistoryState(
  api,
  browser,
  (path) => this.#urlPrefix + path, // the resolved state's path, prefixed
  false, // preserveHash: the hash is the route
);

this.#removeExtensions = api.extendRouter({
  buildUrl: pluginBuildUrl,
  matchUrl: (url: string) => api.matchPath(hashUrlToPath(url, prefixRegex)),
  urlToPath: (url: string) => ownHashUrlToPath(url, prefixRegex),
  getLocation: () => browser.getLocation(),
  holdAddress: this.#addressHold.holdAddress,
  replaceHistoryState: (name, params, search, opts) => {
    if (opts?.hash !== undefined) {
      warnHashIgnored();
    }

    replaceHistoryStateImpl(name, params, search);
  },
});
```

`buildUrl` prints the URL a click on the route lands on: `api.forwardState` applies the route's `forwardTo` and the `forwardState` interceptors, and `api.buildPathResolved` prints the result without running them again. So on a `forwardTo` source `buildUrl` prints the target's hash URL, while `router.buildPath` prints the source's own path. It asks `forwardState` rather than `buildNavigationState`, which resolves the same but also reports undeclared param keys, and a URL built for rendering commits nothing.

`createReplaceHistoryState` from `browser-env` creates the `replaceHistoryState` method — it resolves the target **and both channels** via `api.buildNavigationState` (the caller's `search` goes in, the resolved `params`/`search` come out), then writes that state as the record and builds the URL from it, both via `browser.replaceState`. Taking the query from the resolved state rather than the raw argument is what keeps a `forwardTo` hop's `defaultSearch` in `history.state` — and the URL is built from the same resolved triple, so the two halves of one `replaceState` call cannot describe different states. The record is the resolved state VERBATIM; there is no `api.makeState` re-make, because the resolved state already carries its path.

### Cleanup on teardown

Lifecycle hooks (`onStart`, `onStop`, `teardown`) are created by `createHashSyncLifecycle` from `browser-env`:

```typescript
// plugin.ts, constructor
this.#lifecycle = createHashSyncLifecycle({
  browser,
  shared,
  handler,
  cleanup: () => {
    this.#removeStartInterceptor();
    this.#removeExtensions(); // ← removes buildUrl, matchUrl, urlToPath, getLocation, holdAddress, replaceHistoryState
  },
});
```

`teardown` removes the popstate **and** hashchange listeners (both stored under the single `removePopStateListener` slot as a combined remover), then calls the `cleanup` callback which unregisters the start interceptor and router extensions.

As a safety net, `router.dispose()` also cleans up any extensions that plugins failed to remove in their `teardown`.

**Why not Proxy?**

`Router` uses private fields (`#state`, `#routes`, etc.) — they're inaccessible through a `Proxy`.
Adding methods directly to the instance is the only way to give them access to the plugin's closure.

## Type System

### HashPluginOptions

```typescript
// types.ts
interface HashPluginOptions {
  hashPrefix?: string;
  base?: string;
  forceDeactivate?: boolean;
}
```

Options are validated at runtime via `validateOptions()` in `validation.ts`, which delegates to `createOptionsValidator` from `browser-env`.

Types shared between browser-plugin and hash-plugin (`Browser`, `SharedFactoryState`, etc.) live in `browser-env`.

## SharedFactoryState

`SharedFactoryState` is defined in `browser-env` and shared between browser-plugin and hash-plugin:

```typescript
interface SharedFactoryState {
  removePopStateListener: (() => void) | undefined;
}
```

The `shared` object is created once in `hashPluginFactory()` and passed to `createHashSyncLifecycle` from `browser-env` (hash-plugin's variant of `createPopstateLifecycle` that also wires `hashchange`).

**Why is it needed?**

The factory may be called again — for example, during hot module replacement (HMR) or when reusing the factory with different routers.
Each new plugin instance registers its own popstate + hashchange listeners in `onStart`. Without `shared`, the previous listeners would remain in memory.

`shared` is intentionally mutable. The instances of one factory share it, and every instance of the plugin shares the module's `REGISTERED` set.

**Factory pool — last-wins (concurrent-live caveat).** Because the single `removePopStateListener` slot is shared, each `onStart` removes the previous instance's listeners before installing its own. (For hash-plugin the slot holds a combined remover for **both** the popstate and hashchange listeners.) The pattern is built for a pool where routers are created/destroyed **sequentially** (one live router at a time). If two routers from the same factory are live **at the same time** on one window, only the **last-started** one tracks `popstate`/`hashchange` — the earlier one silently desyncs from the URL. There is a single event stream and a single URL, so this mutual exclusivity is inherent. For genuinely concurrent routers, give each its own factory instance. Locked by `tests/stress/plugin-lifecycle-churn.stress.ts`.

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
        ├── skip? popstate + shouldReplace + canSkipPopstateHistoryWrite
        │     (browser already restored the identical entry)
        │     └── yes → no write (avoids a redundant Blink history event)
        │
        ├── url = urlPrefix + toState.path   [only when writing]
        │         └── the committed path, not a rebuild: UNKNOWN_ROUTE keeps the path it was given
        │
        └── updateBrowserState(toState, url, shouldReplace, browser)
                  │
                   ├── Create historyState = { name, params, search, path }
                   └── browser.pushState() or browser.replaceState()
```

**Note:** Unlike browser-plugin, hash-plugin does NOT preserve hash fragments (the hash IS the route).

## Data Flow: popstate (back/forward buttons) + hashchange (external fragment changes)

Event handling is delegated to `browser-env` via `createPopstateHandler`. browser-plugin wires it with `createPopstateLifecycle` (popstate only); hash-plugin wires it with `createHashSyncLifecycle` (popstate **and** hashchange). Both events reach the **same** handler; the flow below is shared:

```
User clicks back/forward (popstate) OR changes the fragment externally (hashchange)
        │  external = native <a href="#/x">, address-bar edit, location.hash=
        ▼
  addPopstateListener / addHashChangeListener → handler(evt)  (from createPopstateHandler)
        │
        ├── location = browser.getLocation()   (snapshot at fire time)
        │
        ├── a return returnOrRollback started in flight?
        │     landing on its origin: positions.settleReturn() runs the writes
        │       it held; return — no transition
        │     a hashchange on another entry of the run: return — the refused
        │       traversal's, past the dedup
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
        │     "state" in evt && isState(evt.state)? (a hashchange carries none)
        │       api.makeState(name, params, search, path) of it : undefined
        │
        ├── recorded?
        │     at the path of the page shown, on an entry with a state, where the entry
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
The `location` is snapshotted when the event fires, not when it is replayed: the in-flight navigation's `onTransitionSuccess → replaceState` overwrites the live hash location before `processDeferredEvent()` runs, so re-reading it then would resolve the wrong target.
After the current transition completes, `processDeferredEvent()` processes the last deferred event against its snapshotted location — unless the router refused the transition and the plugin travelled back, which drops it.

### popstate/hashchange dedup

`createHashSyncLifecycle` registers both listeners but must not act on both when a **hash-changing back/forward** fires the pair synchronously (one browser task) — that would double-navigate. Two type-scoped flags (`sawPopstate` / `sawHashchange`), reset on a macrotask (`setTimeout(0)`), drop whichever of the pair arrives **second**. A microtask reset would not hold: a microtask checkpoint runs between the pair's two listeners. The dedup is **order-independent** (works whether the browser fires popstate or hashchange first) and does not coalesce:

- **Separate gestures** land in separate tasks → the macrotask reset clears the flags between them, so each is handled.
- **Same-type bursts** (two rapid `popstate`s → the deferred path above) are unaffected: a `popstate` only blocks a following `hashchange`, never another `popstate`.

An **external** fragment change — a native `<a href="#/x">` or `location.hash =` — fires the same pair, `popstate` first, and the dedup drops its `hashchange`.

See [`shared/browser-env/popstate-handler.ts`](../../shared/browser-env/popstate-handler.ts) (`createHashSyncLifecycle`) for implementation details.

## Hash Utilities

### hash-utils.ts

Hash-specific URL functions. Unlike browser-plugin (which uses simple `String.slice`), hash-plugin needs regex for prefix stripping.

**`createHashPrefixRegex(hashPrefix)`**:

Pre-computes a `RegExp` for hash prefix stripping at factory creation time. Returns `null` when prefix is empty (uses simple `hash.slice(1)` instead).

```typescript
createHashPrefixRegex(""); // → null
createHashPrefixRegex("!"); // → /^#\!/
createHashPrefixRegex("."); // → /^#\./  (special chars escaped)
```

Internally calls `escapeRegExp(str)` — a private function that escapes regex-special characters in the hash prefix.

**`extractHashPath(hash, prefixRegex)`**:

```
Hash without prefix (prefixRegex = null):
  hash = "#/users/123"
  → hash.slice(1) = "/users/123"

Hash with prefix (prefixRegex = /^#\!/):
  hash = "#!/users/123"
  → hash.replace(/^#\\!/, "") = "/users/123"

Empty hash:
  → "/"
```

**`hashUrlToPath(url, prefixRegex)`**:

Delegates URL parsing to `safeParseUrl` from `browser-env`. The parser is
scheme-agnostic (works with `http(s)://`, `app://`, `tauri://`, `file://`,
etc.) and total — never throws, never returns null. No protocol whitelist,
no `context` parameter. See
[IMPLEMENTATION_NOTES#safeParseUrl](../../IMPLEMENTATION_NOTES.md#safeparseurl--scheme-agnostic-parser-496).

## Popstate Utilities, Error Recovery

Popstate event handling (`getRouteFromEvent`, `updateBrowserState`), critical error recovery, and deferred event processing all live in `browser-env` — shared between browser-plugin and hash-plugin.

See [`shared/browser-env/`](../../shared/browser-env/) for details on:

- Route extraction from popstate events (history.state validation → URL matching fallback)
- `historyState` as a subset of `State` (`name`, `params`, `search`, `path` and the entry's `position` stored in `history.state`)
- Error categorization (a refusal and a crash return to the entry the traversal started from; a `TRANSITION_CANCELLED` waits until a look finds none of the navigations announced during the traversal running, and returns unless one of them committed; `SAME_STATES`, and `TRANSITION_CANCELLED` under a router that refused the watch, resync the live entry)

## Option Defaults

`defaultOptions` spreads `sharedUrlPluginDefaults` from `browser-env` — the single value of `forceDeactivate` and `base` for every URL-owning plugin (`browser`, `hash`, `navigation`). Those two options describe **router behaviour**, and the three plugins answer that question identically or not at all. `hashPrefix` stays here: it is URL mechanics this plugin owns alone, as do `source` and `LOGGER_CONTEXT`.

The `Required<HashPluginOptions>` annotation is what keeps the split honest: an option this package adds and the shared object does not carry fails to type-check here.

A repo-level guard — `scripts/tests/url-plugin-defaults-parity.test.mjs`, run by repo-lints — fails when any of the three plugins re-types a shared option locally (whether or not the value still agrees), or when two of them grow the same new option outside the shared object. `hashPrefix` is untouched by it: an option only one plugin has is nobody's shared decision.

## Options Validation

`validation.ts` delegates to `createOptionsValidator` from `browser-env`. The validator iterates over the keys of the provided options, compares `typeof value` against `typeof defaultOptions[key]`.
On mismatch — throws `Error` with a descriptive message (`[hash-plugin] Invalid type for '${key}': expected ${expected}, got ${actual}`).

## Plugin Lifecycle

```
router.usePlugin(hashPluginFactory(opts))
        │
        ▼
  hashPlugin(router)  ← called by the core
        │
        ├── REGISTERED.has(router)? → throws, nothing registered
        ├── new HashPlugin(...)
        │     ├── Registers start interceptor
        │     └── api.extendRouter({buildUrl, matchUrl, urlToPath, getLocation, holdAddress, replaceHistoryState})
        │           → stores returned unsubscribe as #removeExtensions
        │
        ├── plugin.getPlugin() → { onStart, onStop, onTransitionSuccess, teardown }
        └── REGISTERED.add(router) → returns that plugin with a teardown that
            deletes the router from REGISTERED, then runs its own

router.start()
        │
        ▼
  Plugin.onStart()
        ├── Removes previous popstate + hashchange listeners (if any)
        └── Registers new popstate + hashchange listeners (combined remover)

router.navigate() → success
        │
        ▼
  Plugin.onTransitionSuccess()
        └── pushState / replaceState

router.stop()
        │
        ▼
  Plugin.onStop()
        └── Removes popstate + hashchange listeners

unsubscribe() or router.dispose()
        │
        ▼
  Plugin.teardown()
        ├── Removes popstate + hashchange listeners
        ├── Unregisters start interceptor (#removeStartInterceptor)
        └── Removes router extensions (#removeExtensions)
```

## Hash Mode

```
URL: https://example.com/#!/users/123

hashPrefix = "!"
base = ""

buildUrl("users.profile", { id: "123" })
  → forwardState + buildPathResolved = "/users/123"   // resolves forwardTo
  → urlPrefix + "/users/123" = "#!/users/123"   (urlPrefix = "" + "#" + "!" = "#!")

extractHashPath("#!/users/123", prefixRegex)   (prefixRegex = /^#\!/)
  → hash.replace(/^#\\!/, "") = "/users/123"
```

No server configuration needed — all routing lives in the hash.

### With base path

```
URL: https://example.com/app#!/users/123

hashPrefix = "!"
base = "/app"

buildUrl("users.profile", { id: "123" })
  → "/app#!/users/123"
```

`base` is prepended before the hash fragment. Useful when the app is served from a subpath.

## Performance

| Optimization                           | Location      | Effect                                                 |
| -------------------------------------- | ------------- | ------------------------------------------------------ |
| `createHashPrefixRegex` (pre-computed) | `factory.ts`  | RegExp compiled once at factory creation, not per call |
| Pre-computed `urlPrefix`               | `plugin.ts`   | each URL takes its prefix by one concatenation         |
| `isTransitioning` flag                 | `browser-env` | Blocks concurrent popstate processing without a queue  |
| Last-write-wins for deferred events    | `browser-env` | Intermediate states are skipped without accumulation   |
| `historyState` as a subset of State    | `browser-env` | Less data stored in `history.state`                    |
| `createSafeBrowser()` called once      | `factory.ts`  | Environment check doesn't repeat                       |

## Differences from browser-plugin

| Aspect             | browser-plugin                             | hash-plugin                                     |
| ------------------ | ------------------------------------------ | ----------------------------------------------- |
| URL format         | `/app/users/123`                           | `#!/users/123`                                  |
| Path extraction    | `String.startsWith` + `slice`              | Pre-computed RegExp via `createHashPrefixRegex` |
| Hash preservation  | Preserves hash when paths match            | N/A — hash IS the route                         |
| Event sources      | `popstate` only (`createPopstateLifecycle`) | `popstate` + `hashchange`, deduped (`createHashSyncLifecycle`) |
| Regex              | Not needed                                 | Pre-computed once at factory time               |
| Server config      | Requires fallback (all paths → index.html) | No server config needed                         |
| `buildUrl` formula | `base + path`                              | `urlPrefix + path` (pre-computed prefix)        |
| Options            | `forceDeactivate`, `base` (both from `sharedUrlPluginDefaults`) | `forceDeactivate`, `base` (shared) + `hashPrefix` (local) |

## Related Documents

- [ARCHITECTURE.md](../../ARCHITECTURE.md) — System architecture of the monorepo
- [core/ARCHITECTURE.md](../core/ARCHITECTURE.md) — Core architecture (Plugin API, addInterceptor)
- [shared/browser-env/](../../shared/browser-env/) — Shared browser abstractions (source, symlinked as `src/browser-env`)
- [browser-plugin/ARCHITECTURE.md](../browser-plugin/ARCHITECTURE.md) — History API plugin (sibling)
- [INVARIANTS.md](INVARIANTS.md) — Property-based test invariants
- [CLAUDE.md](CLAUDE.md) — Quick reference for AI agents
