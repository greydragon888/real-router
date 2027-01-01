# @real-router/preact

> Preact bindings with optimal re-render strategies

**Perf bench (CodSpeed):** this adapter's hot-path suite lives centrally, not in-package (the cross-cutting multi-framework harness needs one prebuild + one V8-flag-wrapped process — see `benchmarks/CLAUDE.md`): `benchmarks/adapter-bench/benches/preact.bench.mts` + `apps/preact.tsx` (benches: navigate-param-swap / navigate-search-active-swap). Run locally: `pnpm -C benchmarks run bench:adapter preact`. Design record: IMPLEMENTATION_NOTES "adapter-bench slot".

## Entry Points (Subpath Exports)

Two entry points via `package.json` `exports` — main + SSR subpath:

| Entry Point | Import Path               | Description                                                                                                                                                                   |
| ----------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Main        | `@real-router/preact`     | Full client API: hooks, `RouterProvider`, `RouteView`, `Link`, `RouterErrorBoundary`                                                                                          |
| SSR         | `@real-router/preact/ssr` | `<ClientOnly>`, `<ServerOnly>`, `<Await>`, `<Streamed>`, `useDeferred`, `<HttpStatusCode>`, `<HttpStatusProvider>`, `createHttpStatusSink` — mirrors `@real-router/react/ssr` |

```tsx
// Client API
import {
  RouterProvider,
  useRouteNode,
  Link,
  RouteView,
} from "@real-router/preact";

// SSR-feature components/hooks
import {
  ClientOnly,
  ServerOnly,
  Await,
  Streamed,
  useDeferred,
} from "@real-router/preact/ssr";
```

