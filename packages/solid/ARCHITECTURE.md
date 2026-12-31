# Architecture

> Solid.js bindings for Real-Router with fine-grained signal-based reactivity

## Package Dependencies

```
@real-router/solid
├── @real-router/core         # peer — Router instance, Navigator, State types
├── @real-router/sources      # Subscription layer (createRouteSource, createRouteNodeSource, createActiveRouteSource, createActiveNameSelector, getTransitionSource, createDismissableError)
└── @real-router/route-utils  # Route tree queries: `getRouteUtils(router)` returns a `RouteUtils` instance whose methods (`getChain`, `getSiblings`, …) walk the route tree
```

## Entry Points

Two subpath exports — the main client-only entry plus a dedicated `/ssr` subpath that bundles the server-render boundary components and deferred-data helpers. No modern/legacy split (Solid has no equivalent of React's `<Activity>` API).

```
@real-router/solid       →  src/index.tsx  →  Client API (RouterProvider, Link, RouteView, hooks…)
@real-router/solid/ssr   →  src/ssr.tsx    →  SSR-feature surface: ClientOnly/ServerOnly/Streamed/Await,
                                              useDeferred, HttpStatusCode/HttpStatusProvider,
                                              createHttpStatusSink
```

**Why split `/ssr`?** Type isolation — server-only prop types stay out of the client TS context for apps that don't render on the server. DX clarity — `from "@real-router/solid/ssr"` self-documents SSR intent. Bundle cost is ≈ 0 (`"sideEffects": false` + tree-shaking).

**Build output** (rollup + `@solidjs/compiler`; both entries in one input, so they share one copy of every module):

```
dist/
├── esm/      index.mjs · ssr.mjs · <shared>-[hash].mjs · index.d.mts · ssr.d.mts   ← default (DOM)
└── source/   index.jsx · ssr.jsx · <shared>-[hash].jsx                              ← solid (JSX kept)
```

The `solid` condition carries source for bundlers that compile Solid themselves (`@solidjs/vite-plugin`): they compile it for their own target — DOM, hydratable or SSR. The precompiled output serves only the plain DOM target. There is no CommonJS output: Solid itself is ES modules only.

## Source Structure

```
src/
├── index.tsx                   # Main entry — client API
├── ssr.tsx                     # /ssr subpath — server-render boundary components, deferred-data hooks, HTTP status sink
├── RouterProvider.tsx          # Context provider — wires router to Solid tree
├── context.ts                  # Two Solid contexts (RouterContext, RouteContext)
├── types.ts                    # RouteState, LinkProps
├── constants.ts                # EMPTY_PARAMS, EMPTY_OPTIONS (frozen singletons)
├── dom-utils/                  # Symlink → shared/dom-utils/ (see root CLAUDE.md)
│   ├── link-utils.ts           # shouldNavigate, targetsAnotherContext, anchorTargetsAnotherContext, isLinkActivation, isInHyperlink, leadsAway, isPropagationStopped, buildHref, navigateWithHash, resolveLinkTarget, buildActiveClassName, applyLinkA11y, shallowEqual, areLinkPropsEqual
│   ├── route-announcer.ts      # createRouteAnnouncer (a11y aria-live region)
│   ├── scroll-container.ts     # resolveContainer, leaveContainer: the box that `scrollContainer` names now, for the two scroll helpers
│   ├── scroll-restore.ts       # createScrollRestoration (opt-in scroll capture + restore)
│   ├── scroll-spy.ts           # createScrollSpy (opt-in: the hash follows the section on screen)
│   ├── view-transitions.ts     # createViewTransitions (opt-in View Transitions API integration)
│   ├── direction-tracker.ts    # createDirectionTracker (back/forward annotation)
│   ├── page-load.ts            # skipPageLoadCommits, completeHydration (the page load and the end of hydration are no navigations), hasSamePath, one path without its query and the slash at its end
│   └── index.ts                # barrel
├── utils/
│   ├── createHttpStatusSink.ts # /ssr — fresh { code: undefined } sink per request
│   └── createMountedSignal.ts  # false on a server and in the first render, then true (onSettled) — drives ClientOnly/ServerOnly
├── createSignalFromSource.ts   # Signal bridge — converts RouterSource to Solid Accessor
├── createStoreFromSource.ts    # Store bridge — converts RouterSource to a derived Solid store (createProjection)
├── createRouteSelector.ts      # The route signal and the active-name test of one RouterProvider
├── page.ts                     # Internal — the page that a component is on, for useRouteExit
├── directives/
│   └── link.tsx                # ref={link({ routeName })} — makes an element of the app a link
├── hooks/
│   ├── useRouter.tsx           # Router + Navigator from context (never reactive)
│   ├── useNavigator.tsx        # Navigator from context (never reactive)
│   ├── useRoute.tsx            # Full route state Accessor from context (every navigation)
│   ├── useRouteNode.tsx        # Node-scoped subscription (cached createRouteNodeSource from sources)
│   ├── useRouteNodeStore.tsx   # Same cached node source, store-based
│   ├── useRouteStore.tsx       # Full route state as store
│   ├── useRouteUtils.tsx       # RouteUtils from route tree (never reactive)
│   ├── useRouterTransition.tsx # Transition lifecycle (cached getTransitionSource)
│   ├── useRouteExit.tsx        # Wrap subscribeLeave with abort, same-route and own-page guards (handler captured at hook call)
│   ├── useRouteEnter.tsx       # Fire at mount and on later navigations via useRoute() accessor + route.transition.from
│   └── useDeferred.tsx         # /ssr — reads state.context.ssrDataDeferred[key] (ssr-data-plugin)
└── components/
    ├── Link.tsx                # Reactive link with its active state in `class`
    ├── RouterErrorBoundary.tsx # Declarative navigation error handling
    ├── ClientOnly.tsx          # /ssr — createMountedSignal + <Show>; server emits fallback, client swaps to children after mount
    ├── ServerOnly.tsx          # /ssr — symmetric inverse of ClientOnly
    ├── Streamed.tsx            # /ssr — <Loading> under the cross-adapter name
    ├── Await.tsx               # /ssr — createMemo over a deferred promise (pairs with defer() from ssr-data-plugin)
    ├── HttpStatusCode.tsx      # /ssr — writes code into the nearest sink during render
    ├── HttpStatusProvider.tsx  # /ssr — provides HttpStatusSink via Solid context
    └── RouteView/              # Declarative route matching (no keepAlive)
        ├── index.ts            # Barrel re-exports
        ├── RouteView.tsx       # RouteViewRoot + compound export (RouteView.Match, RouteView.Self, RouteView.NotFound)
        ├── types.ts            # RouteViewProps, MatchProps, SelfProps, NotFoundProps
        ├── components.tsx      # Match, Self, NotFound marker objects with Symbol-based type system
        └── helpers.tsx         # collectElements, pickWinner (Match, then NotFound, then Self), materializeWinner
```

## Key Differences from React and Preact Adapters

| Aspect                      | React                                           | Preact                                     | Solid                                                   |
| --------------------------- | ----------------------------------------------- | ------------------------------------------ | ------------------------------------------------------- |
| Reactivity model            | Re-renders (virtual DOM diffing)                | Re-renders (virtual DOM diffing)           | Fine-grained signals (no re-renders)                    |
| External store subscription | `useSyncExternalStore` (native)                 | `useSyncExternalStore` of its own          | `createSignalFromSource` (`createSignal` + `onCleanup`) |
| Hook return types           | Values (`RouteState`)                           | Values (`RouteState`)                      | Accessors (`Accessor<RouteState>`)                      |
| Props access                | Destructure freely                              | Destructure freely                         | Never destructure — use getters                         |
| `memo()`                    | Required for optimization                       | Required for optimization                  | Not needed — components run once                        |
| `useCallback`               | Required for stable refs                        | Required for stable refs                   | Not needed — no re-renders                              |
| Params stabilization        | `canonicalJson` in sources                      | `canonicalJson` in sources                 | `canonicalJson` in sources                              |
| Active class on Link        | `className` string concat                       | `className` string concat                  | `class` array                                           |
| `keepAlive` / Activity      | React 19.2+                                     | Not available                              | Not available                                           |
| Entry points                | Main + Legacy + /ssr + /legacy/ssr + /ink + RSC | Main + /ssr                                | Main + /ssr                                             |
| Build tool                  | tsdown                                          | tsdown                                     | rollup + `@solidjs/compiler`                            |
| Peer dependency             | `react` >= 18.0.0 (19.2+ for the main entry)    | `preact` >= 11.3.0                         | `solid-js` and `@solidjs/web` >= 2.0.5 < 3.0.0          |
| RouteView child detection   | React element type checking                     | `toChildArray` + element type checking     | Symbol-based marker objects (`$$type`)                  |

### createSignalFromSource

Solid has no `useSyncExternalStore`. The bridge in `src/createSignalFromSource.ts` uses `createSignal` + `onCleanup`:

1. `createSignal(source.getSnapshot())` — initial value from store
2. `source.subscribe(callback)` — calls `setValue(() => source.getSnapshot())` on store change
3. `onCleanup(unsubscribe)` — cleans up when the reactive owner disposes

No read follows the subscribe: a source of `@real-router/sources` notifies its listener of a snapshot its first subscribe changes. A throw from `getSnapshot()` or `subscribe()` reaches the reactive owner. The signal is an `ownedWrite` one, for a navigation that a component starts as it renders commits in the middle of that render.

This is the idiomatic Solid pattern for bridging external subscriptions into the reactive graph. There is no tearing: every source of a router writes during one emission, and Solid runs the readers of them all in the flush after it.

## Context Architecture

Two contexts serve the application, and an internal one serves `useRouteExit`:

```
RouterProvider
├── RouterContext     value={{ router, navigator, routeSelector }}  # Stable — never changes
│   └── RouteContext  value={routeSignal}                           # Reactive Accessor — updates on navigation
│       └── PageContext  value={the root page}                      # Internal; each <RouteView> gives a page of its own
│           └── {children}
```

**Why the navigator has no context of its own:**

Solid's fine-grained reactivity makes a separate `NavigatorContext` unnecessary. The navigator is a stable value derived from the router at provider initialization — it doesn't need its own context because reading it never triggers reactive tracking. Both `router` and `navigator` live together in `RouterContext` as a plain object, along with `routeSelector` — the predicate that powers Link's fast path, built over the shared `createActiveNameSelector` (see Active Route Detection below).

| Context         | Value                                                                                | Reactive?                                                                                       | Consumers                                                                               |
| --------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `RouterContext` | `{ router: Router, navigator: Navigator, routeSelector: (name: string) => boolean }` | No — stable object reference; a `routeSelector` read inside a tracking scope tracks that name's answer | `useRouter`, `useNavigator`, `useRouteUtils`, `useRouterTransition`, `Link` (fast path) |
| `RouteContext`  | `Accessor<RouteState>`                                                               | Yes — signal updates on navigation                                                              | `useRoute`                                                                              |

### The Page a Component Is On

Solid creates the next page before it removes the one that the router has left, and keeps that one on screen while the next one waits for its data. The subscription of `useRouteExit` lives as long as the component, so by itself it hears the exits of the pages that come after. `PageContext` says which exit is the component's own. `Page.ownExit(handler)` gives a function that runs the handler unless the exit is known to be another page's:

- **On a page of a `<RouteView>`** the exit is another page's once the view has chosen another page, or none. Until then the page around the view is asked, whatever route is being left. The view does not look up which page that route opens: a log-out that removes the route of the page puts a 404 in its place and asks no handler, so the page's exit is the one from the 404. What the view has chosen last is a variable, for the memo gives the page before until the next one is on screen.
- **The root**, in `RouterProvider`, is a page of every route, and asks whether the component stays on screen. Between the moment when Solid begins to show a route and the end of that update there is no answer, so the handler waits for the next microtask, by which Solid has come to every component that stays and has run the clean-ups of the others.
- **`Page.turn()`** is called by a `<RouteView>` as it opens another page. What is around the view stays then, so the handler runs at once, and its promise holds the router only while the component is there. Waiting there would mount a page that sends the visitor on from its body.

The router may also leave a route that Solid has not begun to show. No view has chosen anything by then, so `ownExit` lets it through, and two more members of `Page` tell the exits apart. `shown()` is the route that Solid has shown last. `keeps(route)` says whether the views would keep the page for a route, by the elements that each has chosen from. `createRouteExitGate` of `@real-router/sources` decides by them, as the docblock of `useRouteExit` says.

A provider may be on a page of another provider of the same router, so a root asks the page around it, and hands `turn` on to it.

## What Follows the Page on Screen

A page that waits for data or for its chunk outside a `<Loading>` of its own keeps the page before it on screen, while the router has moved on. The DOM helpers of `RouterProvider` act on the page that is there, so a commit goes to them through a queue (`createPageQueue`): an effect on a counter, which Solid runs once it shows the page of the commit. The announcer hears the router through it, and scroll restoration and the scroll spy take it as the `onShown` of the shared helpers.

What the helpers do then, they do in a frame of its own rather than in the effect: they call functions of the application, and an error inside an effect halts every signal of the page.

View transitions hear the router itself. The browser holds its picture of the page until the callback of the transition ends, so a transition that waited for data would freeze the page.

## Subscription Patterns

### Context-Based (via `useContext()`)

```
useRoute()      — reads RouteContext → returns Accessor<RouteState>, reactive on every navigation
useRouter()     — reads RouterContext → returns Router, never reactive
useNavigator()  — reads RouterContext → returns Navigator, never reactive
```

### Signal-Based (via createSignalFromSource)

```
useRouteNode(name)            — cached createRouteNodeSource(router, name)   → Accessor<RouteState>
useRouteNodeStore(name)       — cached createRouteNodeSource(router, name)   → Store<RouteState>
useRouterTransition()         — cached getTransitionSource(router)           → Accessor<RouterTransitionSnapshot>
RouterErrorBoundary           — cached createDismissableError(router)        → Accessor<DismissableErrorSnapshot>
Link (slow path, internal)    — cached createActiveRouteSource(router, ...)  → Accessor<boolean>
RouterProvider                — createRouteSource(router)                    → Accessor<RouteState>
```

### Per-Router Source Cache (in @real-router/sources)

All source caches live inside `@real-router/sources`; the adapter's own caches are `useRouteUtils`'s per-router `WeakMap` and `RouteView`'s module-scoped candidate `Map`. N consumers of `useRouteNode("users")` on the same router share ONE source — one router subscription, not N.

| Hook / Component          | Source factory                                         | Cache key                                                        |
| ------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------- |
| `useRoute()`              | `createRouteSource(router)`                            | not cached — one per `RouterProvider`, read through `RouteContext` |
| `useRouteStore()`         | `createRouteSource(router)`                            | not cached — a fresh source per call, wrapped via store bridge   |
| `useRouteNode(name)`      | `createRouteNodeSource(router, nodeName)`              | `(router, nodeName)`                                             |
| `useRouteNodeStore(name)` | `createRouteNodeSource(router, nodeName)`              | `(router, nodeName)`                                             |
| `useRouterTransition()`   | `getTransitionSource(router)`                          | `(router)`                                                       |
| `RouterErrorBoundary`     | `createDismissableError(router)`                       | `(router)` — integrated dismissal state                          |
| Link (fast path)          | `createActiveNameSelector(router)`                     | `(router)` — shared by every provider and adapter of the router  |
| Link (slow path)          | `createActiveRouteSource(router, name, params, search, opts)`  | `(router, name, canonicalJson(params), canonicalJson(search), strict, ignoreQueryParams)` — the bag's key order ignored |

Routers are WeakMap keys, so per-router state is released automatically when the router is GC'd — no explicit teardown needed. Lazy sources disconnect from the router when their last listener unsubscribes; a read made while they have no listener answers from the router, and their first subscribe catches up and notifies a change, so signals never observe stale values.

## Component Architecture

```
Link (no memo — Solid components run once)
├── useRouter() — router + navigator from context
├── createSignalFromSource(createActiveRouteSource(...)) — reactive active state
├── createMemo(() => buildHref(…)) — reactive href: router.buildUrl() with a URL plugin, else forwardState + buildPathResolved
├── class={isActive() ? [props.class, activeClassName] : props.class}
└── onClick → router.navigate(...).catch(() => {})

RouterErrorBoundary
├── createSignalFromSource(createDismissableError(router)) — shared per-router source
│     (integrated dismissedVersion + resetError — no local state)
├── createEffect(snapshot, …) — onError, for each error that the page shows
└── Renders: children + fallback(error, resetError) in a keyed <Show>, built anew for each new error object and for another `fallback`
```

**No `memo()` needed:** Solid components are functions that run exactly once. The reactive graph tracks signal dependencies automatically. `createMemo` is used for derived values (href), not for preventing re-renders.

**`class` array for active state:** the `class` of a Solid element takes a string, an object or an array of them, and so does the one of `Link`. An active link gives Solid both its own and the active one, and Solid joins them.

**RouteView.Match with `fallback`:** When `fallback` prop is provided, `Match` wraps its children in a `<Loading>` boundary (from `solid-js`) with that fallback. Use this with `lazy()` from `solid-js` to code-split route components. `RouteView.Self` accepts the same optional `fallback` prop with identical semantics.

**RouteView marker objects:** `Match`, `Self`, and `NotFound` are not real JSX elements — they return plain objects with a `$$type` Symbol property. `RouteView` uses `children()` from `solid-js` to resolve the child accessor, then `collectElements` walks the result and checks `$$type` to identify markers. This avoids React-style element type checking (`element.type === Match`) which doesn't work in Solid.

**Precedence inside `pickWinner`:** `<Match>` first-wins. `<Self>` fires only when the active route name equals the parent's `nodeName` **exactly** and no `<Match>` activated; only the first `<Self>` contributes. `<NotFound>` fires only when the active route is `UNKNOWN_ROUTE` and no `<Match>` activated, and it wins over `<Self>` where both would fire: the `nodeName` of a view that follows the route is `UNKNOWN_ROUTE` on a 404.

```
RouteView
├── useRouteNode(nodeName) — Accessor<RouteState>
├── resolveChildren(() => props.children) — Solid children helper
├── elements — a memo: collectElements(resolved(), …) walks children, collects markers by $$type
├── winner — a memo: pickWinner(elements(), routeName, nodeName), equal while the same marker wins
└── page — a memo: a PageContext around materializeWinner(winner()), which reads the children once per winner, so a page stays through the navigations inside it
    ├── the content goes into the context as a field of an object: a context flattens its children into one value, and what a page opens while the next one waits for data would settle ahead of its elements coming into the document
    └── a memo that reads the content: Solid ends what is in a context once nobody reads it, and the application may show something else in place of the view
```

## Performance

Solid's fine-grained reactivity eliminates most of the optimization work needed in React/Preact:

| Optimization              | React/Preact                                  | Solid                                                          |
| ------------------------- | --------------------------------------------- | -------------------------------------------------------------- |
| Prevent re-renders        | `memo()` + comparators                        | Not needed — components run once                               |
| Stable object references  | `canonicalJson` in sources (params)           | Same — in `@real-router/sources`                               |
| Stable callbacks          | `useCallback`                                 | Not needed — closures are stable                               |
| Node-scoped subscriptions | `shouldUpdateNode()` filter                   | Same — in `@real-router/sources`                               |
| Shared source cache       | Cached factories (per-router)                 | Same — in `@real-router/sources`                               |
| Frozen singletons         | `EMPTY_PARAMS`, `EMPTY_OPTIONS`               | Same — avoids allocation for default props                     |

The main performance primitive is `createSignalFromSource`: it creates a signal that only updates when the underlying source emits, and Solid's scheduler batches DOM updates automatically.

### Active Route Detection

`RouterProvider` builds `routeSelector` with `createRouteSelector` over the shared `createActiveNameSelector`. A `Link` on the fast path reads `routeSelector(name)`, which answers `router.isActiveRoute(name)` — a link to a route that declares `forwardTo` is lit on the page the forward lands on — and `false` for `""`. On each navigation the selector asks core once per name a link holds and notifies only the names whose answer flipped. The route signal and the answers that changed are written during one emission, and Solid runs their readers in the flush after it. How long a name is held is the `createRouteSelector` docblock. The provider holds one router subscription, of its route source, and the selector has one of its own while a link reads it.

Links with `activeStrict: true`, custom `routeParams`, a `routeSearch` value, a `to` descriptor, a `hash`, or `ignoreQueryParams: false` fall back to per-link `createActiveRouteSource` subscriptions, since the selector asks core with the name alone (non-strict, no params, query or hash).

### Store-Based Granular Route State

`useRouteStore()` and `useRouteNodeStore()` use a derived store, `createProjection` from `solid-js`, over the signal of their source. This enables property-level reactivity — a component reading `state.route?.params.id` won't re-run when `state.route?.search.page` changes (granularity holds across the path/query channels, not just within one).

```tsx
const state = useRouteStore();

createEffect(
  // Only re-runs when params.id changes, ignores search.page/route.name/etc.
  () => state.route?.params.id,
  (id) => {
    console.log(id);
  },
);
```

Solid merges each snapshot into the store and patches the properties that changed. It matches the rows of a list by the store's `key` option: here that is their `id`, or the index for a row that has none or shares it with another row.

A router sends each state twice: as `route`, then as `previousRoute`. A derived store that is given the state itself re-runs the readers of fields that did not change. So `createStoreFromSource` gives the store a copy of the plain data of each snapshot, new objects throughout. What is more than its keys — a class instance, an object with a getter, a list with a class or a field of its own, what a Solid store holds — and an object inside itself have no copy. They go in as they are, keep their getters live and are replaced whole, never merged into. A server's store merges nothing and gets the snapshot itself.

The signal-based hooks (`useRoute`, `useRouteNode`) remain available for simpler use cases.

## Data Flow

```
router.navigate("users.profile", { id: "123" })
    │
    ▼
@real-router/core (transition pipeline, guards, state update)
    │
    ▼
router emits TRANSITION_SUCCESS
    │
    ├──► createRouteSource.subscribe callback → new snapshot { route, previousRoute }
    │       └──► setValue() writes the RouteContext signal
    │
    ├──► createRouteNodeSource.subscribe callback → shouldUpdateNode() filter
    │       └──► if node relevant: setValue() writes the signal of useRouteNode("users")
    │
    └──► createActiveRouteSource.subscribe callback → boolean snapshot
            └──► if changed: setValue() writes the signal of the Link

Solid's flush, in the next microtask
    │
    ├──► the readers of what was written re-evaluate: components, memos, Link's class
    │       └──► one of them waits for data outside a <Loading>: the page before stays, and the rest waits with it
    │
    └──► effects: useRouteEnter, onError, the page queue of RouterProvider
```

## Testing Strategy

```
tests/
├── functional/           # Unit tests per hook/component
├── integration/          # Multi-hook interaction tests
├── helpers/              # createTestRouter, wrapper factories
└── setup.ts              # JSDOM + @testing-library/jest-dom matchers
```

**Coverage:** enforced by vitest; the thresholds live in the vitest config, not here.

## Stress Test Coverage

The stress tests in `tests/stress/` (`helpers.tsx` aside) validate behavior under extreme conditions. `ls packages/solid/tests/stress/` lists them, and the title of each test names its scenario and its scale. What they hold, by category:

| Category | What they verify |
| --- | --- |
| Lifecycle | Hooks, `Link`, providers and bridges release every subscription on unmount and work after a remount; a consumer goes on through a stop and a start of its router |
| Subscription fanout | Among many consumers of many nodes, each re-runs on the navigations of its own node and on no others |
| Links | Mass rendering, active classes, modifier keys, forced clicks, hash links, links to a removed route, the slow path that takes its props once |
| `link()` | A11y attributes, active class and clicks of many elements; none of them opens a route after an unmount |
| Store granularity | An effect re-runs when the field it reads changes, in long bursts and among many consumers |
| Trees and providers | Only the relevant nodes of a deep tree update; providers of one router agree, those of two routers stay apart |
| Transitions | `useRouterTransition` is never stuck under async guards, concurrent and cancelled navigations; the last navigation wins |
| Pages | Lazy chunks, deferred data and a whole application keep up with rapid navigations: no stale value, no page of another route |
| DOM helpers | Announcer, scroll restoration and view transitions through rapid navigations, a stop in the middle and an unmount |
| Errors | `RouterErrorBoundary` through failures and successes in turn; `useRoute` on a stopped router |
| Memory | Heap growth after a forced GC: a guard stands between the healthy growth and that of the leak it names, and the comment at each says which |

## See Also

- [CLAUDE.md](CLAUDE.md) — Quick reference for AI agents (hooks table, gotchas, Solid-specific patterns)
- [Root ARCHITECTURE.md](../../ARCHITECTURE.md) — Monorepo-level architecture
