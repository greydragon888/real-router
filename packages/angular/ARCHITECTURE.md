# Architecture

> Angular 22 bindings for Real-Router with signal-based reactive state

## Package Dependencies

```
@real-router/angular
├── @real-router/core         # peer — Router instance, Navigator, State types
├── @real-router/sources      # Subscription layer (createRouteSource, createLiveRouteSource, createLiveRouteNodeSource, createActiveSource, getTransitionSource, createDismissableError)
├── @real-router/route-utils  # Route tree queries (startsWithSegment)
└── @real-router/ssr-utils    # serializeRouterState (startServerRouter's TransferState write), hydrateRouter (provideClientRouter's read)
```

## Entry Points

Two entry points (main + SSR-feature surface). The main entry stays
client-safe; the `/ssr` secondary entry holds components and functions that
depend on Angular SSR plumbing (`afterNextRender`, `TransferState`,
`HttpStatusSink`).

```
@real-router/angular        →  src/index.ts          →  Client API (Angular 22.1.3+)
@real-router/angular/ssr    →  src/ssr/public_api.ts →  SSR-feature surface
```

**Build output** (`ngc` in partial compilation mode, bundled by tsdown):

```
dist/
├── fesm2022/
│   ├── real-router-angular.mjs
│   └── real-router-angular-ssr.mjs
└── types/
    ├── real-router-angular.d.mts
    └── real-router-angular-ssr.d.mts
```

The bundles are FESM2022, ESM only: there is no CJS build. `src/dom-utils/` is a symlink to `shared/dom-utils/`, as in the other framework adapters, and `ngc` compiles the shared sources through it.

The `/ssr` subpath is an entry point of its own, and every source file lives under `src/`. Its bundle imports the main entry by the package's name, so both share one set of injection tokens. Importing from `@real-router/angular/ssr` does not pull SSR-only dependencies into client bundles.

## Source Structure

