# Architecture

> Vue 3 bindings for Real-Router with proxy-based reactive refs

## Package Dependencies

```
@real-router/vue
├── @real-router/core         # peer — Router instance, Navigator, State types
├── @real-router/sources      # Subscription layer (createRouteSource, createRouteNodeSource, createActiveSource, getTransitionSource, createDismissableError)
└── @real-router/route-utils  # Route tree queries (getRouteUtils, getChain, getSiblings)
```

## Entry Points

Two entry points via `package.json` subpath exports. Vue has native `<KeepAlive>`, so no modern/legacy split is needed.

```
@real-router/vue      →  src/index.ts  →  Client API (Vue 3.5.48+)
@real-router/vue/ssr  →  src/ssr.ts    →  SSR-feature components and composables
```

**Build output** (tsdown, one entry per subpath; code both entries import goes to a shared chunk):

```
dist/
├── esm/
│   ├── index.mjs
│   ├── index.d.mts
│   ├── ssr.mjs
│   ├── ssr.d.mts
│   └── <module>-<hash>.mjs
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
├── ssr.ts                      # /ssr — SSR-feature subpath (8 exports)
├── RouterProvider.ts           # Context provider — wires router to Vue tree
├── context.ts                  # Triple Injection Key Pattern (public: RouterKey/NavigatorKey/RouteKey) + @internal HTTP_STATUS_KEY for /ssr and PageKey for useRouteExit
├── types.ts                    # RouteContext, LinkProps (with the `hash` prop)
├── constants.ts                # EMPTY_PARAMS, EMPTY_OPTIONS (frozen singletons)
├── createRouterPlugin.ts       # Vue Plugin factory (for app.use())
├── useRefFromSource.ts         # Ref bridge — converts RouterSource to ShallowRef
├── setupRouteProvision.ts      # Internal — shared route subscription setup (RouterProvider + createRouterPlugin), and the root page
├── useIsAwake.ts               # Internal — "mounted and awake under <KeepAlive>" check for useRouteEnter / useRouteExit
├── untracked.ts                # Internal — runs a function whose reads are no dependency of the effect around it, for useRouteExit
├── composables/
│   ├── useRouter.ts            # Router instance from inject (never reactive)
│   ├── useNavigator.ts         # Navigator from inject (never reactive)
│   ├── useRoute.ts             # Full route context from inject (every navigation) — Readonly<Ref<State>>
│   ├── useRouteNode.ts         # Node-scoped subscription via useRefFromSource (computed over shallowRef snapshot)
│   ├── useRouteUtils.ts        # RouteUtils from route tree (never reactive)
│   ├── useRouterTransition.ts  # Transition lifecycle ShallowRef (isTransitioning, toRoute, fromRoute)
│   ├── useRouteExit.ts         # Wrap subscribeLeave with abort + same-route + own-page guards (handler captured in setup())
│   ├── useRouteEnter.ts        # Fire at mount (onMounted / onActivated) and on later landings (post-flush watch)
│   └── useDeferred.ts          # /ssr — reads state.context.ssrDataDeferred[key]
├── components/
│   ├── Link.ts                 # defineComponent + h('a'), computed href/class, hash-aware active state
│   ├── RouterErrorBoundary.ts  # Declarative navigation error handling (uses createDismissableError)
│   ├── ClientOnly.ts           # /ssr — ref(false) + onMounted swap (slots: default/fallback)
│   ├── ServerOnly.ts           # /ssr — symmetric inverse of ClientOnly
│   ├── Streamed.ts             # /ssr — cross-adapter <Suspense> alias
│   ├── Await.ts                # /ssr — async setup() over deferred[key], scoped slot delivery
│   ├── HttpStatusCode.ts       # /ssr — writes sink.code via inject(HTTP_STATUS_KEY)
│   ├── HttpStatusProvider.ts   # /ssr — provides HttpStatusSink via InjectionKey
│   └── RouteView/              # Declarative route matching with native keepAlive support
│       ├── index.ts            # Barrel re-exports (RouteView + props types incl. RouteViewSelfProps)
│       ├── RouteView.ts        # RouteViewComponent + compound export (RouteView.Match, RouteView.Self, RouteView.NotFound)
│       ├── types.ts            # RouteViewProps, RouteViewMatchProps, RouteViewSelfProps, RouteViewNotFoundProps
│       ├── components.ts       # Match, Self, NotFound marker components (render: null)
│       └── helpers.ts          # collectElements, buildRenderList, evaluateMatch, isSegmentMatch (exported for PBT)
├── directives/
│   ├── nearestRouter.ts        # Internal — the router of the provider nearest to an element
│   └── vLink.ts                # v-link directive, and the stack of the providers on the page
├── dom-utils/                  # Symlink → shared/dom-utils/ (cross-adapter DOM helpers)
│   ├── index.ts                # Barrel
│   ├── link-utils.ts           # shouldNavigate, targetsAnotherContext, anchorTargetsAnotherContext, isLinkActivation, isInHyperlink, leadsAway, isPropagationStopped, buildHref, navigateWithHash, resolveLinkTarget, buildActiveClassName, shallowEqual, areLinkPropsEqual, applyLinkA11y
│   ├── route-announcer.ts      # createRouteAnnouncer — WCAG aria-live announcements
│   ├── scroll-container.ts     # resolveContainer, leaveContainer — the box that `scrollContainer` names now, for the two scroll helpers
│   ├── scroll-restore.ts       # createScrollRestoration — opt-in scroll capture + restore
│   ├── scroll-spy.ts           # createScrollSpy — opt-in, the hash follows the section on screen
│   ├── view-transitions.ts     # createViewTransitions — subscribeLeave-based VT integration
│   ├── page-load.ts            # skipPageLoadCommits, completeHydration — the page load and the end of hydration are no navigations; hasSamePath, one path without its query and the slash at its end
│   └── direction-tracker.ts    # createDirectionTracker — back/forward annotation, exported from src/index.ts and not used by RouterProvider
└── utils/
    └── createHttpStatusSink.ts # /ssr — fresh { code: undefined } sink per request
```

