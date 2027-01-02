# @real-router/angular

> Angular 22 bindings with signal-based reactive state

**Perf bench (CodSpeed):** this adapter's hot-path suite lives centrally, not in-package (the cross-cutting multi-framework harness needs one prebuild + one V8-flag-wrapped process — see `benchmarks/CLAUDE.md`): `benchmarks/adapter-bench/benches/angular.bench.mts` + `apps/angular/` (AOT via `@analogjs/vite-plugin-angular`, zoneless — benches: navigate-param-swap / navigate-search-active-swap, commits via `appRef.tick()`). Unlike the other five it resolves `@real-router/*` to built dist, so its prebuild bundles the angular graph first. Run locally: `pnpm -C benchmarks run bench:adapter angular`. Design record: IMPLEMENTATION_NOTES "adapter-bench slot".

## Two Entry Points

```typescript
// Client API (main entry)
import {
  provideRealRouter,
  injectRoute,
  RouteView,
  RealLink,
} from "@real-router/angular";

// SSR-feature surface (subpath)
import {
  startServerRouter,
  provideClientRouter,
  ClientOnly,
  HttpStatusCode,
  createHttpStatusSink,
} from "@real-router/angular/ssr";
```

**Peer dependencies:** `@real-router/core`, `@angular/core` >= 22.1.3, `@angular/common` >= 22.1.3, and `@angular/ssr` >= 22.2.6 — optional (`peerDependenciesMeta`), for server-side rendering. Below `@angular/ssr` 22.2.6 — from 22.1.6 under `AngularNodeAppEngine`, on every 22.x before it under `AngularAppEngine` — Angular calls the bootstrap function even for a request whose client left before Angular took it, and that function's rejection (`CANCELLED`, from `startServerRouter`) reaches no handler: `AngularNodeAppEngine` prints it as an `unhandledRejection`, and under `AngularAppEngine` a process with no `unhandledRejection` handler of its own exits. Angular's full set of fixes for a client that leaves early is `@angular/ssr` 22.3.1 with `@angular/core` 22.3.2.

The minimum is 22.1.3 for `<route-view>`, which removes a page as the router leaves it. In an earlier Angular an effect that destroys its own view fails (`view[EFFECTS] is not iterable`), and the effects of that view that have not run yet run all the same. A page that navigates from an effect is such a view.

**Architecture:** Flat structure with two entry points (main + `/ssr`). All code lives in `src/`, the `/ssr` entry's in `src/ssr/` (#2627). `ngc` compiles it in partial mode, tsdown bundles the result. Signal-first, zoneless-compatible.

### Source Structure

```
src/                            # Main entry — client API
├── functions/                  # 9 public inject* functions + 1 internal helper
│   ├── injectRouter.ts
│   ├── injectNavigator.ts
│   ├── injectRoute.ts
│   ├── injectRouteNode.ts
│   ├── injectRouteUtils.ts
│   ├── injectRouterTransition.ts
│   ├── injectIsActiveRoute.ts
│   ├── injectRouteExit.ts        # Wraps subscribeLeave with abort + same-route guards, once the component is rendered
│   ├── injectRouteEnter.ts       # Fires at mount and on later navigations via effect() + transition.from
│   ├── injectOrThrow.ts          # Internal helper — non-null inject() wrapper
│   └── index.ts
├── directives/                 # 5 directives
│   ├── RouteMatch.ts           # ng-template marker for route segments
│   ├── RouteSelf.ts            # ng-template marker for exact-match on the node itself
│   ├── RouteNotFound.ts        # ng-template marker for not-found
│   ├── RealLink.ts             # <a realLink> navigation directive
│   └── RealLinkActive.ts       # [realLinkActive] active class directive
├── components/                 # Components
│   ├── RouteView.ts            # Declarative route matching (Match → NotFound → Self priority)
│   ├── RouterErrorBoundary.ts  # Error handling component
│   └── NavigationAnnouncer.ts  # Accessibility announcer
├── dom-utils/                  # Symlink → shared/dom-utils/, as in the other adapters (#2552)
│   ├── link-utils.ts           # buildHref, buildActiveClassName, applyLinkA11y, navigateWithHash, resolveLinkTarget, shallowEqual, areLinkPropsEqual, shouldNavigate, targetsAnotherContext, anchorTargetsAnotherContext, isLinkActivation, isInHyperlink, leadsAway, isPropagationStopped
│   ├── route-announcer.ts      # createRouteAnnouncer
│   ├── scroll-container.ts     # resolveContainer, leaveContainer: the box that `scrollContainer` names now, for the two scroll helpers (#3346)
│   ├── scroll-restore.ts       # createScrollRestoration
│   ├── scroll-spy.ts           # createScrollSpy — IntersectionObserver → URL hash (#575)
│   ├── view-transitions.ts     # createViewTransitions
│   ├── direction-tracker.ts    # createDirectionTracker — optional utility, re-exported from src/index.ts (#2587)
│   ├── page-load.ts            # skipPageLoadCommits (#3364), completeHydration — taken by internal/install.ts and components/NavigationAnnouncer.ts (#3234); hasSamePath — one path, without its query and the slash at its end, for the announcer and the two scroll helpers (#3349)
│   └── index.ts
├── internal/                   # Internal helpers (not re-exported)
│   ├── install.ts              # installPages + installScrollRestoration + installScrollSpy + installViewTransitions + installHydrationCompletion — provideRealRouter's initializers; the /ssr functions reach them through provideRealRouter
│   ├── pages.ts                # PAGES — the pages of an application between two routes: one the router has left is paused and keeps its route, and the next one opens behind the announcement. SHOWN — what a RouteView keeps for its content (#2946)
│   ├── PageOutlet.ts           # RouteView's outlet: closes the page that is left in the view's turn, and opens the next one when PAGES lets it (#2946)
│   ├── render.ts               # renderNow — a render the adapter makes itself; injectIsRendered — whether the component or directive that asks has been rendered (#3447)
│   ├── subscribeSourceToSignal.ts  # subscribe → setState → cleanup pattern (RealLink, RealLinkActive; RouteView subscribes inline so it can call `detectChanges()`)
│   └── createStableParams.ts   # shallowEqual content-stabilization for routeParams (RealLink, RealLinkActive) — #988
├── tokens.ts                   # ROUTER, NAVIGATOR, ROUTE InjectionTokens (leaf module — providers.ts re-exports them; declaring them in providers formed a value cycle with internal/install.ts, #1525)
├── providers.ts                # provideRealRouter (re-exports the tokens from ./tokens)
├── sourceToSignal.ts           # RouterSource → Signal bridge
├── types.ts                    # RouteSignals, ErrorContext interfaces
├── index.ts                    # Main entry — public exports
└── ssr/                        # /ssr subpath — SSR-feature surface
    ├── public_api.ts           # Public exports
    ├── components/
    │   ├── ClientOnly.ts       # <client-only [fallback]>
    │   ├── ServerOnly.ts       # <server-only>
    │   └── HttpStatusCode.ts   # <http-status-code [code]="N">
    ├── functions/
    │   ├── startServerRouter.ts    # The server render's router, started before Angular creates the application
    │   ├── provideClientRouter.ts  # The browser's router: hydrates from TransferState or starts at the address
    │   ├── injectDeferred.ts   # Reads state.context.ssrDataDeferred[key]
    │   └── provideHttpStatusSink.ts  # Wires HTTP_STATUS_SINK provider
    ├── internal/
    │   └── handoff.ts          # The TransferState key and the SERVER_ROUTER mark the two functions share
    └── utils/
        └── createHttpStatusSink.ts # HTTP_STATUS_SINK + createHttpStatusSink
```

## Exports

