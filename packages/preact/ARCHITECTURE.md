# Architecture

> Preact bindings for Real-Router with optimal re-render strategies

## Package Dependencies

```
@real-router/preact
├── @real-router/core         # peer — Router instance, Navigator, State types
├── @real-router/sources      # Subscription layer (createRouteSource, createRouteNodeSource, createActiveSource, getTransitionSource, createDismissableError)
└── @real-router/route-utils  # Route tree queries (getRouteUtils, getChain, getSiblings)
```

## Entry Points (Subpath Exports)

Two entry points via `package.json` `exports`. SSR-aware components/hooks live behind a `/ssr` subpath for type isolation and DX clarity — same split rationale as `@real-router/react/ssr`.

| Entry Point | Import Path | Description |
|---|---|---|
| Main | `@real-router/preact` | Client API: hooks, `RouterProvider`, `RouteView`, `Link`, `RouterErrorBoundary` |
| SSR | `@real-router/preact/ssr` | 8 SSR-feature exports: `<ClientOnly>`, `<ServerOnly>`, `<Await>`, `<Streamed>`, `<HttpStatusCode>`, `<HttpStatusProvider>`, `useDeferred`, `createHttpStatusSink` |

```
@real-router/preact       →  src/index.ts  →  Client API (Preact 11.3.0+)
@real-router/preact/ssr   →  src/ssr.ts    →  SSR-feature surface (Preact 11.3.0+)
```

**Build output** (tsdown dual entry):

```
dist/
├── esm/
│   ├── index.mjs
│   ├── index.d.mts
│   ├── ssr.mjs
│   ├── ssr.d.mts
│   └── <module>-<hash>.mjs  # Shared chunk hoisted by tsdown
└── cjs/
    ├── index.js
    ├── index.d.ts
    ├── ssr.js
    ├── ssr.d.ts
    └── <module>-<hash>.js
```

## Source Structure

