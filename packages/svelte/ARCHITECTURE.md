# Architecture

> Svelte 5 bindings for Real-Router with compiler-driven Runes reactivity

## Package Dependencies

```
@real-router/svelte
├── @real-router/core         # peer — Router instance, Navigator, State types
├── @real-router/sources      # Subscription layer (createRouteSource, createRouteNodeSource, createActiveSource, getTransitionSource, createDismissableError)
└── @real-router/route-utils  # Route tree queries (getRouteUtils, getChain, getSiblings)
```

## Two Entry Points

Two entry points via `package.json` `exports` — main + `/ssr` subpath (mirrors `@real-router/react/ssr`).

```
@real-router/svelte        →  src/index.ts  →  Client API (Svelte 5.63.0+)
@real-router/svelte/ssr    →  src/ssr.ts    →  SSR-feature surface (8 exports and their types)
```

The minimum peer dependency is Svelte 5.63.0. `RouteView` depends on when Svelte runs a block again, which has changed several times within Svelte 5, and its page switch is written for that release and later.

**Build output** (`svelte-package` via `@sveltejs/package`):

```
dist/
├── src/                               # Runtime
│   ├── index.js                       # ESM (client API barrel)
│   ├── ssr.js                         # ESM (/ssr subpath barrel)
│   ├── components/
│   │   ├── Link.svelte
│   │   ├── RouteView.svelte
│   │   ├── Lazy.svelte
│   │   ├── RouterErrorBoundary.svelte
│   │   ├── ClientOnly.svelte          # /ssr
│   │   ├── ServerOnly.svelte          # /ssr
│   │   ├── Streamed.svelte            # /ssr
│   │   ├── Await.svelte               # /ssr
│   │   ├── HttpStatusCode.svelte      # /ssr
│   │   ├── HttpStatusProvider.svelte  # /ssr
│   │   └── generic.js                 # /ssr
│   ├── composables/
│   │   ├── useRouter.svelte.js
│   │   ├── useNavigator.svelte.js
│   │   ├── useRoute.svelte.js
│   │   ├── useRouteNode.svelte.js
│   │   ├── useRouteUtils.svelte.js
│   │   ├── useRouterTransition.svelte.js
│   │   ├── useIsActiveRoute.svelte.js
│   │   ├── useRouteExit.svelte.js
│   │   ├── useRouteEnter.svelte.js
│   │   └── useDeferred.svelte.js      # /ssr
│   ├── utils/
│   │   └── createHttpStatusSink.js    # /ssr
│   └── RouterProvider.svelte
└── types/                             # Declarations, the same tree
    ├── index.d.ts
    ├── ssr.d.ts
    └── components/
        └── Link.d.svelte.ts           # One per component
```

Unlike tsdown (which bundles into a single file), `svelte-package` outputs individual files. The consumer's bundler (Vite, Rollup, etc.) handles tree-shaking and final bundling.

## Source Structure

