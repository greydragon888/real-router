# @real-router/sources

> Reactive state primitives for Real-Router. Framework-agnostic observables/stores.

## Exports

### Source factories

| Export | Purpose |
|--------|---------|
| `createRouteSource(router)` | Route state observable — emits on every navigation |
| `createRouteNodeSource(router, node)` | Per-node route observable — **per-router + per-nodeName cached** |
| `createLiveRouteNodeSource(router, node)` | The same cached source with a `getSnapshot()` that can be read ahead of its turn (#2946), for an adapter that renders inside the announcement: Angular's |
| `createLiveRouteSource(router)` | The route source read the same way — one per call |
| `createActiveRouteSource(router, name, params?, search?, opts?)` | Active route boolean — **per-router + canonical-args cached**. Query channel at position 3, `opts` at position 4 (#1548). `search` participates in the cache key and reaches `router.isActiveRoute` — it only changes the verdict when `opts.ignoreQueryParams === false` (the default ignores query). `opts.hash` (#532) makes the source hash-aware: matches iff route AND `state.context.url.hash` equal expected. |
| `createTransitionSource(router)` | Transition state snapshot — **non-cached** advanced-use factory |
| `getTransitionSource(router)` | Transition state — **per-router cached**, safe for adapters |
| `createErrorSource(router)` | Navigation error observable — **non-cached** advanced-use factory |
| `getErrorSource(router)` | Navigation error — **per-router cached**, safe for adapters |
| `primeErrorSource(router)` | **Side-effect only** (returns `void`) — eagerly create+subscribe `getErrorSource` IF the router is registered, else no-op. Adapters' `RouterProvider` call it at mount so a boundary mounting after an error still sees it (#778), without crashing on a router-like with no internals (test stub / `Object.create` clone). `getErrorSource` stays strict (throws); this is the don't-crash-the-Provider wrapper. |
| `createDismissableError(router)` | Dismissable error wrapper over `getErrorSource` — **per-router cached**, snapshot includes `resetError` |
| `createActiveNameSelector(router)` | Shared active-name selector — **per-router cached**, one router subscription for every name (Link fast-path) |
| `createActiveSource(router, routeName, params, search, strict, ignoreQueryParams, hash)` | `<Link>` active-state `RouterSource<boolean>`: with default options (non-empty name, no `params` / `search`, non-strict, query-ignoring, no `hash`) it reuses `createActiveNameSelector`, otherwise it returns a `createActiveRouteSource`; React, Preact, Vue, Svelte and Angular call it, Solid keeps its own fast/slow decision |

### Options & utilities

| Export | Purpose |
|--------|---------|
| `DEFAULT_ACTIVE_OPTIONS` | Frozen `{ strict: false, ignoreQueryParams: true, hash: undefined }` |
| `normalizeActiveOptions(opts?)` | Fills missing fields with defaults |
| `canonicalJson(value)` | Cache-key builder: the bag's keys sorted, each value spelled as core compares it (#2905) |

### Guard primitives (#1435)

Framework-agnostic route-window guards shared by every adapter's `useRouteEnter` / `useRouteExit` (and the Angular `injectRoute*` equivalents). **Not sources** — no `router` arg, no cache, no subscription; the adapter owns the reactive effect wiring + dispatch and calls these for the guard decision.

| Export | Purpose |
|--------|---------|
| `createRouteEnterGate()` | Returns a stateful decision closure `(route, previousRoute, skipSameRoute) => RouteEnterContext \| null`. Owns the canonical enter-guard superset (`!route` → skip-initial → same-route → dedupe → `!previousRoute`) + the dedupe state: one `route.transition` dispatches at most once, so neither React StrictMode's second effect pass nor a page that stays through `routes.replace()` enters again (#2946). A state that came without a `previousRoute` is answered when it comes again with one. Returns the context to dispatch, or `null` to skip. `skipSameRoute` is **per-call** (not a factory option) so a React ref-held gate honors an options flip without resetting dedupe. |
| `guardLeaveListener(handler, { skipSameRoute? })` | Pure HOF returning a core `subscribeLeave` listener: same-route skip → reentrant-abort pre-check → **passthrough** (`return handler(ctx)`, so the returned Promise blocks the transition). The `LeaveFn` return type is derived via `Parameters<Router["subscribeLeave"]>[0]` (core doesn't re-export it). |
| `createRouteExitGate(handler, { shown, keeps }, { skipSameRoute? })` | `guardLeaveListener` for an adapter that shows a route after the router has announced it: every one but Angular (#3484). `shown()` is the route that the framework has shown last, `keeps(route)` whether the views around the component would keep its page for a route. A navigation may leave a route that is not on the screen yet. A page that has had its exit hears that one only if the route is its own, or if the router comes back to one of its own, and the router waits for a handler no longer than its component is there: the adapter calls `release` as it goes. Where `shown()` is `undefined` it is `guardLeaveListener` alone. |

### Types

| Export | Purpose |
|--------|---------|
| `RouterSource<T>` | Base source shape: `subscribe` / `getSnapshot` / `destroy` |
| `RouteSnapshot<P>` / `RouteNodeSnapshot<P>` | Route state snapshot shapes. Optional generic `P extends Params = Params` types `route.params` for typed-route consumers (added in 0.7.0). |
| `RouterTransitionSnapshot` | Transition state (`isTransitioning`, `isLeaveApproved`, `toRoute`, `fromRoute`) |
| `RouterErrorSnapshot` | Error state (`error`, `toRoute`, `fromRoute`, `version`) |
| `DismissableErrorSnapshot` | Same as above + `resetError: () => void` |
| `ActiveRouteSourceOptions` | `{ strict?, ignoreQueryParams?, hash? }` |
| `NormalizedActiveOptions`  | `{ strict, ignoreQueryParams, hash }`, all three present: what `normalizeActiveOptions()` returns |
| `ActiveNameSelector` | Interface of `createActiveNameSelector` return (`subscribe`, `isActive`, `destroy`) |
| `RouteEnterContext` / `RouteEnterGate` | `createRouteEnterGate` context (`{ route, previousRoute }`, both non-nullable `State`) + the returned gate closure type |
| `RouteExitContext` / `UseRouteExitOptions` | `guardLeaveListener` context (`{ route, nextRoute, signal }`) + options (`{ skipSameRoute? }`). Deliberately re-state core `LeaveState`'s shape under the adapter-canonical names so adapters can re-export them verbatim |
| `ExitPage` / `RouteExitGate` | What `createRouteExitGate` asks of the adapter (`{ shown, keeps }`), and what it returns (`{ onLeave, release }`): the `subscribeLeave` listener, and the call for a component that goes |

All factories return `RouterSource<T>` **except `createActiveNameSelector`**, which returns an `ActiveNameSelector` (see the row above — the `subscribe` accepts a route-name argument and there is no `getSnapshot()`), and `primeErrorSource`, which returns `void`:

```typescript
interface RouterSource<T> {
  subscribe(listener: () => unknown): () => void;  // useSyncExternalStore-compatible
  getSnapshot(): T;                                 // current value, synchronous
  destroy(): void;                                  // teardown (no-op for cached sources — see below)
}
```

## Cached vs non-cached factories

| Factory | Cache scope | `destroy()` behaviour |
|---------|-------------|------------------------|
| `createRouteSource` | not cached | Real teardown — unsubscribes from router. |
| `createRouteNodeSource` / `createLiveRouteNodeSource` | `(router, nodeName)`, one entry for both | **No-op** — shared across consumers. |
| `createLiveRouteSource` | not cached | **No-op** — the router subscription ends with the last listener. |
| `createActiveRouteSource` | `(router, name, canonicalJson(params), canonicalJson(search), options)` | **No-op for cached path**; **real teardown for the non-cached paths** (a non-string route name, #1881; or a value `canonicalJson` refuses, which its docblock lists, #2905). |
| `createTransitionSource` | not cached | Real teardown — unsubscribes from router events. |
| `getTransitionSource` | `(router,)` | **No-op** — wrapped cached source. |
| `createErrorSource` | not cached | Real teardown. |
| `getErrorSource` | `(router,)` | **No-op** — wrapped cached source. |
| `createDismissableError` | `(router,)` | **No-op** — wraps `getErrorSource` with integrated dismissal state. |
| `createActiveNameSelector` | `(router,)` | **No-op** — shared selector, disconnects from router on last unsubscribe. |

**Why two factories for transition/error:** framework adapters share one source across all mount/unmount cycles — `get*` returns the same instance, and its `destroy()` is a no-op, so no consumer's teardown ends it for the others. `create*` stays as an escape hatch for advanced cases requiring isolated instances with working teardown.

**Cached sources live as long as the router.** The WeakMap entry releases automatically when the router is garbage-collected.

## createTransitionSource / getTransitionSource

Returns `RouterTransitionSnapshot`:

| Field | Type | Description |
|-------|------|-------------|
| `isTransitioning` | `boolean` | Navigation in progress (TRANSITION_START or LEAVE_APPROVED state) |
| `isLeaveApproved` | `boolean` | Deactivation guards passed, activation guards pending |
| `toRoute` | `State \| null` | Destination route |
| `fromRoute` | `State \| null` | Origin route |

**IDLE_SNAPSHOT default:**
```typescript
{
  isTransitioning: false,
  isLeaveApproved: false,
  toRoute: null,
  fromRoute: null
}
```

**Eager subscription:** subscribes immediately to router events. `createTransitionSource` maintains active subscriptions even with zero listeners — required to track `TRANSITION_START` from the beginning.

## createDismissableError

Derived source that wraps `getErrorSource` with integrated "dismissed version" state. Returns snapshot `DismissableErrorSnapshot`:

| Field | Type | Description |
|-------|------|-------------|
| `error` | `RouterError \| Error \| null` | Non-null only while `underlying.version > dismissedVersion` |
| `toRoute` / `fromRoute` | `State \| null` | Same as underlying error source; `null` when error is dismissed |
| `version` | `number` | Monotonic version from `getErrorSource` |
| `resetError` | `() => void` | Dismisses current error — `dismissedVersion = version`. Next error (new version) becomes visible. |

Consolidates the `dismissedVersion` state pattern that was duplicated across all 6 adapter `RouterErrorBoundary` components. Framework adapters bridge this source via their standard pattern:

```typescript
// React / Preact
const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
// ...
if (snapshot.error) fallback(snapshot.error, snapshot.resetError);
```

**Per-router cached.** `destroy()` is a no-op.

## createActiveNameSelector

Shared per-router active-name selector. One shared `router.subscribe` handle for any number of distinct `routeName` consumers — `N` Links with different names produce ONE router subscription, not N.

```typescript
interface ActiveNameSelector {
  subscribe(routeName: string, listener: () => unknown): () => void;
  isActive(routeName: string): boolean;
  destroy(): void;
}
```

**When to use:** `Link` components with default options (a non-empty name, no params, no search, `activeStrict: false`, `ignoreQueryParams: true`, no hash). Fast-path for the common navigation-link case.

**When NOT to use:** custom params or search, strict matching, `ignoreQueryParams: false`, or hash-aware matching — use `createActiveRouteSource` instead (its cache handles the full argument surface).

On every transition it asks `router.isActiveRoute(name)` once per subscribed name and notifies a name's listeners only when that answer flips (internal prev/next diff), so a link to a route that declares `forwardTo` follows the forward (#2947). `isActive(name)` answers a subscribed name from that cache and asks core for any other. `""` answers `true` while the router has a state. With no state core is not asked: a name answers `false`, except one subscribed before `stop()`, which keeps the answer of the latest transition. When `router.isActiveRoute` throws for a name (the validation-plugin's checks), `subscribe` throws before the name is registered; before `start()` core is not asked, so such a name is registered and each transition re-throws the refusal asynchronously.

**Per-router cached.** Every framework adapter resolves default-options `Link` active state through this selector — Svelte (#1101), Angular (#1104), React (#1248), Preact (#1249) and Vue (#1416) through `createActiveSource`, Solid through the `routeSelector` its `RouterProvider` builds over it (`createRouteSelector`). The slow path via `createActiveRouteSource` is reserved for the full argument surface (custom params or search, strict, `ignoreQueryParams: false`, hash-aware). Migration is a Link-component-level concern — see the [Adapter Guide / "When to migrate a Link component to the fast path"](https://github.com/greydragon888/real-router/wiki/sources-adapter-guide#when-to-migrate-a-link-component-to-the-fast-path) for the recipe and cost-comparison table. `destroy()` is a no-op.

## Lazy vs Eager Subscription

- `createRouteSource`, `createRouteNodeSource`, `createActiveRouteSource` and the two `createLive*` factories — **lazy**: subscribe to router on first listener, unsubscribe when all removed (onFirstSubscribe/onLastUnsubscribe in `BaseSource`). `createDismissableError` is lazy the same way over the eager `getErrorSource`.
- `createTransitionSource` / `getTransitionSource` — **eager**: subscribes immediately (must track `TRANSITION_START`).
- `createErrorSource` / `getErrorSource` — **eager**: subscribes immediately (must track `TRANSITION_ERROR`).

The lazy sources above pass `reconcile` to `BaseSource`. A read made while one has no listener — before the first subscribe, or between the last unsubscribe and the next subscribe — returns the snapshot reconciled with the router, and the first subscribe runs the same catch-up once connected (#2909). The route and node sources catch up through `catchUpSnapshot`: the router's own state object, with `previousRoute: undefined`. A read repeated without a change returns the snapshot it returned before — `computedFor` (the router state last computed against) in the route, node and active sources, the error and its version in `createDismissableError`.

## Notification flow and framework commit timing

The full chain from `router.navigate()` to DOM commit:

```
router.navigate(...)
  └── completeTransition → emit(TRANSITION_SUCCESS)
       └── router.subscribe listener (from createRouteSource)
            └── source.updateSnapshot(newSnapshot)          ← synchronous
                 └── every listener registered via source.subscribe(...)
                      └── including useSyncExternalStore's onStoreChange
                           (or signal writes in Vue/Solid/Svelte/Angular)
                                └── framework schedules rerender             ← asynchronous
                                     └── framework commits DOM               ← asynchronous
```

**Synchronous through `source.updateSnapshot`** — all source-level listeners fire before `router.subscribe` returns. A framework subscriber (`useSyncExternalStore`'s `onStoreChange`, or a Vue/Solid/Svelte signal writer) is called synchronously here.

**Asynchronous from framework subscriber onward.** React schedules a rerender via its scheduler; Vue, Svelte and Solid flush in a microtask. **DOM is not committed inside the `router.subscribe` call stack.**

**Practical consequences:**
- Code running in `router.subscribe` listeners sees the *new* state in the router, but the *old* DOM.
- Naïvely wrapping a `router.subscribe` listener body in `document.startViewTransition(() => {})` with an empty callback captures identical before/after snapshots — no animation.
- For View Transitions / scroll restoration / anything needing post-commit DOM state, use `subscribeLeave` (awaited; pre-commit) to capture old state, then close the transition from `router.subscribe` (or later).
- `useSyncExternalStore`'s tearing-free guarantee is about *consistency across reads*, not about the DOM being updated synchronously when `onStoreChange` fires.

## Per-router cache strategy

All cached factories use `WeakMap<Router, T>` (or `WeakMap<Router, Map<key, T>>` for composite keys). Guarantees:

1. **Router GC releases source automatically** — the WeakMap entry is weakly held by the router instance.
2. **Cached sources are shared** — multiple consumers produce one router subscription, not N.
3. **`destroy()` is no-op on the returned wrapper** — the underlying source survives any external destroy call.
4. **For `createActiveRouteSource`**, `canonicalJson(params)` sorts the bag's keys, so `{a:1, b:2}` and `{b:2, a:1}` hit the same cache entry, and spells each value as core compares it (#2905) — the rules and their one recorded exception are the `canonicalJson.ts` docblock. A non-string route NAME (#1881) falls back to creating a fresh non-cached source.
5. **`undefined` params ≠ `{}` params — the cache keys them apart on purpose** (`params === undefined ? "" : canonicalJson(params)`, so `undefined → ""` but `{} → "{}"`). A no-params source skips a `canonicalJson` call, and a no-params `<Link>` shares its entry with any other no-params consumer asking the same question. **Adapter contract (#776):** a no-params `<Link>` / directive MUST pass the raw `routeParams` (possibly `undefined`) — to `createActiveSource` or to `createActiveRouteSource` — never an `EMPTY_PARAMS` (`{}`) default, or it keys `"{}"` and opens a *second* router subscription for the same logical question; through `createActiveSource` it also misses the shared selector, whose fast path asks for `params === undefined`. Adapters default to `EMPTY_PARAMS` only at the navigation / `buildHref` sites that need a concrete object.

## Gotchas

### A connected source shows what the router committed (#2946)

A connected `createRouteSource` takes each announcement as it is: a new snapshot whose `route` and `previousRoute` are the state objects of the `router.subscribe` payload. A commit at the path already shown is one like any other: another `#tab` of the page, the not-found page of the page's own URL, a route `replace()` renamed, a search key the route keeps off its URL, another `context`. `createRouteNodeSource` does the same with the announcements its `router.shouldUpdateNode` filter passes.

One announcement both keep back (`isSameNotFoundPage`): the not-found page over itself, at the same path and `#hash` and with no `reload`. Every `navigateToNotFound()` commits a new state, and a component that stays mounted under the page may call it on each render, so a source that showed the repeat would render it without end. The repeat is the same page: it has no params, no search and no data of a route. The announcement of the very state shown is no repeat: a source that had caught up with the state ahead of its announcement takes `previousRoute` from there. `tests/functional/connected-source-shows-the-commit-2946.test.ts` holds the ways to a commit at the path shown and the borders of the exception.

**The `createLive*` factories answer ahead of their turn.** Router listeners run in the order they subscribed, so a component that an earlier one creates reads a connected source before the source itself has heard. `createRouteSource` and `createRouteNodeSource` answer that read with what they told last. `createLiveRouteNodeSource` and `createLiveRouteSource` answer it with what they are about to tell, the object their listeners then get, and the listeners are told in their turn all the same (`tests/functional/node-source-read-ahead-2946.test.ts`). They are for an adapter that renders inside the announcement, as Angular's does. In one that renders after it, a reader ahead of the others shows the next route beside components that still show the last one. They ask no more of a router than the plain factories do: a router double of `getState` and `subscribe`, which the test of a component may hand to the adapter, has no `areStatesEqual`, and its live source is the plain one.

`createTransitionSource` compares nothing: every `TRANSITION_START` / `TRANSITION_LEAVE_APPROVE` produces a new snapshot carrying the event's own `toState` and `fromState`, and only `TRANSITION_SUCCESS`, the transition's own `TRANSITION_ERROR` and `TRANSITION_CANCEL` collapse back to the shared `IDLE_SNAPSHOT` singleton. A comparison with the snapshot shown would decide nothing: core cancels a transition before it starts the one that supersedes it, so a start finds the snapshot idle, and a leave approval carries the `toState` object its start carried.

### Transition state lifecycle

The `isLeaveApproved` flag is set to `true` only when `TRANSITION_LEAVE_APPROVE` event fires. It resets to `false` on `TRANSITION_SUCCESS`, the transition's own `TRANSITION_ERROR`, or `TRANSITION_CANCEL`. This allows UI to show a "loading" state during the activation phase after deactivation guards pass.

A `TRANSITION_ERROR` is the transition's own when its `toState` carries the `context` of the one the snapshot shows — from its `TRANSITION_START`, or its `TRANSITION_LEAVE_APPROVE` for a source created after the start. Core reports a failure that starts no transition — a refusal, or a `forwardTo` callback that throws — on the same event, possibly while a transition is in flight, and that one leaves the snapshot alone (#2779); `tests/functional/early-refusal-2779.test.ts` holds the cases.

### Cached sources ignore external destroy()

```typescript
const a = getTransitionSource(router);
const b = getTransitionSource(router);
// a === b

a.destroy(); // no-op — shared wrapper
b.getSnapshot(); // still works, router subscription alive
```

Use `createTransitionSource` / `createErrorSource` (non-cached) if you need working `destroy()` for an isolated instance.

### Hash-aware active state (#532)

`createActiveRouteSource` accepts `opts.hash`; the canonical cache key includes it, so tab-link sources are isolated per-hash variant. Its router listener asks core on every transition, so a same-path hash flip is evaluated like any other transition.

Hash-plugin runtime does not claim the `"url"` namespace → `state.context.url === undefined`. The source collapses the missing namespace to `""` (`readContextHash(...) ?? ""`), so under hash-plugin a **non-empty** `opts.hash` always returns `false`, while `opts.hash === ""` still matches an active route ("no namespace" reads as "no fragment", #532). Sources without `opts.hash` are unaffected.

### BaseSource subscribe order

`BaseSource.subscribe` adds the listener to `#listeners` **before** `onFirstSubscribe` and the catch-up, so a snapshot they change reaches it: a subscriber that did not read first is notified of the catch-up. The catch-up runs after `onFirstSubscribe`, on a connected source, and notifies only a changed snapshot (`Object.is`). A first subscribe that throws — in the connect or in the catch-up — is undone as an unsubscribe and rethrown, so the source stays disconnected and its reads keep reconciling.

### A listener's failure: a throw and a rejection, one channel (#3117)

`BaseSource.updateSnapshot` and `createActiveNameSelector` call each listener through `notifyIsolated` (`src/internal/notifyIsolated.ts`). A throw, and the rejection of a thenable the listener returns, both go to `rethrowLater` — a `queueMicrotask` re-throw — so the remaining listeners still run. Both slots declare the listener `() => unknown` (#3172), so typed lint takes an `async` listener without a report. `tests/functional/listener-thenable-3117.test.ts` pins both sites and both declarations.

### Partial-registration safety — eager transition / error sources (#1440)

`createTransitionSource` (5 listeners) and `createErrorSource` (2) register their router-event listeners **one-by-one inside a `try`**. If `api.addEventListener` throws mid-registration — the emitter rejects a duplicate listener (`EventEmitter` throws) or hits its `maxListeners` cap — the `catch` unwinds the already-registered listeners and rethrows, so a half-wired source never leaks live listeners that pin the router. `unsubs` is declared **before** the `BaseSource` so its `onDestroy` closure always closes over an initialized binding (a never-assigned `unsubs` would strand the source in the TDZ, undestroyable). Mirrors `@real-router/rx`'s `events$`. The lazy single-listener factories built on `BaseSource` (`createRouteSource` / `createRouteNodeSource` / `createActiveRouteSource`) register exactly one listener, and a first subscribe that throws is undone (see "BaseSource subscribe order"), so they have no partial-registration window.

`createActiveNameSelector` has no partial-registration window either. For a new name `subscribe` asks core, then connects, then registers the name and its listener, so a name core refuses throws before the selector connects, and a subscription the router refuses (its listener limit) throws before the name is registered. The two cells "…leaves nothing behind" in `tests/functional/createActiveNameSelector.test.ts` hold both.

## Module Structure

```
src/
├── BaseSource.ts                — base class (subscribe, getSnapshot, destroy)
├── createRouteSource.ts         — lazy route state observable
├── createRouteNodeSource.ts     — per-router + per-nodeName cached node source, and the two createLive* factories
├── createActiveRouteSource.ts   — per-router + canonical-args cached active-route boolean
├── createActiveSource.ts        — adapter Link fast/slow builder over the selector and createActiveRouteSource
├── createTransitionSource.ts    — eager transition snapshot + cached getTransitionSource
├── createErrorSource.ts         — eager error snapshot + cached getErrorSource
├── createDismissableError.ts    — derived source: getErrorSource + dismissedVersion state
├── createActiveNameSelector.ts  — shared active-name selector (Link fast-path)
├── createRouteEnterGate.ts      — route-enter guard gate (stateful decision closure, #1435)
├── guardLeaveListener.ts        — route-exit guard HOF (subscribeLeave listener wrapper, #1435)
├── createRouteExitGate.ts       — route-exit gate: guardLeaveListener while the screen is behind the router (#3484)
├── canonicalJson.ts             — cache keys: the bag's keys sorted, each value spelled as core compares it
├── normalizeActiveOptions.ts    — DEFAULT_ACTIVE_OPTIONS + normalizer
├── routeSnapshot.ts             — `nodeRoute` (what a node source shows), `isSameNotFoundPage` (the one announcement kept back) and `catchUpSnapshot` (the route/node catch-up)
├── types.ts                     — RouterSource<T>, snapshot types
└── index.ts                     — public exports
```

## See Also

- [README.md](README.md) — Quick start and the links into the wiki
- [ARCHITECTURE.md](ARCHITECTURE.md) — Design decisions, cache strategy, data flow
- [INVARIANTS.md](INVARIANTS.md) — Property-based invariants
- [packages/core/CLAUDE.md](../core/CLAUDE.md) — Core router architecture
- [packages/react/CLAUDE.md](../react/CLAUDE.md) — React integration (uses sources internally)