```
src/                            # Main entry — client API
├── index.ts                    # Public exports
├── providers.ts                # ROUTER, NAVIGATOR, ROUTE tokens + provideRealRouter
├── sourceToSignal.ts           # Signal bridge — converts RouterSource<T> to Signal<T>
├── types.ts                    # RouteSignals, ErrorContext interfaces
├── functions/                  # 9 public inject* functions + 1 internal helper
│   ├── injectRouter.ts         # Router instance from inject (never reactive)
│   ├── injectNavigator.ts      # Navigator from inject (never reactive)
│   ├── injectRoute.ts          # Full route context: the page's own route in a RouteView, that of the ROUTE token elsewhere (every navigation)
│   ├── injectRouteNode.ts      # Node-scoped subscription; its signal stands still in a page that is left
│   ├── injectRouteUtils.ts     # RouteUtils from route tree (never reactive)
│   ├── injectRouterTransition.ts  # Transition lifecycle Signal (isTransitioning, toRoute, fromRoute)
│   ├── injectIsActiveRoute.ts  # Active state Signal
│   ├── injectRouteExit.ts      # Wrap subscribeLeave with abort + same-route guards, once the component is rendered (cleanup via DestroyRef)
│   ├── injectRouteEnter.ts     # Fire at mount and on later navigations via injectRoute() + effect() + transition.from
│   ├── injectOrThrow.ts        # Internal helper — non-null inject() wrapper
│   └── index.ts
├── internal/                   # Internal helpers (not re-exported from src/index.ts)
│   ├── install.ts              # installPages + installScrollRestoration + installScrollSpy + installViewTransitions + installHydrationCompletion — provideRealRouter's initializers
│   ├── pages.ts                # PAGES — the pages of an application between two routes: one the router has left is paused and keeps its route, and the next one opens behind the announcement; SHOWN — what a RouteView keeps for its content
│   ├── PageOutlet.ts           # RouteView's outlet: closes the page that is left in the view's turn, and opens the next one when PAGES lets it
│   ├── render.ts               # renderNow — a render the adapter makes itself; injectIsRendered — whether the component or directive that asks has been rendered
│   ├── subscribeSourceToSignal.ts  # subscribe → setState → cleanup pattern used by RealLink/RealLinkActive (RouteView subscribes inline)
│   └── createStableParams.ts   # shallowEqual content-stabilization of routeParams for RealLink/RealLinkActive
├── directives/                 # Directives
│   ├── RouteMatch.ts           # ng-template[routeMatch] — segment marker
│   ├── RouteSelf.ts            # ng-template[routeSelf] — exact-match slot for the node itself
│   ├── RouteNotFound.ts        # ng-template[routeNotFound] — not-found marker
│   ├── RealLink.ts             # a[realLink] — navigation + active class
│   ├── RealLinkActive.ts       # [realLinkActive] — active class on any element
│   └── index.ts
├── components/                 # Components
│   ├── RouteView.ts            # Declarative route matching via ng-template
│   ├── RouterErrorBoundary.ts  # Navigation error handling
│   ├── NavigationAnnouncer.ts  # WCAG aria-live announcer
│   └── index.ts
├── dom-utils/                  # Symlink → shared/dom-utils/
│   ├── link-utils.ts           # buildHref, buildActiveClassName, applyLinkA11y, shouldNavigate, targetsAnotherContext, anchorTargetsAnotherContext, isLinkActivation, isInHyperlink, leadsAway, isPropagationStopped, navigateWithHash, resolveLinkTarget, shallowEqual, areLinkPropsEqual
│   ├── route-announcer.ts      # createRouteAnnouncer
│   ├── scroll-container.ts     # resolveContainer, leaveContainer: the box that `scrollContainer` names now, for the two scroll helpers
│   ├── scroll-restore.ts       # createScrollRestoration (opt-in scroll capture + restore)
│   ├── scroll-spy.ts           # createScrollSpy (opt-in IntersectionObserver → URL hash)
│   ├── view-transitions.ts     # createViewTransitions (opt-in View Transitions API integration)
│   ├── page-load.ts            # skipPageLoadCommits, completeHydration — taken by internal/install.ts and NavigationAnnouncer; hasSamePath, one path without its query and the slash at its end
│   ├── direction-tracker.ts    # createDirectionTracker — optional public utility (re-exported from src/index.ts)
│   └── index.ts
└── ssr/                        # SSR-feature entry — @real-router/angular/ssr
    ├── public_api.ts           # Public exports
    ├── components/
    │   ├── ClientOnly.ts       # <client-only [fallback]="tpl"> — server emits fallback, client swaps after afterNextRender
    │   ├── ServerOnly.ts       # <server-only> — symmetric inverse of ClientOnly
    │   └── HttpStatusCode.ts   # <http-status-code [code]="N"> — writes to optional HttpStatusSink
    ├── functions/
    │   ├── startServerRouter.ts    # The server render's router, started before Angular creates the application
    │   ├── provideClientRouter.ts  # The browser's router — hydrated from TransferState, or started at the address
    │   ├── injectDeferred.ts   # Reads state.context.ssrDataDeferred[key] from ssr-data-plugin
    │   └── provideHttpStatusSink.ts  # Environment providers helper for HTTP_STATUS_SINK
    ├── internal/
    │   └── handoff.ts          # The TransferState key and the SERVER_ROUTER mark, not exported
    └── utils/
        └── createHttpStatusSink.ts # HTTP_STATUS_SINK + createHttpStatusSink — request-scoped sink
```

## Key Differences from React, Preact, Solid, and Vue Adapters

