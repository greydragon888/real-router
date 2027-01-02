# @real-router/persistent-params-plugin

> Persists query parameters across all navigation transitions via a `forwardState` interceptor, and declares them on every root path via a `setRootPath` one

## Configuration

```typescript
// Array: param names, initial values are undefined
persistentParamsPluginFactory(["lang", "theme"]);

// Object: param names with default values
persistentParamsPluginFactory({ lang: "en", theme: "light" });
```

**Accepted container shapes:** an array, or a plain object under EITHER plain prototype — an object literal and one from `Object.create(null)` are both admitted (#2207), which is core's "own enumerable properties only" rule applied here. A `Date`, `Map` or class instance is refused at the factory.

**Stored values:** what a query string carries — a `string`, a finite `number`, a `boolean`, `null` (a bare key, `?lang`) and an array of them (a repeated key, `?lang=a&lang=b`). `undefined` removes (#3158). A config default stays a `string`, a finite `number` or a `boolean`.

**No value is refused at navigation time (#3159).** Whatever the query channel carries for a tracked key commits exactly as in bare core, and `onTransitionSuccess` decides what is stored (`storedValueOf`, `src/stored-value.ts`). A value no query string carries — a `Date`, an object, a function, a `bigint`, `NaN`, `±Infinity`, or an array holding `NaN` or `±Infinity`, which reaches `state.search` from code, from a route's codec or from a `search-schema-plugin` schema that coerces it — commits, is not stored, and clears the stored value as an absent key does. A value bare core refuses (a `Symbol`, an array holding a `Date`) fails as it fails there, and the stored value stays. Nothing in the path bag is read for a value (#2939).

An array is stored as a frozen copy, and every state the plugin injects it into gets an unfrozen copy of its own, as a parsed URL's array is: code that sorts or pushes into `state.search.<key>` changes nothing stored.

⚠ **`null` is a value, not a removal.** `navigate("page", {}, { lang: null })` stores `null`, and every later navigation carries it — a bare `?lang` under the default `nullFormat`; `undefined` removes, as in core.

Empty config (`{}` or `[]`) returns a factory whose plugin registers no interceptor and leaves the root path alone; it still marks the router, so a second registration is refused ("A repeat registration throws the plugin's own error" below).

Validation runs at factory call time only: the container, the param names and the defaults.

**Invalid param name characters:** `= & ? # % / \ ` and whitespace. Validated via regex in `validateParamKey`.

## Navigation Flow

```
navigate(name, params, search)  →  core buildNavigateState (synchronous):
  → forwardState interceptor
      → next(routeName, routeParams, routeSearch) ← get base state; both channels forwarded untouched
      → #forwardStateSearch(result.name, result.search, result.params)
                    ← inject persistent into the QUERY channel; honour removals from EITHER channel

router.buildPath(name, params, search)  →  the SAME seam, on the caller's intent (core #2087)

onTransitionSuccess(toState)   ← only fires if the transition actually committed
  → reads toState.search alone for each tracked key; a same-named path slot in
    toState.params is the route's value, never the stored one (#2939)
  → stores what a query string carries; a value no query string carries clears it, as a removal does (#3159)
  → updates #persistentParams snapshot; COMMITS removals (clears the stored value; the key stays tracked, #3158)
  → claim.write(toState, #persistentParams)   ← publishes to state.context.persistentParams
```

**One seam, both doors.** `#forwardStateSearch` runs on the navigate path and on `router.buildPath` alike (core #2087), so the query it returns is the one the state carries **and** the one the URL is printed from. There is no second injection point to keep in step, which is what makes the href a `<Link>` renders the URL a click commits.

- `extractOwnParams` on both bags → `mergeParams` into the query channel, which honors `undefined` as a delete for this transition and hands a stored array out as an unfrozen copy.
- A removal request is honored in **either** channel. In `search` — the canonical form — `mergeParams` applies it directly. A tracked key spelled `undefined` in the path bag is honored too, because core reads a declared query name there as a channel error only when it carries a VALUE. Where the route has a default for a path slot of that name, the path-bag `undefined` asks for the default, and the stored value stands (#2939). The plugin reads the default off `makeState`, so the answer does not hang on what the root path declares (#2578).
- The snapshot is **not** mutated here: that would drop the param before the deactivation/activation guards run, so a rejected or cancelled transition would lose it (#803). The stored value is cleared in `onTransitionSuccess`.

**The interceptor writes the query channel only (#1563).** Persistent params are QUERY params by the plugin's own declaration on the root path (`?a&b`), so their values belong in `search`; the path bag is handed on untouched and core has nothing to re-route. Two consequences:

- A `router.buildPath(name, params)` with no `search` — what an adapter `<Link>` with no `routeSearch` makes — prints the injected values because the seam RETURNS them in the query channel; core prints the query string from that channel alone and never reads the params bag as a query source.
- That is also what keeps `buildPath` and `navigate` on one answer: both print the query channel, `defaultSearch` included, on every route.

⚠ **A declared query name in the path bag throws (#1572).** A key the route declares with `?name` passed in the path bag throws a `TypeError` from `navigate` / `makeState` / `buildNavigationState` — tracked values ride the `search` argument: `navigate("page", {}, { lang: "fr" })`. In the query channel the caller's value wins over the stored one; a declared query name in the path bag is ignored, exactly as core ignores it, so the href prints the stored value rather than one `navigate` refuses. (An UNDECLARED tracked key is unaffected: the guard only fires on declared query names.)

**The removal is committed in `onTransitionSuccess`, not in the interceptor** — keyed on the committed state, so a rejected/cancelled navigation never drops the param (#803).

## State Context

The plugin publishes a read-only snapshot of current persistent params to `state.context.persistentParams` via the claim-based State Context API.

- **Claim:** `api.claimContextNamespace("persistentParams")` in the constructor. Returns `{ write, release }`.
- **Write:** `claim.write(toState, #persistentParams)` called at the end of `onTransitionSuccess`, after the internal snapshot is updated. Runs before subscriber callbacks, so `router.subscribe()` listeners always see the latest values.
- **Release:** `claim.release()` called in `teardown`, before the last `setRootPath`.
- **Type:** Module augmentation on `@real-router/core/types` adds `persistentParams?: Params` to `StateContext`.

Components can use `state.context.persistentParams` to read the persistent params apart from the rest of the state. Post-RFC-4-M2 (#1548) persistent params live in `state.search` and route path params in `state.params`; the snapshot is read from `state.search` alone, so a path slot named like a tracked key (`/orgs/:org`) stays the route's value and never reaches it (#2939).

## Gotchas

### A removal clears the stored value once it commits; the key stays tracked (#3158)

Passing `undefined` for a tracked param clears its stored value in `#persistentParams`. The key stays in `paramNamesSet`, so a later commit that carries it stores it again:

```typescript
router.navigate("page", {}, { lang: undefined }); // the stored lang is cleared once this navigation commits
router.navigate("page", { lang: undefined }); // same request, spelled in the path bag
router.navigate("page", {}, { lang: "en" }); // lang is stored again
```

Any committed state without the key clears the stored value the same way — an explicit `undefined`, a value `search-schema-plugin` strips when it is registered after this plugin (the recommended order, below), a state committed through `navigateToState` — except a 404 (the `UNKNOWN_ROUTE` exemption below). A Back or Forward under browser-, hash- and memory-plugin restores the entry's recorded state through `navigateToState`, past the `forwardState` seam, so the stored value follows the entry: a step onto an entry recorded without the key clears it, and a step onto an entry that carries it stores it again. navigation-plugin matches the entry's URL again on a traversal, so the seam runs and fills the stored value into an entry recorded without it.

To stop persisting a key for good, unsubscribe the plugin and register it again without the key; the new registration starts from its config.

**The removal is committed in `onTransitionSuccess`, not in the interceptor (#803).** If the removal navigation is rejected by a guard or superseded by a concurrent navigate, it never reaches `onTransitionSuccess`, so the param stays persisted — the stored value is not cleared until the transition actually commits. Within the current transition the param is absent from the built state (`state.search` — the channel it lives in) and from `state.path`, both of which the one seam produces.

### A route codec or a schema that turns a tracked key into a `Date` clears the stored value (#3159)

Only a value a query string can carry is stored. A route whose `decodeParams` turns the tracked key into a `Date` or an object commits that value on a URL entry — `start()`, a typed URL, a popstate without a recorded state, a traversal under navigation-plugin — so the commit clears the stored value, a config default included. A navigation to the route is unaffected: it carries the stored text, which no decoder sees.

A `search-schema-plugin` schema that coerces the key into a `Date` or an object, registered after this plugin (the recommended order below), does the same on every commit, a navigation included: the coerced value is what commits, so nothing is stored, a default included.

Keep a tracked key as the URL text in the codec and in the schema, and convert it where it is read, or decode it under a key the plugin does not track.

### Every root path declares the tracked keys (#3165)

The keys are declared on the root path, and the application owns that one: a `setRootPath` replaces it whole. So the plugin intercepts `setRootPath`, and each root path takes the keys in on its way to core — `/app?debug` stands as `/app?debug&lang`. `getRootPath()` answers `/app?debug`, the one the application set.

- **An interceptor acts on a call.** The constructor registers it and asks for the current root path again, `api.setRootPath(api.getRootPath())`; `teardown` removes it and asks once more, which leaves the application's last root path without the keys.
- **A clone needs nothing added.** It starts under the root path of its base, keys included, and the plugin's factory asks there for the root path the clone is already under, so core rebuilds nothing. Where another plugin adds to the root path as well, each factory's call has the parts of those that have run, and each rebuilds the clone.
- `declareNames` (`src/root-path.ts`) adds no key that the path of the root binds as a slot: under `/:lang` the name `lang` is the path's, and declared as a query name too it would refuse every URL. A key that the root path declares as well stands there twice, and core counts it once. It finds the names by core's rule for the `?`, so a root path core refuses is refused with the keys on it as well. `tests/property/rootPath.properties.ts` holds the two readings together.

### `setRootPath` throws during `router.dispose()`

Teardown calls `setRootPath` to take the keys off the root path. When called from `router.dispose()`, the FSM is already in `DISPOSED` state, so `setRootPath`'s internal `throwIfDisposed()` throws. The teardown wraps only this call in try/catch and swallows the error silently — the root path of a destroyed router is read by nobody.

Both interceptors and `claim.release()` go unconditionally before the try/catch. So where core refuses the call on a live router, the keys stay declared until a `setRootPath` is applied:

- from a `subscribeChanges` handler (#1751);
- on a running router whose table holds a forward `start()` has refused (#2572);
- where a plugin removed before this one left a path of its own on the root path, because core refused to take it off. This call would take that path off as well, so it meets the same refusal.

### A table that carries a tracked key in its path channel fails the installation

The constructor asks core for the root path with the keys on it, which makes each of them a query param of every route. Core refuses that root path when such a key arrives in the path channel of a route whose path does not bind it: from the `defaultParams` of that route, or from the path of one whose static `forwardTo` leads to it. `usePlugin` then throws `Failed to initialize: …` with core's refusal as the `cause`. Core refuses before it changes anything, so the root path and the table stay as they were, and the constructor removes its interceptor. `tests/functional/refused-key-2572.test.ts` holds both forms.

⚠ The `"persistentParams"` namespace stays claimed, so the router takes no second installation of this plugin. Installing a plugin again where its installation threw is not supported (#2581).

### `initialParams` is frozen and shared across closures

`Object.freeze(initialParams)` runs in the factory before the `PluginFactory` closure captures it. The plugin constructor receives this frozen object as `persistentParams`. The plugin never mutates `initialParams` directly — when params change, it creates a new frozen object and reassigns `#persistentParams`. Safe to share.

### `paramNamesSet` is shared by the routers of one factory result

The factory builds one `ReadonlySet` from the config and passes it to every router's plugin. Nothing writes to it — a removal clears the stored value, not the key — so sharing it carries no state between routers, and the type turns a write into a compile error.

### `mergeParams` does NOT self-sanitize

`mergeParams(persistent, current)` assumes `current` is already sanitized. The caller (`#forwardStateSearch`) must call `extractOwnParams` first. If you call `mergeParams` directly with an unsanitized object, inherited properties will leak through.

### `onTransitionSuccess` — secondary sync for injection, PRIMARY for removal

The primary param **injection** happens in the interceptor. `onTransitionSuccess` updates `#persistentParams` to reflect what actually committed. For **removal**, though, it is the primary site (#803): a tracked key that is missing or `undefined` in the committed state (read from `toState.search` alone — a same-named path slot in `toState.params` is the route's value, #2939), or that holds a value no query string carries (#3159), is cleared from `#persistentParams` here and stays in `paramNamesSet` (#3158) — covering the explicit `navigate({ key: undefined })` removal (mergeParams dropped it for this transition), a value an outer `search-schema-plugin` strips, and a commit through `navigateToState`, which skips the `forwardState` injection — the path of a history step under browser-, hash- and memory-plugin — with the same branch. A key with no stored value leaves the snapshot as it is, so a commit that changes no value publishes the same frozen object. Two arrays are compared element by element (`isSameStoredValue`), so a URL parsed again into an equal array keeps the snapshot as well. A cleared key is absent from the snapshot while it stays tracked, so the snapshot is read through `hasOwn` and written through `putField` (#1852).

⚠ **A committed `UNKNOWN_ROUTE` state is exempt (#1676)** — it returns early, publishing the unchanged snapshot and accounting no removal. Core hand-builds the 404 with **both channels empty** (the path matched no route, so no route declares where its keys belong) while keeping the `path` that still carries the query, so absence there is a property of the 404 state, not a request. Without the exemption every channel that commits one would clear the stored values — among them `start()` on an unmatched path, a popstate onto a dead link, a direct `router.navigateToNotFound()`, and `replace()` dropping the active route; the last broke the persistent-params e2e of all six `combined` examples (#1674).

After updating the snapshot, `onTransitionSuccess` publishes it to `state.context.persistentParams` via `claim.write(toState, #persistentParams)`. This happens before subscriber callbacks fire, so `router.subscribe()` listeners always see the current persistent params snapshot on `state.context.persistentParams`.

### A repeat registration throws the plugin's own error (#2974)

A registration on a router that already carries the plugin — under any config, the empty one included, and on a clone, which re-runs the base's factories — throws `Error: [@real-router/persistent-params-plugin] is already registered on this router — a clone already carries the plugins of its base router` before it claims anything. Teardown takes the router out of the mark, so `unsubscribe()` followed by `usePlugin` registers again. A plugin that holds the `persistentParams` namespace makes core refuse the claim with `CONTEXT_NAMESPACE_ALREADY_CLAIMED`, and the router takes the plugin once that one is gone. `tests/functional/reregistration-2974.test.ts` holds the cells.

### Composition order with `search-schema-plugin` decides whether persistent params are validated

This plugin's `forwardState` interceptor **injects** persistent params into the target state (it wraps `next()` and **fills in absent keys** — incoming params win over the stored ones). `@real-router/search-schema-plugin` also registers a `forwardState` interceptor, and it **validates** the result of its `next()`. Because core composes interceptors **LIFO** (last-registered = outermost), whichever plugin is registered **last** wraps the other — so registration order decides whether the injected persistent params pass through the schema:

```typescript
// RECOMMENDED — persistent-params first, search-schema second:
router.usePlugin(persistentParamsPluginFactory({ page: 1 }));
router.usePlugin(searchSchemaPlugin());
// search-schema is outermost → it sees what this plugin injected
// → an invalid persisted value is reported/stripped by the schema

// ALTERNATIVE — persistent-params second (this plugin outermost):
router.usePlugin(searchSchemaPlugin());
router.usePlugin(persistentParamsPluginFactory({ page: 1 }));
// this plugin injects AFTER the schema ran → persistent params bypass validation
```

Register this plugin **before** `search-schema-plugin` if you want persistent params validated by the schema (the safer default); register it after only when they must deliberately skip validation. This is a pure ordering choice — no code change, LIFO is working as documented. (`search-schema-plugin`'s CLAUDE.md and wiki page carry the mirror note. #801)

> **The order decides validation, on both directions and on the href.** (#1231, #1563, #1564, #2087)
>
> - **Both directions ARE validated (#1564).** `search-schema-plugin` intercepts `forwardState` — the seam both directions pass through — and validates the query channel, `search`, of the state that comes back: the explicit `search` argument, a parsed URL's query, a `forwardTo` hop's `defaultSearch`, and this plugin's injection alike. This plugin injects into `search` (#1563), which is what makes the coverage symmetric; the schema is not handed the params bag (#3154).
> - **One seam, so one answer.** This plugin injects at `forwardState` and nowhere else; `search-schema-plugin` validates the result of that same seam, and `router.buildPath` runs it (core #2087). A stored value the schema rejects — a number or a boolean once its text is rejected too — therefore reaches neither `state.search` nor the printed URL — pinned by `schema-governs-the-href-1938`, whose CONTROL cell shows an ACCEPTED value still riding through, so the first assertion is not satisfied by a plugin that injects nothing. Route defaults (`defaultSearch`, #802) are the injection channel that stays below the validation seam — `search-schema-plugin`'s CLAUDE.md, "Invalid `defaultSearch` reaches state at runtime".
> - **A route default is NOT a mitigation.** An injected persistent value is the caller-side value from core's point of view, and every route default (`defaultSearch`, `defaultParams`) merges strictly **under** it — verified: a plugin configured `{ page: "bogus" }` commits `page=bogus` on a route declaring `defaultSearch: { page: "1" }`. What keeps the leak small is the capture rule: persisted values are taken from committed states, and only a value a query string carries is stored (`storedValueOf`).

## Module Structure

```
src/
├── factory.ts      — persistentParamsPluginFactory: validates config, builds initialParams,
│                     builds the shared paramNamesSet, returns PluginFactory closure
├── plugin.ts       — PersistentParamsPlugin class: registers the setRootPath and forwardState
│                     interceptors, claims "persistentParams" context namespace,
│                     exposes getPlugin() returning { onTransitionSuccess, teardown }
├── root-path.ts    — declareNames (a root path with the tracked keys declared after its own names)
├── param-utils.ts  — extractOwnParams (own-keys-only copy), mergeParams (merge logic;
│                     a stored array is handed out as an unfrozen copy)
├── is-primitive-value.ts — isPrimitiveValue (string / finite number / boolean; NaN and ±Infinity refused)
├── stored-value.ts — storedValueOf (what a committed query value stores: a frozen copy
│                     of an array, undefined for a value no query string carries),
│                     isSameStoredValue (element-wise for two arrays)
├── validation.ts   — validateConfig (factory-time; refuses `__proto__` as a param
│                     name, #1810), isValidParamsConfig, validateParamKey
├── types.ts        — PersistentParamsConfig = string[] | Record<string, string|number|boolean>
├── constants.ts    — ERROR_PREFIX, LOGGER_CONTEXT
└── index.ts        — Public exports: persistentParamsPluginFactory, PersistentParamsConfig
                      Module augmentation: declares StateContext.persistentParams on @real-router/core/types
```

Module augmentation in `index.ts` extends `@real-router/core/types` `StateContext` with `persistentParams?: Params`. This provides typed access to `state.context.persistentParams` for all consumers that import the plugin.