```
src/
├── index.ts                    # Main entry — client API
├── ssr.ts                      # SSR-feature subpath — 8 exports mirroring @real-router/react/ssr
├── RouterProvider.tsx           # Context provider — wires router to Preact tree
├── mendSuspense.ts             # Has Preact draw a component whose data have come, and in its own place
├── RouteReaders.tsx            # Right under the provider of the route: tells its readers in a render as well
├── context.ts                  # Three Preact contexts + createUseContextOrThrow factory, and the internal PageContext; none of them exported
├── types.ts                    # RouteState, RouteContext, LinkProps
├── constants.ts                # EMPTY_PARAMS, EMPTY_OPTIONS (frozen singletons)
├── useSyncExternalStore.ts     # The adapter's own: listens ahead of the paint, too
├── dom-utils/                  # Symlink → shared/dom-utils/ (shared across all framework adapters)
│   ├── index.ts                # Barrel re-exports
│   ├── link-utils.ts           # shouldNavigate, targetsAnotherContext, anchorTargetsAnotherContext, isLinkActivation, isInHyperlink, leadsAway, isPropagationStopped, buildHref, navigateWithHash, resolveLinkTarget, buildActiveClassName, applyLinkA11y, shallowEqual, areLinkPropsEqual
│   ├── route-announcer.ts      # createRouteAnnouncer — WCAG aria-live announcements
│   ├── scroll-container.ts     # resolveContainer, leaveContainer — the box that `scrollContainer` names now, for the two scroll helpers
│   ├── scroll-restore.ts       # createScrollRestoration — opt-in scroll capture + restore
│   ├── scroll-spy.ts           # createScrollSpy — opt-in, the hash follows the section on screen
│   ├── view-transitions.ts     # createViewTransitions — opt-in View Transitions API integration
│   ├── page-load.ts            # skipPageLoadCommits, completeHydration — the page load and the end of hydration are no navigations; hasSamePath, one path without its query and the slash at its end
│   └── direction-tracker.ts    # createDirectionTracker — back/forward annotation. Exported from src/index.ts but NOT consumed by the Preact RouterProvider; consumers opt in manually (install before usePlugin(browserPlugin)).
├── utils/
│   └── createHttpStatusSink.ts # /ssr — fresh { code: undefined } sink per request
├── hooks/
│   ├── useRouter.tsx           # Router instance from context (never re-renders)
│   ├── useRoute.tsx            # Full route state from context (every navigation)
│   ├── useNavigator.tsx        # Navigator from context (never re-renders)
│   ├── useRouteNode.tsx        # Node-scoped subscription (cached createRouteNodeSource from sources)
│   ├── useIsActiveRoute.tsx    # Active state subscription — delegates to shared createActiveSource; useMemo-wrapped
│   ├── useRouteUtils.tsx       # RouteUtils from route tree (never re-renders)
│   ├── useRouterTransition.tsx # Transition lifecycle (cached getTransitionSource)
│   ├── useRouteExit.tsx        # Wrap subscribeLeave with abort + same-route + latest-handler + page-on-screen + own-page guards
│   ├── useRouteEnter.tsx       # Fire at mount and on later navigations via useRoute() snapshot + route.transition.from
│   └── useDeferred.tsx         # /ssr — reads state.context.ssrDataDeferred[key] (ssr-data-plugin)
└── components/
    ├── Link.tsx                # memo'd link with custom areLinkPropsEqual + active state
    ├── RouterErrorBoundary.tsx  # Declarative navigation error handling
    ├── ClientOnly.tsx          # /ssr — server fallback → client children swap after mount
    ├── ServerOnly.tsx          # /ssr — symmetric inverse of ClientOnly
    ├── Streamed.tsx            # /ssr — cross-adapter <Suspense> alias (preact/compat)
    ├── Await.tsx               # /ssr — <Await name="key">{(v) => …}</Await> via use() of preact/compat
    ├── HttpStatusCode.tsx      # /ssr — render-time HTTP status (sink write)
    ├── HttpStatusProvider.tsx  # /ssr — provides HttpStatusSink via Preact context
    └── RouteView/              # Declarative route matching (no keepAlive)
        ├── index.ts            # Barrel re-exports
        ├── RouteView.tsx       # RouteViewRoot + compound export (RouteView.Match, RouteView.Self, RouteView.NotFound)
        ├── types.ts            # RouteViewProps, MatchProps, SelfProps, NotFoundProps
        ├── components.tsx      # Match, Self, NotFound marker components
        └── helpers.tsx         # collectElements, buildRenderList, isSegmentMatch, processMatch, isFallbackKind, assignFallbackSlot, appendFallback
```

## Key Differences from React Adapter

| Aspect                      | React                              | Preact                                              |
| --------------------------- | ---------------------------------- | --------------------------------------------------- |
| External store subscription | `useSyncExternalStore` (native)    | `useSyncExternalStore` of its own                   |
| Hooks import                | `react`                            | `preact/hooks`                                      |
| Context provider syntax     | `<Context value={...}>` (React 19) | `<Context.Provider value={...}>`                    |
| `memo()`                    | `react`                            | `preact/compat`                                     |
| `Children.toArray`          | `react`                            | `toChildArray` from `preact`                        |
| `Activity` API / keepAlive  | React `<Activity>`                 | Not available — RouteView renders active match only |
| `fallback` / `Suspense`     | `react`                            | `preact/compat`                                     |
| Entry points                | Main + `/ssr` + `/ink` + RSC                          | Main + `/ssr`                            |

### The Adapter's Own `useSyncExternalStore`

`src/useSyncExternalStore.ts` has the algorithm of the hook in `preact/compat`, but it listens ahead of the paint as well. It takes no server snapshot: on the server and in hydration it calls the same `getSnapshot`.

1. Every render reads the snapshot, so a component given another source (a `nodeName` that follows the route, a link whose params change) answers from the new one at once.
2. A layout effect records what the commit shows and reads the snapshot again, since the router may have moved after the render.
3. The same commit subscribes an early listener. The `useEffect` of the hook subscribes for good and takes it away.
4. A listener draws the component again when the snapshot is not the one it shows, so a notification that brings nothing new costs no render.