| Aspect                | React                                        | Solid                                       | Vue                                   | Angular                                                                         |
| --------------------- | -------------------------------------------- | ------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------- |
| Reactivity model      | Re-renders (virtual DOM)                     | Fine-grained signals                        | Proxy-based refs                      | Angular signals (zoneless-compatible)                                           |
| External store bridge | `useSyncExternalStore`                       | `createSignalFromSource`                    | `useRefFromSource` (shallowRef)       | `sourceToSignal` (signal + DestroyRef)                                          |
| Hook/function return  | Values (`RouteState`)                        | Accessors (`Accessor<T>`)                   | `{ navigator, route: Ref }`           | `{ navigator, routeState: Signal<RouteSnapshot> }`                              |
| Context mechanism     | `createContext` + Provider                   | `createContext` + Provider                  | `provide` / `inject` + `InjectionKey` | `InjectionToken` + `provideRealRouter`                                          |
| Context count         | 3                                            | 2                                           | 3                                     | 3                                                                               |
| Components            | JSX (.tsx)                                   | JSX (.tsx)                                  | `defineComponent` + `h()` (.ts)       | `@Component` decorators (.ts)                                                   |
| Directives            | N/A                                          | `link()` (a `ref` factory)                  | `v-link` (custom directive)           | `realLink`, `realLinkActive`, `routeMatch`, `routeNotFound`                     |
| Route matching        | `RouteView.Match` (JSX children)             | `RouteView.Match` (JSX children)            | `RouteView.Match` (VNode type check)  | `ng-template[routeMatch]` (content children)                                    |
| Build tool            | tsdown                                       | rollup + `@solidjs/compiler`                | tsdown                                | ngc (partial compilation) + tsdown                                              |
| Output format         | ESM + CJS                                    | ESM                                         | ESM + CJS                             | FESM2022 (ESM-only)                                                             |
| Peer dependency       | `react` >= 18.0.0 (19.2+ for the main entry) | `solid-js`, `@solidjs/web` >= 2.0.5 < 3.0.0 | `vue` >= 3.5.48                       | `@angular/core`, `@angular/common` >= 22.1.3; optional `@angular/ssr` >= 22.2.6 |
| `keepAlive`           | React 19.2+ Activity                         | Not available                               | Vue native `<KeepAlive>`              | Not available                                                                   |
| RxJS                  | No                                           | No                                          | No                                    | No (signal-first)                                                               |

### sourceToSignal

Angular has no `useSyncExternalStore`. The bridge in `src/sourceToSignal.ts` uses Angular's `signal` + `DestroyRef`:

1. `signal(source.getSnapshot())` — initial value from the store
2. `source.subscribe(callback)` — calls `sig.set(source.getSnapshot())` on store change
3. `inject(DestroyRef).onDestroy(unsubscribe)` — cleans up when the injection context is destroyed
4. Returns `sig.asReadonly()` — callers get a read-only signal

`sourceToSignal` must be called within an injection context (constructor, field initializer, or `runInInjectionContext`). This is the idiomatic Angular pattern for bridging external subscriptions into the signal graph.

## Context Architecture

Three `InjectionToken` values serve different update frequencies:

```
provideRealRouter(router)
├── { provide: ROUTER, useValue: router }                    # Stable — never changes
├── { provide: NAVIGATOR, useValue: navigator }              # Stable — derived from router
├── { provide: PAGES, useFactory }                           # Internal — the pages between two routes, and the route source behind ROUTE
├── initializer: installPages                                # PAGES subscribes ahead of the application's own listeners
└── { provide: ROUTE, useFactory: () => {                   # Reactive — Signal updates on navigation
      routeState: Signal<RouteSnapshot>,
      navigator: Navigator
    }}
```

**Why three tokens, not two:**

Separating `ROUTER` and `NAVIGATOR` keeps each injection point focused. `ROUTE` carries the reactive `Signal<RouteSnapshot>` alongside the stable `navigator` reference for convenience — matching the `RouteSignals` interface returned by `injectRoute()` and `injectRouteNode()`.

| Token       | Value                                              | Reactive?                          | Consumers                                                                                               |
| ----------- | -------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `ROUTER`    | `Router` instance                                  | No — stable object reference       | `injectRouter`, `injectRouteUtils`, `injectRouterTransition`, `injectRouteNode`, directives, components |
| `NAVIGATOR` | `Navigator`                                        | No — stable object reference       | `injectNavigator`                                                                                       |
| `ROUTE`     | `RouteSignals` (`routeState: Signal`, `navigator`) | Yes — signal updates on navigation | `injectRoute`                                                                                           |

## Server-Side Rendering

Each entry point of an SSR application declares its router; the configuration `main.ts` and `main.server.ts` share provides none.

```
main.server.ts — its default export, the bootstrap function @angular/ssr calls for each render
└── await startServerRouter(context, setup)          # before bootstrapApplication
    ├── a closed request → RouterError CANCELLED      # nothing is built
    ├── cloneRouter(baseRouter, deps(request), { dependencyOverrides: { abortSignal: request.signal } })
    ├── platformRef.onDestroy(() => router.dispose())
    ├── usePlugin(...plugins), start(the request's path + query, or "/" without a request)
    └── ApplicationConfig: provideRealRouter(router) + SERVER_ROUTER mark + TransferState write (with a request)

main.ts — the browser
└── provideClientRouter(setup)                        # among the providers of bootstrapApplication
    ├── cloneRouter(baseRouter, deps) + usePlugin(...plugins), at the call
    ├── provideRealRouter(router, options)
    └── app initializer: hydrateRouter(the TransferState state), or start at the address
```

