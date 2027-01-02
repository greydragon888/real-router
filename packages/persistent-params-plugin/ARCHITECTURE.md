# Architecture

> Detailed architecture for AI agents and contributors

## Overview

`@real-router/persistent-params-plugin` automatically injects a fixed set of query parameters into every navigation transition. Once a parameter value is observed in a committed state, it's stored internally and merged into the query channel of every subsequent `forwardState` call — the seam both `router.navigate` and `router.buildPath` run.

**Core role:** A stateful interceptor layer that sits between the caller's navigation params and the core's path/state builders. Contains no URL parsing or browser logic — only param merging, storage, and validation.

**Integration points with the core:**

- `addInterceptor("forwardState", ...)` — injects persistent params into every state built during navigation
- `addInterceptor("setRootPath", ...)` — declares the persistent params on every root path the router stands under, so the core's path builder knows about them
- `api.claimContextNamespace("persistentParams")` — claims exclusive write access to `state.context.persistentParams`
- Plugin hook (`onTransitionSuccess`) — reads committed state to update stored param values, then publishes snapshot to `state.context.persistentParams` via `claim.write()`
- Plugin hook (`teardown`) — removes both interceptors, releases the context claim via `claim.release()`, and sets the application's root path again, now without the names

## Package Structure

```
persistent-params-plugin/
├── src/
│   ├── index.ts              — Public API (exports factory + PersistentParamsConfig type)
│   │                           Module augmentation: StateContext.persistentParams on @real-router/core/types
│   ├── factory.ts            — persistentParamsPluginFactory (validation, initialParams, paramNamesSet, closure)
│   ├── plugin.ts             — PersistentParamsPlugin class (interceptors, state updates, teardown)
│   ├── root-path.ts          — declareNames: a root path with the tracked names declared
│   ├── param-utils.ts        — Pure param utilities (extractOwnParams, mergeParams)
│   ├── stored-value.ts       — What a committed query value stores (storedValueOf, isSameStoredValue)
│   ├── validation.ts         — Config validation (validateConfig, isValidParamsConfig, validateParamKey)
│   ├── is-primitive-value.ts — isPrimitiveValue type guard (finite number, string, boolean) for validation.ts and stored-value.ts
│   ├── types.ts              — PersistentParamsConfig type
│   └── constants.ts          — ERROR_PREFIX, LOGGER_CONTEXT
```

## Module Dependency Graph

```
index.ts
    └── factory.ts
            ├── plugin.ts
            │       ├── param-utils.ts
            │       ├── stored-value.ts
            │       │       └── is-primitive-value.ts
            │       └── constants.ts
            ├── validation.ts
            │       ├── constants.ts
            │       └── is-primitive-value.ts
            └── constants.ts

types.ts  ← imported by index.ts (type re-export), factory.ts, validation.ts

index.ts also declares module augmentation on @real-router/core/types (StateContext)
```

External dependencies:

| Dependency           | What it provides                                             | Used in                   |
| -------------------- | ------------------------------------------------------------ | ------------------------- |
| `@real-router/core`  | `getPluginApi`, types (`PluginApi`, `Params`, `State`, etc.) | `factory.ts`, `plugin.ts` |
| `@real-router/core/types` | `StateContext` interface (module augmentation target)         | `index.ts`                |

## Factory + Class Pattern

### Separation of Concerns

`persistentParamsPluginFactory()` in `factory.ts` and `PersistentParamsPlugin` in `plugin.ts` are intentionally separate:

```
persistentParamsPluginFactory(params)   ← factory.ts
        │
        │  Runs once on call:
        │  - validateConfig(params)
        │  - builds paramNames array
        │  - early return of a mark-only PluginFactory if paramNames.length === 0
        │  - builds initialParams object (array → all undefined, object → copy)
        │  - Object.freeze(initialParams)
        │  - creates paramNamesSet = new Set(paramNames)  ← ReadonlySet, shared
        │
        └── returns PluginFactory (closure)
                │
                │  Called by the router on router.usePlugin():
                │
                ├── refuseRepeat(router)  ← throws when REGISTERED holds the router
                ├── api = getPluginApi(router)
                ├── new PersistentParamsPlugin(api, initialParams, paramNamesSet)
                │           │
                │           │  Constructor:
                │           │  - api.claimContextNamespace("persistentParams")
                │           │  - api.addInterceptor("setRootPath", ...)
                │           │  - api.setRootPath(api.getRootPath())  ← the one in force takes the names
                │           │  - api.addInterceptor("forwardState", ...)
                │           │  - throws "Failed to initialize" when core refuses the root path
                │           │
                │           └── .getPlugin()  → Plugin { onTransitionSuccess, teardown }
                │
                └── REGISTERED.add(router) → returns the plugin with a teardown
                    that deletes the router from REGISTERED, then runs its own
```