**Peer dependencies:** `@real-router/core`, and `preact` ">=11.3.0", the first release on which every scene of `tests/integration/left-page-3476.test.tsx` passes (#3476). The suite runs on the devDependency alone, so run it by hand on a release before you lower the floor to it: IMPLEMENTATION_NOTES "The Preact adapter starts at Preact 11.3".

**Architecture:** Flat structure. All code lives in `src/`. Two entry points (main + `/ssr`) — no legacy/modern split. `RouteView` included but without `keepAlive` (Preact has no Activity API).

**RouterProvider Props:**

| Prop                 | Type                               | Default     | Description                                                                                                                                                                                                                                                                               |
| -------------------- | ---------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `router`             | `Router`                           | —           | Router instance (required)                                                                                                                                                                                                                                                                |
| `announceNavigation` | `boolean \| RouteAnnouncerOptions` | `false`     | Enable WCAG-compliant screen reader announcements of each new page — another route or another path — via `aria-live` region, and give the focus to its `<h1>`. A new query or hash says nothing and moves no focus, and a control that the user is changing keeps the focus (#3349). Pass `{ prefix?, getAnnouncementText? }` to customize the announcement text — the callback falls back to the default `h1 → title → route-name` chain when it returns an empty string or throws. |
| `scrollRestoration`  | `ScrollRestorationOptions`         | `undefined` | Opt into scroll capture + restoration. Keyed by `state.path`, the form core prints the location in (#1923) — history entries at one URL share one bucket.                                                                                                                                                             |
| `scrollSpy`          | `ScrollSpyOptions`                 | `undefined` | Opt into router-coordinated `IntersectionObserver`-driven URL hash spy (#575). `{ selector, rootMargin?, scrollContainer? }`. Empty `selector` / `undefined` = off. Requires `browser-plugin` or `navigation-plugin`; under hash-plugin / memory-plugin → warn-once + NOOP.               |
| `viewTransitions`    | `boolean`                          | `false`     | Opt into View Transitions API integration via `createViewTransitions` utility. No-op on SSR and browsers without `document.startViewTransition`. CSS customization via `::view-transition-*` pseudo-elements                                                                              |

**The provider keeps the options that it mounts with (#3353).** It makes each helper from them, and another `router` brings its own. No new option makes a helper again: that one would not have heard the navigation that the one before was to scroll for, or to announce, in a later frame. The options are in `keptRef`, as the last commit gave them when the effects of the provider ran first for this router. Preact runs these effects again after a page has suspended under a `<Suspense>` around the provider, and the app may have changed an option by then. What a helper asks for at each use may change: `prefix`, `getAnnouncementText` and whether to announce at all, and `scrollContainer` of the scroll restoration and of the scroll spy (#3335, #3346). They read it from `latestRef`, which holds what the last commit gave. An effect on `scrollSpy` tells the spy that the options are others, `askContainer()`: a state that names another box makes no event that the spy hears.

### Source Structure

```
src/
├── hooks/
│   ├── useRouter.tsx           # Router instance from context (never re-renders)
│   ├── useRoute.tsx            # Full route state from context (every navigation)
│   ├── useNavigator.tsx        # Navigator from context (never re-renders)
│   ├── useRouteNode.tsx        # Node-scoped subscription (cached createRouteNodeSource from sources)
│   ├── useIsActiveRoute.tsx    # Delegates to shared createActiveSource builder (#1427): default opts + non-empty name → createActiveNameSelector fast path (#1249), else cached createActiveRouteSource; useMemo-wrapped
│   ├── useRouteUtils.tsx       # RouteUtils from route tree (never re-renders)
│   ├── useRouterTransition.tsx # Transition lifecycle (cached getTransitionSource)
│   ├── useRouteExit.tsx        # Wraps subscribeLeave with abort + same-route guards + handler ref; hears the router from its `useEffect` to the unmount, and asks the page around it whether it has had its exit (#3484)
│   ├── useRouteEnter.tsx       # Fires at mount and on later navigations via useRoute() snapshot + transition.from
│   └── useDeferred.tsx         # /ssr — reads state.context.ssrDataDeferred[key] (ssr-data-plugin)
├── components/
│   ├── Link.tsx
│   ├── RouterErrorBoundary.tsx # Declarative error handling — uses createDismissableError
│   ├── ClientOnly.tsx          # /ssr — server fallback → client children swap after mount
│   ├── ServerOnly.tsx          # /ssr — symmetric inverse of ClientOnly
│   ├── Streamed.tsx            # /ssr — cross-adapter <Suspense> alias (preact/compat)
│   ├── Await.tsx               # /ssr — <Await name="key">{(v) => …}</Await> via use() of preact/compat
│   ├── HttpStatusCode.tsx      # /ssr — render-time HTTP status (sink write)
│   ├── HttpStatusProvider.tsx  # /ssr — provides HttpStatusSink via Preact context
│   └── RouteView/             # Declarative route matching (no keepAlive)
│       ├── index.ts
│       ├── RouteView.tsx
│       ├── types.ts
│       ├── components.tsx
│       └── helpers.tsx
├── dom-utils/                  # Symlink → shared/dom-utils/ (files shipped to ALL framework adapters; not all are consumed by Preact)
│   ├── index.ts
│   ├── link-utils.ts           # shouldNavigate, targetsAnotherContext, anchorTargetsAnotherContext, isLinkActivation, isInHyperlink, leadsAway, isPropagationStopped, buildHref, navigateWithHash, resolveLinkTarget, buildActiveClassName, applyLinkA11y, shallowEqual, areLinkPropsEqual — Preact-Link uses shouldNavigate / targetsAnotherContext / buildHref / navigateWithHash / resolveLinkTarget / buildActiveClassName / areLinkPropsEqual; applyLinkA11y is not invoked by Preact-Link (renders <a> natively, no need for role=link wrapper)
│   ├── route-announcer.ts      # createRouteAnnouncer — WCAG aria-live announcements (used by RouterProvider when announceNavigation=true)
│   ├── scroll-container.ts     # resolveContainer, leaveContainer: the box that `scrollContainer` names now, for the two scroll helpers (#3346)
│   ├── scroll-restore.ts       # createScrollRestoration — opt-in scroll capture + restore
│   ├── scroll-spy.ts           # createScrollSpy — IntersectionObserver → URL hash (#575)
│   ├── view-transitions.ts     # createViewTransitions — subscribeLeave-based VT integration
│   ├── page-load.ts            # skipPageLoadCommits (#3364), completeHydration — the RouterProvider takes the hydration step after its first render (#3234); hasSamePath — one path, without its query and the slash at its end, for the announcer and the two scroll helpers (#3349)
│   └── direction-tracker.ts    # createDirectionTracker — back/forward annotation; NOT consumed by the Preact RouterProvider; re-exported with its `DirectionTracker` type from the main entry for consumers who install it before usePlugin(browserPlugin) (#2587)
├── utils/
│   └── createHttpStatusSink.ts # /ssr — fresh { code: undefined } sink per request
├── RouterProvider.tsx
├── mendSuspense.ts             # Preact does not draw a component whose data have come, when it was told of an update while it waited, and draws one of several in the element of another; this mends `<Suspense>` of `preact/compat` for the whole page, once, as the module of RouterProvider is loaded (#3479)
├── RouteReaders.tsx            # Right under the provider of the route: tells its readers in a render as well, where Preact misses one route after an error or a fallback above the provider (#3479)
├── context.ts                  # RouterContext, RouteContext, NavigatorContext + createUseContextOrThrow factory, and the internal PageContext — the page that a component is on; none of them is exported
├── useSyncExternalStore.ts     # The adapter's own: listens before the paint as well, where the one of preact/compat does after it alone (#3270)
├── index.ts                    # Main entry — client API
├── ssr.ts                      # SSR-feature subpath — 8 exports mirroring @real-router/react/ssr
├── types.ts
└── constants.ts
```

### `MatchProps`

`RouteView.Match` accepts these props:

| Prop       | Type                | Required | Description                                                                                                                                         |
| ---------- | ------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `segment`  | `string`            | Yes      | Route segment to match                                                                                                                              |
| `exact`    | `boolean`           | No       | When `true`, matches only the exact route (not descendants). Default: `false`                                                                       |
| `fallback` | `ComponentChildren` | No       | Shown while children suspend. Wraps children in `<Suspense>` of `preact/compat` when provided.                                                      |

### Build (tsdown)

Dual-entry config (`index` + `ssr`), one chunk per entry, plus shared chunks:

```
dist/
├── esm/
│   ├── index.mjs
│   ├── index.d.mts
│   ├── ssr.mjs
│   ├── ssr.d.mts
│   └── <module>-<hash>.mjs   # Shared chunk (hoisted by tsdown)
└── cjs/
    ├── index.js
    ├── index.d.ts
    ├── ssr.js
    ├── ssr.d.ts
    └── <module>-<hash>.js
```

## Architecture

**Triple Context Pattern:**

- `RouterContext` - Raw router instance (imperative calls)
- `NavigatorContext` - Navigator (stable ref, derived from router)
- `RouteContext` - Navigator + current route + previous route (reactive): `{ navigator: Navigator } & RouteState`

None of them is exported. A hook needs nothing for a component that calls it and waits for its data: `mendSuspense.ts` has every component under a `<Suspense>` drawn when its data have come (#3479; ARCHITECTURE.md § A Component That Waits for Its Data).

`PageContext` is internal: the page that a component is on, for `useRouteExit` (#3484). `RouterProvider` gives the root around all the views, and each `<RouteView>` gives the page that it shows (ARCHITECTURE.md § The Page a Component Is On). A navigation does not change the value, so it renders nothing.

**Subscription Layer:** Hooks use `@real-router/sources` (`createRouteSource`, `createRouteNodeSource`, `createActiveSource`, `getTransitionSource`) via a `useSyncExternalStore` of the adapter's own: the algorithm of the one in `preact/compat`, with an early listener from `useLayoutEffect` until its `useEffect`, so a navigation that lands before the paint is in the painted frame (#3270; ARCHITECTURE.md § The Adapter's Own `useSyncExternalStore`). `RouterErrorBoundary` consumes `createDismissableError`, which wraps the cached `getErrorSource` with dismissal state.

A subscription that is to stay goes into `useEffect`, not into `useLayoutEffect`: Preact runs the layout effects of a first render that suspended with those of its retry, and never cleans them up (#3470).

## Hooks

| Hook                               | Purpose                                                                                                                                                         | Re-renders                                                                                                 |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `useRouter()`                      | Get router instance                                                                                                                                             | Never                                                                                                      |
| `useNavigator()`                   | Get Navigator (stable ref) — exposes navigate, subscribe, subscribeLeave, isLeaveApproved, and more                                                             | Never                                                                                                      |
| `useRoute()`                       | Get `RouteContext` (`navigator` + non-nullable `route` + optional `previousRoute`), not raw `RouteState`                                                        | Every navigation                                                                                           |
| `useRouteNode(name)`               | Subscribe to specific node                                                                                                                                      | Only when node active/inactive                                                                             |
| `useRouteUtils()`                  | Get RouteUtils instance                                                                                                                                         | Never                                                                                                      |
| `useRouterTransition()`            | Track transition lifecycle — `{ isTransitioning, isLeaveApproved, toRoute, fromRoute }`                                                                         | On transition start/end                                                                                    |
| `useRouteExit(handler, options?)`  | Subscribe to `router.subscribeLeave` with `signal.aborted` pre-check, same-route skip, own-page skip and stable handler-ref. Hears the router from its `useEffect` on. Returns `void`. | Never (subscription stable across renders)                                                                 |
| `useRouteEnter(handler, options?)` | Fire `handler` at mount and on each later navigation while mounted; uses `useRoute()` snapshot + `route.transition.from` for skip-initial / skip-same-route. | Every navigation (host component reads `useRoute()`); handler ref + subscription are stable across renders |

## Differences from React Adapter

| Aspect                  | React                                                 | Preact                                     |
| ----------------------- | ----------------------------------------------------- | ------------------------------------------ |
| `useSyncExternalStore`  | Native                                                | Its own, listens before the paint          |
| `memo()`                | `react`                                               | `preact/compat`                            |
| Child iteration         | `Children.forEach` from `react`                       | `toChildArray` from `preact`               |
| `keepAlive` / Activity  | React `<Activity>`                                    | Not available                              |
| `fallback` / `Suspense` | `react`                                               | `preact/compat`                            |
| Entry points            | Main + `/ssr` + `/ink` + RSC                          | Main + `/ssr`                              |

## Promise-Based Navigation

Link uses fire-and-forget navigation via `navigateWithHash` (from `dom-utils/link-utils`),
which, on top of `router.navigate`, detects a link to the page the router shows with a different hash:

```typescript
navigateWithHash(router, name, paramsForNav, search, hash, routeOptions).catch(
  () => {},
);
```

`navigateWithHash` hands back `router.navigate()`'s own promise with core's handler already
attached: an expected refusal (a guard returning false, a cancel, a route not found) is silent,
any other rejection is logged once as `[router] Unexpected navigation error` whether or not
it is caught, and none is left unhandled. The `.catch(() => {})` adds nothing to that, and a
handler of the adapter's own that logged would print an unexpected rejection twice. Consumers
observe navigation errors via `<RouterErrorBoundary>`.

When `hash` is set and differs from the current `state.context.url.hash`, and the
link points at the page the router shows, `navigateWithHash` adds `{ force: true, hashChange: true }`
so the navigation bypasses core's `SAME_STATES` short-circuit (see "`<Link hash>` Prop" gotcha).

## SSR-feature surface — `@real-router/preact/ssr`

All SSR-aware components/hooks live at the `/ssr` subpath. Eight exports total — symmetric with `@real-router/react/ssr`:

| Export                                        | Kind      | Purpose                                                                                                                                                                    |
| --------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<ClientOnly fallback={…}>`                   | component | Server emits `fallback` (default `null`); a single `useEffect` post-hydration swaps in `children`.                                                                         |
| `<ServerOnly fallback={…}>`                   | component | Symmetric inverse: server emits `children`; client swaps to `fallback` after mount.                                                                                        |
| `<Streamed fallback={…}>`                     | component | Cross-adapter alias for Preact `Suspense` boundaries.                                                                                                                      |
| `<Await<T> name="key">{(value) => …}</Await>` | component | Reads a deferred promise published by `defer({ deferred: { <name>: Promise } })` with `use()` of `preact/compat`.                                                          |
| `<HttpStatusCode code={N}/>`                  | component | Render-time HTTP status declaration. Writes `code` to the nearest `<HttpStatusProvider>`'s sink during render and returns `null`. Last write wins. No-op without provider. |
| `<HttpStatusProvider sink={...}>`             | component | Provides an `HttpStatusSink` to descendant `<HttpStatusCode />` instances via Preact context.                                                                              |
| `useDeferred<T>(key)`                         | hook      | Reads `state.context.ssrDataDeferred[key]`.                                                                                                                                |
| `createHttpStatusSink()`                      | utility   | Returns a fresh `HttpStatusSink` (`{ code: number \| undefined }`) — construct one per request, read `sink.code` after `renderToString` to apply to the response.          |

Implementation: `useState(false)` + `useEffect(() => setMounted(true), [])` from `preact/hooks` for boundary components. `<HttpStatusCode>` reads `useContext` and writes during render — no DOM, no hydration mismatch. Same SSR/hydration contract as the React adapter.

```tsx
import {
  ClientOnly,
  ServerOnly,
  HttpStatusCode,
  HttpStatusProvider,
  createHttpStatusSink,
} from "@real-router/preact/ssr";

<ClientOnly fallback={<Skeleton />}>
  <BrowserApiWidget />
</ClientOnly>

// Render-time HTTP status decision
<HttpStatusCode code={404} />

// entry-server.tsx
const sink = createHttpStatusSink();
const html = renderToString(
  <HttpStatusProvider sink={sink}>
    <App />
  </HttpStatusProvider>,
);
response.status(sink.code ?? 200).send(html);
```

## Gotchas

### useRouter vs useRoute

```typescript
const router = useRouter(); // No re-renders on navigation
const { navigator, route } = useRoute(); // Re-renders on every navigation
```

### useRoute throws when route is undefined

`useRoute()` returns `{ navigator, route: State<P>, previousRoute?: State }` —
`route` is **non-nullable**. The hook throws while the router shows no page:
before the first one opens, and after a stop or a dispose. `useRouteNode(name)`
stays nullable — node inactivity is a legitimate business state, not a lifecycle
error.

```tsx
// Unnecessary — `route` is never undefined here:
const { route } = useRoute<{ id: string }>();
if (!route) return null;
const id = route?.params.id;

// Correct:
const { route } = useRoute<{ id: string }>();
const id = route.params.id;
```

### Typed route params via generic

`useRoute<P>()` accepts an optional generic to type `route.params` — the path channel (RFC-4 M2 / #1548) — without `as` casts at the call site. The cast happens inside the hook once, not at every call site. The generic types `route.params` only; `route.search` (the query channel) has no dedicated generic slot on this hook today and stays typed as the base `SearchParams`. `RouteContext<P>` is likewise generic.

```typescript
type RouteParams = { id: string } & Params;

const { route } = useRoute<RouteParams>();

route.params.id; // typed as string
```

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

`Link` renders again when any of its props changes, the ones it hands to its `<a>` included: `title`, `aria-*`, `data-*`, handlers. The comparator of its `memo()`, `areLinkPropsEqual` from `dom-utils`, takes the props from the two objects and compares them with `Object.is`. The props that hold an object a parent often writes inline are compared by content: `routeParams`, `routeSearch`, `to`, `routeOptions` and `dangerouslySetInnerHTML`. That is `shallowEqual` (Object.is per key, order-insensitive), ~40 ns for primitive values.

```typescript
// Inline object with primitives — shallowEqual handles it
<Link routeParams={{ id: 123 }} />

// Nested objects / arrays — shallowEqual sees different refs → re-render.
// Stabilize via useMemo (standard React/Preact pattern):
const params = useMemo(() => ({ filters: [1, 2] }), [...]);
<Link routeParams={params} />

// The params of an inline `to` are nested, too → re-render
<Link to={{ name: "users.view", params: { id: 123 } }} />

// A new function or object in any other prop → re-render with the parent
<Link routeName="users" onMouseEnter={() => prefetch("users")} />
```

Params stabilization is handled by `createActiveRouteSource` in `@real-router/sources` — it hashes params via `canonicalJson` and returns the same cached source for canonical-equal shapes. No `useStableValue` wrapper needed.

### `<Link hash>` Prop (#532)

`hash?: string` — URL fragment (decoded, no leading `#`). Tri-state:

- `undefined` (default) — preserves the current `state.context.url.hash` on click.
- `""` — clears the hash.
- `"value"` — sets the hash; click routes through `navigateWithHash`, which adds `force: true, hashChange: true` when the requested hash differs from `state.context.url.hash` and the link points at the page the router shows, so core's `SAME_STATES` does not swallow the click (the rule and its exceptions: `navigateWithHash` in `shared/dom-utils/CLAUDE.md`).

Active state is hash-aware: when `hash` is set, the Link is active iff route matches AND `state.context.url.hash` equals expected. Under hash-plugin (no `url` context namespace — the documented hash-plugin limitation) a non-empty `hash` never matches, while `hash=""` matches whenever the route does.

### No keepAlive

RouteView renders only the active match. On navigation, the previous component unmounts completely — state is lost:

```tsx
<RouteView nodeName="">
  <RouteView.Match segment="users">
    <UsersPage /> {/* Unmounts when navigating away */}
  </RouteView.Match>
</RouteView>
```

### fallback and Lazy Pages

`fallback` wraps children in `<Suspense>` from `preact/compat`. A lazy page that hydrates must render exactly one root node. The server marks where a boundary begins and ends only when it had to wait for it, and it waits for the code of a page once, so the responses after the first carry no marks and Preact takes one node for the page. With none, what follows the boundary appears twice until the code of the page has loaded. With two or more, only the first is on screen until then, and the others of a page that lies directly in the root container stay there after the user has left it.

```tsx
import { lazy } from "preact/compat";

const LazyDashboard = lazy(() => import("./Dashboard"));

<RouteView.Match segment="dashboard" fallback={<Spinner />}>
  <LazyDashboard />
</RouteView.Match>;
```

A view behind a fallback hears no navigation, and a boundary that shows its fallback takes no new children. So a slow tab under the `fallback` of its whole page holds the screen after the user has left it, until its data has come. Give the `<RouteView.Match>` of the tab a `fallback` of its own, and a `<Suspense>` of the application a `key` that changes with the tab.

A boundary waits for all that waits under it, so the parts of a page whose data come apart go under a `<Suspense>` each. Put an element between a `<Suspense>` and one right inside it: without one their parts can change places on a page that hydrates, and where three boundaries stand so, a part can be lost. Draw the application into an element of its own, not into `document.body`, when a portal goes to `document.body`: a part in the portal that waits for its data can be lost, too (ARCHITECTURE.md § A Component That Waits for Its Data).

A component that waits while its page hydrates, and is drawn for another route when its data has come, keeps the attributes of the server's markup, its links' `href` among them, until they change again: Preact repairs the text and the elements there, not the attributes. A `key` from the route (`<User key={id} />`) makes the component anew.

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
along as app-level data; it just never reaches the URL — see the wiki's `Route.md`.)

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
`NavigationTarget` — #532). react/preact/solid enforce the exclusion in the type;
svelte/vue/angular enforce it at runtime only (their prop systems preclude a
strict never-union).

### `RouteView.Match` Identity Check — Wrapping Silently Hides It

`collectElements` matches children by `child.type === Match` (raw reference
equality). Wrapping `<RouteView.Match>` in `memo()`, `forwardRef`, or any
custom component changes `child.type` to the wrapper — the reference check
fails and the wrapped element is **silently skipped** (no match, no render,
no console warning). `<RouteView.NotFound>` does NOT activate either, because
the route is valid (not `UNKNOWN_ROUTE`) — there's just no recognised Match
slot for it.

```tsx
import { memo } from "preact/compat";

// WRONG — MemoMatch.type !== Match, invisible to collectElements
const MemoMatch = memo(RouteView.Match);
<RouteView nodeName="">
  <MemoMatch segment="users">
    {" "}
    {/* silently skipped */}
    <UsersPage />
  </MemoMatch>
</RouteView>;

// WRONG — wrapper function changes type identity (same footgun)
function MyMatch({ segment, children }: Props) {
  return <RouteView.Match segment={segment}>{children}</RouteView.Match>;
}

// OK — const alias preserves identity (Alias === RouteView.Match)
const Alias = RouteView.Match;
<RouteView nodeName="">
  <Alias segment="users">
    <UsersPage />
  </Alias>{" "}
  {/* detected */}
</RouteView>;
```

Lock: `RouteView.test.tsx` "consumer footgun: RouteView.Match wrapped in memo()"
suite (3 tests — memo-wrapped negative, function-wrapper negative,
identity-preserving alias positive).

### Multiple `<RouteView.NotFound>` — First Wins

When more than one `<RouteView.NotFound>` is declared in the same `RouteView`,
**the first one renders** — symmetric with `<Match>` and `<Self>` (all three
first-wins, #1439, mirroring the React adapter's #1220). `assignFallbackSlot`
guards NotFound with a `notFoundFound` flag (the twin of `selfFound`), so
subsequent NotFound elements are ignored. Prefer a single
`<RouteView.NotFound>` per RouteView anyway.

```tsx
<RouteView nodeName="">
  <RouteView.NotFound>
    <div data-testid="first-nf">First</div> {/* renders on UNKNOWN_ROUTE */}
  </RouteView.NotFound>
  <RouteView.Match segment="users">
    <UsersPage />
  </RouteView.Match>
  <RouteView.NotFound>
    <div data-testid="last-nf">Last</div> {/* ignored (first-wins) */}
  </RouteView.NotFound>
</RouteView>
```

Lock: `RouteView.test.tsx` "should use the FIRST NotFound when multiple are present".

### `RouteView.Match` `segment` Rejects URL-Special Characters

`segment` is a dot-delimited route **name** (the one declared in the route
tree), never a URL path. The matching path goes through
`startsWithSegment(routeName, fullSegmentName)` from `@real-router/route-utils`,
which throws `"Segment contains invalid characters"` on any char outside
`[a-zA-Z0-9._-]`. The throw propagates synchronously from render — there is
no Preact ErrorBoundary catch around it.

```tsx
// All four throw at render time:
<RouteView.Match segment="users/">  {/* trailing slash */}
<RouteView.Match segment="users?id=1"> {/* query separator */}
<RouteView.Match segment="users#section"> {/* hash separator */}
<RouteView.Match segment="/users">  {/* leading slash */}

// Correct — dot-delimited route name from your route tree
<RouteView.Match segment="users">
<RouteView.Match segment="users.profile">
<RouteView.Match segment="users-list">  // dash + underscore allowed
```

Lock: `RouteView.test.tsx` "should reject segments containing URL special
characters" — parametrised over 4 inputs, asserts `toThrow(/Segment contains
invalid characters/)` and `console.error` was NOT called (synchronous render
throw, not Preact's async error-logging path).

The name of the 404, `@@router/UNKNOWN_ROUTE`, holds such characters too, and a
view whose `nodeName` follows the route gets it there. On that route no `<Match>`
is active and no segment is checked: such a view shows its `<NotFound>`, or its
`<Self>` when it has none.

### `shallowEqual` Treats Explicit `undefined` as a Present Key

The comparator from `shared/dom-utils/link-utils.ts` uses `Object.keys`
(includes own-properties whose value is `undefined`), so `{a:1, b:undefined}`
has length 2, not 1. Two records that differ only in whether an optional key
is absent vs. explicitly-`undefined` compare as **not equal**. Surfaces as
unwanted `<Link>` re-renders when a consumer toggles a controlled/uncontrolled
optional field. `areLinkPropsEqual` treats the props of the link itself the same
way.

```tsx
shallowEqual({ a: 1, b: undefined }, { a: 1 }); // false
shallowEqual({ a: 1 }, { a: 1, b: undefined }); // false (symmetric)

// Practical example — these two routeParams break Link memo bail-out:
<Link routeParams={controlled ? { id, draft } : { id }} />;
//                                ↑ first render: { id, draft: undefined }
//                                  second render: { id }
//                                  → shallowEqual = false → Link re-renders
```

Stable pattern: omit the key when it's optional, or normalize via a helper
that strips `undefined` values before passing to `<Link>`.

Lock: `shallowEqual.properties.ts` Inv 10 + reified single-example test for
the documented case pair.

### `buildHref` Graceful Fallback on a Throw

`shared/dom-utils/link-utils.ts:buildHref` builds the whole href in one
`try/catch`. On a throw it returns `undefined` and writes one line to
`console.error`, and `<Link>` renders `<a>` **without** an `href` attribute —
the page stays alive instead of crashing the render tree. The line says which
of the two it was:

- `[real-router] Route "<name>" is not defined. The element will render
  without an href attribute.` — the route table has no such route, typically a
  typo in `routeName`;
- `[real-router] The href of route "<name>" could not be built. The element
  will render without an href attribute.`, with the error as the second
  argument — a route of the table that cannot be printed: a param nobody gave,
  a query key in `routeParams`, an `encodeParams` or a `forwardTo` that threw.

```tsx
// Typo in routeName → no such route → buildHref returns undefined
<Link routeName="usres">Users</Link>
// Renders: <a class="..." onClick=...>Users</a>
// Console:  [real-router] Route "usres" is not defined. The element will render without an href attribute.
```

The click handler still fires, but `router.navigate("usres", …)` will reject
the navigation downstream. Use `<RouterErrorBoundary>` to catch the rejection
and surface a user-visible toast; rely on the console message during dev to
locate typos quickly.

Lock: `Link.test.tsx` "should render without href and log error for invalid routeName"
(verifies `<a>` rendered, no `href` attribute, `console.error` called with the route name).

## SSR

SSR-aware components and hooks ship from `@real-router/preact/ssr` — see the
"SSR-feature surface" section above for the eight exports. Server-side
integration contract:

- Create router per request (don't share across requests)
- Initialize with matched URL before `renderToString`
- `previousRoute` will be `undefined` on the server (first render of the request)
- Wrap the tree in `<HttpStatusProvider sink={createHttpStatusSink()}>` when
  any route may call `<HttpStatusCode>` — read `sink.code` after `renderToString`

## Performance

- `useRouteNode` uses cached `createRouteNodeSource` from `@real-router/sources` — consumers of the same `nodeName` share one router subscription
- `useRouterTransition` uses `getTransitionSource` — shared eager source per router
- `RouterErrorBoundary` uses `createDismissableError` — shared error source with integrated dismissal state (no local `useRouterError` hook)
- `useIsActiveRoute` delegates to the shared `createActiveSource` builder from `@real-router/sources` (#1427) — the fast/slow decision, and the `routeName !== ""` guard that keeps `useIsActiveRoute("")` in sync with `router.isActiveRoute("") === false`, live in one place for every adapter. Default options + a **non-empty** name resolve through the shared per-router `createActiveNameSelector` — one `router.subscribe` for any number of distinct-`routeName` Links (#1249); custom params / strict / `ignoreQueryParams: false` / hash / empty name fall to cached `createActiveRouteSource` (params hashed via `canonicalJson`, the bag's key order ignored)
- `Link` uses `memo()` with the `areLinkPropsEqual` comparator: a link whose props are the same does not render with its parent. Which props count as the same — "Object Params and Memoization" above
- WeakMap caches in `@real-router/sources` are per-router, auto-evicted on router GC