## Key Differences from React, Preact, and Solid Adapters

| Aspect                      | React                                        | Preact                                     | Solid                                                   | Vue                                                  |
| --------------------------- | -------------------------------------------- | ------------------------------------------ | ------------------------------------------------------- | ---------------------------------------------------- |
| Reactivity model            | Re-renders (virtual DOM diffing)             | Re-renders (virtual DOM diffing)           | Fine-grained signals (no re-renders)                    | Proxy-based refs (targeted DOM updates)              |
| External store subscription | `useSyncExternalStore` (native)              | `useSyncExternalStore` of its own          | `createSignalFromSource` (`createSignal` + `onCleanup`) | `useRefFromSource` (`shallowRef` + `onScopeDispose`) |
| Hook/composable return      | Values (`RouteState`)                        | Values (`RouteState`)                      | Accessors (`Accessor<RouteState>`)                      | `{ navigator, route: Ref, previousRoute: Ref }`      |
| `memo()`                    | Required for optimization                    | Required for optimization                  | Not needed — components run once                        | Not needed — Vue tracks ref dependencies             |
| Params stabilization        | `canonicalJson` in sources                   | `canonicalJson` in sources                 | `canonicalJson` in sources                              | `canonicalJson` in sources                           |
| Active class on Link        | `className` string concat                    | `className` string concat                  | `class` string concat                                   | `class` string concat                                |
| `keepAlive` / Activity      | React 19.2+                                  | Not available                              | Not available                                           | Vue native `<KeepAlive>` (all versions)              |
| Context mechanism           | `createContext` + Provider                   | `createContext` + Provider                 | `createContext` + Provider                              | `provide` / `inject` + `InjectionKey`                |
| Context count               | 2 (React), 3 (Preact)                        | 3                                          | 2                                                       | 3                                                    |
| Components                  | JSX (.tsx)                                   | JSX (.tsx)                                 | JSX (.tsx)                                              | `defineComponent` + `h()` (.ts)                      |
| Build tool                  | tsdown                                       | tsdown                                     | rollup + `@solidjs/compiler`                            | tsdown                                               |
| Peer dependency             | `react` >= 18.0.0 (19.2+ for the main entry) | `preact` >= 11.3.0                         | `solid-js`, `@solidjs/web` >= 2.0.5 < 3.0.0             | `vue` >= 3.5.48                                      |
| Children access             | `{children}` / slots                         | `{children}` / slots                       | slots                                                   | `slots.default?.()`                                  |
| File extensions             | .tsx                                         | .tsx                                       | .tsx                                                    | .ts                                                  |

### useRefFromSource

Vue has no `useSyncExternalStore`. The bridge in `src/useRefFromSource.ts` uses `shallowRef` + `onScopeDispose`:

1. `shallowRef(source.getSnapshot())` — initial value from store
2. `source.subscribe(callback)` — sets `ref.value = source.getSnapshot()` on store change
3. `onScopeDispose(unsub)` — cleans up when the reactive scope disposes