- **The server's router starts before the application exists.** A start that rejects rejects `startServerRouter` with the same value: the bootstrap function rejects before any `ErrorHandler` exists, and the engine's `handle()` (`AngularNodeAppEngine` / `AngularAppEngine`) rejects with that value — or, when the client has left, with Angular's own `AbortError`.
- **A render owns its router.** The render's platform disposes it, and the adapter keeps no state between renders — no `WeakMap`, no module variable.
- **The request's `signal` is the router's `abortSignal`.** An abort during the start stops the router, and the start rejects; after the start, an abort leaves the router's state alone until Angular destroys the platform.
- **`provideClientRouter` refuses the server's renders it can recognize.** Its environment initializer raises a configuration error under the `SERVER_ROUTER` mark or a `REQUEST`. Its router and plugins are built when it is called, so the browser's plugins stay off the server only while the call stays in `main.ts`.

## Subscription Patterns

### Token-Based (via `inject()`)

```
injectRoute()      — reads ROUTE token, and the page around it → returns RouteSignals (routeState: Signal, navigator)
injectRouter()     — reads ROUTER token → returns Router, never reactive
injectNavigator()  — reads NAVIGATOR token → returns Navigator, never reactive
```

### Signal-Based

```
injectRouterTransition()    — cached getTransitionSource(router), via sourceToSignal → Signal<RouterTransitionSnapshot>
injectIsActiveRoute(...)    — createActiveSource(router, ...): shared selector or cached createActiveRouteSource, via sourceToSignal → Signal<boolean>
injectRouteNode(name)       — cached createLiveRouteNodeSource(router, name) → RouteSignals
provideRealRouter (ROUTE)   — createLiveRouteSource(router), in PAGES        → Signal<RouteSnapshot>
```

**Teardown is the unsubscribe.** No consumer calls `source.destroy()`: each source above is cached — shared by every consumer, its `destroy()` a no-op — or lazy, its router subscription ending with its last listener (`createLiveRouteSource`). `RouteView`, the directives' `subscribeSourceToSignal` and `injectRoute`'s sync-commit source tear down the same way.

## Component Architecture

### RouteView

`RouteView` uses Angular's `contentChildren` query to collect `RouteMatch`, `RouteSelf`, and `RouteNotFound` directive instances. Each directive holds a `TemplateRef` injected from its host `ng-template`. The component asks for `createLiveRouteNodeSource` inside an `effect(...)` scheduled from the **constructor** (signal inputs are readable inside `effect()` at first run), stores snapshots in a local `signal<RouteSnapshot>`, and derives `activeTemplate` from it:

```
RouteView (@Component, selector: route-view)
├── nodeName = input<string>("", { alias: "routeNode" })   # aliased to avoid HTMLElement.nodeName collision
├── matches = contentChildren(RouteMatch)                  # ng-template[routeMatch] directives
├── selfs = contentChildren(RouteSelf)                     # ng-template[routeSelf] directives (exact-match for the node itself)
├── notFounds = contentChildren(RouteNotFound)             # ng-template[routeNotFound] directives
├── routeState = signal<RouteSnapshot>(EMPTY_SNAPSHOT)     # local state, updated by source subscription
├── source = computed(() => createLiveRouteNodeSource(router, nodeName()))
├── effect((onCleanup) => source() + subscribe (detectChanges per emission) + onCleanup(unsub))  # reactive to nodeName()
├── activeTemplate = computed(() => templateFor(routeState().route))   # the page the view shows
├── nextPage = () => templateFor(source().getSnapshot().route)         # the page it is about to show, ahead of its turn
└── SHOWN (provided per view) = { pages, around, page }                # the page it shows, for the components in it, and the page the view is in
```

**Template priority:** `Match` (segment prefix) → `NotFound` (UNKNOWN_ROUTE only) → `Self` (exact-match for `nodeName`). First-wins for all three — matches, notFounds, and selfs — mirroring the React/Preact/Solid/Vue adapters. On a 404 no `Match` is tried: a `[routeNode]` that follows the route is the 404's own name there, which `startsWithSegment` refuses. `Self` matches that name, so `NotFound` comes ahead of it.

The template renders `<ng-container [nextPage]="nextPage" [pageOutlet]="activeTemplate()">` — only the matched template is instantiated.