`REGISTERED` is a module-level `WeakSet` of the routers the plugin is registered on. A clone carries its base's plugins, so a registration there is refused too.

**Why this split instead of a single object?**

- `factory.ts` runs once — validation and `initialParams` construction don't repeat on every `usePlugin()` call
- Every router's plugin receives the same `paramNamesSet`, typed `ReadonlySet`: nothing writes to it, so one factory result serves several routers without shared mutable state
- `PersistentParamsPlugin` encapsulates the mutable `#persistentParams` field and the interceptors' unsubscribe functions — a class makes the private field discipline explicit
- Testability: `PersistentParamsPlugin` can be instantiated directly with a mock `PluginApi`

### Creation Flow

```typescript
// factory.ts
export function persistentParamsPluginFactory(
  params: PersistentParamsConfig = {},
): PluginFactory {
  validateConfig(params);

  const paramNames = Array.isArray(params) ? params : Object.keys(params);

  if (paramNames.length === 0) {
    // Registers nothing, and still marks the router
    return (router): Plugin => {
      refuseRepeat(router);
      REGISTERED.add(router);

      return {
        teardown: () => {
          REGISTERED.delete(router);
        },
      };
    };
  }

  const initialParams: Params = {};
  // ... populate initialParams from array or object ...
  Object.freeze(initialParams);

  const paramNamesSet: ReadonlySet<string> = new Set(paramNames);

  return (router): Plugin => {
    refuseRepeat(router); // throws when REGISTERED holds the router

    const api = getPluginApi(router);
    const plugin = new PersistentParamsPlugin(
      api,
      initialParams,
      paramNamesSet, // shared by every router: nothing writes to it
    ).getPlugin();

    REGISTERED.add(router); // after the last call that may throw

    return {
      ...plugin,
      teardown: () => {
        REGISTERED.delete(router);

        return plugin.teardown?.();
      },
    };
  };
}
```

### Constructor: Context Claim, Root Path and Interceptors

The constructor claims the `"persistentParams"` context namespace, registers the `setRootPath` interceptor and sets the current root path again through it, then registers the `forwardState` one:

```typescript
// plugin.ts constructor (simplified)
this.#removeRootPathInterceptor = api.addInterceptor(
  "setRootPath",
  (next, rootPath) => next(declareNames(rootPath, paramNamesSet)),
);

try {
  api.setRootPath(api.getRootPath());
} catch (error) {
  this.#removeRootPathInterceptor();

  throw new Error(`${ERROR_PREFIX} Failed to initialize: ...`, { cause: error });
}

this.#removeForwardStateInterceptor = api.addInterceptor("forwardState", ...);
```

Core refuses the root path when one of the keys arrives in the path channel of a route whose path does not bind it: from the `defaultParams` of that route, or from the path of one whose static `forwardTo` leads to it. It refuses before it changes anything, so the router keeps its root path and its table, and the constructor takes its interceptor back. The namespace stays claimed: a second installation on that router is not supported.

### getPlugin(): hooks only, no side effects

`getPlugin()` returns a plain `Plugin` object with two hooks. It does not register anything — all registration happens in the constructor. Calling `getPlugin()` multiple times is safe.

## Data Flow: Navigation with Persistent Params

### forwardState interceptor — one seam, both doors