```
src/
├── index.ts                              # Main entry — client API
├── ssr.ts                                # /ssr subpath — 8 SSR-feature exports and their types
├── RouterProvider.svelte                 # Context provider — wires router to Svelte tree
├── context.ts                            # Four string context keys (ROUTER_KEY, NAVIGATOR_KEY, ROUTE_KEY, HTTP_STATUS_KEY — last is internal)
├── page.svelte.ts                        # Internal — the page that a component is on, for useRouteExit
├── constants.ts                          # EMPTY_PARAMS, EMPTY_OPTIONS, EMPTY_ACTIVE_OPTIONS, NOOP (frozen singletons)
├── createReactiveSource.svelte.ts        # Reactive bridge — createSubscriber from svelte/reactivity
├── createRouteContext.svelte.ts          # Helper — builds RouteContext from a reactive source (RouterProvider + useRouteNode)
├── types.ts                              # RouteContext, LinkProps + 6 useRouteExit/Enter types
├── dom-utils/                            # Symlink → ../../shared/dom-utils
│                                         # shouldNavigate, targetsAnotherContext, anchorTargetsAnotherContext,
│                                         # isLinkActivation, isInHyperlink, leadsAway, isPropagationStopped,
│                                         # buildHref, navigateWithHash, resolveLinkTarget,
│                                         # buildActiveClassName, applyLinkA11y,
│                                         # shallowEqual, areLinkPropsEqual, createRouteAnnouncer,
│                                         # createScrollRestoration, createViewTransitions, createDirectionTracker
├── utils/
│   └── createHttpStatusSink.ts           # /ssr — fresh { code: undefined } sink per request
├── composables/
│   ├── useRouter.svelte.ts               # Router instance from getContext (never reactive)
│   ├── useNavigator.svelte.ts            # Navigator from getContext (never reactive)
│   ├── useRoute.svelte.ts                # Full route context from getContext (every navigation, throws if no active state)
│   ├── useRouteNode.svelte.ts            # Node-scoped subscription via createReactiveSource
│   ├── useIsActiveRoute.svelte.ts        # Active state subscription (internal — used by Link)
│   ├── useRouteUtils.svelte.ts
│   ├── useRouterTransition.svelte.ts
│   ├── useRouteExit.svelte.ts            # Wrap subscribeLeave with abort, same-route and own-page guards, from an $effect on (handler captured at init)
│   ├── useRouteEnter.svelte.ts           # Fire at mount and on later navigations via $effect + route.transition.from
│   └── useDeferred.svelte.ts             # /ssr — reads state.context.ssrDataDeferred[key]
├── attachments/
│   └── link.ts                           # link — {@attach link(…)} makes an element a link
└── components/                           # 10 total (4 client + 6 SSR)
    ├── Link.svelte                       # Navigation link with $derived href/class, active state
    ├── RouteView.svelte                  # Declarative route matching via named snippets
    ├── Lazy.svelte                       # Lazy-loaded route content with fallback
    ├── RouterErrorBoundary.svelte        # Declarative navigation error handling
    ├── ClientOnly.svelte                 # /ssr — server fallback → client children swap
    ├── ServerOnly.svelte                 # /ssr — symmetric inverse of ClientOnly
    ├── Streamed.svelte                   # /ssr — alias for {#await} block
    ├── Await.svelte                      # /ssr — reads useDeferred(name) via {#await}
    ├── HttpStatusCode.svelte             # /ssr — writes sink.code at component init
    ├── HttpStatusProvider.svelte         # /ssr — provides HttpStatusSink via setContext
    └── generic.ts                        # /ssr — <Await> and <Streamed> under types with a name, for a library's declarations
```

**File extension conventions:**

- `.svelte` — Svelte components (template + script)
- `.svelte.ts` — TypeScript files that use Runes (require Svelte compiler)
- `.ts` — Plain TypeScript (types, utils, constants)

A relative import names the published file whole: `./context.js`, `./composables/useRouter.svelte.js`, `./components/Link.svelte`. `svelte-package` adds no extension, and the rule for ES modules, which TypeScript under `nodenext` and webpack follow, completes none and opens no directory.

## Key Differences from Other Adapters

| Aspect                      | React/Preact                                                                    | Vue                                              | Solid                                               | Svelte                                    |
| --------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------- | ----------------------------------------- |
| Reactivity model            | Re-renders (virtual DOM diffing)                                                | Proxy-based refs (targeted DOM updates)          | Fine-grained signals (no re-renders)                | Compiler-driven Runes (no virtual DOM)    |
| External store subscription | `useSyncExternalStore`, native or own                                           | `useRefFromSource` (shallowRef + onScopeDispose) | `createSignalFromSource` (createSignal + onCleanup) | `createReactiveSource` (createSubscriber) |
| Composable return types     | Values (`RouteState`)                                                           | Values with ShallowRefs                          | Accessors (`Accessor<RouteState>`)                  | `{ current: T }` getter objects           |
| `memo()`                    | Required for optimization                                                       | Not needed                                       | Not needed                                          | Not needed                                |
| Params stabilization        | `canonicalJson` in sources                                                      | `canonicalJson` in sources                       | `canonicalJson` in sources                          | `canonicalJson` in sources                |
| Active class on Link        | `className` string concat                                                       | `class` string concat                            | `class` string concat                               | `class:` directive / string concat        |
| `keepAlive` / Activity      | React `<Activity>`, React only                                                  | Vue native `<KeepAlive>`                         | Not available                                       | Not available                             |
| Context mechanism           | `createContext` + Provider                                                      | `provide` / `inject` + `InjectionKey`            | `createContext` + Provider                          | `setContext` / `getContext` + string keys |
| Context count               | 2 (React), 3 (Preact)                                                           | 3                                                | 2                                                   | 3                                         |
| Components                  | JSX (.tsx)                                                                      | `defineComponent` + `h()` (.ts)                  | JSX (.tsx)                                          | `.svelte` SFC                             |
| Composable files            | .tsx                                                                            | .ts                                              | .tsx                                                | `.svelte.ts`                              |
| Build tool                  | tsdown                                                                          | tsdown                                           | rollup + `@solidjs/compiler`                        | svelte-package                            |
| Peer dependency             | `react` >= 19.3.1 / `preact` >= 11.3.0                                          | `vue` >= 3.5.48                                  | `solid-js`, `@solidjs/web` >= 2.0.5 < 3.0.0         | `svelte` >= 5.63.0                        |
| RouteView children          | Element type markers                                                            | `vnode.type === Match`                           | Symbol `$$type` markers                             | Named snippets (rest `$props()`)          |

