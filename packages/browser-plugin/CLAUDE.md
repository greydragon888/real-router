# @real-router/browser-plugin

> History API integration for browser URL synchronization

## Options

```typescript
browserPluginFactory({
  forceDeactivate: false, // default: false — run canDeactivate on back/forward. Set true to bypass (a back/forward onto no route still asks)
  base: "/app", // default: "" — base path for all routes
});
```

Only two options. Hash routing is handled by a separate `@real-router/hash-plugin`.

Both defaults come from `sharedUrlPluginDefaults` (`shared/browser-env/defaults.ts`) — `browser`, `hash` and `navigation` read the SAME object, because "does Back honour `canDeactivate`" is one product decision, not three. Changing it here changes it for all three, which is the point: the three former copies had drifted, and the drift reached users (#524 → #1645). URL mechanics (`hashPrefix`) and identifiers stay per-plugin.

## Navigation Flow

```
Router Navigation:
  navigate() → Promise<State> → onTransitionSuccess → pushState/replaceState

Browser Back/Forward:
  popstate → handler (browser-env) → api.navigateToState() / api.readPath().navigate() → pushState/replaceState
```

### Promise-Based API

All navigation methods return `Promise<State>`:

- `router.start(path?)` — path made optional via `createStartInterceptor` from `browser-env` which injects `browser.getLocation()` when no path given
- `api.navigateToState()` — what the popstate handler calls for an entry the plugin recorded, with the state `history.state` holds: no callback of the route runs (#525). Under `allowNotFound: true` a recorded not-found page is committed by `router.navigateToNotFound()`, unless the router shows it already. Neither is called for an entry at the address of the page shown that recorded another page: the page stays (see "Two pages of one address")
- `api.readPath(location).navigate()` — what it calls for any other address. Core decides what the address is: a route's state is navigated to, an unmatched one commits the not-found page under `allowNotFound: true` and rejects with `ROUTE_NOT_FOUND` without it, and what a route's codec, `forwardTo` or a `forwardState` interceptor throws rejects with that object. No silent `navigateToDefault()` fallback (#483)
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

The transition of a traversal the browser has since left writes nothing over the entry the browser stands on — the History API writes only the current entry, and that one is the waiting traversal's — and the router's position is the entry its traversal reached, read off the event. So two overlapping Backs keep every entry's page whichever order they settle in (`tests/functional/overlapping-traversals-keep-their-entries.test.ts`). Where the plugin cannot measure the distance — an entry without a position, a custom `Browser` without `getState` — it writes as before.

The queue is emptied on `stop()` and `teardown()` too, via `PopstateHandler.discard` (#1922), which also drops a cancelled traversal's wait for the navigation that cancelled it (#2802) and the writes a return in flight holds (#2879). Removing the listener is not enough — the in-flight transition's `finally` drains the queue unconditionally, so a queued event replayed after the plugin was gone: it navigated a router the plugin no longer serves, and on the strict-mode branch it wrote history directly (`rollbackUrlToCurrentState` is called by the handler, not by a hook, so removing the hooks does not stop it). `discard` runs unconditionally, outside the `#1213` shared-slot identity check — the queue belongs to this handler whoever owns the shared listener.

### Not-Found Popstate Same-State Short-Circuit (#1448)

A not-found page is committed outside the transition pipeline, so no `SAME_STATES` stops a second commit of it. `readPath().navigate()` does, and so does the handler for an entry that recorded the page: at an address whose not-found page the router **already shows for the exact same path** the state stays in place and nothing is committed. A storm of identical not-found popstates therefore collapses to a **single** commit, as a storm onto one route does. The rule is **path-specific** — a popstate to a _different_ unmatched path still commits.

### Two pages of one address (#3320)

Two pages can stand at one address: a 404 that a page showed in its place with `navigateToNotFound()`, the 404 of an address whose route came after it, an index route and its parent. Core tells them apart by the route name, so a navigation to the other one is a transition, not a `SAME_STATES`. The two share a history entry:

- **A navigation to another page of the address takes the entry** (`shouldReplaceHistory`), as a click on a link to the current URL does in a browser. Back then goes to the entry before it, whichever page of the address is shown. From a route, `{ hash }` for a fragment the page does not have makes another URL, and the navigation gets an entry of its own, unless it carries `replace: true` or `reload: true`. From a 404 core replaces the entry, a new fragment included. The rule asks the page the router shows, not the entry the browser stands on: a navigation to the other page of the address made while a Back is held, by an async guard or a leave animation, takes the entry that Back has reached. This is not supported.
- **A step between the entries of the address leaves the page that is shown** (`keepsPage` in the popstate handler), whatever page the entry recorded or the address opens: the Back and the Forward of a dialog, a `href="#"` used as a button where the URL has no fragment. Where that is another page, the router is asked for nothing, so no observer hears a `SAME_STATES`; the entry gets the router's state either way.
- **A link to the address opens the page of the address**: the browser loads the document for it. So does an event that brings another fragment, a skip link to `#main` for one: the router goes to the address with that fragment.

Measured on Chromium 160, Firefox 159 and WebKit 27.2. `tests/functional/another-page-at-the-address-3320.test.ts` owns the tables, and `tests/property/page-at-its-address.properties.ts` holds the second rule for random sequences of entries.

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

### buildUrl vs buildPath

```typescript
router.buildPath("users", { id: 1 }); // "/users/1" (core)
router.buildUrl("users", { id: 1 }); // "/app/users/1" (plugin, with base)
```

The two differ on more than the base. **`buildUrl` resolves `forwardTo`; `buildPath` does not** (#2250) — on a source `old → fresh`, `buildUrl("old")` prints the target's URL and `buildPath("old")` prints `/old`. A URL is where the click lands, so the plugin door — the shared `createPluginBuildUrl` — resolves the chain through `forwardState` and prints with `buildPathResolved`, one pass of the chain (#2260); it does not ask `buildNavigationState`, whose `reportUndeclaredParamKey` is advice about a state you are about to persist (#2248). `buildPath` is LITERAL by record (core INVARIANTS `makeState` row 8), which is what lets a plugin build a state for an alias without being teleported off it.

### Hash Fragment Support (#532)

URL fragments are first-class state, owned by the plugin. Stored decoded in `state.context.url` (shared namespace claimed by both URL plugins; mutually exclusive with `@real-router/hash-plugin` at runtime).

- **State namespace**: `state.context.url = { hash: string; hashChanged: boolean }` — hash is decoded, no leading `#`. `hashChanged` is `true` when the committed hash differs from the previous transition's `state.context.url.hash` — any hash change, whether browser-driven (popstate hash-only nav) or programmatic (`navigate({ hash })`).
- **Tri-state `opts.hash`** in `router.navigate(name, params, search?, { hash })` (options at position 4, #1548): `undefined` preserves, `""` clears, non-empty value sets. Same widening on `router.buildUrl` and `router.replaceHistoryState`.
- **Popstate hash detection**: `popstate` events do **not** carry the URL — the plugin samples `location.hash` post-update via `getDecodedHash(browser)`. `createPopstateHandler` receives a `fragment` dep — `read` reads the location's hash, `published` the router's; same-path-different-hash is forwarded as `{ force: true, hashChange: true, hash }` to bypass `SAME_STATES`.
- **`rollbackUrlToCurrentState`** takes the committed state's own `path` — which already carries its query — prefixes it through the plugin's `pathToUrl` dep, and appends `currentState.context.url.hash` as the encoded fragment itself (#2250). ⚠ **The dep's ARITY is the guard.** #1586 lost both the query and the fragment because the dep was a NAME-based builder whose slots could drift from the injected one: a 4-arg function is assignable to a 3-arg type and `{ hash }` is structurally a `SearchParams`, so the fragment travelled in the query slot with nothing failing. A single `path` has no slots to reslot. The rewrite cells of `tests/functional/popstate.test.ts` hold the query, the fragment and a not-found's own address.
- **Cached fragment, not a per-nav `location.hash` read (perf)**. `onTransitionSuccess` reads a cached `currentHash`, **not** `location.hash` — a per-nav `location.*` read forces the browser to synchronously commit the pending `pushState` (~0.04 ms/nav). The cache is seeded once in `onStart` via `getDecodedHash(browser)` (covers F5 / cold-load — `location.hash` already reflects the destination, and `popstate` doesn't fire for the initial document load), kept in sync by the plugin's own navigations (`pushState`/`replaceState` don't fire `hashchange`, so the plugin sets it), and refreshed by the shared `hashchange` listener (`Browser.addHashChangeListener` — the required subscription from #759, no-op in SSR via `createSafeBrowser`) for **external** fragment changes — anchor clicks, manual `location.hash =`. The **popstate** path still samples `location.hash` directly (`fragment.read`) — a rare back/forward event, not the per-nav hot path.

See [IMPLEMENTATION_NOTES.md](../../IMPLEMENTATION_NOTES.md) section "URL Fragment ('hash') Support" for the full design rationale.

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
- **The entry is read ONCE per member, at every level.** The snapshot that is
  validated is the snapshot that is committed, so an entry answering differently
  between reads cannot have one shape approved and another one land. The NESTED
  `params` / `search` are snapshotted too (#2141) — they went into the top-level
  snapshot by reference until then, and the guard screens both by VALUE, so a key
  inside either could answer the verdict one thing and the commit another. That
  nested copy is SHAPE-PRESERVING: a non-object bag is handed on untouched, or a
  copy would turn every shape the guard exists to refuse into an acceptable one.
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

On back/forward the browser has **already** restored the target entry's `{name, params, search, path}` and URL before firing `popstate`, so `onTransitionSuccess`'s `replaceState` re-writes identical values — a value-level no-op that still fires a **second** `updateForSameDocumentNavigation` Blink event per nav (lean native routers emit one; real-router emitted two). The write is skipped when `canSkipPopstateHistoryWrite` (browser-env) proves it a no-op: `source === "popstate"`, `replace` is true, and the resolved target deep-equals the live `history.state` (`Browser.getState` reader + same `path` + `router.areStatesEqual` with query params compared). Every **load-bearing** write is kept — redirect/normalization (path or params differ), corrupted/missing `history.state` (fails `isStateStrict`), an entry carrying no `position` (the write stamps one, #2740), or a custom `Browser` without `getState` (opt-in, non-breaking). The guard runs **after** `claim.write`/`urlClaim.write`, so subscribers still receive the transition; only the redundant native write is elided. `getState` is a rare popstate-path read (not the per-nav hot path — cf. #1019). The deferred-popstate replay (#757) is unaffected: it reads the event's own snapshot, not the live entry this write would commit. Shared via `browser-env`, so hash-plugin gets the same skip.

### SSR Safety

```typescript
// createSafeBrowser() from browser-env detects environment:
// typeof globalThis.window !== "undefined" && !!globalThis.history
// Returns no-op fallbacks in SSR
```

### A refused traversal returns to the entry it started from (#2740)

A guard refuses a Back or Forward the browser has already made. The popstate handler (`browser-env`) takes the browser back with `history.go(delta)` to the entry the traversal started from, so every entry stays where it was — the page a refused Back left behind is still one Back away. So do a strict-mode `ROUTE_NOT_FOUND` and a crash inside the transition. A navigation the router commits between the refusal and the recovery — a redirect a `TRANSITION_ERROR` listener queues — owns the URL, and nothing is written.

The History API names no entry, so the distance comes from positions: `withEntryPositions` stamps every state the plugin writes with `{ run, index }` (see [State in History](#state-in-history)) — a replace keeps the place of the entry it rewrites, a push follows it, and each write reads that place off the live entry first. Two entries of one run are `index` apart. `withEntryPositions` calls the given browser's own members at call time, so a class instance keeps its prototype and private fields.

The plugin's own return is the traversal that lands on the entry it was sent to, and starts no transition. A traversal that lands anywhere else is taken as one of its own — the user's, or one the browser made in place of the return. A second Back that arrives while a guard decides is dropped when the plugin travels back.

The entry the browser stands on is rewritten with the router's state (`rollbackUrlToCurrentState`) where no distance can be measured — an entry the browser or other code wrote, two entries of different runs, a custom `Browser` without `getState` or `go` — where `go` throws, and on `SAME_STATES`, which refuses nothing.

A cancelled traversal is decided by the navigations the router announced while it ran — one that a `TRANSITION_CANCEL` listener registered before the traversal began starts in a microtask after the cancel included — when they end (`watchNewerNavigations`): one that commits owns the URL and writes its entry after the entry the traversal reached — a push keeps that entry's page, a replace overwrites it; with none — a guard's quiet cancel (#933, #2796), or a newer navigation refused or cancelled in turn (#2802) — the traversal returns as a refused one does. The watch looks a microtask after the navigation running ends, unless a later end comes first — of the two a `navigate()` a guard refuses at once makes in one call when it cancels the newer one, only the second does, and a refusal that no start precedes, one before a navigation starts or `navigateToNotFound()`'s, ends nothing — and the plugin's read looks too, unless a look is queued then. A look that finds none of those navigations running stands, even when it comes before the read: the read then decides at once, as it does when it looks itself. A look after the read decides a task later, so a redirect the application commits in reaction to that end within that task — from a `.catch()`, an `await`, a listener's `setTimeout(0)` — owns the URL, and no return is sent (#2879); one behind an async guard of its own commits while the return travels. Nothing is written while they run. A traversal the browser makes meanwhile is decided in its place, and `stop()` or teardown drops the wait. The watch takes a listener on each of start, success, error and cancel; a router whose limit (`limits.maxListeners`) leaves no room on one of them refuses it, and a cancelled traversal then rewrites the entry the browser stands on, a guard's quiet cancel included. `tests/functional/refused-traversal-returns-2740.test.ts` owns the table, `tests/functional/quiet-cancelled-traversal-2796.test.ts` and `tests/functional/superseded-traversal-2802.test.ts` the cancels; `tests/property/refused-traversal.properties.ts` holds the class.

**A navigation that commits while the return travels writes where the return lands (#2879).** Nothing cancels a `history.go()`, so a write in that moment would be made on the entry the browser is about to leave: a replace rewrites it, a push drops the entries after it. `withEntryPositions` holds every write of a return in flight (`createHeldWrites`, `shared/browser-env/held-writes.ts`), each with a copy of its state, until the return lands on its origin or ten ticks of 100 ms pass: a browser may ignore `history.go()`. A replace then takes the place of the entry the traversal started from, and a push comes after it; past the bound the writes go onto the entry the browser stands on. The router moves at once, so until the landing `location` and `history.state` lag `router.getState()`, after `await navigate()` and in `router.subscribe` too. `replaceHistoryState` waits the same way. A traversal that lands anywhere else decides as its own and the held writes are dropped, as `stop()` and teardown drop them; a dropped write leaves `current` unknown, so a refusal of that traversal rewrites the entry the browser stands on. A held write that throws on release is reported through `console.error`, which no `logger` option silences, and the others run. With `history.scrollRestoration` at its default `auto`, a landing can restore the offset of its entry over the page the redirect rendered (measured on Chromium 153, Firefox 155 and WebKit 26.6); `createScrollRestoration` sets `manual`. `tests/functional/return-keeps-redirect-2879.test.ts` owns the arcs and the bound.

⚠ **A route the router keeps refusing to enter turns Back away each time.** An entry whose route a `canActivate` guard closes for good — an authenticated page after logout — stays in history, and every Back onto it returns; the user steps past it from the browser's history menu.

### Explicit `replace: false` on first navigation → push

`router.navigate(..., { replace: false })` before any successful navigation creates a **push** entry (not replace): `shouldReplaceHistory` replaces a first navigation only when `replace !== false`. Omit `replace` (or set `true`) if you want replace-on-first behavior.

### replaceHistoryState hash semantics

`replaceHistoryState(name, params, search?, options?)` accepts a `search` query channel (position 3, RFC-4 M2 #1548) and an optional `{ hash }` field with the same tri-state semantics as `router.navigate` (undefined preserves, `""` clears, value sets). When omitted, the current `browser.getHash()` is preserved — symmetric with `onTransitionSuccess`.

**Both halves of the call come from the resolved state (#1585).** `replaceHistoryState`
resolves the target through `buildNavigationState` and then uses that state
VERBATIM — as the `history.state` record AND, through its `path`, as the input to
`buildUrl`. Building the URL from the caller's raw arguments instead reaches a
plain `buildPath` — no `forwardTo` resolution, no `forwardState` seam — so the pair
disagrees about the very keys the seam contributes: a `persistent-params`
injection lands in the record and not in the URL beside it, and a forwarding
route writes the source name in the URL and the target in the record. The shared
factory does not re-make the state through `api.makeState` — the resolved state
already carries the path, so a rebuild would be redundant work per history record.

### The address hold (#3234)

`holdAddress()` comes from `browser-env`'s `createAddressHold`. It holds the
first commit after the call, and each later commit of that same state (the
same route, params and query; two not-found states with equal paths):
`onTransitionSuccess` asks the hold's `verdict` before it writes, and a held
commit writes only `{ position }` through `browser.replaceEntryState`, so the
entry keeps its URL and a refused traversal still finds its way back to it. A
commit of another state ends the hold and writes as any commit does.
`hydrateRouter` holds the address while the server's state is not the one the
address shows. ⚠ A custom `Browser` without `replaceEntryState` records nothing
on a held entry, and a refused traversal onto it rewrites it.
`address-hold-3234.test.ts` holds the cells.

## State in History

```typescript
history.state = {
  name: "users.view",
  params: { id: "123" },
  search: { tab: "posts" },
  path: "/users/123?tab=posts",
  position: { run: "k3x9a1b2.0", index: 2 },
};
```

The buffered state carries a dedicated `search` (query) channel alongside
path-only `params` (#1548) — a frozen `{}` when the route has no query.

`position` is the entry's place among the entries the plugin wrote (#2740): `run`
names a numbering without gaps and `index` the entry's place in it. A run starts
on an entry that carries no position — the one a document loads with, one the
browser or other code wrote — so only two entries of one run measure a distance.
A plugin started on an entry that carries one, as after a reload, continues its run.

## Module Structure

```
src/
├── factory.ts     — browserPluginFactory + internal createDefaultBrowser / createBrowserPlugin (validation, browser creation, plugin assembly, onTransitionSuccess)
├── types.ts       — BrowserPluginOptions, BrowserContext, BrowserSource
├── browser-env/   — Symlink → shared/browser-env (extractPath, buildUrl, urlToPath, popstate, validation, createUpdateBrowserState, …)
├── validation.ts  — Options validation (delegates to createOptionsValidator from browser-env)
├── constants.ts   — Constants (defaultOptions = sharedUrlPluginDefaults from browser-env, POPSTATE_SOURCE, LOGGER_CONTEXT)
└── index.ts       — Public exports + module augmentation (StateContext.browser, NavigationOptions.source)
```

### Key dependency: `browser-env`

Most browser abstractions (Browser interface, popstate handling, SSR fallback, state validation, history updates) live in `shared/browser-env/`, symlinked into this package as `src/browser-env`; the "Symlink Consumers" table of the root `CLAUDE.md` lists every package that shares it.

browser-plugin imports from `browser-env`:

- `createSafeBrowser`, `normalizeBase`, `safelyEncodePath` — factory setup
- `createEntryPositions`, `withEntryPositions` — the `position` each entry the plugin writes carries (#2740)
- `createStartInterceptor`, `createReplaceHistoryState`, `createPluginBuildUrl` — router extensions
- `createAddressHold` — the `holdAddress()` extension and the verdict `onTransitionSuccess` asks (#3234)
- `createPopstateHandler`, `createPopstateLifecycle` — popstate lifecycle
- `shouldReplaceHistory`, `createUpdateBrowserState`, `canSkipPopstateHistoryWrite` — transition handling
- `urlToPath` — URL parsing (it wraps `safeParseUrl`), and `ownUrlToPath`, the router's `urlToPath`: the same for a URL of the application, `undefined` for any other
- `extractPath`, `buildUrl` — the location's path with `base` stripped, and a path with `base` prefixed
- `getDecodedHash`, `normalizeHashInput`, `encodeHashFragment` — the URL fragment
- `sharedUrlPluginDefaults`, `createOptionsValidator`, `safeBaseRule` — options, their defaults and validation

Plugin uses `api.extendRouter()` to formally register `buildUrl`, `matchUrl`, `urlToPath`, `getLocation`, `holdAddress`, `replaceHistoryState` on the router instance. The returned unsubscribe function is called in `teardown` to remove them. `declare module` augmentation in `index.ts` provides compile-time types for these methods.

### Router Extensions

| Method                                                             | Returns              | Description                                                                                                                                                                                                  |
| ------------------------------------------------------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `buildUrl(name, params?, search?, options?: { hash? })`            | `string`             | Build full URL with base path. Query channel at position 3, options at position 4 (#1548). Optional `hash` (decoded, no leading `#`) is encoded via `encodeURI(s).replace(/#/g, "%23")` and appended. |
| `matchUrl(url)`                                                    | `State \| undefined` | Parse URL to router state                                                                                                                                                                                    |
| `urlToPath(url)`                                                   | `string \| undefined` | The router path a link of this application names, `undefined` for a URL of another origin or outside `base`. Looks up no route and calls no callback of one, so it never throws (#3017) |
| `getLocation()`                                                    | `string`             | The router path of the address the browser shows — what `start()` starts from without a path (#3234) |
| `holdAddress()`                                                    | `() => void`         | Holds the address until the returned function runs or the router commits another state — see "The address hold" (#3234) |
| `replaceHistoryState(name, params?, search?, options?: { hash? })` | `void`               | Update browser URL without triggering navigation. Tri-state `hash`: `undefined` preserves, `""` clears, value sets.                                                                                          |