```
router.navigate(name, params, search?)      ← search is arg 3
router.buildPath(name, params, search?)     ← the same seam, on the caller's intent
        │
        ▼
  forwardState interceptor (registered in constructor)
        │
        ├── result = next(routeName, routeParams, routeSearch)
        │     └── core builds the State object; both channels flow through untouched
        │
        ├── #forwardStateSearch(result.name, result.search, result.params)
        │     │                    ← injects into the QUERY channel and leaves
        │     │                      result.params alone
        │     ├── extractOwnParams on both bags
        │     │     └── copies OWN keys only; every own key is kept as data, and
        │     │         nothing in the path bag is checked
        │     ├── mergeParams(#persistentParams, safeSearch)
        │     │     ├── copy all persistent keys with defined values
        │     │     │     (a stored array as an unfrozen copy of its own)
        │     │     └── overlay safeSearch (undefined → delete, else overwrite)
        │     └── for each TRACKED key — no value is checked: the query bag
        │         commits what it carries, as in bare core:
        │           absent from safeSearch,
        │           undefined in safeParams,
        │           and the route gives the
        │           name no default as a path
        │           param (makeState)?          → drop ours; a removal spelled in the
        │                                            path bag, which core reads as a
        │                                            channel error only with a VALUE
        │
        └── return { ...result, search: mergedSearch }   ← result.params passed through as-is
```

One seam, one channel. Persistent params are QUERY params by the plugin's own root declaration (`setRootPath("?a&b")`), so they are injected into `search` — the channel the built URL takes its query from. The seam runs on the navigate path and on `router.buildPath` alike, so the query it returns is both what `state.search` carries and what the URL is printed from; there is no second injection point below the validation seam a route schema registers.

`#forwardStateSearch` does **not** mutate `#persistentParams` — that would drop the param before the deactivation/activation guards run, so a rejected or cancelled transition would lose it. A removal marker (`{ key: undefined }`) is honored in **either** channel: `mergeParams` applies it in the query bag, the tracked-key loop in the path bag. The stored value is cleared in `onTransitionSuccess`, against the state that actually committed.

### onTransitionSuccess: updating stored params and publishing to state context

```
Transition committed → onTransitionSuccess(toState)
        │
        ├── toState.name === UNKNOWN_ROUTE?
        │     YES: publish the snapshot unchanged and RETURN.
        │          A 404 is hand-built with BOTH channels empty (it matched no
        │          route, so no route declares where its keys belong), so the
        │          absence below would read as a removal that nobody requested.
        │
        ├── for each key in paramNamesSet:
        │     value = storedValueOf(                 ← the query channel alone: a
        │               hasOwn(toState.search, key)    same-named path slot in
        │                 ? toState.search[key]        toState.params is the route's.
        │                 : undefined)                 A frozen copy of an array;
        │                                              undefined for a value no
        │                                              query string carries
        │
        │     stored = hasOwn(#persistentParams, key)  ← a cleared key is absent
        │              ? #persistentParams[key]          from the snapshot and
        │              : undefined                       still tracked
        │
        │     value === undefined?
        │       YES: PRIMARY removal — if stored is defined, copy
        │            #persistentParams without the key. The key stays in
        │            paramNamesSet. Covers explicit navigate({key: undefined})
        │            removals, values an outer search-schema-plugin strips,
        │            states committed through navigateToState (a history
        │            step under browser-, hash- and memory-plugin), and a
        │            value no query string carries, with one branch.
        │
        │     isSameStoredValue(stored, value)?   ← element-wise for two arrays
        │       NO: copy #persistentParams, putField(newParams, key, value)
        │
        ├── if any change: #persistentParams = Object.freeze(newParams)
        │
        └── claim.write(toState, #persistentParams)
              → publishes snapshot to state.context.persistentParams
              → runs before subscriber callbacks
```

`onTransitionSuccess` is the source of truth for what gets stored. The interceptor injects params optimistically; `onTransitionSuccess` confirms what the core actually committed and publishes the final snapshot to `state.context.persistentParams` for downstream consumers.

### Full navigation sequence

```
router.navigate("route2", { id: "2" })
        │
        ▼
  forwardState interceptor
        ├── next("route2", { id: "2" }) → State { params: { id: "2" }, search: {} }
        └── mergeParams({ mode: "dev" }, {})
              → State { params: { id: "2" }, search: { mode: "dev" } }
        │        (injected into the QUERY channel — the channel the plugin itself
        │         declared "mode" in via setRootPath("?mode"); the path bag is handed
        │         on untouched, so core has nothing to re-route)
        ▼
  core prints the URL from that query channel → "/route2/2?mode=dev"
        │
        ▼
  Transition committed
        │
        ▼
  onTransitionSuccess({ params: { id: "2" }, search: { mode: "dev" } })
        ├── #persistentParams stays { mode: "dev" } (no change; read from
        │     toState.search, the canonical channel)
        └── claim.write(toState, { mode: "dev" })
              → state.context.persistentParams = { mode: "dev" }
```

