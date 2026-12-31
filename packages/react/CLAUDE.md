# @real-router/react

> React bindings with optimal re-render strategies

**Perf bench (CodSpeed):** this adapter's hot-path suite lives centrally, not in-package (the cross-cutting multi-framework harness needs one prebuild + one V8-flag-wrapped process — see `benchmarks/CLAUDE.md`): `benchmarks/adapter-bench/benches/react.bench.mts` + `apps/react.tsx` (benches: navigate-param-swap / navigate-search-active-swap). Run locally: `pnpm -C benchmarks run bench:adapter react`. Design record: IMPLEMENTATION_NOTES "adapter-bench slot".

## Entry Points (Subpath Exports)

Six entry points via `package.json` `exports` — five named subpaths plus a `react-server` condition on the root and `/ssr` exports:

| Entry Point | Import Path                                           | React Version        | Runtime         | Description                                                                                                                                                                                                  |
| ----------- | ----------------------------------------------------- | -------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Main        | `@real-router/react`                                  | React 19.2+          | DOM             | Full client API including `RouteView` with `keepAlive` (React Activity). **No SSR-feature components** — those live at `/ssr`                                                                                |
| SSR         | `@real-router/react/ssr`                              | React 19.2+          | DOM (SSR-aware) | `<ClientOnly>`, `<ServerOnly>`, `<Await>`, `<Streamed>`, `useDeferred`, `<HttpStatusCode>`, `<HttpStatusProvider>`, `createHttpStatusSink` — all components/hooks/utils that participate in the SSR pipeline |
| Legacy      | `@real-router/react/legacy`                           | React 18+            | DOM             | Client API for React 18 (no `RouteView`, no SSR helpers)                                                                                                                                                     |
| Legacy SSR  | `@real-router/react/legacy/ssr`                       | React 18+            | DOM (SSR-aware) | SSR-feature subset for React 18 — same as `/ssr` minus `<Await>` (which depends on React 19's `use(promise)`); includes `<HttpStatusCode>` + `<HttpStatusProvider>` + `createHttpStatusSink`                 |
| Ink         | `@real-router/react/ink`                              | React 19.3+ & Ink 8+ | Terminal        | Hooks + `RouteView` + `InkRouterProvider` + `InkLink`; no `Link`, no `announceNavigation`                                                                                                                    |
| RSC         | `@real-router/react` (under `react-server` condition) | React 19+            | RSC bundler     | **Type-only re-exports** — no client runtime in Server Component bundles. The `/ssr` subpath also resolves to a type-only entry under the same condition                                                     |

**A narrower entry offers what its full entry offers, values and types, except what its platform cannot run** (#3101). `tests/functional/entry-parity.test.ts` lists the exceptions of each pair with the reason: main against `/ink`, `/legacy` and its `react-server` entry, `/ssr` against `/legacy/ssr` and its own. A name added to `index.ts` or `ssr.ts` goes into the narrower entries too, or into their rows there.

```tsx
// React 19.2+ (default — client API)
import { RouterProvider, useRouteNode, Link } from "@real-router/react";

// React 19.2+ — SSR-feature components/hooks
import {
  ClientOnly,
  ServerOnly,
  Await,
  Streamed,
  useDeferred,
} from "@real-router/react/ssr";

// React 18+ — client API
import { RouterProvider, useRouteNode, Link } from "@real-router/react/legacy";

// React 18+ — SSR-feature subset (no <Await>)
import {
  ClientOnly,
  ServerOnly,
  Streamed,
  useDeferred,
} from "@real-router/react/legacy/ssr";

// Terminal UIs via Ink v8+
import {
  InkRouterProvider,
  RouteView,
  InkLink,
} from "@real-router/react/ink";

// Server Component (types only — same import path under `react-server` condition)
import type { Navigator, LinkProps } from "@real-router/react";
import type { AwaitProps, StreamedProps } from "@real-router/react/ssr";
```

### Why split `/ssr`?

Benefits:

- **Type isolation** — server-only prop types don't leak into the client TypeScript context for app code that doesn't touch SSR
- **DX clarity** — `import {…} from '@real-router/react/ssr'` self-documents SSR intent
- **`react-server` condition composition** — `/ssr` has its own type-only RSC entry, so Server Components can import the prop types without pulling client runtime
- **Room for server-render utilities** — `<HttpStatusCode>`, `<HttpStatusProvider>` and `createHttpStatusSink` live in `/ssr`, and further server-render utilities slot in there without re-shaping the main entry

Bundle cost is ≈ 0 thanks to `"sideEffects": false` + tree-shaking — the split is about API surface design, not bytes.

### `react-server` condition entry — what's exposed

Server Components can import **types only** from `@real-router/react`. Hooks, components, and `RouterProvider` are client-only and intentionally excluded from the `react-server` resolution. Re-exported types:

- DOM types: `LinkProps`, `DirectionTracker`
- Hook option/handler types: `UseRouteExitOptions` / `RouteExitContext` / `RouteExitHandler`, `UseRouteEnterOptions` / `RouteEnterContext` / `RouteEnterHandler`
- Component prop types: `RouteViewProps` / `RouteViewMatchProps` / `RouteViewSelfProps` / `RouteViewNotFoundProps`, `RouterErrorBoundaryProps`
- Re-exported from peers: `Navigator` (from `@real-router/core`), `RouterTransitionSnapshot` (from `@real-router/sources`)

Implemented in `src/index.react-server.ts`. Mirrors the thin re-export pattern from [TanStack Router PR #7183](https://github.com/TanStack/router/pull/7183) and `react-router@7.x`. Future server-safe utilities (pure functions without React state) can be added here without breaking the contract. Runtime behavior on Server Component import: empty module — bundler can tree-shake the import statement entirely. **Per-request data fetching uses `@real-router/rsc-server-plugin`** (Variant B `state.context.rsc: ReactNode`), not this entry. See [RSC Integration wiki guide](https://github.com/greydragon888/real-router/wiki/RSC-Integration).

**Architecture:** Flat structure. All shared code lives in `src/`. The `modern/` subfolder holds React 19.2-only components using `<Activity>` API. Entry points are pure re-export files — no duplicated logic.

**Current state:** Hooks use `useContext` and RouterProvider uses `<Context.Provider value>` — React 18-compatible APIs. The main and `/legacy` entries share the hooks, `Link` and `createDirectionTracker`; `/legacy` excludes `RouteView` (which uses React 19.2's `<Activity>` for `keepAlive`). Phase 7 of `scripts/smoke-test-packages.sh` runs the packed `/legacy` entries on React 18.0.0.

### Source Structure

```
src/
├── hooks/                          # Shared hooks (main + /legacy + /ink)
│   ├── useRouter.tsx
│   ├── useRoute.tsx                # Returns RouteHookResult<P> — route is non-nullable
│   ├── useNavigator.tsx
│   ├── useRouteNode.tsx            # Uses cached createRouteNodeSource from @real-router/sources
│   ├── useIsActiveRoute.tsx        # Delegates to shared createActiveSource builder (#1427): default opts + non-empty name → createActiveNameSelector fast path (#1248), else cached createActiveRouteSource; useMemo-wrapped
│   ├── useRouteUtils.tsx
│   ├── useRouterTransition.tsx     # Uses cached getTransitionSource
│   ├── useRouteEnter.tsx           # Fires at mount and on later navigations — delegates guards to createRouteEnterGate (@real-router/sources, #1435)
│   ├── useRouteExit.tsx            # subscribeLeave wrapper: same guards, handler may return Promise; asks the page around it whether it hears (#3375, #3484)
│   └── useDeferred.tsx             # /ssr — reads state.context.ssrDataDeferred[key] (ssr-data-plugin)
├── components/                     # Shared components
│   ├── Link.tsx                    # memo + areLinkPropsEqual; inline onClick (no useCallback)
│   ├── InkLink.tsx                 # /ink — focusable text link via useFocus + useInput
│   ├── InkRouterProvider.tsx       # /ink — composes RouterProviderCore only (DOM-free, #800)
│   ├── RouterErrorBoundary.tsx     # Declarative navigation error handling
│   ├── ClientOnly.tsx              # /ssr — server fallback → client children swap after mount
│   ├── ServerOnly.tsx              # /ssr — symmetric inverse of ClientOnly
│   ├── Streamed.tsx                # /ssr — cross-adapter <Suspense> alias
│   ├── Await.tsx                   # /ssr — React 19.2+ <Await name="key">{(v) => …}</Await>
│   ├── HttpStatusCode.tsx          # /ssr — render-time HTTP status (sink write)
│   ├── HttpStatusProvider.tsx      # /ssr — provides HttpStatusSink via React context
│   └── modern/
│       └── RouteView/              # React 19.2-only, RouteView + keepAlive via Activity
│           ├── index.ts            # Barrel re-exports
│           ├── RouteView.tsx       # RouteViewRoot + compound export (.Match, .Self, .NotFound)
│           ├── Slot.tsx            # Slot, useViewAnswers — the page in a slot: whether it hears a navigation, and whether the view keeps it for a route (#3375, #3484)
│           ├── types.ts            # RouteViewProps, MatchProps, SelfProps, NotFoundProps
│           ├── components.tsx      # Match, Self, NotFound marker components
│           └── helpers.tsx         # collectElements (Children.forEach), buildRenderList, isSegmentMatch, processMatch
├── dom-utils/                      # Shared DOM helpers (symlink → shared/dom-utils/)
│   ├── link-utils.ts               # shouldNavigate, targetsAnotherContext, anchorTargetsAnotherContext, isLinkActivation, isInHyperlink, leadsAway, isPropagationStopped, buildHref, navigateWithHash, resolveLinkTarget, buildActiveClassName, applyLinkA11y, shallowEqual, areLinkPropsEqual
│   ├── route-announcer.ts          # createRouteAnnouncer (WCAG aria-live; waits up to a second for the heading of the page, #3351)
│   ├── scroll-container.ts         # resolveContainer, leaveContainer: the box that `scrollContainer` names now, for the two scroll helpers (#3346)
│   ├── scroll-restore.ts           # createScrollRestoration (opt-in scroll capture + restore)
│   ├── scroll-spy.ts               # createScrollSpy (IntersectionObserver → URL hash, #575)
│   ├── view-transitions.ts         # createViewTransitions (subscribeLeave-based VT integration)
│   ├── direction-tracker.ts        # createDirectionTracker (back/forward annotation)
│   ├── page-load.ts                # skipPageLoadCommits (#3364), completeHydration (#3234); hasSamePath — one path, without its query and the slash at its end, for the announcer and the two scroll helpers (#3349)
│   └── index.ts
├── utils/
│   └── createHttpStatusSink.ts     # /ssr — fresh { code: undefined } sink per request
├── RouterProviderCore.tsx          # DOM-free core: contexts + useSyncExternalStore wiring (#800)
├── RouterProvider.tsx              # DOM-aware wrapper over the core (announcer / scroll / VT effects)
├── context.ts                      # RouterContext, RouteContext, NavigatorContext (createContext<T | null>), and the internal PageContext — the page that a component is on
├── types.ts                        # RouteState, RouteContext, LinkProps (DOM)
├── ink-types.ts                    # InkLinkProps, InkRouterProviderProps (terminal)
├── constants.ts                    # EMPTY_PARAMS, EMPTY_OPTIONS (frozen singletons)
├── index.ts                        # Main entry: client API (React 19.2+)
├── ssr.ts                          # SSR-feature subpath (React 19.2+) — splits from main entry
├── legacy.ts                       # Legacy entry: client API for React 18+
├── legacy.ssr.ts                   # Legacy SSR subpath (React 18+, no <Await>)
├── ink.ts                          # Ink entry: hooks + RouteView + InkRouterProvider + InkLink
├── index.react-server.ts           # RSC type-only entry (root, react-server condition)
└── ssr.react-server.ts             # RSC type-only entry (/ssr, react-server condition)
```

### `MatchProps`

`RouteView.Match` accepts these props:

| Prop        | Type        | Required | Description                                                                 |
| ----------- | ----------- | -------- | --------------------------------------------------------------------------- |
| `segment`   | `string`    | Yes      | Route segment to match                                                      |
| `exact`     | `boolean`   | No       | Exact match only — no descendants. Defaults to `false`.                     |
| `keepAlive` | `boolean`   | No       | Preserve state via React `<Activity>`                                       |
| `fallback`  | `ReactNode` | No       | Shown while children suspend. Wraps children in `<Suspense>` when provided. |

When `fallback` is set, `RouteView.Match` wraps its children in a `<Suspense>` boundary with that fallback. Use this with `React.lazy()` to code-split route components:

```tsx
const LazyDashboard = lazy(() => import("./Dashboard"));

<RouteView.Match segment="dashboard" fallback={<Spinner />}>
  <LazyDashboard />
</RouteView.Match>;
```

### `RouteView.Self` and `RouteView.NotFound`

Three fallback slots compose with `<RouteView.Match>` inside a `<RouteView nodeName="…">`:

| Element                | Fires when                                                                             | Props                                                       | Render position               |
| ---------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------- |
| `<RouteView.Match>`    | Active route segment matches `segment` (or descendant if `exact={false}`)              | `segment` / `exact` / `keepAlive` / `fallback` / `children` | Inline at source position     |
| `<RouteView.Self>`     | Active route name **exactly equals** parent's `nodeName`                               | `fallback` / `children`                                     | Appended after Match elements |
| `<RouteView.NotFound>` | Active route name is `UNKNOWN_ROUTE` (`@@router/UNKNOWN_ROUTE`) AND no Match activated | `children`                                                  | Appended after Match elements |

**Precedence rules** (`buildRenderList` + `appendFallback`):

1. `<Match>` first-wins — duplicate segments short-circuit via `processMatch.alreadyActive`. Subsequent `<Match>` with the same segment are not rendered.
2. `<Self>` and `<NotFound>` are both first-wins — only the first `<RouteView.Self>` (resp. first `<RouteView.NotFound>`) contributes; subsequent duplicates are ignored. `recordFallback` guards each with its own `selfFound` / `notFoundFound` flag (#1220).
3. An activating `<Match>` suppresses both `<Self>` and `<NotFound>` from the render output.
4. When no `<Match>` activates: `<NotFound>` wins over `<Self>` if both would fire (occurs only when `nodeName === UNKNOWN_ROUTE`, as on a 404 in the view of rule 5).
5. On a 404 no `<Match>` activates, whatever the `nodeName`: a view that follows the section the router is in, `nodeName={route.name.split(".")[0]}`, shows its `<NotFound>`, or its `<Self>` when it has none.

```tsx
<RouteView nodeName="users">
  <RouteView.Self>
    <UsersIndex /> {/* route name === "users" → renders */}
  </RouteView.Self>
  <RouteView.Match segment="profile">
    <UserProfile /> {/* "users.profile" and descendants → renders */}
  </RouteView.Match>
  <RouteView.NotFound>
    <NotFoundPage /> {/* UNKNOWN_ROUTE → renders */}
  </RouteView.NotFound>
</RouteView>
```

Property-based tests for the pipeline live in `tests/property/routeView.pipeline.properties.ts` (issue #626); that file owns the invariant list — source-order preservation, first-match-wins, first-Self / first-NotFound wins, NotFound ahead of Self, activeMatchFound suppression and keepAlive sticky activation among them.

### Build (tsdown)

`tsdown.config.mts` declares seven entries — `index`, `legacy`, `ink`, `ssr`, `legacy.ssr`, `index.react-server`, `ssr.react-server` — and emits code common to several entries as shared chunks:

```
dist/
├── esm/   # <entry>.mjs + <entry>.d.mts for every entry, plus the shared chunks
└── cjs/   # <entry>.js + <entry>.d.ts for every entry — ink.js included, which no export condition reaches (see "Ink entry constraints")
```

## Architecture

**Triple Context Pattern:**

- `RouterContext` - Raw router instance (imperative calls)
- `NavigatorContext` - Navigator (stable ref, derived from router)
- `RouteContext` - Navigator + current route + previous route (reactive): `{ navigator: Navigator } & RouteState`

`PageContext` is internal: the page that a component is on, for `useRouteExit`. `RouterProviderCore` gives the root around all the views, and each `<RouteView>` gives the page in each of its slots. A navigation does not change the value, so it renders nothing.

**Subscription Layer:** Hooks use `@real-router/sources` (`createRouteSource`, `createRouteNodeSource`, `createActiveSource`, `getTransitionSource`, `createDismissableError`) for reactive state subscriptions via `useSyncExternalStore` (React 18+).

**DOM commit timing (important for user-code listeners):** `useSyncExternalStore`'s `onStoreChange` is invoked synchronously from `router.subscribe` → `source.updateSnapshot`, but the React rerender + DOM commit are **scheduled** by React's scheduler, not performed synchronously. A `router.subscribe` callback registered alongside `RouterProvider` sees the new router state but the **old DOM**. See `@real-router/sources` CLAUDE.md, section "Notification flow and framework commit timing" for details. For View Transitions or other post-commit work, use `subscribeLeave` (awaited) to capture DOM before commit, not `subscribe`.

## RouterProvider Props

| Prop                 | Type                               | Default     | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------- | ---------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `router`             | `Router`                           | —           | Router instance (required)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `children`           | `ReactNode`                        | —           | Subtree that consumes router context (required — provider would be useless without descendants)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `announceNavigation` | `boolean \| RouteAnnouncerOptions` | `false`     | Enable WCAG-compliant screen reader announcements of each new page — another route or another path — via `aria-live` region, and give the focus to its `<h1>`. A new query or hash says nothing and moves no focus, and a control that the user is changing keeps the focus (#3349). `true` = defaults; pass `{ prefix?, getAnnouncementText? }` to customize the announced text (falls back to the default h1 → title → route-name chain when the callback returns empty or throws)                                                                                                                                                                                                                                                       |
| `scrollRestoration`  | `ScrollRestorationOptions`         | `undefined` | Opt into scroll capture + restoration. `undefined` = off. See [Scroll Restoration](https://github.com/greydragon888/real-router/wiki/Scroll-Restoration)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `scrollSpy`          | `ScrollSpyOptions`                 | `undefined` | Opt into router-coordinated `IntersectionObserver`-driven URL hash spy (#575). Tracks the topmost visible anchor inside the configured scroll container and emits `router.navigate(state.name, state.params, state.search, { hash, replace: true, force: true, hashChange: true })` — both channels of the current state, so the query survives the hash move (opts at position 4, RFC-4 M2 / #1548). What is current before the first scroll of the reader: the header of `dom-utils/scroll-spy.ts` (#3369, #3370). Required: `{ selector: string }` (CSS selector for anchors). Optional `rootMargin`, `scrollContainer`. `undefined` / empty `selector` = off. Requires `browser-plugin` or `navigation-plugin` (hash-plugin / memory-plugin → warn-once + NOOP). See [Scroll Spy guide](https://github.com/greydragon888/real-router/wiki/Scroll-Spy) |
| `viewTransitions`    | `boolean`                          | `false`     | Opt into View Transitions API integration via `createViewTransitions` utility. No-op on SSR and browsers without `document.startViewTransition`. CSS customization via `::view-transition-*` pseudo-elements                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

The announcer asks for `prefix` and `getAnnouncementText`, and the scroll restoration and the scroll spy for `scrollContainer`, when they need them (#3335, #3346). `latestRef` holds what the last commit gave, and they read it, so a new function takes effect without a dependency and without a new helper. An effect on `scrollSpy` tells the spy that the options are others, `askContainer()`: a state that names another box makes no event that the spy hears.

## Hooks

| Hook                               | Purpose                                                                                                                                                                                                                                                                                                                                   | Re-renders                     |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `useRouter()`                      | Get router instance                                                                                                                                                                                                                                                                                                                       | Never                          |
| `useNavigator()`                   | Get Navigator (stable ref) — exposes navigate, subscribe, subscribeLeave, isLeaveApproved, and more                                                                                                                                                                                                                                       | Never                          |
| `useRoute()`                       | Get route state                                                                                                                                                                                                                                                                                                                           | Every navigation               |
| `useRouteNode(name)`               | Subscribe to specific node                                                                                                                                                                                                                                                                                                                | Only when node active/inactive |
| `useRouteUtils()`                  | Get RouteUtils instance                                                                                                                                                                                                                                                                                                                   | Never                          |
| `useRouterTransition()`            | Track transition lifecycle — `{ isTransitioning, isLeaveApproved, toRoute, fromRoute }`                                                                                                                                                                                                                                                   | On transition start/end        |
| `useRouteExit(handler, options?)`  | Wrap `router.subscribeLeave` with reentrant abort pre-check, same-route skip, latest-handler ref. A page that React has removed does not run it, nor does a page of a `<RouteView>` that the router or the view has moved on from. Handler can return `Promise` — router blocks on it. Returns `void`.                                                                                                                                                                     | Never                          |
| `useRouteEnter(handler, options?)` | Fire `handler` at mount and on each later navigation while mounted, with `{ route, previousRoute }`. Skip-initial / skip-same-route / StrictMode-immune — guards delegated to the shared `createRouteEnterGate` (`@real-router/sources`, #1435); the gate is held via `useState`'s lazy initializer so its dedupe survives StrictMode effect re-runs. Returns `void`. | Never                          |

> The main entry, `/legacy` and `/ink` export all of them.

## Promise-Based Navigation

Link uses fire-and-forget navigation through `navigateWithHash` (from `dom-utils/link-utils`), which hands back `router.navigate()`'s own promise with core's handler already attached: an expected refusal is silent, any other rejection is logged once as `[router] Unexpected navigation error` whether or not it is caught, and none is left unhandled. The `.catch(() => {})` adds nothing to that, and a handler of the adapter's own that logged would print an unexpected rejection twice:

```typescript
navigateWithHash(router, name, paramsForNav, search, hash, routeOptions).catch(() => {});
```

For per-navigation result handling, call `router.navigate()` in an `onClick` handler:

```typescript
const handleClick = async () => {
  try {
    await router.navigate("checkout");
  } catch (err) {
    console.error(err);
  }
};
```

## Error Handling

`RouterErrorBoundary` provides declarative error handling for navigation errors.
Shows fallback alongside children (Fragment). Auto-resets on `TRANSITION_SUCCESS`.

- `fallback: (error: RouterError | Error, resetError: () => void) => ReactNode` — required
- `onError?: (error, toRoute, fromRoute) => void` — side-effects (logging)
- Subscribes to `createDismissableError(router)` from `@real-router/sources` via `useSyncExternalStore` — shared dismissal source, no local hook
- Source cached via `WeakMap<Router, RouterSource>` — shared across multiple boundaries
- `resetError` uses `version` counter (not reference equality) — safe with cached error singletons

**Scope:** All boundaries see the same error (global router events, no per-Link scoping).

## SSR-feature surface — `@real-router/react/ssr`

All SSR-aware components and hooks live at the `/ssr` subpath. Eight exports total:

| Export                                        | Kind      | Purpose                                                                                                                                                                                                                                      |
| --------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<ClientOnly fallback={…}>`                   | component | Server emits `fallback` (default `null`); a single `useEffect` post-hydration swaps in `children`. For browser-API consumers (`window`/`document`), ad slots, dynamic widgets.                                                               |
| `<ServerOnly fallback={…}>`                   | component | Symmetric inverse: server emits `children`; client swaps to `fallback` after mount. For SEO-only meta strips, zero-JS sections inside an otherwise-hydrated page.                                                                            |
| `<Streamed fallback={…}>`                     | component | Cross-adapter alias for `<Suspense fallback={…}>` — symmetric naming with SvelteKit `{#await}` / Solid `<Await/>` boundaries.                                                                                                                |
| `<Await<T> name="key">{(value) => …}</Await>` | component | Reads a deferred promise published by `defer({ deferred: { <name>: Promise } })` and hands the resolved value to the render-prop. Wraps `use(useDeferred(name))`. **Not in `/legacy/ssr`** — depends on React 19's `use(promise)`.           |
| `<HttpStatusCode code={N}/>`                  | component | Render-time HTTP status declaration. Writes `code` to the nearest `<HttpStatusProvider>`'s sink during render and returns `null`. Last write wins. No-op without provider.                                                                   |
| `<HttpStatusProvider sink={...}>`             | component | Provides an `HttpStatusSink` to any descendant `<HttpStatusCode />` via React context.                                                                                                                                                       |
| `useDeferred<T>(key)`                         | hook      | Reads `state.context.ssrDataDeferred[key]` published by `ssr-data-plugin`'s `defer()` API. Returns the deferred Promise; combine with `use(promise)` or `<Await>`.                                                                           |
| `createHttpStatusSink()`                      | utility   | Returns a fresh `HttpStatusSink` (`{ code: number \| undefined }`). Construct one per request on the server, pass to `<HttpStatusProvider>`, read `sink.code` after `renderToString`/`renderToReadableStream` to apply to the HTTP response. |

```tsx
import {
  ClientOnly,
  ServerOnly,
  Streamed,
  Await,
  useDeferred,
  HttpStatusCode,
  HttpStatusProvider,
  createHttpStatusSink,
} from "@real-router/react/ssr";

<ClientOnly fallback={<Skeleton />}>
  <BrowserApiWidget />
</ClientOnly>

<ServerOnly>
  <SeoMetaStrip />
</ServerOnly>

// Either form — pick one
<Streamed fallback={<Spinner />}>
  <Await<Review[]> name="reviews">
    {(reviews) => <ReviewList items={reviews} />}
  </Await>
</Streamed>

// or:
<Suspense fallback={<Spinner />}>
  <Reviews />
</Suspense>
function Reviews() {
  const reviews = use(useDeferred<Review[]>("reviews"));
  return <ReviewList items={reviews} />;
}

// Render-time HTTP status decision (NotFound page on a glob `*` route)
function NotFound() {
  return (
    <>
      <HttpStatusCode code={404} />
      <h1>Page not found</h1>
    </>
  );
}

// entry-server.tsx
const sink = createHttpStatusSink();
const html = renderToString(
  <HttpStatusProvider sink={sink}>
    <RouterProvider router={router}>
      <App />
    </RouterProvider>
  </HttpStatusProvider>,
);
response.status(sink.code ?? 200).send(html);
```

**Implementation notes:**

- `<ClientOnly>`/`<ServerOnly>`: `useState(false)` + `useEffect(() => setMounted(true), [])` — the intentional post-hydration re-render is what keeps server HTML identical to client first paint.
- `<Streamed>`: thin `<Suspense>` wrapper — pick `<Streamed>` when you want cross-framework naming alignment, plain `<Suspense>` otherwise. Both produce identical DOM.
- `<Await>` + `useDeferred`: pair with `defer()` from `@real-router/ssr-data-plugin` and `injectDeferredScripts` from `@real-router/ssr-data-plugin/server`. See [packages/ssr-data-plugin/CLAUDE.md](../ssr-data-plugin/CLAUDE.md) for the wire format and the React `ssr-streaming/` example end-to-end.
- `<HttpStatusCode>` writes to `sink.code` during render via `useContext` — last write wins when multiple instances mount. With no `<HttpStatusProvider>` mounted (typical client-side case) it is a silent no-op, so the same component tree hydrates without DOM touches or warnings. Loader-driven errors (`LoaderNotFound` → 404, `LoaderRedirect` → 30x) keep working as before; this component covers render-time decisions only.
- React 18 (`/legacy/ssr`): omits `<Await>` (uses React 19's `use()`). Compose manually with `<Suspense>` + a Suspense-aware data library if you need it on React 18.

**`react-server` condition:** `@real-router/react/ssr` resolves to a type-only entry under the RSC bundler's `react-server` condition (`AwaitProps`, `StreamedProps`, `ClientOnlyProps`, `ServerOnlyProps`, `HttpStatusCodeProps`, `HttpStatusProviderProps`, `HttpStatusSink`). Server Components cannot consume the runtime — these components hold client-only state (`useState`/`useEffect`/`useContext`).

## Gotchas

### useRouter vs useRoute

```typescript
const router = useRouter(); // No re-renders on navigation
const { navigator, route } = useRoute(); // Re-renders on every navigation
```

### useRouteExit / useRouteEnter

Two hooks that wrap the `subscribeLeave` / mount-side route windows with the universal guards baked in (reentrant abort pre-check, same-route skip default, latest-handler ref, StrictMode-dedupe) — the guard logic itself is the shared `createRouteEnterGate` / `createRouteExitGate` from `@real-router/sources` (#1435, #3484), so react keeps only the effect wiring + latest-handler ref. Both ship in the main entry, `/legacy` and `/ink`. `useRouteEnter` reads its route snapshot from `useRoute()`, so it inherits the post-commit timing guarantee; `useRouteExit` reads no snapshot — it registers a `router.subscribeLeave` listener from an effect, and asks the page around it as the navigation leaves.

```tsx
useRouteExit(async ({ signal }) => {
  await api.saveDraft(formState, { signal });
});

useRouteEnter(({ route, previousRoute }) => {
  analytics.track("page_enter", {
    route: route.name,
    from: previousRoute.name,
  });
});
```

`useRouteExit`'s handler can return a `Promise` — the router awaits it before committing the new state. Returning a long-running animation Promise gives router-coordinated exit timing. `useRouteEnter` is fire-and-forget (`void`) and fires after the new component mounts. Both default to `skipSameRoute: true` so query-only navigations (sort/filter) don't trigger.

**No synchronous `navigate()` from a `useRouteExit` handler.** The handler runs inside the transition's leave-dispatch window, so a synchronous `router.navigate(...)` (or `navigateToDefault` / `navigateToState` / `navigateToNotFound`) in the handler body throws `REENTRANT_NAVIGATION` — core bans reentrant navigation from a transition listener (RFC navigation-cancellation-unification §4). To redirect on exit, defer past the sync dispatch: `await` the exit work first, or `queueMicrotask(() => router.navigate(...))`; a navigate issued after the handler's first `await` runs once the transition settles and is allowed. Reach for a `canDeactivate` guard, not `useRouteExit`, when the goal is to _block_ or gate the departure.

**A page that has left does not run its `useRouteExit` handler (#3375).** Its refs are `null`, and a handler that reads one throws and refuses the navigation; one that waits for `animationend` has had it, and holds the router for good. The docblock of `src/hooks/useRouteExit.tsx` says who hears what, and where the hook cannot tell that a page has left. Three mechanisms hold it:

- **React removes the page.** The handler sits in a ref that an insertion effect clears, and React cleans that effect up ahead of the layout effects of the page that opens in the same commit. The subscription, in `useEffect`, goes after them.
- **React keeps the page and hides it.** `useViewAnswers` (`Slot.tsx`) knows which slot the last commit of its view shows, and whether something around the view hides it. The hook asks every view around the page. `replace()` and `navigateToNotFound()` ask no page, so a 404 counts as the route whose place it took until the 404 shows: a page that waits under a fallback has its exit then.
- **React has not shown the next route yet (#3484).** The router commits at once, and React renders later. A redirect from `router.subscribe()` comes in between, and so does a click while the next page loads with no `<Suspense>` around. `RouterProviderCore` marks the route that each commit shows, and `createRouteExitGate` of `@real-router/sources` tells by it that the page on the screen has had its exit.

Do not move the subscription into a layout effect. React cleans those up when a page suspends again under its own `fallback`, and a visitor who leaves it there would lose the draft that the handler saves.

### useRoute throws when route is undefined

`useRoute()` returns `{ navigator, route: State<P>, previousRoute?: State }` —
`route` is **non-nullable**. The hook throws while the router shows no page —
before the first one opens, and after a stop or a dispose — so a consumer never
guards against `undefined`:

```tsx
// Unnecessary — `route` is never undefined here:
const { route } = useRoute<{ id: string }>();
if (!route) return null;
const id = route?.params.id ?? "fallback";

// Correct:
const { route } = useRoute<{ id: string }>();
const id = route.params.id;
```

Throws with `"useRoute called with no active route. Did you forget to await
router.start() before rendering, or is the router stopped/disposed?"`.
`useRouteNode(name)` keeps the nullable shape — `route === undefined` there means
"node inactive", a legitimate business state, not lifecycle misuse.

### Typed route params via generic

`useRoute<P>()` accepts an optional generic to type `route.params` — the path channel (RFC-4 M2 / #1548) — without `as` casts at the call site. The generic is erased at compile time — no runtime change. The cast moves from user code into the hook body, in one place. The generic types `route.params` only; `route.search` (the query channel) has no dedicated generic slot on this hook today and stays typed as the base `SearchParams`.

```typescript
type RouteParams = { id: string; tab: string } & Params;

const { route } = useRoute<RouteParams>();

route.params.id; // typed as string
route.params.tab; // typed as string
```

`RouteContext<P>` also accepts a generic, so consumers can propagate typed params across helpers.

### useRouteNode Semantics

```typescript
useRouteNode(""); // Root - ALL route changes
useRouteNode("users"); // Only "users" and "users.*" routes
```

### previousRoute is Global

```typescript
// Navigation: users.list → items → users.view
useRouteNode("users").previousRoute; // = items (not users.list!)
```

### Object Params and Memoization

`Link` and `InkLink` render again when any of their props changes. For `Link` that includes
the props it hands to its `<a>`: `title`, `aria-*`, `data-*`, handlers. The comparator of their
`memo()`, `areLinkPropsEqual` from `dom-utils`, takes the props from the two objects and compares
them with `Object.is`. The props that hold an object a parent often writes inline are compared by
content: `routeParams`, `routeSearch`, `to`, `routeOptions` and `dangerouslySetInnerHTML`. That is
`shallowEqual` — `Object.is` per key, no JSON serialization, key-order insensitive (iterates one
side's keys, looks up in the other).

```typescript
// Stable reference → Object.is → bail out
const params = useMemo(() => ({ id: 123 }), []);
<Link routeParams={params} />

// Inline object → different ref each render → shallow compare (~40 ns)
// Re-renders only when primitive values actually change
<Link routeParams={{ id: 123 }} />

// BigInt / Symbol / Date / Map values compared via Object.is per key — correct
<Link routeParams={{ id: 1n }} /> // {id: 1n} ≡ {id: 1n} → bail out

// NESTED objects in routeParams — shallowEqual sees different refs → re-render.
// If this matters, stabilize via useMemo (standard React pattern):
const params = useMemo(() => ({ filters: [1, 2] }), [...]);
<Link routeParams={params} />

// The params of an inline `to` are nested, too → re-render
<Link to={{ name: "users.view", params: { id: 123 } }} />

// A new function or object in any other prop → re-render with the parent
<Link routeName="users" onMouseEnter={() => prefetch("users")} />
```

### `<Link hash>` Prop (#532)

`hash?: string` — URL fragment (decoded, no leading `#`). Tri-state:

- `undefined` (default) — preserves the current `state.context.url.hash` on click.
- `""` — clears the hash.
- `"value"` — sets the hash; click routes through `navigateWithHash`, which adds `force: true, hashChange: true` when the requested hash differs from `state.context.url.hash` and the link points at the page the router shows, so core's `SAME_STATES` does not swallow the click (the rule and its exceptions: `navigateWithHash` in `shared/dom-utils/CLAUDE.md`).

**Strictly-decoded (#1211).** The value is a DECODED fragment, encoded verbatim (`encodeURI(s).replace(/#/g, "%23")`) at the URL boundary. Do NOT pass raw `location.hash` (which is percent-encoded) — `hash="a%20b"` is the literal fragment `a%20b` and renders `#a%2520b`, not `#a%20b`. Pass `hash="a b"` for the fragment `a b`. The plugin and the adapter obey the one strict contract, so neither layer tolerates the encoded form.

Active state is hash-aware: when `hash` is set, the Link is active iff route matches AND `state.context.url.hash` equals expected — sibling tab Links (same `routeName`, different `hash`) light up independently. Under hash-plugin (no `url` context namespace — the documented hash-plugin limitation) a non-empty `hash` never matches, while `hash=""` matches whenever the route does.

### activeStrict Meaning

```typescript
// Current route: users.edit
<Link routeName="users" activeStrict={false} /> // Active (ancestor)
<Link routeName="users" activeStrict={true} />  // NOT active (not exact)
```

### ignoreQueryParams Default

```typescript
// Default: query params don't affect active state
<Link routeName="users" /> // Active even if ?page=2 differs

// For pagination links:
<Link routeName="users" ignoreQueryParams={false} />
```

### `routeSearch` Prop (#1548)

`routeSearch?: SearchParams` — the query (search) channel of the path/query split
(RFC-4 M2), parallel to `routeParams`. Feeds the URL query string on click and in
`href` (passed to `buildUrl` / `buildPath` at position 3), and — paired with
`ignoreQueryParams={false}` — the active-state check.

```tsx
// Pagination link with an explicit query channel; active only on ?page=2
<Link routeName="users" routeSearch={{ page: "2" }} ignoreQueryParams={false} />
```

`routeSearch` is the only channel a route's declared `?query` may travel in. The
pre-split form — passing it inside `routeParams` — is **refused**: core's always-on
channel guard (#1572) throws a `TypeError` on the click, because the slot IS the
channel since RFC-4 M2. (An UNDECLARED key handed in `routeParams` still rides
along as app-level data; it just never reaches the URL — see the wiki's `Route.md`.) `InkLink` accepts the same prop.

### `to` Descriptor Prop (#1548)

`<Link>` accepts two **mutually-exclusive** forms — the channel props above
(`routeName` + `routeParams` + `routeSearch`) OR a single `to={NavigationTarget}`
descriptor (`{ name, params?, search? }`). `LinkProps` is a discriminated union
(`to?: never` in the channel branch, `routeName?: never` in the descriptor
branch), so mixing them is a **compile error**. At runtime the shared
`resolveLinkTarget` helper is the backstop — `to` wins and a `console.warn` fires
if channel props leak in via a JS consumer or a spread.

```tsx
// Channel form
<Link routeName="users.view" routeParams={{ id: "7" }} routeSearch={{ tab: "posts" }} />

// Descriptor form — equivalent, one object
<Link to={{ name: "users.view", params: { id: "7" }, search: { tab: "posts" } }} />
```

`routeOptions` / `hash` are separate props under BOTH forms (hash is not part of
`NavigationTarget` — #532). `InkLink` stays channel-only. react/preact/solid
enforce the exclusion in the type; svelte/vue/angular enforce it at runtime only
(their prop systems preclude a strict never-union).

### fallback and keepAlive Together

`fallback` and `keepAlive` can be combined. The `<Suspense>` boundary wraps the children; `<Activity>` wraps the whole match including the boundary:

```tsx
const LazyUsers = lazy(() => import("./UsersPage"));

<RouteView.Match segment="users" keepAlive fallback={<Spinner />}>
  <LazyUsers />
</RouteView.Match>;
```

### `RouterProvider` under `<Activity>` / keepAlive reconciles on re-show (#765)

`RouterProvider` subscribes to the router via `useSyncExternalStore`
(subscribe-on-first-listener, unsubscribe-on-last). React 19's `<Activity>` —
the same API behind `RouteView`'s `keepAlive` — **detaches the effects of a
hidden subtree**, dropping that subscription. If the Provider itself sits
_under_ an `<Activity>` (or keepAlive) boundary, a `hide → router.navigate(...)
→ show` sequence does not observe the navigation while hidden.

`createRouteSource` answers a read made with **no listener** from
`router.getState()` ([#2909](https://github.com/greydragon888/real-router/issues/2909)),
and its first subscribe catches up too
([#765](https://github.com/greydragon888/real-router/issues/765)), so the
re-shown Provider's first render already reads the **current** route — no
render of the stale one happens. The `hide → navigate → show` path is locked by
the P1 regression in `tests/integration/reactive-lifecycle.test.tsx`, and its
first render by `tests/integration/remount-after-navigation-2909.test.tsx`.

```tsx
// Reconciles correctly, but mounting at the root is still the cleaner default:
<Activity mode={mode}>
  <RouterProvider router={router}>
    <App />
  </RouterProvider>
</Activity>

// RECOMMENDED — Provider at the root, above any boundary. The subscription
// stays live the whole time (no reliance on the catch-up), and
// keepAlive on an individual RouteView.Match is unaffected either way.
<RouterProvider router={router}>
  <Activity mode={mode}>
    <App />
  </Activity>
</RouterProvider>
```

Most apps already mount `RouterProvider` at the root, so this is a style note
rather than a correctness concern. A related mount-side effect: the catch-up
of a missed navigation carries `previousRoute: undefined`,
and `useRouteEnter` deliberately **skips** its handler rather than fire it with
an undefined `previousRoute` — see the PC2 regression in
`tests/integration/reactive-lifecycle.test.tsx` (#1218).

### Ink entry constraints

`@real-router/react/ink` is a **different runtime target** from main/legacy, not a different React version. Constraints:

- **Ink v8+ pins React 19.3+** — the `/ink` entry is paired with the main entry's React version, not `/legacy`. Ink v8 cannot run on React 18.
- **No `<Link>`** — DOM-only, uses `<a>` + `MouseEvent<HTMLAnchorElement>`. Use `InkLink` which keys off `useFocus` + `useInput`.
- **`RouteView` is the main entry's, `keepAlive` included** — React hides a kept page through ink's host config and detaches its effects, so the page keeps its state, prints nothing, hears no key and holds no Tab stop. `tests/functional/RouteView.ink.test.tsx` holds it. The floor of the `ink` peer range stands on one of its cells: ink 7 prints a top-level element of the page that the app hides with `display="none"` once the page is shown again.
- **The focus is ink's, and `keepAlive` does not keep it** — a page that leaves takes its links out of the focus ring, and a page entered again puts them at the end of it, as a hand-written `switch` does. `autoFocus` on a link takes the focus back if no other link holds it; `focus(id)` of ink's `useFocusManager`, called from `useRouteEnter`, takes it in either case.
- **No `announceNavigation`** — `InkRouterProvider` composes `RouterProviderCore` (contexts + `useSyncExternalStore` wiring), **not** the DOM-aware `RouterProvider`, so it never forwards this prop; `createRouteAnnouncer` is unreachable from `/ink`. The DOM announcer uses `document.querySelector`/`requestAnimationFrame` and cannot run in Ink.
- **Chunk isolation (#800)** — because the announcer / scroll-restore / scroll-spy / view-transitions factories are imported and _called_ only in `RouterProvider.tsx`, and `InkRouterProvider` reaches only `RouterProviderCore.tsx` (which imports none of them), the chunk behind `dist/esm/ink.mjs` carries none of them — no `IntersectionObserver` / `startViewTransition` / `aria-live` / scroll code lands in the terminal bundle. Guarded by `tests/functional/ink-chunk-isolation.test.ts`, which walks the static module graph from `src/ink.ts` (a re-export barrel is tree-shakeable; a live value import counts, and so does a re-export of `src/ink.ts` itself).
- **`ink` is an optional peer** (`peerDependenciesMeta.ink.optional = true`) — DOM consumers won't be prompted to install it.
- **ESM-only entry (#1628)** — `exports["./ink"]` declares `import` but no `require`. A CJS build of this entry is not constructible: it would `require("ink")`, and ink is ESM-only with **top-level await** in its graph, so Node answers `require() cannot be used on an ESM graph with top-level await` on every version. `require("@real-router/react/ink")` therefore fails with `ERR_PACKAGE_PATH_NOT_EXPORTED`. A CJS consumer still reaches the entry with `await import("@real-router/react/ink")`, which resolves at runtime and type-checks in a CJS-mode TS file — only the `require` channel is closed. Consequence for the build: attw's `strict` profile demands a resolution in every mode, so `packages/react/tsdown.config.mts` carries `attw: { excludeEntrypoints: ["./ink"] }` — scoped to this one entry, so the six dual entries stay strictly checked. tsdown still emits `dist/cjs/ink.*` and that is deliberate: the node10 `typesVersions` fallback (`"ink": ["./dist/cjs/ink.d.ts"]`) points into it, so pruning the entry from the CJS build would break type resolution for `moduleResolution: node` consumers and leave a manifest entry pointing at a missing file. The runtime `dist/cjs/ink.js` is simply unreachable — no export condition references it.
- **Navigation contract:** Tab moves focus across `InkLink`s (Ink's focus ring), Enter triggers `router.navigate(...)`. `ignoreQueryParams` defaults to `true` like DOM `Link`; `activeClassName` is replaced by `activeColor`/`activeInverse`, `onClick` by `onSelect`.
- **`onSelect` failures are isolated:** a throwing `onSelect` is caught + logged via `console.error`, then navigation proceeds. An uncaught throw inside `useInput` would otherwise escape into ink's stdin handler as an `uncaughtException` (no browser event-listener safety net) **and** swallow the navigation — mirrors `route-announcer`'s consumer-callback isolation (#799). What `onSelect` returns goes through `adoptThenable` (`@real-router/core/utils`), and the rejection of a returned thenable is logged with the same message; a returned promise's rejection, left unhandled, would end the CLI under Node's default `--unhandled-rejections=throw`. The navigation does not wait for the promise (#3115). `onSelect` is typed `() => unknown`: under `() => void`, typed lint (`no-misused-promises`) flags an async `onSelect` and accepts `() => { void work(); }`, which drops the promise before `InkLink` sees it. `tests/functional/InkLink.test.tsx` holds both channels.
- **A synchronous throw of `router.navigate` is not caught:** a disposed router, a declared query key passed in `routeParams` and a `validation-plugin` refusal are programmer errors core throws synchronously by design, and `InkLink` leaves them to the platform, as DOM `<Link>` leaves them to the browser. Ink 8 does not catch an exception in a `useInput` handler, so it ends the CLI.
- **Tests:** Ink tests live alongside other functional tests and use `ink-testing-library`. Forces colors via `FORCE_COLOR=3` in `tests/setup.ts` so ANSI assertions on `lastFrame()` work in the non-TTY vitest stdout.

## SSR

SSR-aware components and hooks ship from `@real-router/react/ssr` (React 18: `/legacy/ssr`) — see "SSR-feature surface" above. Server-side integration contract:

- Create router per request (don't share)
- Initialize with matched URL
- `previousRoute` will be undefined on server

## Performance

- `useRouteNode` uses cached `createRouteNodeSource` from `@real-router/sources` — `N` consumers of the same `nodeName` share one router subscription
- `useRouterTransition` uses `getTransitionSource` — shared eager source per router
- `RouterErrorBoundary` uses `createDismissableError` — shared error source with integrated dismissal state (no local `useRouterError` hook)
- `useIsActiveRoute` delegates to the shared `createActiveSource` builder from `@real-router/sources` (#1427) — the fast/slow decision, and the `routeName !== ""` guard that keeps `useIsActiveRoute("")` in sync with `router.isActiveRoute("") === false`, live in one place for every adapter. Default options (no params, non-strict, `ignoreQueryParams`, no `hash`, **non-empty** name) resolve through the shared per-router `createActiveNameSelector` — one `router.subscribe` for any number of distinct-`routeName` Links (#1248). Custom params / strict / `ignoreQueryParams: false` / hash / empty name fall to cached `createActiveRouteSource` — params hashed with `canonicalJson` (the bag's key order ignored), so `{a:1, b:2}` and `{b:2, a:1}` hit the same cache entry. `useMemo`-wrapped; no `useStableValue` wrapper needed
- `Link` and `InkLink` use `memo()` with the `areLinkPropsEqual` comparator: a link whose props are the same does not render with its parent. Which props count as the same — "Object Params and Memoization" above