`preact/compat` subscribes in `useEffect` alone, which Preact runs after the paint. A component that has just mounted misses a navigation that lands in between: when the first of two navigations in a row opens a section, the browser paints that section on the page of the first. `tests/integration/no-wrong-frame-3270.test.tsx` holds both hooks to that, and its cell on `preact/compat` fails on a Preact that subscribes in time. Once the Preact that the peer range starts from does, the adapter's hook can go.

The early listener cannot stay. When a component suspends on its first render, Preact drops its hooks, yet it runs the layout effects of that render with those of the render that succeeds, and never cleans them up. A subscription in a layout effect would keep every visit of such a page in memory. The `useEffect` of that render is dropped, so nothing takes its early listener away but a timer of 100 ms. A `useEffect` that comes later than the timer compares the snapshot, and the component catches up.

Before its first commit a component is not drawn again. When a page that hydrates is drawn again while it waits, Preact runs the `useEffect` of that render as it starts the next one, and a state set there makes it drop the layout effects whose dependencies have not changed, those of the app included. `tests/integration/suspended-render-3470.test.tsx` holds both rules.

A page that redirects from its own `useEffect` is painted for a frame all the same: Preact runs that effect after the paint, too.

Preact has no concurrent rendering, so there is no tearing to handle.

### The Exit of a Page Begins With Its Paint

`useRouteExit` subscribes in `useEffect`, which Preact runs after the paint. So a render that suspended leaves no handler behind, and none runs with the refs of a render that never got to the screen. The other adapters wait for the page in the same way.

Preact cleans up a `useEffect` after the next paint, so the hook also has a flag that a layout effect takes down during the unmount. The page that has left does not hear a navigation that starts at once. Every commit puts the flag up, not the first alone: a layout effect that runs once may be dropped, as above.

## Context Architecture

Three separate contexts serve different update frequencies:

```
RouterProvider
├── RouterContext.Provider     value={router}             # Stable — never changes
│   ├── NavigatorContext.Provider  value={navigator}      # Stable — derived from router via useMemo
│   │   └── RouteContext.Provider  value={routeContextValue}  # Reactive — changes every navigation
│   │       └── RouteReaders  value={routeContextValue}       # Tells the readers of the route in a render as well
│   │           └── PageContext.Provider  value={root}    # Internal, stable; each <RouteView> gives a page of its own
│   │               └── {children}
```

**Why three contexts, not one:**

| Context            | Value                                 | Changes                      | Consumers                                           |
| ------------------ | ------------------------------------- | ---------------------------- | --------------------------------------------------- |
| `RouterContext`    | `Router` instance                     | Never (same reference)       | `useRouter`, `useRouteUtils`, `useRouterTransition` |
| `NavigatorContext` | `Navigator`                           | Never (memoized from router) | `useNavigator`                                      |
| `RouteContext`     | `{ navigator, route, previousRoute }` | Every navigation             | `useRoute`                                          |

**None of them is exported.** `useRouter()`, `useNavigator()` and `useRoute()` give an application what they hold.

### A Component That Waits for Its Data

Preact marks a component as it queues it for a draw, and does not queue a marked one. While the component waits for its data, the queue passes it over and leaves the mark. Preact calls its `forceUpdate()` when the data have come, and that queues nothing. So a component that was told of an update while it waited, by a context or by a state, is drawn only if a draw from above reaches it. The draw of its boundary does not always:

- **While the page hydrates,** it ends at the first component under the boundary.
- **Behind a fallback,** it goes through the whole page. But when a layout was drawn there meanwhile, it ends at a `memo()` in an element of that layout.

Else the component stays on the page that the user has left. `useRoute()` meets this, and so does every hook that reads a store.

When several components wait under one boundary, Preact has all of them draw into the element around the one whose data came last. A component that then draws another root element puts it in the wrong place, or throws.

`mendSuspense()` mends both. It runs once, as the module of `RouterProvider` is loaded, and wraps the method of `<Suspense>` that Preact calls with each component that begins to wait. Preact puts the component into a list of the boundary there, and calls the `forceUpdate()` of each entry when the data have come. The wrapper puts a stand-in into the list in the place of the component. Its `forceUpdate()`