## Teardown Lifecycle

```
unsubscribe() or router.dispose()
        │
        ▼
  Plugin.teardown()
        │
        ├── #removeForwardStateInterceptor(), #removeRootPathInterceptor()
        │     └── pure array.splice — cannot throw
        │
        ├── #claim.release()
        │     └── releases "persistentParams" context namespace
        │
        └── try { api.setRootPath(api.getRootPath()) }
              catch { /* swallow silently */ }
```

**Why `setRootPath` is wrapped in try/catch:**

During `router.dispose()`, the FSM enters the `DISPOSED` state before plugin teardown runs. `setRootPath` calls `throwIfDisposed()` internally and throws `RouterError(ROUTER_DISPOSED)`. The root path of a destroyed router is read by nobody, so the error is swallowed.

**Why interceptor removal and claim release cannot throw:**

`addInterceptor` returns a function that splices the interceptor out of an internal array. Array mutation is synchronous and infallible. `claim.release()` deletes the namespace from the internal claim records map — also synchronous and infallible. No external state is involved.

## Validation

### Config validation (factory, runs once)

`validateConfig(params)` in `validation.ts` checks the entire config before any state is created:

| Check          | Rule                                                                          |
| -------------- | ----------------------------------------------------------------------------- |
| Top-level type | Must be array or plain object (`Object.getPrototypeOf === Object.prototype`)  |
| Array items    | Non-empty strings, no special URL characters (`= & ? # % / \ ` or whitespace) |
| Object keys    | Same character rules as array items                                           |
| Object values  | Must pass `isPrimitiveValue` (rejects NaN, Infinity, objects, arrays, null)   |

`validateParamKey` uses a single regex `/[\s#%&/=?\\]/` — one pass, no repeated checks.

Throws `TypeError` with a descriptive message on any violation. The factory never returns a `PluginFactory` if config is invalid.

### What a commit stores

No value is checked at navigation time: whatever the query channel carries for a tracked key commits as it does in bare core, and `onTransitionSuccess` decides what is stored through `storedValueOf` (`src/stored-value.ts`):

| Committed value                                                                 | Stored                                |
| ------------------------------------------------------------------------------- | ------------------------------------- |
| absent, `undefined`                                                             | Nothing — the stored value is cleared |
| `string`, finite `number`, `boolean`                                            | The value                             |
| `null` — a bare key                                                             | `null`; the URL prints the bare key under the default `nullFormat` |
| an array of the above — a repeated key                                          | A frozen copy                         |
| `Date`, object, function, `bigint`, `NaN`, `±Infinity`, or an array holding `NaN` or `±Infinity` | Nothing — the stored value is cleared |

The last row reaches `state.search` from code, from a route's codec or from a `search-schema-plugin` schema that coerces the value. A value bare core refuses — a `Symbol`, an array holding a `Date` — fails the navigation in core, so no commit reaches the plugin and the stored value stays. `isPrimitiveValue` (`src/is-primitive-value.ts`) answers for a single value, `NaN` and `±Infinity` refused.

A stored array never reaches `state.search`: `mergeParams` injects an unfrozen copy of it per call, and the frozen array reaches a state only as `state.context.persistentParams`.

## Parameter Removal Semantics

Setting a persistent param to `undefined` clears its stored value, and the key stays tracked — **the clear is committed only when the navigation succeeds**:

```
navigate("route", {}, { mode: undefined })
        │
        ▼
  #forwardStateSearch(…, { mode: undefined }, …)
        └── "mode" dropped from the merged query — for THIS transition only;
        │     #persistentParams is not touched, because this runs before the
        │     guards and a rejected or cancelled nav must not lose "mode"
        ▼
  the URL is printed from that same query channel → "mode" is off both
        │
        ▼
  guards pass, transition commits → onTransitionSuccess(toState)
        └── #persistentParams is copied without "mode"  ← stored value cleared;
                                                          paramNamesSet keeps "mode"
        │
        ▼
  Later navigations: "mode" is not injected
  navigate("other", {}, { mode: "test" }) commits → "mode" is stored again

  If instead a guard rejects or a concurrent navigate supersedes the removal,
  onTransitionSuccess never runs → "mode" stays persisted (rolled back).
```