`shallowRef` is used instead of `ref`: it tracks only the reference, and `.value` stays the source's own snapshot, never a reactive proxy of it.

This is the idiomatic Vue 3 pattern for bridging external subscriptions into the reactive graph. No tearing concerns — Vue has no concurrent rendering.

## Context Architecture

Three separate injection keys serve different update frequencies:

```
RouterProvider
├── provide(RouterKey, router)                              # Stable — never changes
├── provide(NavigatorKey, navigator)                        # Stable — derived from router
├── provide(RouteKey, { navigator, route, previousRoute }) # Reactive — ShallowRefs update on navigation
└── provide(PageKey, the root page)                         # Internal; each <RouteView> provides a page of its own
    └── {slots.default?.()}
```

**Why three keys, not two:**

Vue's `provide`/`inject` system doesn't have the same re-render coupling as React context. Separating `RouterKey` and `NavigatorKey` keeps each injection point focused and avoids bundling stable values with reactive ones. `RouteKey` carries the reactive `ShallowRef` values alongside the stable `navigator` reference for convenience.

| Key            | Value                                                         | Reactive?                       | Consumers                                                           |
| -------------- | ------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------- |
| `RouterKey`    | `Router` instance                                             | No — stable object reference    | `useRouter`, `useRouteUtils`, `useRouterTransition`, `useRouteNode` |
| `NavigatorKey` | `Navigator`                                                   | No — stable object reference    | `useNavigator`                                                      |
| `RouteKey`     | `{ navigator, route: ShallowRef, previousRoute: ShallowRef }` | Yes — refs update on navigation | `useRoute`                                                          |

### The Page a Component Is On

The docblock of `useRouteExit` says which exits a page hears. The composable asks the page that its component is on, which the internal `PageKey` gives. A page may hold a provider with another router, so each of the two questions names one:

- **`shown`**: the route that Vue has shown last. `setupRouteProvision` marks it one `nextTick` after the post-flush callbacks. A `render()` of the application may run these ahead of the components that show the route.
- **`keeps`**: whether the views would keep the page for a route. A `<RouteView>` compares the slot that it has drawn last with the one that it would draw, and every view around the component answers.

`createRouteExitGate` of `@real-router/sources` decides by the two answers. The composable calls its `release` as the component goes, and as it falls asleep under a `<KeepAlive>`.

## Subscription Patterns

### Context-Based (via `inject()`)

```
useRoute()      — reads RouteKey → returns { navigator, route: ShallowRef, previousRoute: ShallowRef }
useRouter()     — reads RouterKey → returns Router, never reactive
useNavigator()  — reads NavigatorKey → returns Navigator, never reactive
```

### Ref-Based (via useRefFromSource)

```
useRouteNode(name)      — cached createRouteNodeSource(router, name)     → { navigator, route: ShallowRef, previousRoute: ShallowRef }
useRouterTransition()   — cached getTransitionSource(router)             → ShallowRef<RouterTransitionSnapshot>
RouterErrorBoundary     — cached createDismissableError(router)          → ShallowRef<DismissableErrorSnapshot>
```

`RouterProvider` and `createRouterPlugin` do not go through it: `setupRouteProvision` subscribes to one `createRouteSource(router)` and keeps the `route` / `previousRoute` `ShallowRef`s behind `RouteKey`, the refs `useRoute()` returns.

All source caches live in `@real-router/sources` — no local WeakMaps in this adapter.

## Component Architecture

```
Link (defineComponent + h('a'))
├── useRouter() — router instance from inject (never reactive)
├── watch([7 active-state props]) → createActiveSource(...) — ShallowRef<boolean> for active CSS
├── computed(() => buildHref(…)) — reactive href: router.buildUrl() with a URL plugin, else forwardState + buildPathResolved
├── computed(() => ...) — reactive class string concat
└── onClick → attrs.onClick (a throw or rejection → Vue's handleError) → router.navigate(...).catch(() => {})

RouterErrorBoundary (defineComponent)
├── useRefFromSource(createDismissableError(router)) — shared per-router source
│     (integrated dismissedVersion + resetError — no local state)
├── watch(snapshot.value.version) — calls props.onError on new errors (immediate: true), returns its adopted promise to the watch
└── Renders: default slot + fallback(error, resetError) via Fragment
```

**No `memo()` needed:** Vue's reactivity system tracks which refs a computed or template expression reads. Only the parts that depend on changed refs re-evaluate. No component-level re-render optimization is required.