- **gives the component its own element back.** A component stands in one element for as long as it lives, so the element is noted as the wait begins. One that stands right in the boundary is an exception: behind the fallback of an outer boundary, Preact moves it to a `<div>` that is on no page, together with its own boundary, and back. There the answer is the element of the boundary, read when Preact calls;
- **takes the mark off,** and calls the `forceUpdate()` of the component. Nothing is put on the component itself, for a class may have a `forceUpdate()` of its own.

This goes for every `<Suspense>` of the page and every component under it, one of the application or of another library as well. The adapter cannot mend its own readers alone: Preact puts a new element before that of the next component, and throws when the two do not stand in the same one.

`<RouteReaders>` stands right under the provider of the route and tells its readers of a new route in a render as well. Preact tells them in `shouldComponentUpdate()` of the provider, and skips it once after an error that has come up to the provider, or a fallback above it. `RouteReaders` calls it with no value, which is never the one that the provider has. A component that is told twice is drawn once: the second time it is marked.

None of the names that the two take is documented: `__c` of a `<Suspense>`, which is the method, and of a vnode, which is its component; `__P` and `__g` of a component, its element and its marks; and `__c` of a context, under which a function component finds the provider in its second argument. The list has no name to count on, so the wrapper finds it by its last entry, the component that Preact has just put there. On a Preact that names one of them in another way nothing throws because of the adapter, and the page is no worse than that Preact makes it.

The order of the parts is left to Preact. It can put them in another one as a page hydrates, where a `<Suspense>` stands right inside another one, or a portal beside other parts. With an element between two boundaries the order holds. Where three stand inside one another it can still change.

On two kinds of page the wrapper gives a component the `<div>` that is on no page, though what the fallback hid has come back from there by the time the component is drawn, and the part is lost until the user leaves the page: three boundaries, each right inside the other, on a page that hydrates; and a portal into the element that the application itself is drawn into, below a boundary that has shown its fallback. An element between the boundaries, and an element of its own for the application, avoid both.

`tests/integration/waiting-page-3479.test.tsx` and `tests/property/waitingPage.properties.ts` hold what the page shows, and `changed-preact-3479.test.tsx` what becomes of it on a Preact that names them in another way.

### The Page a Component Is On

The docblock of `useRouteExit` says which exits a page hears. The hook asks the page that its component is on, which the internal `PageContext` gives. It answers two questions:

- **`shown()`**: the route that Preact has shown last. `RouterProvider` marks it a microtask after its layout effect. Preact renders the provider ahead of the views, and a component beside them may navigate in between.
- **`keeps(router, route)`**: whether the views would keep the page for a route. A page may hold a provider with another router, so the question names one. Each `<RouteView>` compares the slot that its last commit shows with the one that it would show, and every view around the component answers.

`createRouteExitGate` of `@real-router/sources` decides by the two answers. The value stays the same through a navigation, and no consumer renders for it.

## Subscription Patterns

### Context-Based (via `useContext()`)

```
useRoute()      — reads RouteContext → re-renders every navigation
useRouter()     — reads RouterContext → never re-renders
useNavigator()  — reads NavigatorContext → never re-renders
```

### External Store (via useSyncExternalStore)

```
useRouteNode(name)              — cached createRouteNodeSource(router, name)
useRouterTransition()           — cached getTransitionSource(router)
useIsActiveRoute(name, params, search)  — createActiveSource(router, name, params, search, …): shared createActiveNameSelector for default options, else cached createActiveRouteSource(router, name, params, search, opts) [internal]
RouterErrorBoundary             — cached createDismissableError(router) with integrated resetError
RouterProvider                  — createRouteSource(router) (per-provider instance)
```

## Component Architecture