### createReactiveSource

Svelte 5 has no `useSyncExternalStore`. The bridge in `src/createReactiveSource.svelte.ts` uses `createSubscriber` from `svelte/reactivity`:

1. `createSubscriber(update => source.subscribe(() => update()))` — registers a subscription factory
2. The returned `subscribe()` function is lazy — it only subscribes when `.current` is read inside a reactive context (a template, `$derived`, or `$effect`)
3. When the source emits, `update()` notifies Svelte's scheduler, which re-evaluates any reactive expressions that read `.current`
4. Cleanup is automatic — `createSubscriber` handles unsubscription when the reactive scope disposes
5. `.current` reads the source ahead of `subscribe()`. A source that nobody listened to catches up with its router as it is read; subscribed to first, it would tell this reader of what it has just read, and Svelte would run its blocks a second time

```typescript
export function createReactiveSource<T>(source: RouterSource<T>): {
  readonly current: T;
} {
  const subscribe = createSubscriber((update) => {
    return source.subscribe(() => {
      update();
    });
  });

  return {
    get current(): T {
      const snapshot = source.getSnapshot(); // a source without listeners catches up here
      subscribe(); // registers dependency when read in reactive context
      return snapshot;
    },
  };
}
```

This is the idiomatic Svelte 5 pattern for bridging external subscriptions into the Runes reactive graph.

The block in which `RouterProvider` renders its children reads the route, so its route source is connected for as long as the provider is mounted. A source that connected with a reader on a page would connect after the navigation that opened the page, and could not name the previous route.

## Context Architecture

Three string keys serve the application, at different update frequencies. The router itself is the key of an internal context, for `useRouteExit`:

```
RouterProvider
├── setContext(ROUTER_KEY, router)                              # Stable — never changes
├── setContext(NAVIGATOR_KEY, navigator)                        # Stable — derived from router
├── setContext(ROUTE_KEY, { navigator, route, previousRoute }) # Reactive — .current getters update on navigation
└── setContext(router, the root page)                           # Internal; each <RouteView> sets a page of its own
    └── {@render show(children)()}                              # `show` notes the route that Svelte begins to show
```

**Why string keys, not typed InjectionKeys:**

Svelte's `setContext`/`getContext` uses arbitrary string (or symbol) keys. There's no equivalent of Vue's typed `InjectionKey<T>`. The keys are namespaced strings (`"real-router:router"`, etc.) to avoid collisions.

**Why three keys, not two:**

Separating `ROUTER_KEY` and `NAVIGATOR_KEY` keeps each context value focused. `ROUTE_KEY` carries the reactive `{ current }` getter objects alongside the stable `navigator` reference for convenience — composables that need both don't have to call `getContext` twice.

| Key             | Value                                                           | Reactive?                                          | Consumers                                                           |
| --------------- | --------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------- |
| `ROUTER_KEY`    | `Router` instance                                               | No — stable object reference                       | `useRouter`, `useRouteUtils`, `useRouterTransition`, `useRouteNode` |
| `NAVIGATOR_KEY` | `Navigator`                                                     | No — stable object reference                       | `useNavigator`                                                      |
| `ROUTE_KEY`     | `{ navigator, route: { current }, previousRoute: { current } }` | Yes — `.current` getters read from reactive source | `useRoute`                                                          |

### The Page a Component Is On