**A page the router has left stands still until its view takes its turn.** On a navigation the signals of the route change before that turn comes, and Angular runs a page's effects on the next change detection that reaches it. So every listener of the adapter calls `PAGES.pause()` first: a `PageOutlet` whose view is about to show another template detaches its page and holds the page's route, which is what `injectRoute()` and `injectRouteNode()` in the page answer with, `ngOnDestroy` included. In the view's turn the outlet destroys that page.

**The next page opens behind the announcement.** Core refuses a navigation made inside one, and a page may navigate as it opens. So no outlet has its turn while a listener of the adapter renders (`PAGES.announce`, `PAGES.postpones`): the outlets that wait have it in a microtask, in the task of the click, or in a pass of Angular that comes ahead of it. `PAGES` asks for the microtask in a router listener of its own, added as the application starts: a listener of the application that waits for one microtask then finds the next page. Each round of that microtask opens what the round before navigated to. The navigations the opening pages make are counted: past the limit, two pages that navigate to each other as they open, no outlet opens a page until a navigation from elsewhere, and the microtask ends with an error. A navigation that a page makes a microtask later is one from elsewhere. What a page throws in its turn is thrown again in a microtask of its own, as what a router listener throws is: the other outlets have their turn, and nobody has to look for the error.

**What stays on the screen renders inside the announcement.** A component that reads the route renders itself as its listener is called, in the order the listeners subscribed. That render reaches a detached view too, so the readers ask first whether their page, or a page around it, is left. They do not wait for the end of the announcement as the next page does: a page under a condition of the application's own would then be destroyed once its signals show the next route, and its `ngOnDestroy` would find that one.

A page whose view shows it after all, as under a `[routeNode]` that follows the route, waits as the next page does. It is attached again behind the announcement, when every signal of its route shows the new one.

**What outlives a page follows the router.** Its signals are released as soon as its view is destroyed: a request that the page aborts as it goes, or one whose answer comes late, can ask them whether its record is still the one shown. In the navigation the page has gone for, a component of it that is still on the screen is rendered by Angular's own pass, after the layout has had its turn to drop it.

**A navigation made from the constructor of a component is rendered by the pass Angular is in, or by the next it schedules.** The listeners of the views and of the route readers would otherwise render, and create or destroy pages, in the middle of a creation, so they mark the component for check instead. They tell it by the injection context, which has a component there and has none in an interceptor or in the constructor of a root service.

### RouterErrorBoundary

```
RouterErrorBoundary (@Component, selector: router-error-boundary)
├── errorTemplate = input<TemplateRef<ErrorContext>>()            # optional error template
├── onError = output<{ error, toRoute, fromRoute }>()             # event emitter
├── snapshot = sourceToSignal(createDismissableError(router))     # Signal<DismissableErrorSnapshot>, shared per-router
│             (integrated dismissedVersion + resetError — no local state)
├── errorContext = computed<ErrorContext | null>(() => snap.error ? { $implicit: snap.error, resetError: snap.resetError } : null)
└── effect(() => { if snap.error → onError.emit(...) })
```

Template renders `<ng-content>` (always) plus the error template alongside it when both `errorContext()` — `null` while the snapshot carries no error — and `errorTemplate()` are set. `resetError` comes with the snapshot: `createDismissableError` builds one per router, so every `errorContext` hands out the same function and allocates no closure.

### NavigationAnnouncer

Minimal component. `ngOnInit` creates the announcer with `createRouteAnnouncer` from `dom-utils`, outside of Angular's zone: the announcer hears each key and each press on the page and looks for the heading of a new page every 50 ms, and none of them is a reason to render. A commit comes in the zone of the code that navigates, so the announcer gets a view of the router whose `subscribe` leaves the zone. It reads the `prefix` and `getAnnouncementText` inputs at each announcement; `DestroyRef` destroys it. No template content — the announcer creates its own `aria-live` DOM node.

### Scroll Restoration

Opt-in via `provideRealRouter(router, { scrollRestoration })`. Not a component — wired through `provideEnvironmentInitializer`: when the environment injector is created (first `inject()` call), the initializer runs `createScrollRestoration(router, options)` from `shared/dom-utils/` and registers `sr.destroy()` on `inject(DestroyRef)`. Options are a bootstrap-time snapshot, not reactive to runtime changes. Lifecycle is tied to the environment injector — destroy fires on `TestBed.resetTestingModule()` / application teardown.

