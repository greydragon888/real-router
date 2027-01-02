# @real-router/hash-plugin

> Hash-based routing for browser URL synchronization

## Options

```typescript
hashPluginFactory({
  hashPrefix: "!", // default: "" — prefix after # (e.g., "!" → #!/path)
  base: "", // default: "" — base path before hash (e.g., "/app" → /app#!/path)
  forceDeactivate: false, // default: false — run canDeactivate on back/forward. Set true to bypass (a back/forward onto no route still asks)
});
```

Three options. History API routing is handled by a separate `@real-router/browser-plugin`.

`forceDeactivate` and `base` come from `sharedUrlPluginDefaults` (`shared/browser-env/defaults.ts`) — `browser`, `hash` and `navigation` read the SAME object, because "does Back honour `canDeactivate`" is one product decision, not three (the former copies drifted and the drift reached users: #524 → #1645). `hashPrefix` stays local: it is URL mechanics only this plugin has.

## Navigation Flow

```
Router Navigation:
  navigate() → Promise<State> → onTransitionSuccess → pushState/replaceState

Browser Back/Forward:
  popstate → handler (browser-env) → api.navigateToState() / api.readPath().navigate() → pushState/replaceState

External Fragment Change (native <a href="#/x">, location.hash=):
  popstate → handler (browser-env) → api.navigateToState() / api.readPath().navigate() → replaceState
  (the dedup drops the hashchange behind it; a lone hashchange takes the same path)
```

Both `popstate` and `hashchange` route through the **same** `createPopstateHandler`. A hash-changing history traversal fires **both** events; `createHashSyncLifecycle` dedups the pair (see [Gotchas](#hashchange-listener--popstatehashchange-dedup-759)) so exactly one navigation runs.

### Promise-Based API

All navigation methods return `Promise<State>`:

- `router.start(path?)` — path made optional via `createStartInterceptor` from `browser-env` which injects `browser.getLocation()` when no path given
- `api.navigateToState()` — what the popstate handler calls for an entry the plugin recorded, with the state `history.state` holds: no callback of the route runs (#525). Under `allowNotFound: true` a recorded not-found page is committed by `router.navigateToNotFound()`, unless the router shows it already. Neither is called for an entry at the address of the page shown that recorded another page: the page stays (see "Two pages of one address")
- `api.readPath(location).navigate()` — what it calls for any other address, a `hashchange` among them. Core decides what the address is: a route's state is navigated to, an unmatched one commits the not-found page under `allowNotFound: true` and rejects with `ROUTE_NOT_FOUND` without it, and what a route's codec, `forwardTo` or a `forwardState` interceptor throws rejects with that object. No silent `navigateToDefault()` fallback (#483)
- A rejection of either is recovered from as a refused traversal (see "A refused traversal returns to the entry it started from"). Core has reported it by then — `onTransitionError`, and one log line for an unexpected failure — so the handler writes none. Its own line, `Critical error in onPopState`, is for what core does not hear of: a history write the browser refuses during the recovery, and a call that throws before its navigation begins. A call core refuses, from inside a router notification among others, gets no line, unless its address could not be read: then the line carries what reading it threw

## Gotchas

### Popstate Race Condition

Handled by `createPopstateHandler` in `browser-env` via deferred queue:

```
Click back → transition starts
Click back again → event DEFERRED
Transition completes → process deferred event
```

Only the **last** deferred event is kept (intermediate states skipped). A transition the router refuses drops it when the plugin travels back to the entry the refused one started from: it describes a traversal from an entry the browser leaves (#2740).

`createHashSyncLifecycle` empties the queue on `stop()` and `teardown()` via `PopstateHandler.discard` (#1922), which also drops a cancelled traversal's wait for the navigation that cancelled it (#2802) and the writes a return in flight holds (#2879). Removing the two listeners is not enough — the in-flight transition's `finally` drains the queue unconditionally, so a queued event replayed after the plugin was gone. Shared via `browser-env`, so browser-plugin gets the same discard.

### Not-Found Popstate Same-State Short-Circuit (#1448)

A not-found page is committed outside the transition pipeline, so no `SAME_STATES` stops a second commit of it. `readPath().navigate()` does, and so does the handler for an entry that recorded the page: at an address whose not-found page the router **already shows for the exact same path** the state stays in place and nothing is committed. A storm of identical not-found popstates therefore collapses to a **single** commit, as a storm onto one route does. The rule is **path-specific** — a popstate to a _different_ unmatched path still commits.

### Two pages of one address (#3320)

Two pages can stand at one address: a 404 that a page showed in its place with `navigateToNotFound()`, the 404 of an address whose route came after it, an index route and its parent. Core tells them apart by the route name, so a navigation to the other one is a transition, not a `SAME_STATES`. The two share a history entry:

- **A navigation to another page of the address takes the entry** (`shouldReplaceHistory`), as a click on a link to the current URL does in a browser. Back then goes to the entry before it, whichever page of the address is shown. The rule asks the page the router shows, not the entry the browser stands on: a navigation to the other page of the address made while a Back is held, by an async guard or a leave animation, takes the entry that Back has reached. This is not supported.
- **A step between the entries of the address leaves the page that is shown** (`keepsPage` in the popstate handler), whatever page the entry recorded or the address opens: the Back and the Forward of a dialog. Where that is another page, the router is asked for nothing, so no observer hears a `SAME_STATES`; the entry gets the router's state either way.
- **An entry with a `null` state gives way to the page of the address.** A click on a link to the hash on screen makes one, and so do `location.assign()` and `location.replace()` of it: a `popstate` with that state in Chromium and WebKit, and nothing in Firefox, where the page stays. A Back or a Forward onto an entry another script wrote with a `null` state looks the same, so a dialog over a 404 needs a state of its own on its entry: `history.pushState({ dialog: true }, "")`.

Measured on Chromium 160, Firefox 159 and WebKit 27.2. `tests/functional/another-page-at-the-address-3320.test.ts` owns the tables.

### Hashchange listener + popstate/hashchange dedup (#759)

Unlike browser-plugin (which uses `createPopstateLifecycle`, popstate only), hash-plugin uses `createHashSyncLifecycle` from `browser-env` — it registers **both** `popstate` and `hashchange`. A native `<a href="#/x">` or `location.hash = "..."` fires `popstate`, then `hashchange` (measured on Chromium 153, Firefox 155 and WebKit 26.6; an address-bar edit is not measured), the pair the dedup below handles; `pushState`/`replaceState` — the plugin's own writes — fire neither.

A hash-changing **back/forward** traversal fires **both** events in one browser task — but a **microtask checkpoint runs between the two listeners** (verified in Chromium the order is `[popstate, microtask, hashchange, macrotask]`). Handling both double-navigates, so the second of the pair is dropped. The dedup is **order-independent**: two type-scoped flags (`sawPopstate` / `sawHashchange`) drop whichever of the pair arrives second — regardless of which the browser fires first. The flags reset on a **macrotask** (`setTimeout 0`), **not** a microtask (#1228): a microtask reset fired on the checkpoint mid-pair, clearing the flags before the pair's second event, which then double-navigated → a phantom `SAME_STATES` on **every** hash back/forward. The macrotask reset fires after the pair completes, so the guard spans the whole pair; distinct user gestures (later macrotasks) are never coalesced, and same-type bursts (two rapid `popstate`s → the deferred-event path above) are unaffected because a `popstate` only ever blocks a following `hashchange`, never another `popstate`. A refused traversal's `hashchange` can come past that reset (measured on Chromium 153 and Firefox 155, not on WebKit 26.6); while a return travels, such an event on another entry of the run leaves the return travelling (#2879).

Both listeners share the single `shared.removePopStateListener` slot as a combined remover, so the factory-pool last-wins cleanup (#758) is unchanged.

### Base Path Normalization

```typescript
{
  base: "/app/";
} // Input
{
  base: "/app";
} // Normalized (no trailing slash, via normalizeBase from browser-env)
```

### replaceHistoryState vs navigate

```typescript
router.replaceHistoryState(name, params); // URL only, no transition
router.navigate(name, params, undefined, { replace: true }); // Full transition
```

**Both halves of that first call come from the resolved state (#1585).**
`replaceHistoryState` resolves the target through `buildNavigationState` and then
uses that state VERBATIM — as the `history.state` record AND as the input to the
plugin's `buildUrl`. Building the URL from the caller's raw
arguments instead reaches a plain `buildPath` — no `forwardTo` resolution, no
`forwardState` seam — so the pair disagrees about the very keys the seam
contributes: a `persistent-params` injection lands in the record and not in the
hash URL beside it, and a forwarding route writes the source name in the URL and
the target in the record. The shared factory does not re-make the state through
`api.makeState` either — the resolved state already carries the path, so a
rebuild would be redundant work per history record.

### buildUrl vs buildPath

```typescript
router.buildPath("users", { id: 1 }); // "/users/1" (core)
router.buildUrl("users", { id: 1 }); // "#!/users/1" (plugin, with hashPrefix "!")
```

The two differ on more than the prefix. **`buildUrl` resolves `forwardTo`; `buildPath` does not** (#2250) — on a source `old → fresh`, `buildUrl("old")` prints the target's hash URL and `buildPath("old")` prints `/old`. This plugin keeps its own copy of the builder (the warn-once on `{ hash }` is local), so the door it asks is pinned separately from the shared `createPluginBuildUrl` the other two URL plugins take.

### Hash Prefix Must Be Escaped

```typescript
{
  hashPrefix: ".";
} // Careful - . is regex special char
// Plugin handles escaping internally via createHashPrefixRegex (pre-computed at factory time)
```

### No Hash Fragment Preservation

Unlike browser-plugin, there is no hash preservation — the hash IS the route.

### Limitations: URL Fragments via `<Link hash>` / `opts.hash` (#532)

`@real-router/browser-plugin` and `@real-router/navigation-plugin` ship a first-class URL-fragment surface: `<Link hash>`, `router.navigate(name, params, search, { hash })`, `router.buildUrl(name, params, search, { hash })` (options at position 4, #1548), and a `state.context.url = { hash, hashChanged }` namespace.

Hash-plugin **does not** support this surface — `#` is the route delimiter here, so URL fragments are structurally incompatible:

- `pluginBuildUrl` accepts the `{ hash }` option for typing parity (TS interface merge requires identical signatures across all 3 URL plugins) but ignores it at runtime.
- A one-time `console.warn` is emitted on the first invocation with `opts.hash !== undefined`, telling the user to switch to browser-plugin / navigation-plugin if URL fragments are required. Inline `let warned = false` pattern.
- `state.context.url` is **not** claimed by hash-plugin → `state.context.url === undefined` at runtime. Hash-aware sources (`createActiveRouteSource({ hash })`, `useIsActiveRoute(..., hash)`) collapse the missing namespace to `""`: a non-empty `hash` never matches, and `hash: ""` matches an active route (`@real-router/sources` CLAUDE.md, "Hash-aware active state").
- Mutually exclusive with browser-plugin / navigation-plugin: only one URL plugin may be installed per router instance.

See [IMPLEMENTATION_NOTES.md](../../IMPLEMENTATION_NOTES.md) section "URL Fragment ('hash') Support" for design context.

### State Validation

External code can corrupt `history.state` — a previous page, another script, or
an entry written by an older version of the app. The plugin validates it via
`isStateStrict` (from browser-env) and has core read the address when it does not
hold up. Four things that guard does (#1837 / #1838):

- **Both restored channels are screened by VALUE**, with one validator. A
  function, Symbol, BigInt, cycle or class instance other than a `Date` or an
  `Array` is refused in `search` exactly as it is in `params`, so none of them
  reaches the frozen `state.search`. The query domain is untouched — a repeated
  key still restores as an array, a bare `?flag` as `null`. A `Date` is a state
  value (#2834), restored as the entry's structured clone holds it: its time
  kept, a subclass's instance as a plain `Date`, and the route's `decodeParams`
  not run.
- **It answers, it does not throw.** The entry may carry accessors or be a
  `get`-trapping Proxy; every read sits inside a boundary, so an unreadable
  payload is simply not restorable instead of surfacing as a critical error.
- **The entry is read ONCE per member.** The snapshot that is validated is the
  snapshot that is committed, so an entry answering differently between reads
  cannot have one shape approved and another one land.
- **A persisted `UNKNOWN_ROUTE` answers to `allowNotFound`.** Under `true` the
  page is restored without a look at its address, which can be a route's: an
  application shows its 404 there for a record its API does not have — unless
  the router shows another page of that address, which stays (#3320). Under
  `false` the address is read as any other.

⚠ Only the first of those is visible in a real browser without help:
`history.pushState` serialises, so an accessor, a Proxy or a drifting entry
cannot come back from a genuine popstate. They are reachable from a synthetic
`PopStateEvent` and under jsdom, which stores the entry by identity — which is
also why the test estate was blind to the `DataCloneError` half for so long.

### Popstate history-write skip (#1353)

On back/forward the browser has **already** restored the target entry's `{name, params, search, path}` and URL before firing `popstate`, so `onTransitionSuccess`'s `replaceState` re-writes identical values — a value-level no-op that still fires a **second** `updateForSameDocumentNavigation` Blink event per nav. The write is skipped when `canSkipPopstateHistoryWrite` (browser-env) proves it a no-op: `source === "popstate"` (via the `source` NavigationOptions augmentation), `replace` is true, and the resolved target deep-equals the live `history.state` (`Browser.getState` reader + same `path` + `router.areStatesEqual`). Every **load-bearing** write is kept — redirect/normalization (path or params differ), corrupted/missing `history.state` (fails `isStateStrict`), an entry carrying no `position` (the write stamps one, #2740), or a custom `Browser` without `getState`. `url` is only built when the write actually happens. Same guard as browser-plugin — the logic lives in shared `browser-env`.

### SSR Safety

```typescript
// createSafeBrowser() from browser-env detects environment:
// typeof globalThis.window !== "undefined" && !!globalThis.history
// Returns no-op fallbacks in SSR
```

### A refused traversal returns to the entry it started from (#2740)

The popstate handler is the one browser-plugin uses (`browser-env`), so a refused Back or Forward takes the browser back with `history.go(delta)` to the entry it started from, measured by the `position` each entry the plugin writes carries — browser-plugin's CLAUDE.md describes the mechanism, and how a traversal a newer navigation cancels waits for that navigation's end (#2802). A popstate and the paired `hashchange` of the return are deduplicated as any traversal's are. A navigation that commits while the return travels writes where it lands (#2879), as under browser-plugin. `tests/functional/superseded-traversal-2802.test.ts` holds the cancels here, a fragment navigation's included.

⚠ **An entry the browser makes for a fragment navigation measures no way back.** A native `<a href="#/x">`, an address-bar edit or `location.hash = …` creates the entry before any plugin code runs, and the plugin numbers it on its own when it writes into it. So refusing that navigation, or a Back or Forward between two such entries, rewrites the entry the browser stands on — in an app that navigates by plain anchors, no refusal returns. `tests/functional/refused-traversal-returns-2740.test.ts` pins both.

### The address hold (#3234)

`holdAddress()` and `getLocation()` are router extensions the plugin shares
with `browser-plugin` and `navigation-plugin` (the hold is `browser-env`'s
`createAddressHold`). A held commit —
the first after the call, and each later commit of that same state — writes
only `{ position }` through `browser.replaceEntryState`, so the entry keeps
the hash the browser opened; a commit of another state ends the hold.
`hydrateRouter` holds the address while the server's state is not the one the
address shows, which a server that never receives the hash makes the usual
case for a deep link. `address-hold-3234.test.ts` holds the cells.

## State in History

```typescript
history.state = {
  name: "users.view",
  params: { id: "123" },
  search: {},
  path: "/users/123",
  position: { run: "k3x9a1b2.0", index: 2 },
};
```

`position` is the entry's place among the entries the plugin wrote (#2740) — the
same field browser-plugin writes, described there.

## Module Structure

```
src/
├── plugin.ts      — HashPlugin class (wires browser-env helpers with hash URL logic)
├── factory.ts     — hashPluginFactory (validation, browser creation, prefixRegex pre-computation, instance creation)
├── types.ts       — HashPluginOptions (hashPrefix, base, forceDeactivate)
├── hash-utils.ts  — Hash URL parsing (extractHashPath, hashUrlToPath, ownHashUrlToPath, createHashPrefixRegex)
├── validation.ts  — Options validation (delegates to createOptionsValidator from browser-env)
├── constants.ts   — Constants (defaultOptions = sharedUrlPluginDefaults from browser-env + local hashPrefix, source, LOGGER_CONTEXT)
└── index.ts       — Public exports + module augmentation
```

### Key dependency: `browser-env`

Most browser abstractions (Browser interface, popstate handling, SSR fallback, state validation, history updates) live in `shared/browser-env/`, symlinked into this package as `src/browser-env`; the "Symlink Consumers" table of the root `CLAUDE.md` lists every package that shares it.

hash-plugin imports from `browser-env`:

- `createSafeBrowser`, `normalizeBase`, `safelyEncodePath` — factory setup
- `createEntryPositions`, `withEntryPositions` — the `position` each entry the plugin writes carries (#2740)
- `createStartInterceptor`, `createReplaceHistoryState` — router extensions
- `createAddressHold` — the `holdAddress()` extension and the verdict `onTransitionSuccess` asks (#3234)
- `createPopstateHandler`, `createHashSyncLifecycle` — popstate + hashchange lifecycle
- `shouldReplaceHistory`, `updateBrowserState`, `canSkipPopstateHistoryWrite` — transition handling
- `safeParseUrl` — URL parsing in `hashUrlToPath` and `ownHashUrlToPath`
- `isPageOriginUrl` — the origin check of `urlToPath`
- `sharedUrlPluginDefaults`, `createOptionsValidator`, `safeBaseRule`, `safeHashPrefixRule` — options, their defaults and validation

Plugin uses `api.extendRouter()` to formally register `buildUrl`, `matchUrl`, `urlToPath`, `getLocation`, `holdAddress`, `replaceHistoryState` on the router instance. The returned unsubscribe function is called in `teardown` to remove them. `declare module` augmentation in `index.ts` provides compile-time types for these methods.

### Key difference from browser-plugin: pre-computed regex

Hash prefix stripping requires regex (e.g., `hashPrefix: "!"` → `/^#\\!/`). `createHashPrefixRegex(hashPrefix)` in `hash-utils.ts` pre-computes the regex once at factory creation time. Returns `RegExp | null` (`null` when prefix is empty — uses simple `hash.slice(1)` instead). No runtime caching needed.