| Export                                                           | Type           | Description                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `provideRealRouter(router, options?)`                            | Provider       | Environment providers for DI. `options.scrollRestoration` enables scroll capture + restoration via `createScrollRestoration`; `options.scrollSpy` enables router-coordinated `IntersectionObserver` URL hash spy via `createScrollSpy` (#575); `options.viewTransitions: true` enables View Transitions API integration via `createViewTransitions`; teardown of all three utilities wired through `DestroyRef`. After the first render it takes the hydration step, `router.completeHydration()` (`installHydrationCompletion`: in `afterNextRender`, #3234). |
| `RealRouterOptions`                                              | Type           | `{ scrollRestoration?: ScrollRestorationOptions; scrollSpy?: ScrollSpyOptions; viewTransitions?: boolean }` — second arg to `provideRealRouter`                                                                                                                                                                                                                                                                  |
| `ScrollRestorationOptions`, `ScrollSpyOptions`                   | Types          | The option bags of `RealRouterOptions`                                                                                                                                                                                                                                                                                                                                                                           |
| `ROUTER`                                                         | InjectionToken | Router instance token                                                                                                                                                                                                                                                                                                                                                                                            |
| `NAVIGATOR`                                                      | InjectionToken | Navigator instance token                                                                                                                                                                                                                                                                                                                                                                                         |
| `ROUTE`                                                          | InjectionToken | Route signals token                                                                                                                                                                                                                                                                                                                                                                                              |
| `injectRouter()`                                                 | Function       | Get router instance                                                                                                                                                                                                                                                                                                                                                                                              |
| `injectNavigator()`                                              | Function       | Get navigator instance                                                                                                                                                                                                                                                                                                                                                                                           |
| `injectRoute()`                                                  | Function       | Subscribe to all route changes                                                                                                                                                                                                                                                                                                                                                                                   |
| `injectRouteNode(name)`                                          | Function       | Subscribe to specific node changes                                                                                                                                                                                                                                                                                                                                                                               |
| `injectRouteUtils()`                                             | Function       | Get route tree utilities                                                                                                                                                                                                                                                                                                                                                                                         |
| `injectRouterTransition()`                                       | Function       | Subscribe to transition state                                                                                                                                                                                                                                                                                                                                                                                    |
| `injectIsActiveRoute(name, params?, search?, options?)`          | Function       | Subscribe to active route state                                                                                                                                                                                                                                                                                                                                                                                  |
| `injectRouteExit(handler, options?)`                             | Function       | Subscribe to leave window (handler captured at injection time)                                                                                                                                                                                                                                                                                                                                                   |
| `injectRouteEnter(handler, options?)`                            | Function       | Fire at mount and on each later navigation (handler captured at injection time)                                                                                                                                                                                                                                                                                                                                                    |
| `RouteView`                                                      | Component      | Declarative route matching                                                                                                                                                                                                                                                                                                                                                                                       |
| `RouterErrorBoundary`                                            | Component      | Navigation error handling                                                                                                                                                                                                                                                                                                                                                                                        |
| `NavigationAnnouncer`                                            | Component      | WCAG announcer: speaks of each new page — another route or another path — and gives the focus to its `<h1>`. A new query or hash says nothing and moves no focus, and a control that the user is changing keeps the focus (#3349). It waits up to a second for that `<h1>` (#3351). It hears the document and the commits of the router outside of Angular's zone, where neither a key press nor a look for the heading asks for a render; `[getAnnouncementText]` runs there, too. Optional `[prefix]` / `[getAnnouncementText]` signal inputs customize the announcement text (parity with `announceNavigation` options on the other adapters); read at each announcement (#3335). Falls back to the default `h1 → title → route-name` chain on empty/throw. |
| `RouteMatch`                                                     | Directive      | Route segment marker (`<ng-template routeMatch="segment">`)                                                                                                                                                                                                                                                                                                                                                      |
| `RouteSelf`                                                      | Directive      | Exact-match slot for the parent `<route-view>`'s node (`<ng-template routeSelf>`). Renders only when the active route name equals the `routeNode` input — useful for "index" content on a node that also has children                                                                                                                                                                                            |
| `RouteNotFound`                                                  | Directive      | Not-found marker — renders when `state.name === UNKNOWN_ROUTE`                                                                                                                                                                                                                                                                                                                                                   |
| `RealLink`                                                       | Directive      | Navigation link directive for `<a>` elements (hash-aware via `[hash]`)                                                                                                                                                                                                                                                                                                                                           |
| `RealLinkActive`                                                 | Directive      | Active route class directive for any element. **Note**: does NOT accept a `hash` or `routeSearch` input — hash-aware active state and the query (search) channel are `RealLink`-only                                                                                                                                                                                                                             |
| `createDirectionTracker(router)` / `DirectionTracker`            | Function / Type | Optional back/forward annotation utility, re-exported from the main entry (#2587). Install it before `usePlugin(browserPlugin)`; `provideRealRouter` does not consume it.                                                                                                                                                                                                                                       |
| `RouteSignals<P>`                                                | Type           | `{ routeState: Signal<RouteSnapshot<P>>; navigator }` — return shape of `injectRouteNode` (nullable `route`)                                                                                                                                                                                                                                                                                                     |
| `ErrorContext`                                                   | Type           | `{ $implicit: RouterError \| Error; resetError: () => void }` — `RouterErrorBoundary` template context                                                                                                                                                                                                                                                                                                           |
| `RouteSnapshot<P>` re-export                                     | Type           | From `@real-router/sources` — emitted by `RouteSignals.routeState()`                                                                                                                                                                                                                                                                                                                                             |
| `RouterTransitionSnapshot` re-export                             | Type           | From `@real-router/sources` — emitted by `injectRouterTransition()`                                                                                                                                                                                                                                                                                                                                              |
| `RouterErrorSnapshot` re-export                                  | Type           | From `@real-router/sources` — error source snapshot                                                                                                                                                                                                                                                                                                                                                              |
| `Navigator` re-export                                            | Type           | From `@real-router/core` — read-only navigation surface                                                                                                                                                                                                                                                                                                                                                          |
| `RouteUtils` re-export                                           | Type           | From `@real-router/route-utils` — returned by `injectRouteUtils()`                                                                                                                                                                                                                                                                                                                                               |
| `RouteExitContext`, `RouteExitHandler`, `UseRouteExitOptions`    | Types          | Types associated with `injectRouteExit`                                                                                                                                                                                                                                                                                                                                                                          |
| `RouteEnterContext`, `RouteEnterHandler`, `UseRouteEnterOptions` | Types          | Types associated with `injectRouteEnter`                                                                                                                                                                                                                                                                                                                                                                         |

## Published shape — what `attw` reports, and why (#2155)

`lint:types` is `attw --pack . --ignore-rules no-resolution cjs-resolves-to-esm`,
run under attw's default **`strict`** profile — the same profile `tsdown.base.ts`
pins for the tsdown-built packages, so this package is held to one
standard with the rest. The two ignored rules cover findings that are the shape
of an ESM-only Angular library rather than defects; `@angular/router` reports
the same two:

| row               | here                         | `@angular/router`            |
| ----------------- | ---------------------------- | ---------------------------- |
| node10            | 💀 Resolution failed         | 💀 on its `/upgrade` subpath |
| node16 (from CJS) | ⚠️ ESM (dynamic import only) | ⚠️ same                      |
| node16 (from ESM) | 🟢 (ESM)                     | 🟢 (ESM)                     |
| bundler           | 🟢                           | 🟢                           |

⚠ **The declarations are `.d.mts`, never `.d.ts`.** The manifest is
`"type": "commonjs"`, so a `.d.ts` reads as CommonJS beside the `.mjs` it
describes, and attw reports `🎭 Masquerading as CJS`.

⚠ **No `package.json` goes under `dist/`.** The `/ssr` bundle imports the main
entry by the package's name. In this workspace that resolves through the
`exports` of the nearest manifest, which is this package's own.

`files` is `["dist"]`: the tarball carries the build, the README and the
license, and no sources (#2628).

⚠ **Compare `dist` before and after an Angular major or a tsdown bump**
(`diff -r` over the two builds). `ngc` writes the partial declarations; the
layout and the bundling are `tsdown.config.mts`'s, and no check compares them
with the Angular Package Format.

⚠ **The source manifest deliberately stays `"type": "commonjs"`.** Flipping it
costs 419 `tsc` errors across 87 files (measured 2026-09-30), because every relative import in `src/`
and `tests/` becomes an ESM specifier under `moduleResolution: NodeNext`.
The published shape and the source tree's module format are different questions.

⚠ **An `--ignore-rules` entry is package-wide** — it also hides a FUTURE finding
under the same rule. That is the price of the two rows above, not a blanket pass.

## Functions

| Function                                                | Returns                                                                                                                                                   | Reactive?                            |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `injectRouter()`                                        | `Router`                                                                                                                                                  | Never                                |
| `injectNavigator()`                                     | `Navigator`                                                                                                                                               | Never                                |
| `injectRoute()`                                         | `RouteSignals`                                                                                                                                            | routeState on every navigation       |
| `injectRouteNode(name)`                                 | `RouteSignals`                                                                                                                                            | Only when node activates/deactivates |
| `injectRouteUtils()`                                    | `RouteUtils`                                                                                                                                              | Never                                |
| `injectRouterTransition()`                              | `Signal<RouterTransitionSnapshot>`                                                                                                                        | On transition start/end              |
| `injectIsActiveRoute(name, params?, search?, options?)` | `Signal<boolean>`                                                                                                                                         | On active state change               |
| `injectRouteExit(handler, options?)`                    | `void` — wraps `router.subscribeLeave` with abort + same-route guards (handler captured at injection time, cleanup via `DestroyRef`)                      | Never                                |
| `injectRouteEnter(handler, options?)`                   | `void` — fires at mount and on each later navigation while mounted, via `injectRoute()` + `effect()` (handler captured at injection time, cleanup via injection-context `DestroyRef`) | Never                                |

## SSR-feature surface — `@real-router/angular/ssr`

All SSR-aware components and SSR functions live at the `/ssr` subpath
(an entry point of its own); `src/ssr/public_api.ts` holds the list:

| Export                           | Kind           | Purpose                                                                                                                                                                                                                    |
| -------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `startServerRouter(context, setup)` | function | In `main.server.ts`, before `bootstrapApplication`: starts the render's router — a clone of `setup.baseRouter` — and resolves to the `ApplicationConfig` that provides it, to merge into the server's configuration. See "SSR Support". |
| `provideClientRouter(setup)` | function | In `main.ts`: provides the browser's router — a clone of `setup.baseRouter` — hydrated from the server's state in `TransferState`, or started at the browser's address. Throws when the application also has `startServerRouter`'s configuration, or a `REQUEST`. See "SSR Support". |
| `ServerRouterSetup<TDeps>`, `ServerRenderContext` | type | `startServerRouter`'s `setup` — `{ baseRouter, plugins?, deps? }`, where `deps(request)` gets the render's `Request`, or `null` in a render without one — and its `context`, `{ platformRef }`, which Angular's `BootstrapContext` satisfies |
| `ClientRouterSetup<TDeps>` | type | `provideClientRouter`'s `setup` — `{ baseRouter, plugins?, deps? }`, `deps` a value, plus the `RealRouterOptions` of `provideRealRouter` |
| `<client-only>`                  | component      | Server emits `[fallback]` TemplateRef; client swaps to projected children after `afterNextRender`. For browser-API consumers (`window`/`document`), ad slots, dynamic widgets.                                             |
| `<server-only>`                  | component      | Symmetric inverse: server emits projected children; client swaps to `[fallback]` after the first browser render. For SEO-only meta strips, zero-JS sections inside an otherwise-hydrated page.                             |
| `<http-status-code [code]="N"/>` | component      | Render-time HTTP status declaration. Writes `code` to the optionally injected `HTTP_STATUS_SINK` in `ngOnInit` (after the input binding fires) and renders nothing. Last write wins. No-op when no provider is registered. |
| `injectDeferred<T>(key)`         | function       | Reads `state.context.ssrDataDeferred[key]` (published by `defer()` in `@real-router/ssr-data-plugin`). Returns `Signal<T \| undefined>` that updates when the promise settles.                                             |
| `provideHttpStatusSink(sink)`    | function       | Environment providers helper that wires `HTTP_STATUS_SINK` for the request-scoped sink. Equivalent to `{ provide: HTTP_STATUS_SINK, useValue: sink }`.                                                                     |
| `HTTP_STATUS_SINK`               | InjectionToken | DI token for the request-scoped `HttpStatusSink`. Inject with `{ optional: true }` on the client side.                                                                                                                     |
| `createHttpStatusSink()`         | utility        | Returns a fresh `HttpStatusSink` (`{ code: number \| undefined }`) — construct one per request, read `sink.code` after the SSR render pass to apply to the response.                                                       |

```html
<ng-template #loadingTpl>
  <span>Loading…</span>
</ng-template>

<client-only [fallback]="loadingTpl">
  <browser-api-widget />
</client-only>

<server-only>
  <seo-meta-strip />
</server-only>

<!-- Render-time HTTP status decision -->
<http-status-code [code]="404" />
```

With `AngularNodeAppEngine` the server hands each request's sink to `handle(req, { httpStatusSink })` as its request context, and the application's configuration provides `HTTP_STATUS_SINK` from `REQUEST_CONTEXT`: the docblock of `HTTP_STATUS_SINK` shows the two halves, and `examples/web/angular/ssr-examples/ssr` runs them. `provideHttpStatusSink(sink)` is for a render whose sink exists where its configuration is built.

```ts
import { injectDeferred } from "@real-router/angular/ssr";

@Component({
  template: `
    @if (reviews()) {
      <ul>
        @for (r of reviews(); track r.id) {
          <li>{{ r.author }}</li>
        }
      </ul>
    } @else {
      <p>Loading reviews…</p>
    }
  `,
})
export class Reviews {
  readonly reviews = injectDeferred<Review[]>("reviews");
}
```

**Implementation notes:**

- `<client-only>`/`<server-only>`: `signal(false)` + `afterNextRender(() => mounted.set(true))`. `afterNextRender` is a no-op on the server (Angular runtime guarantees), so SSR emits the SSR-side branch — projected children for `<server-only>`, the bound `[fallback]` `TemplateRef` for `<client-only>`. After the first browser render the signal flips and the `@if` branch swaps.
- `<http-status-code>`: writes to `inject(HTTP_STATUS_SINK, { optional: true })` in `ngOnInit` (after the input binding has fired). `code` is declared as optional `input<number>()` rather than `input.required<number>()` to keep the JIT/TestBed test path safe (`NG0950` would fire under JIT signal-input limitations) — the body skips the write when the value is `undefined`. Loader-driven errors (`LoaderNotFound` → 404, `LoaderRedirect` → 30x) keep working as before; this component covers render-time decisions only.
- **Asymmetric Angular**: no `<Await>` / `<Streamed>` adapter components. Angular has no native `<Suspense>` / `use(promise)` analogue, so `injectDeferred()` returns a `Signal<T | undefined>` (starts undefined, updates on settle) instead. Compose with `@if (signal()) { … } @else { … }`, the `async` pipe (`from(deferredPromise)`), or native `@defer` blocks for chunk-level lazy hydration.
- Built in one pass with the main entry, into `dist/fesm2022/real-router-angular-ssr.mjs` + `dist/types/real-router-angular-ssr.d.mts`. `tsdown.config.mts` takes the entry points from the `exports` of `package.json` and names each file after its `default` target. A new entry point also goes into `files` of `tsconfig.lib.json`: the build fails without it.
- The sources sit in `src/ssr/` so that every list naming the package's code reaches them; check 6 of `pnpm lint:coverage-scope` fails code outside `src/` (#2627).

## Gotchas

### `injectRouteExit` / `injectRouteEnter` Handler Is Captured At Injection Time

Angular `inject*` functions run **once** during component construction — the
`handler` argument is captured in closure at the call site and is **not
reactive**. Replacing the handler reference between renders has no effect
(there are no renders in the React/Vue sense). The common Angular pattern is
to pass a class method (or arrow-property) — its identity is stable across
change detection. To vary behavior over time, read signals **inside** the
handler body:

```ts
@Component({ ... })
class FormComponent {
  private draft = signal<Draft | null>(null);

  constructor() {
    injectRouteExit(async ({ signal }) => {
      const current = this.draft();
      if (current) await this.api.save(current, { signal });
    });
  }
}
```

Same applies to `injectRouteEnter`. This contrasts with React/Preact, where
`useRouteExit` keeps a `handlerRef` that's updated on every render.

### `injectRouteExit` Waits For The Component To Be Rendered (#3447)

An exit handler reads the page: an element, a `viewChild()`. So the listener asks first
whether the component or directive has been rendered; the rule is the docblock of
`injectRouteExit`. `injectIsRendered()` in `src/internal/render.ts` learns of the render
in three ways, since no one of them covers all:

1. **The adapter's own render.** `RouteView` and the route readers render in the task of
   the navigation (#1466), and Angular calls no `afterNextRender()` for that. So the
   adapter renders through `renderNow()`, which marks the render. An `effect()` of the
   component notes the mark as the render reaches it, and the component is rendered when
   that render is over. A plain `detectChanges()` in the adapter leaves no mark.
2. **Angular's own pass**, through `afterNextRender()`. It takes the first phase,
   `earlyRead`, because a page may navigate from an `afterNextRender()` of its own.
3. **A timer**, for a component that stays on the page while an error, or a `detach()`
   above it, keeps it from both. It asks whether the element is on the page. It is set
   below the `effect()`, whose creation asks Angular for a pass, for that pass to come
   first, and outside of Angular's zone, where every hook would cost one pass more.

A component and a directive have both a `ChangeDetectorRef` and an `ElementRef`. Any
other context, a root service or an initializer, has nothing to render, and neither has a
class that a test makes without an application, where there is no `NgZone`. The handler
hears every leave from the call on there, on the server too.

What this does not cover:

- **A component that the application renders with a `detectChanges()` of its own**, and
  one that calls `injectRouteExit` when it is already on the page. Each is heard from
  Angular's next pass or the next task on, whichever comes first.
- **A handler that reads `viewChild.required()` after an error on its page.** The element
  of the page is there, the query may have no answer, and the handler throws `NG0951`.
- **A test that has not rendered the component.** `fixture.detectChanges()` renders it.
  Under ZoneJS `await fixture.whenStable()` alone does not.

The cells: `tests/aot/exit-of-a-page-not-shown-3447.aot.test.ts`, and
`tests/functional/injectRouteExit.test.ts` for the class of a component that a test makes
alone.

### Synchronous `router.navigate()` inside an `injectRouteExit` handler throws `REENTRANT_NAVIGATION`

An `injectRouteExit` exit handler runs as a transition-event listener — it is
forwarded into `router.subscribeLeave` with no isolation. Core bans a
**synchronous** `router.navigate()` (and `navigateToDefault` / `navigateToState`
/ `navigateToNotFound`) called from inside such a listener: it throws
`RouterError(REENTRANT_NAVIGATION)` at the facade (#1030–#1035), so a redirect
written straight into the handler body tears the exit down instead of navigating.
**Defer it** out of the listener call stack — wrap in `queueMicrotask(...)`, or
`await` anything first (any `await` / `.then` moves the call off the listener
stack, where navigation is allowed):

```ts
injectRouteExit(({ nextRoute }) => {
  if (nextRoute.name === "checkout" && !isAuthed()) {
    // WRONG — throws REENTRANT_NAVIGATION (synchronous, inside the listener):
    //   router.navigate("login");
    queueMicrotask(() => router.navigate("login")); // CORRECT — deferred
  }
});
```

An `injectRouteEnter` handler runs in an effect. In a page that the navigation opens
`router.navigate()` works there. A component that stays on the screen, a layout or a
page whose `id` has changed, runs its effects while the router announces the
navigation, and the call throws there as it does in an exit handler: defer it as well.

### injectRoute throws when route is undefined

`injectRoute()` returns `{ navigator, routeState: Signal<{route: State<P>; previousRoute?: State}> }` —
`route` inside the snapshot is **non-nullable**. The function throws while
the router shows no page: before the first one opens, and after a stop or a
dispose. `injectRouteNode(name)` keeps its nullable `route` — node
inactivity is a legitimate business state, not a lifecycle error.

```ts
// Unnecessary — `route` is never undefined here:
const route = injectRoute<{ id: string }>();
const id = computed(() => route.routeState().route?.params.id ?? "fallback");

// Correct:
const route = injectRoute<{ id: string }>();
const id = computed(() => route.routeState().route.params.id);
```

### Typed route params via generic

`injectRoute<P>()` and `RouteSignals<P>` accept an optional generic so `routeState().route.params` is typed without `as` casts. Runtime is unchanged — the cast happens once inside the function. The generic types the **path** channel only — the query channel (`route.search`) keeps its own `SearchParams` shape from `@real-router/core` regardless of `P` (RFC-4 M2, #1548).

```typescript
type RouteParams = { slug: string } & Params;

const route = injectRoute<RouteParams>();
const slug = route.routeState().route.params.slug; // typed as string
const q = route.routeState().route.search.q; // query channel — ParamValue, not generic-typed
```

### RouteView uses `routeNode` alias for `nodeName` input

The `nodeName` property collides with `HTMLElement.nodeName` (read-only). Angular's template binding would fail. The input is aliased as `routeNode`:

```html
<route-view [routeNode]="''">
  <ng-template routeMatch="home">...</ng-template>
</route-view>
```

### JIT mode limitations

Angular 22 JIT mode (used in TestBed without the Angular Vite plugin) does not support signal-based `input()` in template bindings, and `contentChildren()` queries never populate. This affects component/directive testing in the default **jit** vitest project. Paths that require real template compilation are covered by the **aot** vitest project (`tests/aot/**`, compiled by `@analogjs/vite-plugin-angular`) — see "Coverage Ceiling → AOT test project" below.

### sourceToSignal requires injection context

`sourceToSignal` calls `inject(DestroyRef)` internally. Must be called within a constructor, field initializer, or `runInInjectionContext`.

### sourceToSignal unsubscribes and never destroys the source

`sourceToSignal` registers the source's unsubscribe on `DestroyRef.onDestroy` and never calls `source.destroy()`. Every source it is handed is cached — shared by the other consumers, its `destroy()` a no-op — or lazy, its router subscription ending with its last listener. `PAGES` (the source behind `ROUTE`), `injectRouteNode`, `RouteView`, the directives' `subscribeSourceToSignal` and `injectRoute`'s sync-commit source tear down the same way, as the other five adapters do.

### RouterErrorBoundary uses createDismissableError

`RouterErrorBoundary` subscribes to `createDismissableError(router)` from `@real-router/sources` via `sourceToSignal`. Dismissal state and `resetError` are integrated in the snapshot — no local `dismissedVersion` signal. Shared across multiple boundaries via WeakMap cache.

### Directives use constructor + `effect()` for input-dependent reactive setup (#630)

`RealLink`, `RealLinkActive`, and `RouteView` create their subscription sources inside `effect(...)` blocks scheduled from the constructor. The effect reads signal inputs in its body, so any change to `[routeName]`, `[routeParams]`, `[routeSearch]`, `[hash]`, `[realLinkActive]`, or `[routeNode]` re-runs the effect → tears down the previous source via `onCleanup` → creates a new one with the current inputs.

Do not move this setup into `ngOnInit`: a one-time read there captures the input values at mount, and the active class then drifts when bindings update ([#630](https://github.com/greydragon888/real-router/issues/630)). The effect's first run is scheduled after the input bindings have been applied, so reading inputs inside the effect is safe at first execution.

Effect cleanup is bound automatically to the host directive's injection-context `DestroyRef` — no explicit `inject(DestroyRef).onDestroy(...)` wiring is required (effects self-register).

**`routeParams` is content-stabilized before the effect reads it (#988).** A signal input compares by `Object.is`, so a binding that hands a fresh object of the same content — a method call in the template, a `@for` refreshed with equal items — would make the effect re-create the cached active-route source (`canonicalJson` cache-key churn + sub/unsub) and re-run `buildHref` for each fresh object. An inline template literal does not: Angular keeps the object of `[routeParams]="{ id: 1 }"` until a value bound inside it changes. `RealLink` / `RealLinkActive` route their `routeParams` through the internal `createStableParams` helper (`computed` + `shallowEqual`), which re-emits a reference-stable value until the param content actually changes — so the source-creation effect and the `href` computed bail on a fresh object of the same content. `[routeSearch]` is read raw: a method that builds a new query object on each pass re-creates the source on each pass. A stable reference (a component field or signal) produces no churn either way; the stabilized params are always content-equal to the input, and the Vue `<Link>` stabilizes the same way. Nested-object param _values_ are compared by reference (`shallowEqual`), so a fresh nested value still re-runs both — bind a stable `signal`/`computed` if it matters.

**Consequence for tests**: full reactive-input verification (e.g., changing `[routeName]="signal()"` on `<a realLink>` and asserting `.active` class re-binds) requires AOT compilation — JIT mode rejects signal-input template bindings with `NG0303`. Use `@analogjs/vite-plugin-angular` or e2e via Playwright against a production-mode example app. `tests/aot/route-params-stability.aot.test.ts` holds the content-stabilization on the real directives: a fresh object of the same content neither re-subscribes the link nor rebuilds its href.

**Re-binding across many distinct keys stays bounded (#766).** Each effect rebuild creates a `createActiveRouteSource` for the new `(name | params | hash)` key. An active-route source connects to the router on its first listener and disconnects when its last one unsubscribes — the bridge's `onCleanup` **is** that last unsubscribe — so a single reused directive re-bound across an unbounded key space (a long virtual list, or `@for` with **track-identity** reuse, where one `<a realLink [routeParams]="item().params">` is re-bound to thousands of param values as the user scrolls) does not accumulate router listeners toward the `EventEmitter` `[router] Listener limit (10000)`. The cache **entry** (a closure) lives as long as the router but holds **no** router subscription without a live listener; simultaneously-live consumers cost one router subscription each, released when the last listener unsubscribes or the router is GC'd. The P3 regression test (`tests/functional/reactive-lifecycle.test.ts`) pins it — one directive cycling 200 distinct `[routeParams]` holds `active ≤ 1` router subscription, not 200. (Content-stabilization, #988 above, is an orthogonal optimization that collapses fresh-object churn when the param _content_ is unchanged.)

### No RxJS

Signal-first approach. No `rxjs` or `@angular/core/rxjs-interop` dependencies.

### RealLink drops the navigation's promise

`RealLink.onClick` calls `navigateWithHash(...).catch(NOOP_CATCH)`, and `navigateWithHash` hands back `router.navigate()`'s own promise with core's handler already attached: a refusal core expects, such as a guard's or a route it cannot find, is silent, any other rejection is logged once as `[router] Unexpected navigation error` whether or not it is caught, and none is left unhandled. `NOOP_CATCH` adds nothing to that, and a handler of the directive's own that logged would print an unexpected rejection twice. Subscribe via `RouterErrorBoundary` or `createDismissableError` / `getErrorSource` (from `@real-router/sources`) to observe failed navigations (rejected guards, missing routes).

### RealLink Does Not Read `defaultPrevented` (#3328)

The links of the other adapters leave alone a click that a handler has called off. `RealLink` opens its route all the same, as Angular's own `RouterLink` does, and before its own `(click)` handlers run: Angular calls `preventDefault()` itself when a `(click)` handler of a template returns `false` or throws, as `(click)="open = false"` does inside a link, and on a click that it replays for a block it has just hydrated (`@defer (hydrate on interaction)`). Either would be taken for a refusal. For a link inside another it goes by a mark of its own: `taken` holds the clicks that have opened a route, and a link around leaves those alone.

A button inside a link keeps it closed with both calls: `$event.preventDefault()` for the browser, which would follow the `href`, and `$event.stopPropagation()` for the directive. The cells of #3328 in `tests/functional/directives.test.ts` and `tests/aot/directives.aot.test.ts` hold both rules.

### RealLink mutates DOM directly, bypassing Angular CD

`RealLink`'s `updateHref()` / `updateActiveClass()` call `this.anchor.setAttribute("href", href)` and `this.anchor.classList.toggle(activeClass, this.isActive())` **directly on the native element** from inside the active-source subscribe callback (the source `createActiveSource` returns — the shared name selector or a cached `createActiveRouteSource`). This bypasses Angular's change detection — there is no template binding for `href` or `class` to invalidate.

**Why this is intentional**:

- The directive owns its host element, so direct DOM writes are scope-safe.
- The `subscribe` callback fires synchronously from `source.updateSnapshot` (see [packages/sources/CLAUDE.md → "Notification flow"](../sources/CLAUDE.md)) — at that point the router state has already updated but Angular has not scheduled a CD pass yet. Writing the attribute synchronously commits the new `href` immediately, with no intermediate "stale" frame.
- Zoneless apps benefit doubly: no microtask roundtrip through Angular's scheduler for a one-attribute write.

**Consequences**:

- `ngOnChanges` / template `[href]` bindings on the same element would conflict — do not double-bind.
- Tests that watch `host.attributes` via Angular's `ComponentRef.changeDetectorRef` will NOT see the update via `fixture.detectChanges()` alone — they must read the DOM attribute directly.
- `prevHref` / `prevActiveClass` instance fields cache the last-written values to skip redundant `setAttribute` / `classList.remove` calls (added per audit §8.2 hot-path optimization).

### RouteView swaps the page in the task of the navigation — bypasses the deferred zoneless CD flush (#1466)

`RouteView`'s route-source subscribe callback calls `this.cdr.detectChanges()` immediately after `this.routeState.set(...)`. The route source notifies **synchronously** from `router.navigate()`, but the template's `[pageOutlet]` binding changes only on a change-detection pass — which zoneless Angular **schedules asynchronously**, an idle gap between the click and the route-DOM commit (`navMsWall` ≫ `navMsTask`). Because the callback fires **outside** Angular's CD (from the click task, via `navigate()`), a local `detectChanges()` there closes the page that is left, and `PageOutlet` opens the next one in a microtask: both in the task of the click, ahead of the next paint. Philosophically identical to the sibling `RealLink` direct-DOM-write above — both commit **in-task** rather than waiting for the scheduler.

- **The next page opens behind the announcement, not in it (#2946).** Core refuses a navigation made while it announces one, and a page may send the visitor on as it opens, from its constructor, `ngOnInit` or an effect. So `PAGES.postpones()` holds the outlets back while a listener of the adapter renders, and they have their turn in a microtask. A page that navigates as it opens is followed by the next one in that microtask too. Angular's own pass opens a page if it comes first, as `fixture.detectChanges()` straight after `navigate()` does. Straight after `navigate()` itself a view that changes its page is empty: `await router.navigate(…)` before reading the DOM.
- **`await router.navigate(…)` waits for the page, not for what the page starts.** The page is made in the microtask ahead of the one the `await` goes on in, so the answer of a mocked request, or a redirect the page puts in `queueMicrotask`, comes behind it. A test that reads what the page loads takes `await fixture.whenStable()`.
- **A listener of the application's that waits for a microtask finds the next page.** `PAGES` asks for the microtask in its own listener, which `provideRealRouter` adds as the application starts (`installPages`), ahead of the services and components of the application. A listener added before `bootstrapApplication`, or by an environment initializer listed ahead of `provideRealRouter`, comes ahead of that one: there, wait for a task or a frame. A listener that waits for nothing reads the page before, or an empty view if it was added behind the view's, and the `document.title` of the page before.
- **What stays on the screen renders inside the announcement.** The listeners render a layout, a page whose `id` has changed and what the `@if` of an application opens themselves, so a synchronous `navigate()` or `navigateToNotFound()` from an effect there throws `REENTRANT_NAVIGATION`: put it in `queueMicrotask(…)`.
- **Initial snapshot is NOT `detectChanges()`d.** The effect's first run applies `source.getSnapshot()` while inside the initial CD, where a re-entrant `detectChanges()` would throw. Only subsequent navigation emissions (which fire from `navigate()`, outside CD) sync-commit.
- **The render now lands in-task**, so CPU-metric sweeps (`wide`/`deep`/`search-param` `navMsTask@N`) tick up a few µs — this is the same render relocating into the measured window, not new work (the deferred flush did it later); real-router stays far ahead of `@angular/router` on all of them.
- **RouteView covers the outlet swap; `injectRoute` / `injectRouteNode` cover the leaf displays.** A component that reads route state via `injectRoute()` and shows it in a template (`{{ params.id }}`, active content, route name) hits the **same** deferred-CD gap — and `RouteView`'s swap doesn't reach it (same-route param change, or a view with no `RouteView` at all). So `injectRoute` / `injectRouteNode` **also** sync-commit their consuming component on route change: they subscribe a route source — a fresh `createRouteSource` per `injectRoute` call (torn down on `DestroyRef`), the cached `createLiveRouteNodeSource` for `injectRouteNode` — and call `detectChanges()` on the consumer's `ChangeDetectorRef` (injected `{ optional: true }` — environment-context usage stays deferred). This is why param-nav (`navMsWall` 0.77 → 0.10, ~8×) and active-links (0.73 → 0.08, ~9×) collapse even though neither is a route-switch. `subscribe` fires on navigations only (not initial), so there's no in-CD setup re-entrancy. `@angular/router` structurally can't match this — its route bindings flow through `@Input` / CD.
- **A navigation made from the constructor of a component is rendered by Angular's own pass (#2946).** Rendered at once, a component would render, and a page be created or destroyed, in the middle of a creation. Angular sets the context of a component for its constructor and for nothing it calls while it renders, so `PAGES.waits()` tells such a navigation by that context, and the listeners of `RouteView` and of the route readers call `markForCheck()` instead of `detectChanges()`: the pass Angular is in, or the next one it schedules, shows the route. Ahead of a scheduled pass a view still changes its page in the microtask. An `HttpInterceptorFn`, the constructor of a root service and `TestBed.runInInjectionContext` run in a context with no component, and a navigation from there is shown as any other.
- **Two pages that send the visitor to each other as they open** come to rest. After thirty redirects in a row no page opens until the next navigation, and an error names the route they stopped at. At the URL the application opens at, Angular ends its own pass first, with NG0103. When one of the two waits first, for an `await` or an `async` guard, nothing counts them, and they go on without end.

### A page being left runs for no other route (#2946)

Angular runs a component's effects on the change detection that reaches its view, and on a navigation the signals of the route change ahead of `RouteView`'s turn. A page the router has left would run its effects for the next page's route, and one that looks its record up would call `navigateToNotFound()` over that page. So between two routes a page that is left stands still and keeps its route. `PAGES` (`src/internal/pages.ts`), one per `provideRealRouter`, sees to it in three steps:

1. **`pause()`, ahead of anything of the adapter's that a navigation changes.** Every listener calls it first, and so does whatever reads the route or shows a page as it is created; it does its work once per router state. An outlet whose view is about to show another template (`nextPage`) detaches its page, so no change detection reaches the page's effects or template, and holds the route (`Page.hold()`): `injectRoute()` and `injectRouteNode()` in the page go on answering with the one the page was shown for.
2. **The view's turn.** `PageOutlet` (`src/internal/PageOutlet.ts`) destroys the page as the view hears of the navigation, and `ngOnDestroy` finds the page's own route. A service of the application follows the router: with a component above the view that reads the route, it tells the next one by then.
3. **`end()`, once a page is gone.** What outlives the page and has kept its signals follows the router again: a request that `ngOnDestroy` aborts, or one whose answer comes late, asks `injectRoute()` whether its record is still the one shown. A component of the page that is still on the screen, in a template the page gave to a toolbar of the layout, is rendered by Angular's own pass in the navigation its page has gone for: the layout drops it in a turn of its own.

`nextPage` reads the node source ahead of the source's turn: `createLiveRouteNodeSource` answers such a read for the state the router is on ([packages/sources/CLAUDE.md](../sources/CLAUDE.md)).

**A component finds its page through `SHOWN`.** Each `<route-view>` provides it, with the page it shows, and a page knows the one around it. A component that reads the route calls `detectChanges()` on itself (#1466), which renders a detached view too, so `createRender` does nothing for a component whose page, or one around it, is left. A `<route-view>` inside such a page keeps what it shows and goes with it.

**A page stays when its view shows it after all**, as with a `[routeNode]` that follows the route, or when the router is back on it ahead of the view's turn. It comes back behind the announcement, as a page opens there: by then every signal of its route has moved on.

**An error in a page keeps nothing else from opening.** What `ngOnDestroy` of a page throws, and what a page throws as it opens behind the announcement, is thrown again in a microtask of its own, as what a listener of the router throws is. The test of an application fails with it, and in a browser `provideBrowserGlobalErrorListeners()` hands it to `ErrorHandler`. A page that threw as it was created is made again once the view has shown another one.

What this does not cover:

- **A page under an `@if` or `@switch` of the application's own.** It can still run for the next page's route when it reads the route from another source than the condition does: `injectRoute()` on a page shown by a condition on `injectRouteNode()`, say. Read both from one, or show the page with `<route-view>`.
- **A handler that navigates in the injection context of its own component**, `runInInjectionContext(this.injector, …)`. Angular does not tell that context from the constructor of the component, so the page stays until Angular's pass and keeps its route: a request that the same handler aborts finds its record current. Call `navigate()` outside the context, or give it the `EnvironmentInjector`.
- **An effect that has not run yet when its page is left.** It does not run: `this.draft.set("")` and `router.navigate("home")` in one task leave nothing that would save the draft. Save it in the handler.
- **A synchronous `navigateToNotFound()` or `navigate()` from a component that stays on the screen**, a page whose `id` has changed among them (`REENTRANT_NAVIGATION`, above). After an `await`, or in `queueMicrotask(…)`, it goes through.

`tests/aot/not-found-from-the-page-2946.aot.test.ts` holds the cells of the missing record, `tests/aot/page-being-left-2946.aot.test.ts` those of the order of things, `tests/aot/page-keeps-its-route-2946.aot.test.ts` those of the page's own route.

### Internal `@@`-prefixed routes are stripped from announcements

`createRouteAnnouncer` filters out route names starting with `@@` (used internally by core for synthetic states like `UNKNOWN_ROUTE`). The announcer falls back to `document.title` or `location.pathname` when the route name is internal.

### `buildHref` asks `buildUrl`, or resolves the route and prints it

`router.buildUrl` is added by a URL plugin (`browser-plugin`, `hash-plugin` or `navigation-plugin`) and adds the base and the hash. Without one, `buildHref` resolves the route through `forwardState` and prints it with `buildPathResolved`, so a `forwardTo` source's href is its target's path. A throw of any step returns `undefined`, with one `console.error`: "is not defined" for a route the tree lacks, "could not be built" and the error for any other. `RealLink` then removes the `href` the anchor had. A router `getPluginApi` refuses, a test double or a `Proxy` over one, is printed by `router.buildPath`, and a throw of that is always "could not be built". **Empty `routeName=""` takes the same path** and logs `Route "" is not defined`. Consumers of `<a realLink>` without a `routeName` input will see this during dev — suppress with default input or guard in host.

### `[realLink hash]` Input (#532)

`hash = input<string | undefined>(undefined)` — URL fragment (decoded, no leading `#`). Tri-state:

- `undefined` (default) — preserves the current `state.context.url.hash` on click.
- `""` — clears the hash.
- `"value"` — sets the hash; click routes through `navigateWithHash`, which adds `force: true, hashChange: true` when the requested hash differs from `state.context.url.hash` and the link points at the page the router shows, so core's `SAME_STATES` does not swallow the click (the rule and its exceptions: `navigateWithHash` in `shared/dom-utils/CLAUDE.md`).

```html
<a realLink [routeName]="'settings'" [hash]="'profile'">Profile</a>
<a realLink [routeName]="'settings'" [hash]="'account'">Account</a>
```

`hash` is a signal input — bind a `signal()`/`computed()` to react to changes. **Active state is hash-aware on `<a realLink [hash]="…">` only** — the directive lights up iff route matches AND `state.context.url.hash` equals the expected fragment. `[realLinkActive]` is the styling-only counterpart and does NOT accept a `hash` input: it tracks the route+params combination without fragment disambiguation. For tab-style UIs where each tab must light up its own active class, prefer `<a realLink [hash]>` (one anchor per tab) over `<li [realLinkActive]>` plus a child `<a realLink>` — the latter cannot tell tabs apart. Under hash-plugin (no `url` context namespace — the documented hash-plugin limitation) a non-empty `hash` never matches, while `hash=""` matches whenever the route does.

### `encodeFragmentInline` is NOT idempotent — DECODED input contract

`buildHref` / `navigateWithHash` accept the `hash` argument as a **decoded** fragment (no leading `#`, no percent-escapes). The internal `encodeFragmentInline` helper runs `encodeURI(hash).replaceAll("#", "%23")` — feeding an already-wire-encoded string back in double-encodes the `%` (e.g. `"a%20b"` → wire `"a%2520b"`). Pinned by `tests/property/buildHref.properties.ts` Invariant 13 (audit §6.2 #1).

### `DestroyRef` one-shot cleanup semantic

`sourceToSignal` registers the unsubscribe once on `DestroyRef.onDestroy`. Calling `signal()` after the destroy is safe — Angular's `DestroyRef` fires its callbacks exactly once, `sourceToSignal` does not re-register on every read, and the signal keeps the last snapshot.

### `TransferState` SSR-state bridge key — internal one-shot

`startServerRouter` writes the SSR-resolved router state to Angular's `TransferState` under the internal key `@real-router/angular:ssrState`, and `provideClientRouter` reads it. On the client, the key is **removed immediately after consumption** (one-shot semantic — parity with `delete window.__SSR_STATE__` used by the other 5 adapters). Do not expect the entry to survive past `provideClientRouter`'s app initializer — subsequent reads return `null`.

### `RouterErrorBoundary.onError.subscribe(...)` is not RxJS

Despite the `subscribe` method name and `output()` source, the boundary's `onError` is an Angular `OutputEmitterRef` — NOT an `Observable`. Calling `.subscribe(callback)` returns an `OutputRefSubscription` (with `unsubscribe`), not an RxJS `Subscription`. The "No RxJS" policy (see the "No RxJS" gotcha above) holds — no `rxjs` import is required to consume `onError`.

### `history.scrollRestoration` setter may throw — defensively caught

`createScrollRestoration` toggles `history.scrollRestoration = "manual"` inside a `try { ... } catch { /* ignore */ }`. Some embedded browsers (older Android WebView, certain JSDOM versions) declare the property non-writable; the setter throws `TypeError`. The catch keeps the rest of the scroll-restore wiring functional and falls back to native browser scroll restoration. The code is `shared/dom-utils/scroll-restore.ts`, and react's `tests/functional/RouterProvider.scroll.test.tsx` pins it.

## Coverage Ceiling — JIT Limitation, not Poor Testing

The coverage thresholds of branches and functions sit below 100% — the values are in `vitest.config.mts` — and they measure angular's own code, the `src/**` glob. The report also takes `shared/dom-utils`, by its real path rather than the `src/dom-utils` symlink, and no threshold of angular's reads it: the `test` task of the `shared` workspace sums it with the other adapters' reports (#2552). The gap is **not untested code**: the ordinary paths run in the jit suite, and the aot project runs every JIT-unreachable one (`RouteView` fallback resolution, `RealLink` / `RealLinkActive` active flips, the href of a bound name, class transitions) with mutation-validated assertions.

What stays untaken is in `RouteView.ts`:

- **The jit copy of one conditional expression**, the `fullSegmentName` of `matchEntries`. The report joins the jit and the aot copy of a file by source position. The two copies end this expression at different columns, so it counts twice, and no jit test reaches it.
- **Three functions the Angular compiler adds for TestBed**, `forwardRef(() => RouteMatch)` and one like it for each of the other two queries. Only an override of `RouteView` calls them.

**Root cause:** signal-based initializer APIs (`input()`, `contentChildren()`, …) only register through a compiler transform. Under Vite's own transform there is no Angular one, so `contentChildren` queries stay empty forever and any `[routeName]="value"` binding to a signal input fails with `NG0303: Can't bind to 'routeName' since it isn't a known property`. AOT compilation is the only way these paths execute.

### AOT test project (`tests/aot/`) — #1512

The package's `vitest.config.mts` declares two `test.projects` in ONE run:

- **`jit`** — every `tests/**/*.test.ts` outside `tests/aot/**`, transpiled by Vite itself. Tests pinning empty-query behavior (`"JIT: notFounds empty"`) belong here and stay valid.
- **`aot`** — only `tests/aot/**`, compiled by `@analogjs/vite-plugin-angular` (full Ivy). Hosts the `RouteView` fallback/duplicate-marker fixtures (K0 canary + S1/S2/M1-M4 from RFC #1439 §5) that are structurally unreachable under JIT. Fixtures asserting populated `contentChildren` live ONLY here — added to the jit project they would fail (empty queries), correctly.

Coverage is a root-only vitest option: both projects merge into one report, so AOT-only hits count toward the thresholds and `RouteView.ts` needs no `/* v8 ignore */`.

Gotchas baked into the setup (RFC `.claude/rfc-1512-aot-unit-coverage-ru.md`):

- **`tsconfig.spec.aot.json` must force `module: ES2022` + `moduleResolution: bundler`.** The analog plugin emits by tsconfig `module`; the root's `NodeNext` + this package's `"type": "commonjs"` produce CJS emit → vitest rejects `require("vitest")`. It is an emit-format issue, solved entirely inside the spec tsconfig.
- **`AOT_SCOPE` keeps the AOT emit down to the fixtures + `RouteView.ts` + `src/directives/`.** `aotScope`, a plugin listed after `angular()`, registers it from its `analog.setup()` hook: `angular()` takes no filter option and drops one passed to it without a word, so only the coverage floors go red. The merged report can count a conditional or logical expression of a file in the list twice, once per project, so the list stays as short as the fixtures allow.
- **The `oxc` option of the aot project is load-bearing, and so is `AOT_SCOPE` in its `exclude`.** The plugin turns Vite's own transform off unless the config sets it, and without it every `.ts` outside `AOT_SCOPE` reaches the module runner as TypeScript. A file the Angular compiler compiles stays out of that transform: the compiler reads it from disk, so behind a pass of Oxc its source map is taken for a map of that pass's output. The coverage of the file then lands on wrong lines, and every test stays green.
- **A line that waits for a bound input is for an aot test**; no jit test reaches it. `RealLink`'s href write waits for none: a URL plugin's `buildUrl` answers a link that names no route, and a jit cell of `directives.test.ts` holds the write.
- **`tests/aot/setup.ts` deliberately does NOT import `@angular/compiler`** — a present JIT compiler could mask a silent AOT-transform failure behind a partial JIT fallback. The K0 canary (`notFounds()` length) fails loudly instead.

**What IS covered:**

- `RouteView` fallback-template resolution (Self/NotFound arms incl. the #1439 first-wins duplicate semantics) — by the **aot project**, mutation-validated (`.at(0)→.at(-1)` REDs exactly {M1, M2})
- `RealLink` / `RealLinkActive` signal-input paths — by the **aot project** (`tests/aot/directives.aot.test.ts`): href from a real `[routeName]` binding, active-flip class toggles via the source subscription (also covering `subscribeSourceToSignal`'s emission callback), the pure-href-refresh early return, and the stale-`activeClassName` removal (mutation-validated: disabling `classList.remove` REDs exactly that fixture)
- Full `provideRealRouter` DI wiring (incl. the scrollSpy initializer), and `startServerRouter` / `provideClientRouter` (incl. the no-`window` start at `"/"`): their three files — the two functions and `src/ssr/internal/handoff.ts` — hold 100 % each, by a per-file glob threshold in `vitest.config.mts`
- `sourceToSignal` bridge, through `injectRouterTransition`, `injectIsActiveRoute` and `RouterErrorBoundary`: the initial snapshot, emissions, and the subscription released on destroy
- All public `inject*` functions with positive and negative cases
- `RouterErrorBoundary` 100% coverage via public API access (`boundary.errorContext()`, `boundary.onError.subscribe()`)
- `src/dom-utils/` — the `shared/dom-utils` symlink: angular's tests run against it, and its report of the dir counts toward the sum the `test` task of the `shared` workspace holds at 100%

**No `v8 ignore` on what stays untaken.** The floors say how much that is.

## SSR Support

Two ways to provide the router. The contract of each function is its docblock; this section holds the wiring.

| API                                                                 | Where                                                         | Use case                                                        |
| ------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------- |
| `provideRealRouter(router)`                                         | `main.ts`                                                     | SPA: a router started before `bootstrapApplication`             |
| `startServerRouter(context, setup)` + `provideClientRouter(setup)` | `main.server.ts` + `main.ts`, from `@real-router/angular/ssr` | Angular SSR and SSG (`@angular/ssr`, `outputMode: "server"`)    |

### Each entry point declares its router

The configuration `main.ts` and `main.server.ts` share provides no router. It provides `provideClientHydration()`: a server render writes hydration data only when its own configuration has the provider, and without that data the browser renders the page again. `main.server.ts` starts each render's router with the server's plugins and dependencies; `main.ts` provides the browser's with the browser's:

```ts
// main.server.ts
import { createBaseRouter } from "./router/createBaseRouter";

const baseRouter = createBaseRouter(); // once, when the module loads

const bootstrap = async (context: BootstrapContext) =>
  bootstrapApplication(
    AppComponent,
    mergeApplicationConfig(
      serverConfig,
      await startServerRouter(context, {
        baseRouter,
        plugins: [ssrDataPluginFactory(loaders)],
        deps: (request) => ({ currentUser: getCurrentUserFromRequest(request) }),
      }),
    ),
    context,
  );

export default bootstrap;
```

```ts
// main.ts
import { createBaseRouter } from "./router/createBaseRouter";

bootstrapApplication(
  AppComponent,
  mergeApplicationConfig(appConfig, {
    providers: [
      provideClientRouter({
        baseRouter: createBaseRouter(),
        plugins: [browserPluginFactory(), ssrDataPluginFactory(loaders)],
        deps: { currentUser: getCurrentUserFromRequest(null) },
      }),
    ],
  }),
);
```

A plugin that touches `window.history` / `window.location` (`browser-plugin`, `navigation-plugin`, `hash-plugin`) goes in `main.ts` only.

### Server: the render of a request

`@angular/ssr` runs the bootstrap function `main.server.ts` exports for every server render, and `startServerRouter` runs inside it, before `bootstrapApplication`:

1. It reads `REQUEST` from `context.platformRef.injector`.
2. Its `signal` already aborted: `RouterError` `CANCELLED` (`errorCodes.TRANSITION_CANCELLED`), and nothing is built — no `deps` call, no clone, no plugin. Angular can destroy the platform of a closed request before a bootstrap function that waited calls `startServerRouter`, and a listener added to a destroyed platform never runs.
3. It clones `baseRouter`: `cloneRouter(baseRouter, deps?.(request), { dependencyOverrides: { abortSignal: request.signal } })`. The request's own `signal` is the router's `abortSignal` dependency, so the base's plugin and guard factories, which the clone runs again, read it too; it replaces an `abortSignal` that `deps` returns.
4. It registers `router.dispose()` on `platformRef.onDestroy`, then applies `setup.plugins`.
5. It starts the router at the request's path and query. While the start runs, the request closing stops the router, and the start rejects with `CANCELLED`. Once the start resolves, the request closing leaves the router's state alone until Angular destroys the platform, and `abortSignal` aborts, so loaders and deferred data learn that the client left.
6. It resolves to an `ApplicationConfig` of three parts: `provideRealRouter(router)`, the internal `SERVER_ROUTER` mark, and a write of `serializeRouterState(state)` to `TransferState`.

**A start that rejects** reaches the server through the bootstrap function, which rejects with it. Angular, not created yet, prints nothing, and the adapter holds no predicate or list of codes. `@angular/ssr` destroys the platform and with it the router, and `AngularNodeAppEngine.handle()` rejects with that value: the server's `.catch` maps its `code` to the response (`examples/web/angular/ssr-examples/ssr/src/server.ts`: `CANNOT_ACTIVATE` → 302, `LOADER_REDIRECT` → its status, `LOADER_NOT_FOUND` → 404, `LOADER_TIMEOUT` → 504). A guard's own redirect rejects nothing (docblock), so the 302 takes a guard that refuses. When the client left, `handle()` rejects with Angular's own `AbortError`, and a `.catch` that returns on `request.signal.aborted` prints nothing.

### Server: the build's renders and `RenderMode.Prerender`

The build's route extraction and app shell, and each `RenderMode.Prerender` page, get no `REQUEST`. The router is cloned with `deps(null)`, starts at `"/"`, and writes nothing to `TransferState`: the CSR shell is served to many addresses. The `ssg` example therefore pre-renders by fetching each URL from the running server. A start that rejects here fails the build.

### Browser

`provideClientRouter(setup)` builds the browser's router when `main.ts` calls it, as its docblock says; `scrollRestoration`, `scrollSpy` and `viewTransitions` in `setup` are `provideRealRouter`'s options. Its app initializer:

- with the server's state in `TransferState` — `hydrateRouter(router, json)`, then removes the key;
- otherwise, under a URL plugin (one that adds `buildUrl`) — `router.start()` without a path: the plugin reads the address, its `base` included;
- otherwise — `router.start()` at `location.pathname + location.search`, or at `"/"` where there is no `window`.

A first page that does not open does not reject the bootstrap (#3294): the router runs, `getState()` is `undefined`, and the application renders over it, or over the page a listener that heard the refusal opened. A refusal the router expects — a guard's, `ROUTE_NOT_FOUND` — writes nothing; any other failure, a guard that threw for one, goes to the router's logger as `[angular] the first page did not open`. ⚠ `injectRoute()` throws while the router shows no page, and with it `injectRouteEnter()` and `injectDeferred()`, so a root component that calls one still fails the bootstrap: read the page there through `injectRouteNode("")`, whose `route` may be `undefined`. The initializer rejects when the router does not run — a payload that does not parse — and when the page did open and its loader failed.

### Configuration errors

| Mistake                                                                     | What happens                                                                                                                                                                                                        |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `provideClientRouter` in the shared configuration, with `startServerRouter` | every server render throws a configuration error that names `main.ts` as its place: the `SERVER_ROUTER` mark raises it                                                                                             |
| `provideClientRouter` in the shared configuration, no `startServerRouter`   | a render with a request throws the same error — `REQUEST` raises it; a build render does not, and nothing is guaranteed there: every build render of the process gets the router created when the module loaded, and its second start rejects |
| the configuration `startServerRouter` resolves to is not merged             | the first render throws: "`<function>` must be used within a provideRealRouter context"                                                                                                                            |

Two applications from one `provideClientRouter` call are not supported: the router is created at the call, so a second bootstrap with the same providers gets a router already started.

### Post-hydration loader skip via TransferState (#599)

The server's state reaches the cross-adapter hydration scratchpad established by #596 through Angular's `TransferState`:

- **Server pass** — `startServerRouter` writes `serializeRouterState(state)` under the internal key `@real-router/angular:ssrState`. Angular's standard SSR pipeline embeds the entry as `<script id="ng-state" type="application/json">…</script>` in the response body: `provideServerRendering()` writes it, and on the client `TransferState` reads it when it is created, with or without `provideClientHydration()`.
- **Client pass** — `provideClientRouter`'s app initializer finds the seeded JSON and calls `hydrateRouter(router, json)` instead of `router.start()`. `hydrateRouter` deposits the parsed state for its start into a scratchpad `@real-router/ssr-utils` owns, and `ssr-data-plugin`'s start interceptor reads it through `getHydrationState(router)` — reusing the server-resolved `state.context.data` without re-invoking the loader on first paint. After the first render the step `provideRealRouter` registers moves the router to the state the address shows, when it is another than the server's (#3234); the plugin answers that navigation from the payload when the payload describes it.
- **No seed** — a page served from the CSR shell, or a CSR-only application — the browser's router starts at the address, as under "Browser" above.

Parity with the other 5 adapters that consume `<script>window.__SSR_STATE__</script>` in their `entry-client.tsx`. The key is internal.

### Examples

| Example                                                                                                     | Demonstrates                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`examples/web/angular/ssr-examples/ssr/`](../../examples/web/angular/ssr-examples/ssr)                     | Classical SSR — Express + AngularNodeAppEngine, a `startServerRouter` router per render, cookie-based DI, auth guards (CANNOT_ACTIVATE → 302 in `server.ts`), nested loaders |
| [`examples/web/angular/ssr-examples/ssr-mixed/`](../../examples/web/angular/ssr-examples/ssr-mixed)         | Mixed SSR/CSR — some routes server-rendered, others CSR-only                                                                                                                     |
| [`examples/web/angular/ssr-examples/ssr-streaming/`](../../examples/web/angular/ssr-examples/ssr-streaming) | Streaming SSR — per-block incremental hydration: Reviews hydrates on interaction, RelatedItems on hover                                                                          |
| [`examples/web/angular/ssr-examples/ssg/`](../../examples/web/angular/ssr-examples/ssg)                     | Static site generation — `getStaticPaths()` + in-process `AngularNodeAppEngine` on build-only port, per-page `<title>` + `<meta>`, `404.html`, `sitemap.xml`                     |

Each example's `e2e/` specs own its scenario count.

The four examples call `startServerRouter` in `main.server.ts` and `provideClientRouter` in `main.ts`; the SPA examples (`basic`, `combined`, `animation-examples/*` and the rest) use `provideRealRouter`.

### Known constraints (documented in example READMEs)

1. **`@angular/router` peer dep with stub wildcard route** is required to satisfy `@angular/ssr`'s URL matching pipeline. Real-Router does the actual app routing via `<route-view>`; `@angular/router` is purely a placeholder. See `ssr/README.md` "What This Demonstrates" (`@angular/router` + `NgRouterStub`).
2. **`security.allowedHosts: ["localhost"]`** required in `angular.json` — Angular 22 SSR rejects unrecognized hosts by default (SSRF prevention).
3. **`server-runner.mjs` Node wrapper** for the runtime examples (every one but `ssg/`) — `outputMode: "server"` produces a `server.mjs` whose `isMainModule` check is fragile across @angular/ssr versions; the wrapper imports `app` from the compiled bundle and explicitly calls `listen()`.
4. **SSG through `renderApplication` takes `renderApplication` and `REQUEST` from the server bundle.** The built `main.server.mjs` carries its own copy of `@angular/core`. When `main.server.ts` re-exports both and each render gets a `REQUEST` for its URL in `platformProviders`, each page renders its own route, and its state reaches `TransferState`. Imported from `node_modules`, `renderApplication` fails with NG0201 (with `@angular/compiler` loaded), with a `REQUEST` and without one: the bundle's bootstrap asks the platform built on the `node_modules` copy for a token of the bundle's copy. A `REQUEST` from `node_modules` is a token `startServerRouter` does not read, so every page renders `"/"`. The `ssg/` example boots `server.mjs` in-process during the build and `fetch`-es each URL instead.
5. **`/admin` without auth returns 302**: the guard's `CANNOT_ACTIVATE` rejects `startServerRouter`, and the `.catch` in `server.ts` answers `nodeResponse.redirect(302, "/")`. **`/nonexistent` returns 404** with the NotFound page: `allowNotFound: true` resolves `UNKNOWN_ROUTE` without throwing, and the page's `<http-status-code [code]="404" />` sets the status.

### See Also

- Tracking issue: [#582](https://github.com/greydragon888/real-router/issues/582)
- ssr-examples follow-up: [#581](https://github.com/greydragon888/real-router/issues/581) (parent)