Svelte creates the next page before it removes the one that the router has left, and keeps that one for as long as its `out:` plays. The subscription of `useRouteExit` lives as long as the component, so by itself it hears the exits of the pages that come after. The page context, `src/page.svelte.ts`, says which exit is the component's own. Its key is the router itself, for a page of one router may hold a provider of another. `Page.ownExit(handler)` gives a function that runs the handler unless the exit is known to be another page's:

- **On a page of a `<RouteView>`** the exit is another page's once the view has drawn another page, or none. Until then the page around the view is asked, whatever route is being left. The view does not look up which page that route opens: a log-out that removes the route of the page puts a 404 in its place and asks no handler, so the page's exit is the one from the 404.
- **The root**, in `RouterProvider`, is a page of every route, and asks whether the component stays on screen. From the moment when Svelte begins to show a route until it has come to the component there is no answer, so the handler waits for the next microtask, by which Svelte has come to every component that stays.
- **`Page.turn()`** is called by a `<RouteView>` as it opens another page. What is around the view stays then, so the handler runs at once, and its promise holds the router only while the component is there. Waiting there would mount a page that goes unmounted otherwise: one that sends the visitor on from an `$effect.pre` which reads the route.

The router may also leave a route that Svelte has not begun to show. The views have drawn nothing for it, so `ownExit` does not know it for another page's exit. Two more members of `Page` tell the exits apart: `shown()`, the route that Svelte has shown last, and `keeps(route)`, whether the views would keep the page for a route. `createRouteExitGate` of `@real-router/sources` decides by them, as the docblock of `useRouteExit` says. A view asks its snippets for `keeps`, which are expressions of the application: where they throw, it keeps the page.

A provider may be on a page of another provider of the same router, so a root asks the page around it, and hands `turn` on to it.

## Subscription Patterns

### Context-Based (via `getContext()`)

```
useRoute()      — reads ROUTE_KEY → returns { navigator, route: { current }, previousRoute: { current } }
useRouter()     — reads ROUTER_KEY → returns Router, never reactive
useNavigator()  — reads NAVIGATOR_KEY → returns Navigator, never reactive
```

### Reactive Source-Based (via createReactiveSource)

```
useRouteNode(name)      — cached createRouteNodeSource(router, name)     → { navigator, route: { current }, previousRoute: { current } }
useRouterTransition()   — cached getTransitionSource(router)             → { current: RouterTransitionSnapshot }
useIsActiveRoute(...)   — createActiveSource(router, ...): shared selector or cached createActiveRouteSource → { current: boolean }
RouterErrorBoundary     — cached createDismissableError(router)          → { current: DismissableErrorSnapshot }
RouterProvider          — createRouteSource(router)                      → updates route/previousRoute .current getters
```

All source caches live in `@real-router/sources` — no local WeakMaps in this adapter.

## Component Architecture

```
Link (.svelte)
├── useRouter() — router instance from getContext (never reactive)
├── useIsActiveRoute(...) — { current: boolean } for active CSS
├── $derived(buildHref(…)) — reactive href: router.buildUrl() with a URL plugin, else forwardState + buildPathResolved
├── $derived(...) — reactive class string concat
└── onclick (lowercase) → router.navigate(...).catch(() => {})
    └── {@render children?.()}

RouterErrorBoundary (.svelte)
├── createReactiveSource(createDismissableError(router)) — shared per-router source
│     (integrated dismissedVersion + resetError — no local state)
├── fallback snippet — {#snippet fallback(error, resetError)} passed by caller
└── Renders: {@render children?.()} + {@render fallback?.(error, resetError)}
```

**No `memo()` needed:** Svelte's compiler tracks which reactive values a template expression reads. Only the expressions that depend on changed values re-evaluate. No component-level re-render optimization is required.

**`$derived` for active state:** `Link` uses `$derived` for `href` and `finalClassName`. The `activeState.current` getter is read inside `$derived`, so Svelte tracks it as a dependency automatically.

**`onclick` (lowercase):** Svelte 5 uses lowercase event attributes (`onclick`, not `on:click`). This is a breaking change from Svelte 4.

**`{@render children?.()}` for children:** Svelte 5 snippets replace slots. Children are passed as a `Snippet` prop and rendered with `{@render children?.()}`.

**Lazy loading with `Lazy.svelte`:** Since Svelte has no `<Suspense>` component, a dedicated `Lazy.svelte` component exists for code-splitting route content. It accepts `loader` (async import function) and `fallback` (component to show while loading) props. Use this inside `RouteView` snippets to lazy-load route components.