### View Transitions

Opt-in via `provideRealRouter(router, { viewTransitions: true })`. Same wiring pattern as Scroll Restoration: `provideEnvironmentInitializer` runs `createViewTransitions(router)` from `shared/dom-utils/` and registers `vt.destroy()` on `inject(DestroyRef)`. The utility subscribes to `router.subscribeLeave` (opens `document.startViewTransition` with a deferred async callback) and `router.subscribe` (resolves the deferred via a `setTimeout(0)` so the new-DOM snapshot capture runs after Angular commits — `rAF` is suppressed during VT's `update-callback-called` phase). No-op when `document.startViewTransition` is unavailable (SSR, Firefox as of 2026-04). On teardown, `destroy()` calls `skipTransition()` on any in-flight VT. Option is a bootstrap-time snapshot — toggling requires re-bootstrap.

**Angular-specific tick:** the same initializer also installs a `router.subscribe` listener that calls `applicationRef.tick()` synchronously before the VT utility resolves its deferred. Angular's zoneless change detection is `rAF`-driven and is therefore blocked while VT sits in `update-callback-called`; without a forced synchronous tick the new DOM is not committed when the browser captures the new snapshot, so old and new snapshots end up identical and animations finish in ~0 ms with no visible work. Subscribers fire in registration order, so this listener runs before the VT utility's own subscriber.

### Route Exit / Entry Hooks

`injectRouteExit(handler, options?)` and `injectRouteEnter(handler, options?)` mirror the React `useRouteExit` / `useRouteEnter` API in idiomatic Angular form (must be called inside an injection context).

- **`injectRouteExit`** wraps `router.subscribeLeave` with the universal guards: reentrant abort pre-check, same-route skip default. In a component or a directive it waits for the render (`internal/render.ts`), so that the handler finds the elements it reads. Cleanup is bound to the injection context's `DestroyRef`. Handler can return a `Promise` — the router awaits it before committing the new state, giving router-coordinated exit timing for animations or auto-save scenarios.
- **`injectRouteEnter`** runs its handler at creation and on each landing until the component is destroyed. Skip-initial via `route.transition.from` (undefined on the very first state); skip-same-route via `transition.from === route.name`. Reads from `injectRoute()` inside `effect()`; the effect is owned by the active context's `DestroyRef`.

**Handler-reactivity caveat:** `inject*` functions run **once** during component construction; the handler is captured at injection time and is NOT swapped between change-detection cycles. The common pattern is to pass a class method (or arrow-property) — its identity is stable. To vary behavior over time, read signals **inside** the handler body. This contrasts with React/Preact, where the hook keeps a `handlerRef` updated on every render.

### RealLink

```
RealLink (@Directive, selector: a[realLink])
├── routeName, routeParams, routeSearch, routeOptions, activeClassName, activeStrict, ignoreQueryParams, hash = input()
├── isActive = signal(false)                               # local active state
├── stableParams = createStableParams(routeParams)         # shallowEqual content-stabilization
├── href = computed(() => buildHref(..., stableParams()))  # primitive-string output; Object.is dedup
├── prevActive, prevHref, prevActiveClass                  # skip-same-value caches
├── effect((onCleanup) => createActiveSource(..., stableParams(), ...) + subscribeSourceToSignal + skip-same-value branch)
├── updateHref() → el.setAttribute("href", ...) iff href !== prevHref
├── updateActiveClass() → classList.toggle(activeClass, isActive()) iff active flipped
└── onClick(event) → ¬taken.has(event) ∧ shouldNavigate(event) ∧ ¬targetsAnotherContext(anchor.target) → navigateWithHash(...).catch(NOOP_CATCH)
```

Subscription setup runs inside `effect(...)` scheduled from the **constructor** — signal inputs are readable inside the effect's first execution, so reading `routeName()`/`stableParams()`/`hash()` makes the source creation reactive. Setup in `ngOnInit` would capture the inputs once at mount and drift under AOT signal-input bindings. `routeParams` is routed through `createStableParams` (`computed` + `shallowEqual`) so a binding that hands a fresh object of the same content (a method call in the template, a `@for` refreshed with equal items) does not re-create the source or re-run `buildHref` until the param content actually changes — the Vue `<Link>` stabilizes its params the same way, and the stabilized params are always content-equal to the input.

### RealLinkActive

Same subscription pattern as `RealLink` (constructor `effect()` + `subscribeSourceToSignal` helper + skip-same-value `prevActive` + `createStableParams` content-stabilization of `routeParams`). Applies a CSS class to any element (not just `<a>`) via `classList.toggle`. Calls `applyLinkA11y` in the constructor to set `role="link"` and `tabindex="0"` on non-interactive elements. Its skip-list is `<a>` and `<button>` only: any other host, a natively interactive `<summary>` included, gets both attributes unless it already carries them.

## Build Notes

Two steps build the package. `ngc`, Angular's compiler, compiles `src/` in partial compilation mode (Ivy linker format) into `.ngc/`, which is not published. tsdown bundles that output, one file per entry point of `exports`, and knows nothing about Angular. This produces:

- FESM2022 bundles — flat ESM, no CommonJS output
- Partial compilation artifacts — linked at application build time by the consumer's Angular compiler
- No Zone.js dependency — signal-first, compatible with `provideZonelessChangeDetection()`

**Undeclared dependencies:** the bundle inlines nothing. An import of a package the manifest does not declare fails the build, and so does an import tsdown cannot resolve.

**JIT mode limitation:** Angular 22 JIT mode (used in TestBed without a compiler transform) does not support signal-based `input()` in template bindings, and `contentChildren()` queries never populate. Paths that need real template compilation are unit-tested in the dedicated **aot** vitest project (`tests/aot/**`, compiled by `@analogjs/vite-plugin-angular`) — see Testing Strategy below.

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
    ├──► PAGES' router listener, ahead of the application's own → the microtask below is asked for
    │
    ├──► PAGES.pause(), ahead of whichever listener is first → each PageOutlet detaches the page it is about to drop and holds its route
    │
    ├──► ROUTE's router listener → signal.set(createLiveRouteSource snapshot)
    │       └──► injectRoute() consumers re-evaluate (computed/effect/template)
    │
    ├──► the node source's callback → shouldUpdateNode() filter
    │       └──► if node relevant: RouteView routeState.set(snapshot)
    │               └──► activeTemplate computed re-evaluates → PageOutlet: the old page destroyed, the next one due
    │
    └──► active source (createActiveSource: shared selector or createActiveRouteSource) → boolean snapshot
            └──► if changed: RealLink isActive.set(true/false) → updateDom() → el.className

the microtask after the announcement
    │
    └──► each PageOutlet that waits: the next page created, or the paused one attached again
```

## Testing Strategy

```
tests/
├── functional/           # Unit tests per function/component/directive (vitest "jit" project)
├── aot/                  # AOT-compiled fixtures (vitest "aot" project)
│   ├── setup.ts          # TestBed setup WITHOUT @angular/compiler (no JIT fallback masking)
│   └── *.aot.test.ts     # RouteView's pages and markers, RealLink / RealLinkActive signal-input paths
├── property/             # Property-based tests (separate config, test:properties)
├── stress/               # Stress tests (separate config, test:stress)
└── setup.ts              # Angular TestBed + JSDOM environment setup (jit project)
```

**Two vitest projects, one run:** `vitest.config.mts` declares `test.projects` — `jit` (the whole suite, transpiled by Vite itself; `contentChildren` queries stay empty there) and `aot` (only `tests/aot/**`, compiled by `@analogjs/vite-plugin-angular` with full Ivy, where the queries populate for real). Coverage is a root-only option, so both projects merge into a single report and AOT-only hits count toward the thresholds — this is what allows `RouteView`'s fallback resolution to be covered without a `v8 ignore`.

**Coverage thresholds:** measured floors, enforced in `vitest.config.mts`, whose comment names what stays untaken.

**Why not 100%:** every path of the package's own code runs in one of the two projects — the ordinary paths in the jit suite, the signal-input paths in the aot project. What stays untaken is in `RouteView`: the jit copy of one conditional expression, which the merged report keeps beside the aot copy, and three functions the Angular compiler adds for TestBed. See CLAUDE.md "Coverage Ceiling".

## See Also

- [CLAUDE.md](CLAUDE.md) — Quick reference for AI agents (exports table, gotchas, Angular-specific patterns)
- [Root ARCHITECTURE.md](../../ARCHITECTURE.md) — Monorepo-level architecture