```
Link (memo + areLinkPropsEqual)
├── useRouter() — router instance from context (never re-renders)
├── useIsActiveRoute() — subscription for active/inactive CSS (internal, cached source)
├── href = buildHref(): router.buildUrl() with a URL plugin, else forwardState + buildPathResolved
└── onClick → void router.navigate(...)   # fire-and-forget

RouterErrorBoundary
├── useSyncExternalStore over createDismissableError(router) — shared per-router source
│     (integrated dismissedVersion + resetError — no local state)
├── onErrorRef — useRef for callback stability (avoids closure churn)
└── Renders: children + fallback(error, resetError) via Fragment
```

**Custom comparator (`areLinkPropsEqual`):** Compares every prop of the two renders, the ones that the link spreads onto its `<a>` included: `Object.is` for each, and `shallowEqual` (Object.is per key, order-insensitive) for the props that hold an object a parent often writes inline — `routeParams`, `routeSearch`, `to`, `routeOptions` and `dangerouslySetInnerHTML`. Prevents re-renders from inline object literals.

**RouteView (no keepAlive):** Renders only the first matching `<RouteView.Match>`. On navigation, the previous match unmounts completely — no state preservation. `<RouteView.NotFound>` renders on `UNKNOWN_ROUTE`.

**RouteView.Match with `fallback`:** When `fallback` prop is provided, `Match` wraps its children in a `<Suspense>` boundary (from `preact/compat`) with that fallback. Use this with `lazy()` from `preact/compat` to code-split route components. **Note:** a lazy page that hydrates must render exactly one root node. A server that has loaded the code of the page writes no marks around the boundary, and Preact then takes one node for it.

## Performance Optimizations

| Optimization                     | Location                                 | Mechanism                                                                                   |
| -------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------- |
| Node-scoped subscriptions        | `useRouteNode`                           | Cached `createRouteNodeSource(router, nodeName)` — N consumers share one router subscription |
| Canonical params cache           | `useIsActiveRoute`                       | `createActiveRouteSource` hashes params via `canonicalJson` — the bag's key order ignored          |
| Shared transition/error sources  | `useRouterTransition`, `RouterErrorBoundary` | `getTransitionSource` / `createDismissableError` — one eager router subscription per router |
| Custom memo comparator           | `Link`                                   | `areLinkPropsEqual`: every prop by `Object.is`, params and options by `shallowEqual`         |
| Frozen singletons                | `constants.ts`                           | `EMPTY_PARAMS`, `EMPTY_OPTIONS` avoid allocation for default props                           |
| WeakMap caching (sources level)  | `@real-router/sources`                   | Per-router caches auto-evicted on router GC                                                  |
| Memoized navigator               | `RouterProvider`                         | `getNavigator(router)` via `useMemo` — stable reference                                      |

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
    │       └──► useSyncExternalStore triggers RouterProvider re-render
    │               └──► RouteContext.Provider value changes
    │                       └──► useRoute() consumers re-render
    │
    ├──► createRouteNodeSource.subscribe callback → shouldUpdateNode() filter
    │       └──► if node relevant: new snapshot → useSyncExternalStore triggers re-render
    │               └──► useRouteNode("users") consumers re-render
    │
    └──► active source (createActiveSource: shared selector or createActiveRouteSource) → boolean snapshot
            └──► if changed: useSyncExternalStore triggers re-render
                    └──► Link active CSS updates (via internal useIsActiveRoute)