**`class` string concat for active state:** Vue's `class` binding accepts a string. The `finalClassName` computed concatenates `props.class` and `props.activeClassName` when `isActive.value` is true.

**`RouteView.Match.exact` prop:** When `exact={true}`, the segment matches only when `routeName === fullSegmentName` (passed as `exact=true` to `isSegmentMatch`). Default (`exact=false` / omitted) uses prefix matching — `"users"` matches both `"users"` and `"users.profile"`. Use `exact` when sibling Matches have overlapping prefixes and you want to isolate one level.

**RouteView.Match with `fallback`:** When `fallback` prop is provided, `Match` wraps its children in Vue's `<Suspense>` boundary with that fallback. Use this with `defineAsyncComponent` to code-split route components. Works with both `keepAlive` and non-`keepAlive` modes — the `<Suspense>` boundary is preserved inside the `<KeepAlive>` wrapper.

**RouteView marker components:** `Match` and `NotFound` are real `defineComponent` instances with `render: null`. `RouteView` reads `slots.default?.()` to get VNodes, then `collectElements` walks them checking `vnode.type === Match` or `vnode.type === NotFound`. This is standard Vue VNode type checking.

```
RouteView (defineComponent)
├── useRouteNode(nodeName) — { route: ShallowRef, ... }
├── slots.default?.() — resolves child VNodes each render
├── collectElements(vnodes, result) — walks children, collects Match/NotFound by vnode.type
├── buildRenderList(elements, routeName, nodeName) — finds first matching segment
└── keepAlive branch:
    ├── getOrCreateWrapper(cache, segment) — markRaw wrapper component per segment
    └── h(KeepAlive, null, { default: () => h(WrapperComponent, ...) })
```

**keepAlive implementation:** Vue's `<KeepAlive>` requires a single child with a stable identity. Each `Match` segment gets a dedicated wrapper component created with `defineComponent` and cached in a `Map<string, Component>`. Wrappers are wrapped with `markRaw` to prevent Vue from proxying them. The `key` prop on the wrapper drives `<KeepAlive>`'s include/exclude logic.

## Performance

Vue's proxy-based reactivity eliminates most of the optimization work needed in React/Preact:

| Optimization              | React/Preact                                     | Vue                                                        |
| ------------------------- | ------------------------------------------------ | ---------------------------------------------------------- |
| Prevent re-renders        | `memo()` + comparators                           | Not needed — Vue tracks ref dependencies automatically     |
| Stable object references  | `canonicalJson` in sources                       | Same — in `@real-router/sources`                           |
| Stable callbacks          | `useCallback`                                    | Not needed — closures are stable in setup()                |
| Node-scoped subscriptions | Cached `createRouteNodeSource`                   | Same — in `@real-router/sources`                           |
| Shared eager sources      | `getTransitionSource` / `createDismissableError` | Same — in `@real-router/sources`                           |
| Frozen singletons         | `EMPTY_PARAMS`, `EMPTY_OPTIONS`                  | Same — avoids allocation for default props                 |
| keepAlive wrapper cache   | N/A                                              | `Map<string, Component>` per RouteView instance, `markRaw` |

The main performance primitive is `useRefFromSource`: it creates a `shallowRef` that only updates when the underlying source emits, and Vue's scheduler batches DOM updates automatically.

### Vue Runtime Floor

On a Link-heavy page, navigation time is dominated by Vue's component re-renders, not by the router:

- **`<Link>` stabilizes `routeParams` by content** with `shallowEqual`, the same contract as the React adapter's `Link` `memo`. A parent that hands each Link a fresh `{ id }` literal on every render does not make a same-shape navigation re-run `canonicalJson` or `buildHref`. Nested-object param values are compared by reference, so they still benefit from a stable `ref`/`computed` (see CLAUDE.md "Object Params and Memoization").
- **What stays Vue-bound** is the volume and per-update cost of router-driven component re-renders — each `<Link>`'s render effect and `<a>` patch, `RouteView` re-evaluation — plus Vue's reference-based prop diffing, which, unlike `React.memo`, cannot bail a child out when its parent re-renders with a fresh literal. These are runtime costs, not adapter work.