```
RouteView (.svelte)
├── useRouteNode(nodeName) — { route: { current }, ... }
├── rest $props() — all props but nodeName, self and notFound are treated as named snippets
├── page = $derived — the snippet of the active route: getActiveSegment(routeName, nodeName, snippets) finds the first matching segment key, else notFound on UNKNOWN_ROUTE, else self on the node itself, else none
├── again = $state.raw({}) — page reads it. An $effect behind the blocks has a microtask write it when the router is on another route than the one they have run for, which is so after a page that navigates while it renders, and after a route that has left the node: the blocks have closed then, and the write draws nothing. It has its turn ahead of the effects of the page, so a page that throws as it mounts does not take it away
├── lookAgain / beginRun / isOneTooMany — that write, and the count of the pages that Svelte draws for it, one after another. Past a hundred the view opens none until the next navigation. The count is one for all views of a router. It goes from the run of the blocks at the route the write has found until Svelte has drawn, so an ordinary navigation is not in it, one that comes ahead of that run included. Svelte draws in its own time: a flush of the view's own that a page throws in would stop every component on the document
├── setPage(router, …) — the page of the components in the view, for useRouteExit (see "The Page a Component Is On")
└── {#if the node is active}
        {#key page}
            {@render page?.()}
```

**Named snippets for RouteView:** Unlike React/Preact (element type markers) or Solid (Symbol `$$type` markers), Svelte's `RouteView` uses named snippets passed as rest props. The snippet name must match the route segment name. `self` and `notFound` are reserved prop names for the fallback snippets.

```svelte
<RouteView nodeName="">
  {#snippet users()}
    <UsersPage />
  {/snippet}
  {#snippet settings()}
    <SettingsPage />
  {/snippet}
  {#snippet notFound()}
    <NotFoundPage />
  {/snippet}
</RouteView>
```

## Performance

Svelte's compiler-driven reactivity eliminates most of the optimization work needed in React/Preact:

| Optimization              | React/Preact                              | Svelte                                                                   |
| ------------------------- | ----------------------------------------- | ------------------------------------------------------------------------ |
| Prevent re-renders        | `memo()` + comparators                    | Not needed — Svelte compiles to fine-grained DOM updates                 |
| Stable object references  | `canonicalJson` in sources                | Same — in `@real-router/sources`                                         |
| Stable callbacks          | `useCallback`                             | Not needed — no re-renders                                               |
| Node-scoped subscriptions | Cached `createRouteNodeSource`            | Same — in `@real-router/sources`                                         |
| Shared eager sources      | `getTransitionSource` / `createDismissableError` | Same — in `@real-router/sources`                                  |
| Frozen singletons         | `EMPTY_PARAMS`, `EMPTY_OPTIONS`           | Same — avoids allocation for default props                               |

The main performance primitive is `createReactiveSource`: it creates a lazy `{ current }` getter that only subscribes when read in a reactive context, and Svelte's scheduler batches DOM updates automatically.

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
    ├──► createRouteSource.subscribe callback → update() notifies Svelte scheduler
    │       └──► RouterProvider reactive.current re-evaluates
    │               └──► ROUTE_KEY context .current getters return new snapshot
    │                       └──► useRoute() consumers re-evaluate (template expressions tracking .current)
    │
    ├──► createRouteNodeSource.subscribe callback → shouldUpdateNode() filter
    │       └──► if node relevant: update() notifies Svelte scheduler
    │               └──► useRouteNode("users") reactive.current re-evaluates
    │                       └──► template expressions tracking route.current re-evaluate
    │
    └──► active source (createActiveSource: shared selector or createActiveRouteSource) → boolean snapshot
            └──► if changed: update() notifies Svelte scheduler
                    └──► Link $derived(finalClassName) re-evaluates → DOM class updates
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

The stress tests in `tests/stress/` validate behavior under extreme conditions; `pnpm -F @real-router/svelte test:stress` runs them and reports how many there are:

| Category                              | What they verify                                                                                                                                                                                                                       |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mount/unmount lifecycle               | `useRouteNode` × 100 mount/unmount cycles — bounded heap (createSubscriber cleanup); 30 components navigate, unmount, remount and navigate again                                                                                       |
| Subscription fanout                   | 30 useRouteNode on different nodes — $effect fires only when node active; 15 useRoute + 15 useRouteNode('') — all update; 30 useRouteNode('users') — granular scoping; concurrent mount/unmount                                        |
| Link mass rendering                   | 100 Links mount — correct DOM; active class toggle; 50 round-robin navigations; active state after sequential navigations                                                                                                              |
| Link attachment                       | 50 elements with `{@attach link(…)}` — a11y attributes (role, tabindex); mount/unmount × 50 cycles — bounded heap; click navigation after mass mount; 50 changes of the parameters — a click opens the latest route; 4000 clicks on one element — bounded heap                    |
| Deep tree context                     | 30-deep useRouteNode — only relevant nodes re-render; useRouter — 0 re-renders; nested RouterProviders — isolated                                                                                                                      |
| Transition hook                       | 50 async guard cycles — isTransitioning true→false; 49 concurrent — last wins; 20 consumers — consistent; navigate + cancel × 50 — never stuck                                                                                         |
| shouldUpdateCache                     | 200 unique node names — cache scales; 100 same-node — cache hit; router stop + GC + new router; 2 routers × 50 nodes — isolated                                                                                                        |
| Combined SPA                          | 30 Links + 10 useRouteNode consumers + 100 navs; 50 Links + correct final active state; mount/unmount/remount with root consumer                                                                                                       |
| Lazy loading                          | 30 Lazy components mount + immediate unmount before loader resolves — discarded results, no setState-after-unmount; 100 mount/unmount cycles — bounded heap; many concurrent loads all reach `ready`                                   |
| RouterErrorBoundary                   | 50 trigger→recover cycles with throwing onError — boundary stays alive, every throw caught and logged via console.error; 200 mount/unmount cycles — bounded heap; throwing onError doesn't break later reactivity                      |
| Teardown race                         | Click 8 links and unmount in the same task, 50 mount→click→unmount cycles — every click reaches `router.navigate`; 200 programmatic navigations racing an unmount — every one commits                                                  |
| Long-run leak                         | 5K navigations with 20 consumers — bounded heap after warmup; 10K-with-checkpoints (5K + 10K) — linear marginal growth (no super-linear accumulator); 10K createReactiveSource read cycles — listener count stays zero (lazy contract) |
| Start/stop churn                      | 1000 mount/unmount cycles for RouterProvider without leaks — leave listeners released, heap stable                                                                                                                                     |
| Memory mount/unmount                  | Dedicated heap-stability matrix — bounded heap after N cycles for each public composable                                                                                                                                               |
| Concurrent guards race                | Async guards of varying durations fired concurrently — last-wins semantics, no orphan effects                                                                                                                                          |
| Route removed mid-session             | Single + 100-cycle: removing the active route during a session does not leave dangling subscriptions                                                                                                                                   |
| replaceHistoryState during transition | `replaceHistoryState` called mid-transition — state coherent, no listener desync                                                                                                                                                       |
| Router switch                         | 200 router instance swaps via RouterProvider remount — context cache rebuilds correctly                                                                                                                                                |
| Announce navigation                   | aria-live route announcer under rapid navigation — single announcer DOM node, no orphaned attributes                                                                                                                                   |
| Concurrent force-clicks               | 100 same-Link force-clicks — last-wins; 50 mount/click/unmount cycles; 30 alternating between Links; **100 concurrent clicks to 100 different Links** — FSM cancels 99 pending, no stuck transitions                                   |
| Scroll restoration rapid              | 100 rapid navs with mode="restore" — bounded heap, history.scrollRestoration stable; 50 mount/unmount cycles; sessionStorage stays bounded under 100 distinct routes                                                                   |
| Scroll restoration history-nav        | **50 history.back/forward cycles** — bounded heap, history.scrollRestoration stays "manual" (popstate path); 20-burst back/forward bursts without settle — RouterProvider stays stable                                                 |
| useRouteEnter/useRouteExit            | Unmount during guard execution — abort signal fires, no callback after unmount                                                                                                                                                         |
| View transitions stop                 | `createViewTransitions` cleanup on router stop — no leftover listeners, mode flips back to default                                                                                                                                     |

## See Also

- [CLAUDE.md](CLAUDE.md) — Quick reference for AI agents (composables table, gotchas, Svelte-specific patterns)
- [Root ARCHITECTURE.md](../../ARCHITECTURE.md) — Monorepo-level architecture