```

## Testing Strategy

```
tests/
├── functional/           # Unit tests per hook/component
├── integration/          # Multi-hook interaction tests
├── helpers/              # createTestRouter, wrapper factories, the tests' own `@testing-library/preact`
└── setup.ts              # JSDOM + @testing-library/jest-dom matchers
```

**The start of the peer range:** `tests/integration/left-page-3476.test.tsx` holds what an earlier Preact draws wrong when the user leaves a page that waits, throws or hydrates. The suites run on the `preact` devDependency alone.

**Unmounting goes through `act`:** in the unit and the stress suites `@testing-library/preact` resolves to `tests/helpers/testing-library.ts`, which runs `unmount` and the cleanup after each test inside `act`. Preact leaves the cleanup of a `useEffect` until after the next paint, and the library unmounts outside `act`.

**Coverage:** enforced by vitest; the thresholds live in the vitest config, not here.

## Stress Test Coverage

The stress files in `tests/stress/` validate behavior under extreme conditions across
core hook fan-out, Link mass-rendering, deep trees, scope/cache isolation, transition
lifecycle, SSR streaming, route deletion mid-session, view-transitions interruption,
hash navigation, lazy-loaded RouteView, races at mount, and the announcer.
`pnpm -F @real-router/preact test:stress` runs them and reports how many there are.

| Category                      | File(s)                                                                  | What they verify                                                                                                                                                                                        |
| ----------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mount/unmount lifecycle       | `mount-unmount-lifecycle.stress.tsx`, `memory-mount-unmount.stress.tsx`, `error-boundary-mount-unmount.stress.tsx` | useRouteNode/useRoute/Link/useRouterTransition × 200 mount/unmount cycles — bounded heap; conditional toggle × 100; router stop/restart; dynamic nodeName changes; RouterErrorBoundary remount cycles  |
| Subscription fanout           | `subscription-fanout.stress.tsx`, `route-hooks-stress.stress.tsx`, `factory-reuse.stress.tsx` | 50 useRouteNode on different nodes — only relevant re-render; 20 useRoute + 30 useRouteNode('') — all update; granular scoping; cleanup on unmount; one factory → 100 router instances |
| Link mass rendering           | `link-mass-rendering.stress.tsx`, `link-hash-stress.stress.tsx`          | 200 Links mount — no render loops; active class toggle; 50 round-robin navs; deep routeParams; 50 rapid clicks — 0 unhandled rejections; hash-aware active state under churn                            |
| Deep tree context             | `deep-tree-context.stress.tsx`                                           | 30-deep useRouteNode — only relevant nodes re-render; useRouter — 0 re-renders; wide tree 25 leaves — all re-render; nested RouterProviders — isolated                                                  |
| Cache isolation               | `should-update-cache.stress.tsx`                                         | 200 unique node names — cache scales; 100 same-node — cache hit; router stop + GC + new router; 2 routers × 50 nodes — isolated                                                                         |
| Transition lifecycle          | `transition-hook-stress.stress.tsx`, `replace-history-during-transition.stress.tsx` | 50 async guard cycles — isTransitioning true→false; 50 concurrent — last wins; replaceHistoryState during active transition (single + burst of 10)                                                      |
| Route deletion / traversal    | `route-deletion-midsession.stress.tsx`                                   | navigate() to a route removed mid-session, re-add of same route name, traversal patterns                                                                                                                |
| View Transitions interruption | `view-transitions-stop.stress.tsx`                                       | stop() mid-VT, 30 rapid pairs, double-destroy, defensive try/catch around startViewTransition                                                                                                            |
| SSR streaming                 | `http-status-streaming.stress.tsx`                                       | 50 concurrent renders, 100 sequential, last-write-wins on 20 sibling HttpStatusCode instances                                                                                                            |
| Combined SPA                  | `combined-spa.stress.tsx`                                                | Full app with RouteView + Links + useRouteNode + 200 navs; transition progress; tab layout; remount after unmount                                                                                       |
| Suspense + lazy RouteView     | `suspense-lazy-routeview.stress.tsx`                                     | RouteView.Match with `fallback` + `lazy()` under rapid navigation churn                                                                                                                                 |
| useSyncExternalStore race     | `use-sync-external-store-race.stress.tsx`                                | A router that moves between the render of a component and its subscription; 50 unmount → navigate → mount cycles; an unchanged snapshot does not re-render                                              |
| Route announcer rapid nav     | `announce-navigation-rapid.stress.tsx`                                   | 30 navs across Safari-ready window, repeat-dedup, double rAF + pendingRoute buffering                                                                                                                   |

## See Also

- [CLAUDE.md](CLAUDE.md) — Quick reference for AI agents (hooks table, gotchas, performance)
- [Root ARCHITECTURE.md](../../ARCHITECTURE.md) — Monorepo-level architecture