The numbers are recorded in [IMPLEMENTATION_NOTES.md](../../IMPLEMENTATION_NOTES.md), "Vue `<Link>` measurements on the vs-tanstack suite".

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
    │       └──► RouterProvider updates route.value / previousRoute.value (ShallowRefs)
    │               └──► useRoute() consumers re-evaluate (template expressions tracking refs)
    │
    ├──► createRouteNodeSource.subscribe callback → shouldUpdateNode() filter
    │       └──► if node relevant: useRefFromSource updates snapshot ShallowRef
    │               └──► useRouteNode("users") watch(snapshot) splits into route/previousRoute refs
    │                       └──► template expressions tracking those refs re-evaluate
    │
    └──► active source (createActiveSource: shared selector or createActiveRouteSource) → boolean snapshot
            └──► Link's watch writes its isActive ShallowRef
                    └──► Link computed(finalClassName) re-evaluates → DOM class updates
```

## Testing Strategy

```
tests/
├── functional/           # Unit tests per composable/component
├── integration/          # Multi-composable interaction tests
├── helpers/              # createTestRouter, wrapper factories
└── setup.ts              # JSDOM + @testing-library/jest-dom matchers
```

**Coverage:** enforced by vitest; the thresholds live in the vitest config, not here.

## Stress Test Coverage

The stress tests in `tests/stress/` validate behavior under extreme conditions; `pnpm -F @real-router/vue test:stress` runs them and reports how many there are:

| Category                | What they verify                                                                                                                                                                                                                                                                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mount/unmount lifecycle | useRouteNode/useRoute/Link/useRouterTransition × 200 mount/unmount cycles — bounded heap; 50 components remount + re-subscribe; conditional toggle × 100 + post-toggle navigation works; router stop/restart; navigate during teardown; 10 000 navigate cycles — bounded heap; rapid `start/stop` × 100 with no navigations between — no FSM/event-bus leak |
| Memory mount/unmount    | Steady-state heap baselines for `useRouterTransition`/`useRouteNode`/`RouterErrorBoundary` (delta-per-iter reported)                                                                                                                                                                                                                                        |
| Subscription fanout     | 50 useRouteNode on different nodes — only relevant re-render; 20 useRoute + 30 useRouteNode('') — all update; 30 useRouteNode('users') — granular scoping; concurrent mount/unmount                                                                                                                                                                         |
| Link mass rendering     | 200 Links mount — correct DOM; active class toggle; 50 round-robin navigations; deep routeParams; 50 rapid clicks; 100 dynamic routeName updates                                                                                                                                                                                                            |
| keepAlive cycling       | 10 keepAlive segments × 100 round-robin navs — state preserved via Vue `<KeepAlive>`; wrapper cache bounded (markRaw reuse); mixed keepAlive/non-keepAlive — both modes count > 0; DOM element count stability                                                                                                                                              |
| v-link directive        | 200 v-link elements — cursor:pointer + role + tabindex; mount/unmount × 100 cycles — bounded heap (WeakMap cleanup); v-link update × 100 — final-route navigation still works; click navigation after mass mount                                                                                                                                            |
| Router retention        | Apps with a router of their own that end in a server render (for `<RouterProvider>` also on a server with a `document`) or an `app.unmount()` — no router stays reachable; pages of one app, each with a provider — the one on the screen alone stays reachable                                                                                             |
| Deep tree context       | 30-deep useRouteNode — only relevant nodes re-render; useRouter — 0 re-renders; wide tree 25 leaves — all re-render; nested RouterProviders — isolated                                                                                                                                                                                                      |
| Transition hook         | 50 async guard cycles — isTransitioning true→false; 50 concurrent — last wins; 20 consumers — consistent; navigate + cancel × 50 — never stuck; mid-transition `router.stop()` — no unhandled rejections; mixed-duration concurrent guards (10/40/80 ms) — no zombie isTransitioning, last navigate wins                                                    |
| shouldUpdateCache       | 200 unique node names — cache scales; 100 same-node — cache hit; router stop + GC + new router; 2 routers × 50 nodes — isolated                                                                                                                                                                                                                             |
| Suspense + lazy         | 50 navs across two lazy `<RouteView.Match fallback>` segments — fallbacks never stuck after resolve; 100 mount/unmount cycles of a lazy Match — bounded heap; 50 fallback→content cycles per segment — bounded heap                                                                                                                                         |
| Combined SPA            | Full app with RouteView + Links + useRouteNode + 200 navs; transition progress; keepAlive tabs + 30 Links; remount after unmount                                                                                                                                                                                                                            |

## See Also

- [CLAUDE.md](CLAUDE.md) — Quick reference for AI agents (composables table, gotchas, Vue-specific patterns)
- [Root ARCHITECTURE.md](../../ARCHITECTURE.md) — Monorepo-level architecture