The stored values follow the committed states. Any committed state without a tracked key clears its stored value — an explicit `undefined`, a value `search-schema-plugin` strips when it is registered after this plugin, a state committed through `navigateToState` — except a committed 404, which publishes the snapshot unchanged. A history step under browser-, hash- and memory-plugin commits the entry's recorded state through `navigateToState`, so a step onto an entry recorded without the key clears it, and a step onto an entry that carries it stores it again. navigation-plugin matches the entry's URL on a traversal, so the `forwardState` seam fills the stored value into an entry recorded without it.

The config fixes the set of tracked keys. To stop persisting a key for good, unsubscribe the plugin and register it again without the key: the new registration starts from its own config.

## param-utils.ts: Pure Functions

All functions in `param-utils.ts` are pure (no side effects, no access to globals).

**`extractOwnParams(params)`**:

Iterates with `for...in` but guards with `Object.hasOwn`. Produces a new object containing only own enumerable properties. Called before any merge to strip inherited keys.

The core already validates that `params` has a standard prototype (`null` or `Object.prototype`) via `isParams()`, so inherited keys never reach the plugin in practice. The guard is a defense-in-depth measure.

**`mergeParams(persistent, current)`**:

```
persistent = { mode: "dev", lang: "en" }
current    = { id: "2", lang: undefined }

Step 1 — copy persistent (skip undefined values):
  result = { mode: "dev", lang: "en" }

Step 2 — overlay current:
  id: "2"        → result.id = "2"
  lang: undefined → delete result.lang

result = { mode: "dev", id: "2" }
```

`current` must be pre-sanitized via `extractOwnParams` by the caller. `mergeParams` does not repeat the prototype check.

## Root Path Extension

The plugin intercepts `setRootPath`: each root path the application sets takes the tracked names on its way to core, and the constructor sets the current one again so that it takes them too. This tells the core's path builder that the root path declares all persistent params.

`declareNames(rootPath, names)` joins the names with `?`, or with `&` after names the root path declares itself: `/app?debug` stands as `/app?debug&lang`. It leaves out a name the path binds as a slot (`/:lang`), which belongs to the path. A name that the root path declares as well stands there twice, and core counts it once. It finds the names by core's rule for the `?`, so a root path that core refuses is refused with the names on it too.

The application and the plugin write one string, and core keeps the application's part apart: `getRootPath()` answers the root path the application set, without the names. A clone starts under the root path of its base with the names in it, so the plugin's factory changes nothing there and core rebuilds no tree, unless another plugin adds to the root path as well.

Without the declaration an injected key is one that no route declares, and `queryParamsMode` decides what becomes of it: `"loose"` prints it after the route's own keys, `"default"` drops it, and under `"strict"` a URL that carries it opens no page. With it, the key is a declared query param of every route, and the `forwardState` interceptor fills it in — on `router.buildPath` as on `router.navigate`.

On teardown the plugin removes the interceptor and sets the application's root path once more, so the names leave it whatever the application set meanwhile.

## Performance

| Optimization                                   | Location             | Effect                                                                              |
| ---------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------- |
| `Object.freeze(initialParams)`                 | `factory.ts`         | Prevents accidental mutation; signals immutability intent                           |
| One `ReadonlySet` of tracked names             | `factory.ts`         | Built once per factory call and shared by every router; nothing writes to it        |
| Single `extractOwnParams` call per interceptor | `plugin.ts`          | One pass over params before merge                                                   |
| Lazy copy of `#persistentParams`               | `plugin.ts`          | `newParams ??= { ...this.#persistentParams }` — copy only when a change is detected |
| `Object.freeze(newParams)` after update        | `plugin.ts`          | Immutable snapshot; next update creates a new copy                                  |
| Mark-only plugin for empty config              | `factory.ts`         | No claim, interceptor or root-path change when no params are configured             |

## Related Documents

- [ARCHITECTURE.md](../../ARCHITECTURE.md) — System architecture of the monorepo
- [core/ARCHITECTURE.md](../core/ARCHITECTURE.md) — Core architecture (Plugin API, addInterceptor, setRootPath)
- [browser-plugin/ARCHITECTURE.md](../browser-plugin/ARCHITECTURE.md) — Example of a plugin using addInterceptor
- [INVARIANTS.md](INVARIANTS.md) — Property-based test invariants
