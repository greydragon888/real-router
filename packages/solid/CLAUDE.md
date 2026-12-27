# @real-router/solid

> Solid.js bindings with fine-grained signal-based reactivity

**Perf bench (CodSpeed):** this adapter's hot-path suite lives centrally, not in-package (the cross-cutting multi-framework harness needs one prebuild + one V8-flag-wrapped process — see `benchmarks/CLAUDE.md`): `benchmarks/adapter-bench/benches/solid.bench.mts` + `apps/solid.tsx` (benches: navigate-param-swap / navigate-search-active-swap — Solid needs no commit wrapper, signals propagate synchronously). Run locally: `pnpm -C benchmarks run bench:adapter solid`. Design record: IMPLEMENTATION_NOTES "adapter-bench slot".

## Entry Points

```tsx
// Main entry — client API (router, components, hooks, directive)
import {
  RouterProvider,
  useRouteNode,
  Link,
  RouteView,
} from "@real-router/solid";

// SSR-feature subpath — server/boundary components, deferred-data hooks, HTTP status sink
import {
  ClientOnly,
  ServerOnly,
  HttpStatusCode,
  useDeferred,
} from "@real-router/solid/ssr";
```

**Peer dependencies:** `@real-router/core`, `solid-js` >= 1.7.0 < 2.0.0 — the adapter does not build with Solid 2, which has no `solid-js/store`

**Architecture:** Flat structure. All code lives in `src/`. Two entry points — main (`.`) and `/ssr` (full SSR-feature surface mirrored from `@real-router/react/ssr`); no legacy/modern split inside either entry. RouteView included but without `keepAlive` (Solid has no Activity API).

**RouterProvider Props:**

| Prop                 | Type                               | Default     | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------- | ---------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `router`             | `Router`                           | —           | Router instance (required)                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `announceNavigation` | `boolean \| RouteAnnouncerOptions` | `false`     | Enable WCAG-compliant screen reader announcements on route change via `aria-live` region. Pass `{ prefix?, getAnnouncementText? }` to customize the announcement text — the callback falls back to the default `h1 → title → route-name` chain when it returns an empty string or throws.                                                                                                                                                                                      |
| `scrollRestoration`  | `ScrollRestorationOptions`         | `undefined` | Opt into scroll capture + restoration. Keyed by `state.path`, the form core prints the location in (#1923). Read once on mount (Solid `onMount` is non-reactive), `scrollContainer` with the rest.                                                                                                                                                                                                                                                                                                                                                                                               |
| `scrollSpy`          | `ScrollSpyOptions`                 | `undefined` | Opt into router-coordinated `IntersectionObserver`-driven URL hash spy (#575). `{ selector, rootMargin?, scrollContainer? }`. Empty `selector` / `undefined` = off. Wired through a dedicated `onMount` block (not `mountFeature` helper) so the `selector === ""` opt-out branches before the spy factory runs. Read once on mount (Solid `onMount` is non-reactive). Requires `browser-plugin` or `navigation-plugin`; under hash-plugin / memory-plugin → warn-once + NOOP. |
| `viewTransitions`    | `boolean`                          | `false`     | Opt into View Transitions API integration via `createViewTransitions` utility. Read once on `onMount` — non-reactive. No-op on SSR and browsers without `document.startViewTransition`. CSS customization via `::view-transition-*` pseudo-elements                                                                                                                                                                                                                            |

**Announcer internals:** `announceNavigation` enables the shared `createRouteAnnouncer` helper from `shared/dom-utils/route-announcer.ts`. The helper supports `prefix` (default `"Navigated to "`) and `getAnnouncementText(route)` customization options; pass a `RouteAnnouncerOptions` object as `announceNavigation` (`announceNavigation={{ getAnnouncementText }}`) to override them. Whether there is an announcer is decided once, on mount. What it says follows the signals that the option is built from: an effect keeps a copy of the option's last value, and the announcer reads it at each announcement (#3335). With `announceNavigation` set to `true` the announcer speaks `"Navigated to "` followed by the first non-empty of the page's `<h1>` text, `document.title`, the route name (skipped for internal `@@` routes) and `location.pathname`. A Safari-ready window of `100ms` queues early announcements (regression test: `RouterProvider.a11y.test.tsx` — `"rapid navigation before Safari-ready delay..."`); announcements are cleared after `7000ms`.

### Source Structure

```
src/
├── hooks/                      # All hooks (main + /ssr)
│   ├── useRouter.tsx
│   ├── useNavigator.tsx
│   ├── useRoute.tsx
│   ├── useRouteNode.tsx          # Uses cached createRouteNodeSource from @real-router/sources
│   ├── useRouteNodeStore.tsx
│   ├── useRouteStore.tsx
│   ├── useRouteUtils.tsx
│   ├── useRouterTransition.tsx   # Uses cached getTransitionSource
│   ├── useRouteExit.tsx          # Wraps subscribeLeave with abort + same-route guards
│   ├── useRouteEnter.tsx         # Fires at mount and on later navigations via createEffect + transition.from
│   └── useDeferred.tsx           # /ssr — reads state.context.ssrDataDeferred[key] (ssr-data-plugin)
├── components/                 # Components (main + /ssr)
│   ├── Link.tsx
│   ├── RouterErrorBoundary.tsx # Declarative error handling via createDismissableError
│   ├── RouteView/              # Declarative route matching (no keepAlive)
│   │   ├── index.ts
│   │   ├── RouteView.tsx
│   │   ├── types.ts
│   │   ├── components.tsx      # Marker objects with Symbol-based $$type (Match, Self, NotFound)
│   │   └── helpers.tsx
│   ├── ClientOnly.tsx          # /ssr — createSignal(false) + onMount + <Show>
│   ├── ServerOnly.tsx          # /ssr — symmetric inverse of ClientOnly
│   ├── Streamed.tsx            # /ssr — cross-adapter <Suspense> alias
│   ├── Await.tsx               # /ssr — createResource over a deferred promise
│   ├── HttpStatusCode.tsx      # /ssr — writes code into the nearest sink during render
│   └── HttpStatusProvider.tsx  # /ssr — provides HttpStatusSink via Solid context
├── directives/                 # Directives
│   └── link.tsx                # use:link directive + JSX.Directives augmentation (shipped to consumers, #976)
├── utils/
│   ├── createHttpStatusSink.ts # /ssr — fresh { code: undefined } sink per request
│   └── createMountedSignal.ts  # createSignal(false) + onMount(true) — drives ClientOnly/ServerOnly
├── dom-utils/                  # Symlink → shared/dom-utils/ (see root CLAUDE.md)
│   ├── link-utils.ts           # shouldNavigate, targetsAnotherContext, anchorTargetsAnotherContext, isLinkActivation, isInHyperlink, leadsAway, isPropagationStopped, buildHref, buildActiveClassName, applyLinkA11y, shallowEqual, areLinkPropsEqual, navigateWithHash, resolveLinkTarget
│   ├── route-announcer.ts      # createRouteAnnouncer (a11y aria-live region)
│   ├── scroll-restore.ts       # createScrollRestoration (opt-in capture + restore)
│   ├── scroll-spy.ts           # createScrollSpy (IntersectionObserver → URL hash, #575)
│   ├── view-transitions.ts     # createViewTransitions (subscribeLeave-based VT integration)
│   ├── direction-tracker.ts    # createDirectionTracker (back/forward annotation)
│   ├── page-load.ts            # skipPageLoadCommits, completeHydration (#3234)
│   └── index.ts                # barrel
├── RouterProvider.tsx
├── createRouteSelector.ts      # RouterProvider's route signal + routeSelector over createActiveNameSelector
├── context.ts
├── createSignalFromSource.ts   # Signal bridge (createSignal + onCleanup)
├── createStoreFromSource.ts    # Store bridge (createStore + reconcile)
├── index.tsx                   # Main entry — client API
├── ssr.tsx                     # SSR-feature subpath — client/server boundary components, deferred-data hooks, HTTP status sink
├── types.ts
└── constants.ts
```

### Build (rollup + babel)

One `input` holds both entries (main + `/ssr`); two builds emit it into three directories:

```
dist/
├── esm/      index.mjs · ssr.mjs · <shared>-[hash].mjs · index.d.mts · ssr.d.mts
├── cjs/      index.js  · ssr.js  · <shared>-[hash].js  · index.d.ts  · ssr.d.ts
└── source/   index.jsx · ssr.jsx · <shared>-[hash].jsx   (types stripped, JSX kept)
```

**Both entries in one `input`, in every build.** Rollup bundles each build's module graph on its own, so an input per entry copies every shared module into both entries — `context.ts` included — and `/ssr`'s `useDeferred` / `<Await>` then read contexts the main entry's `RouterProvider` never provides (#2583). `tests/functional/rollup-chunks-2583.test.ts` loads `rollup.config.mjs` the way `rollup -c` does, generates in memory, and requires that no module loads twice when both subpaths resolve through one condition — the targets plus every chunk they import.

**The `solid` export condition.** `esm` / `cjs` are compiled by `babel-preset-solid` for the DOM, not hydratable; an SSR build that loads them throws "Client-only API called on the server side" at module load. `dist/source` (`@babel/preset-typescript` only, rollup `jsx: "preserve"`) is published under `solid`: vite-plugin-solid resolves it, bundles the package into SSR builds, and compiles it for the consumer's target (DOM, hydratable or SSR). The key sits after `@real-router/internal-source` and `types` and ahead of `import` / `require` — a bundler takes the first key its conditions match. The same test pins that order, which file and format each target is, and that only what `solid` loads holds JSX.

**Externals are derived, not listed.** `externalFrom` in `rollup.external.mjs` builds the rule from `package.json`: every `dependencies` and `peerDependencies` entry, with its subpaths, stays an import — the rule tsdown applies to the other adapters. Rollup copies anything else into `dist` without a warning. `tests/functional/rollup-external-2300.test.ts` walks `src/`, the `dom-utils` symlink included, requires every bare specifier to be external, and requires every entry in `rollup.config.mjs` to pass that rule.

## Architecture

**Dual Context Pattern:**

- `RouterContext` - `{ router, navigator, routeSelector }` (all stable, never reactive). `routeSelector(routeName)` is the active-route test consumed by Link's fast path: it answers `router.isActiveRoute(routeName)` through the shared `createActiveNameSelector` (see "Link active state: `routeSelector`" below).
- `RouteContext` - `Accessor<RouteState>` (reactive signal, updates on every navigation)

**Subscription Layer:** Hooks use `@real-router/sources` (`createRouteSource`, `createRouteNodeSource`, `createActiveRouteSource`, `getTransitionSource`, `createDismissableError`) via `createSignalFromSource` (createSignal + onCleanup) or `createStoreFromSource` (createStore + reconcile). `RouterProvider` builds its route signal and `routeSelector` with `createRouteSelector`, over `createRouteSource` and `createActiveNameSelector`.

## Hooks

| Hook                               | Returns                                                                                                                     | Reactive?                            |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `useRouter()`                      | `Router`                                                                                                                    | Never                                |
| `useNavigator()`                   | `Navigator` — exposes navigate, subscribe, subscribeLeave, isLeaveApproved, and more                                        | Never                                |
| `useRoute()`                       | `Accessor<RouteState>`                                                                                                      | Every navigation                     |
| `useRouteNode(name)`               | `Accessor<RouteState>`                                                                                                      | Only when node active/inactive       |
| `useRouteUtils()`                  | `RouteUtils`                                                                                                                | Never                                |
| `useRouterTransition()`            | `Accessor<RouterTransitionSnapshot>` — includes `isLeaveApproved` field                                                     | On transition start/end              |
| `useRouteStore()`                  | `RouteState` (store)                                                                                                        | Granular — per-property              |
| `useRouteNodeStore(name)`          | `RouteState` (store)                                                                                                        | Granular — per-property, node-scoped |
| `useRouteExit(handler, options?)`  | `void` — wraps `router.subscribeLeave` with abort + same-route guards (handler captured at hook call)                       | Never (subscription is stable)       |
| `useRouteEnter(handler, options?)` | `void` — fires at mount and on each later navigation while mounted, via `useRoute()` accessor + `route.transition.from` (handler captured at hook call) | Never (effect is fine-grained)       |

## Exports

| Export                             | Type      | Description                                                                                                                                                                                                                                                              |
| ---------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `RouterProvider`                   | Component | Context provider for router instance                                                                                                                                                                                                                                     |
| `Link`                             | Component | Navigation link with active state detection                                                                                                                                                                                                                              |
| `RouteView`                        | Component | Declarative route matching                                                                                                                                                                                                                                               |
| `RouterErrorBoundary`              | Component | Declarative navigation error UI (auto-resets on next successful navigation)                                                                                                                                                                                              |
| `useRouter()`                      | Hook      | Get router instance                                                                                                                                                                                                                                                      |
| `useNavigator()`                   | Hook      | Get navigator instance                                                                                                                                                                                                                                                   |
| `useRoute()`                       | Hook      | Subscribe to all route changes                                                                                                                                                                                                                                           |
| `useRouteNode(name)`               | Hook      | Subscribe to specific node changes                                                                                                                                                                                                                                       |
| `useRouteUtils()`                  | Hook      | Get route tree utilities                                                                                                                                                                                                                                                 |
| `useRouterTransition()`            | Hook      | Subscribe to transition state                                                                                                                                                                                                                                            |
| `useRouteStore()`                  | Hook      | Store-based granular route state                                                                                                                                                                                                                                         |
| `useRouteNodeStore(name)`          | Hook      | Store-based granular node-scoped state                                                                                                                                                                                                                                   |
| `useRouteEnter(handler, options?)` | Hook      | Fires at mount and on each later navigation via `createEffect` + `transition.from`                                                                                                                                                                                                    |
| `useRouteExit(handler, options?)`  | Hook      | Wraps `router.subscribeLeave` with abort + same-route guards                                                                                                                                                                                                             |
| `link`                             | Directive | Low-level navigation directive (`use:link`)                                                                                                                                                                                                                              |
| `RouterContext`                    | Context   | Solid context carrying `RouterContextValue` (`{ router, navigator, routeSelector }`). Prefer `useRouter` / `useNavigator` for read-only access — consume `RouterContext` directly only for advanced composition (custom hook bridges, testing, multi-provider wrappers). |
| `RouteContext`                     | Context   | Solid context carrying `Accessor<RouteState>` — the reactive route snapshot. Prefer `useRoute` for normal use; consume directly when building custom hooks that need to layer effects on the existing accessor.                                                          |
| `RouterContextValue`               | Type      | Shape of `RouterContext` — `{ router, navigator, routeSelector }`. Re-exported for type-only consumers writing their own provider wrappers.                                                                                                                              |
| `createDirectionTracker`           | Function  | Optional back/forward annotation utility, re-exported with its `DirectionTracker` type (#2587). Install it before `usePlugin(browserPlugin)`; `RouterProvider` does not consume it.                                                                                     |

## Differences from React and Preact Adapters

| Aspect                    | React/Preact                            | Solid                            |
| ------------------------- | --------------------------------------- | -------------------------------- |
| Hook return types         | Values                                  | Accessors (`Accessor<T>`)        |
| `useSyncExternalStore`    | Native or polyfill                      | `createSignalFromSource`         |
| `memo()`                  | Required                                | Not needed — components run once |
| `useCallback`             | Required for stable refs                | Not needed                       |
| Params stabilization      | `canonicalJson` in sources              | `canonicalJson` in sources       |
| Active class on Link      | `className` string concat               | `class` string concat            |
| Context count             | 3 (Router, Navigator, Route)            | 2 (Router+Navigator, Route)      |
| `keepAlive` / Activity    | React 19.2+ only                        | Not available                    |
| Entry points              | Main + Legacy + `/ssr` + `/legacy/ssr` + `/ink` + RSC (React) / Main + `/ssr` (Preact) | Main + `/ssr` |
| Build tool                | tsdown                                  | rollup + babel-preset-solid      |
| RouteView child detection | Element type checking                   | Symbol-based `$$type` markers    |

## Promise-Based Navigation

Link navigates through `navigateWithHash` (from `dom-utils/link-utils`), which hands back `router.navigate()`'s own promise with core's handler already attached: an expected refusal is silent, any other rejection is logged once as `[router] Unexpected navigation error` whether or not it is caught, and none is left unhandled. The `.catch(() => {})` adds nothing to that, and a handler of the adapter's own that logged would print an unexpected rejection twice:

```typescript
navigateWithHash(router, resolved.name, resolved.params ?? EMPTY_PARAMS, resolved.search, local.hash, local.routeOptions).catch(() => {});
```

## SSR-feature surface — `@real-router/solid/ssr`

All SSR-aware components/hooks live at the `/ssr` subpath. Eight exports total — symmetric with `@real-router/react/ssr`:

| Export                                        | Kind      | Purpose                                                                                                                                                                                                                                                         |
| --------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<ClientOnly fallback={…}>`                   | component | `createSignal(false)` + `onMount` + `<Show>` — SSR emits `fallback`, post-mount swap reveals `children`.                                                                                                                                                        |
| `<ServerOnly fallback={…}>`                   | component | Symmetric inverse.                                                                                                                                                                                                                                              |
| `<Streamed fallback={…}>`                     | component | Cross-adapter alias for Solid `<Suspense fallback={…}>`.                                                                                                                                                                                                        |
| `<Await<T> name="key">{(value) => …}</Await>` | component | Reads a deferred promise via `createResource` — pairs with `defer()` from `ssr-data-plugin`. **Falsy values reach the render-prop:** the gate is `resource.state === "ready"` (not truthiness), so `0`, `false`, `null`, and `""` still call `children(value)`. |
| `<HttpStatusCode code={N}/>`                  | component | Render-time HTTP status declaration. Writes `code` to the nearest `<HttpStatusProvider>`'s sink during render and returns `null`. Last write wins. No-op without provider.                                                                                      |
| `<HttpStatusProvider sink={...}>`             | component | Provides an `HttpStatusSink` to descendant `<HttpStatusCode />` instances via Solid context.                                                                                                                                                                    |
| `useDeferred<T>(key)`                         | hook      | Returns the deferred Promise accessor. **Missing key → forever-pending promise** (`NEVER_PROMISE` sentinel): surfaces loader/consumer key drift as a visible `<Suspense>` fallback rather than a silent runtime error. Use a key the loader actually declared.  |
| `createHttpStatusSink()`                      | utility   | Returns a fresh `HttpStatusSink` (`{ code: number \| undefined }`) — construct one per request, read `sink.code` after `renderToString`/`renderToStream` to apply to the response.                                                                              |

Built on `onMount` + `<Show>` for the boundary components (Solid runtime guarantees `onMount` never fires during `renderToString`/`renderToStream`, so the initial render emits the SSR-side branch). `<HttpStatusCode>` reads `useContext` and writes during render — no DOM, no hydration mismatch.

```tsx
import {
  ClientOnly,
  ServerOnly,
  HttpStatusCode,
  HttpStatusProvider,
  createHttpStatusSink,
} from "@real-router/solid/ssr";

<ClientOnly fallback={<Skeleton />}>
  <BrowserApiWidget />
</ClientOnly>

// Render-time HTTP status decision
<HttpStatusCode code={404} />

// entry-server.tsx
const sink = createHttpStatusSink();
const html = renderToString(() => (
  <HttpStatusProvider sink={sink}>
    <App />
  </HttpStatusProvider>
));
response.status(sink.code ?? 200).send(html);
```

## Gotchas

### `useRouteExit` / `useRouteEnter` Handler Is Captured At Init

Solid components run **once** at mount — the `handler` argument is captured in
closure at the call site and is **not reactive**. Replacing the handler
reference between renders has no effect (there are no renders). If you need
behavior that varies over time, derive it from a signal **inside** the handler
body:

```tsx
const [draft, setDraft] = createSignal<Draft | null>(null);

useRouteExit(async ({ signal }) => {
  const current = draft(); // read signal inside handler
  if (current) await api.save(current, { signal });
});
```

Same applies to `useRouteEnter`. This contrasts with React/Preact, where
`useRouteExit` keeps a `handlerRef` that's updated on every render.

### `useRouteExit` Subscribes In `onMount`

So a page that a `<Suspense>` has not shown yet stays out of the leave cycle.
The rule, and the nesting it does not cover, are the docblock of
`src/hooks/useRouteExit.tsx`; the cells of the `#3138` describe in
`tests/functional/useRouteExit.test.tsx` hold both.

### Synchronous `router.navigate()` inside a `useRouteExit` handler throws `REENTRANT_NAVIGATION`

A `useRouteExit` exit handler runs as a transition-event listener — it is
forwarded into `router.subscribeLeave` with no isolation. Core bans a
**synchronous** `router.navigate()` (and `navigateToDefault` / `navigateToState`
/ `navigateToNotFound`) called from inside such a listener: it throws
`RouterError(REENTRANT_NAVIGATION)` at the facade (#1030–#1035), so a redirect
written straight into the handler body tears the exit down instead of navigating.
**Defer it** out of the listener call stack — wrap in `queueMicrotask(...)`, or
`await` anything first (any `await` / `.then` moves the call off the listener
stack, where navigation is allowed):

```tsx
useRouteExit(({ nextRoute }) => {
  if (nextRoute.name === "checkout" && !isAuthed()) {
    // WRONG — throws REENTRANT_NAVIGATION (synchronous, inside the listener):
    //   router.navigate("login");
    queueMicrotask(() => router.navigate("login")); // CORRECT — deferred
  }
});
```

The same ban applies to `useRouteEnter` handlers.

### Hooks Return Accessors, Not Values

```typescript
const routeState = useRoute(); // Accessor<RouteState>
const { route } = routeState(); // Call it to read the value

const nodeState = useRouteNode("users");
const { route } = nodeState(); // Same pattern
```

### Never Destructure Props

Solid props are getters. Destructuring breaks reactivity:

```typescript
// WRONG — loses reactivity
function MyComponent({ routeName, routeParams }) { ... }

// CORRECT — access via props
function MyComponent(props) {
  const href = createMemo(() => router.buildPath(props.routeName, props.routeParams));
}
```

### useRouter vs useRoute

```typescript
const router = useRouter(); // Stable — never reactive
const routeState = useRoute(); // Accessor — call to read, reactive
const { route } = routeState(); // Read inside reactive context
```

### useRoute throws when route is undefined

`useRoute()` returns `Accessor<{ route: State<P>; previousRoute?: State }>` —
`route` is **non-nullable**. The hook throws if the router shows no page at the
point of subscription: before the first one opens, and after a stop or a dispose.
`useRouteNode(name)` and `useRouteStore()` stay nullable — node inactivity is
a legitimate business state, not a lifecycle error.

```tsx
// Unnecessary — `route` is never undefined here:
const state = useRoute();
return <Show when={state().route}>{(r) => <p>{r().name}</p>}</Show>;

// Correct:
const state = useRoute();
return <p>{state().route.name}</p>;
```

### Typed route params via generic

`useRoute<P>()` accepts an optional generic so `route.params` is typed without `as` casts at the call site. The cast happens once inside the hook; no runtime change. The generic types the **path** channel (`route.params`) only — `route.search` (query channel, RFC-4 M2 / #1548) keeps its own `SearchParams` shape from `@real-router/core`, always present (`{}` when there are no query params).

```typescript
type RouteParams = { id: string } & Params;

const routeState = useRoute<RouteParams>();
const id = routeState().route.params.id; // typed as string (path channel)
const sort = routeState().route.search.sort; // query channel — not narrowed by the generic
```

### useRouteNode Semantics

```typescript
useRouteNode(""); // Root — ALL route changes
useRouteNode("users"); // Only "users" and "users.*" routes
```

### previousRoute is Global

```typescript
// Navigation: users.list → items → users.view
useRouteNode("users")().previousRoute; // = items (not users.list!)
```

### Store Hooks Hold Copies (#3170)

`useRouteStore()` and `useRouteNodeStore()` copy the plain data of every snapshot:
`reconcile` writes the next snapshot into the objects a store holds, and those must not be
the router's. What follows from it:

- **Compare rows by `id`, not by reference.** An object published under two paths
  (`{ rows, current: rows[1] }`) is two objects in the store. `reconcile` matches rows by
  `id`; rows without one keep their place in the list, not their object. What two states
  share is two objects as well, `route.context.user` and `previousRoute.context.user` for one.
- **Call the hook once and hand the store down.** Every call copies the state for itself
  at each navigation, and keeps its copy.
- **Some of what a plugin publishes has no copy and goes in as it is**: a class instance,
  what a Solid store holds and an object with a getter, which both stay live, a list with
  a class or a field of its own, and an object that is inside itself, such as a menu whose
  items have a `parent`. When the next state has another one in its place, what reads it
  re-runs, and new row objects in it are built again. What is beside it stays granular. A
  frozen object with a getter is copied, with the value of that moment.
- **A store does not see what is written into `state.context` after the navigation was
  announced**: a loader's data under `start()`, for a store created before it. Nothing
  tells a component of such a write, so mount what shows it after `start()` has resolved.
- **Give `navigate()` a copy of an array read from the store**:
  `{ ...store.route.search, tags: [...store.route.search.tags] }`. A URL plugin cannot write
  the store's own array, a proxy, into the history entry, and the address stays where it
  was. The state that got an array of a `useRouteNodeStore()` may change with the store.
- On a server nothing is copied: Solid's server store writes into nothing below its top level.
  A comparison by reference that marks a row in the server's HTML marks none in the browser.

### `RouterErrorBoundary` Builds the Fallback per Error (#3188)

The fallback is called again for each new error object, as Solid's own `<ErrorBoundary>`
does it. What the fallback held — the focus, the text of an input — starts over, so state
that outlives an error belongs outside it. Whatever the fallback starts, a redirect for
one, starts again with each error. `SAME_STATES` is one shared error object: a repeated
one keeps the fallback.

### createSignalFromSource Ownership

`createSignalFromSource` calls `onCleanup` — it must be called inside a reactive owner (component, `createRoot`, etc.). Don't call it at module level.

### RouteView Marker Objects

`Match`, `Self`, and `NotFound` return plain objects, not JSX elements. They carry a `$$type` Symbol property that `RouteView` uses to identify them. Don't try to render them directly or check their type with `instanceof`.

```tsx
// WRONG — Match is not a real component in the JSX sense
const el = (
  <RouteView.Match segment="users">
    <UsersPage />
  </RouteView.Match>
);
el.type === RouteView.Match; // false — this is a marker object

// CORRECT — use inside RouteView only
<RouteView nodeName="">
  <RouteView.Match segment="users">
    <UsersPage />
  </RouteView.Match>
</RouteView>;
```

### `RouteView.Self` — render parent node exactly

`<RouteView.Self>` fires when the active route name **equals** the parent's `nodeName` (exact match, not descendant). Use it for the "index" rendering at a node:

```tsx
<RouteView nodeName="users">
  <RouteView.Self>
    <UsersIndex /> {/* active route name === "users" exactly */}
  </RouteView.Self>
  <RouteView.Match segment="profile">
    <UserProfile /> {/* "users.profile" or any descendant */}
  </RouteView.Match>
  <RouteView.NotFound>
    <NotFoundPage />
  </RouteView.NotFound>
</RouteView>
```

**Precedence inside one RouteView (see `helpers.tsx` `buildRenderList`):**

1. `<Match>` first-wins — if any `<Match>` activates, both `<Self>` and `<NotFound>` are suppressed
2. `<Self>` first-wins — only the first `<RouteView.Self>` contributes; later instances are ignored
3. `<NotFound>` first-wins — only the first `<RouteView.NotFound>` contributes; later instances are ignored (#1439, symmetric with `<Self>`)
4. `<Self>` wins over `<NotFound>` if no `<Match>` activates (rare edge — applies only when `nodeName === UNKNOWN_ROUTE`)

Accepts an optional `fallback` prop (`JSX.Element`) — symmetric with `<Match fallback>`, wraps children in `<Suspense>`. Use with `lazy()` to defer the index chunk.

### Match `fallback` Prop (Suspense)

`Match` accepts an optional `fallback` prop (`JSX.Element`). When provided, the matched content is wrapped in Solid's `<Suspense>` with that element as the fallback. Use this with `lazy()` to show a loading state while the component chunk loads.

```tsx
import { lazy } from "solid-js";

const LazyDashboard = lazy(() => import("./Dashboard"));

<RouteView nodeName="">
  <RouteView.Match segment="dashboard" fallback={<Spinner />}>
    <LazyDashboard />
  </RouteView.Match>
</RouteView>;
```

Without `fallback`, no `<Suspense>` boundary is added — the prop is entirely optional.

### No keepAlive

RouteView renders only the active match. On navigation, the previous component disposes completely — state is lost:

```tsx
<RouteView nodeName="">
  <RouteView.Match segment="users">
    <UsersPage /> {/* Disposes when navigating away */}
  </RouteView.Match>
</RouteView>
```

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
`href` (passed to `buildHref` at the search position), and — paired with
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
`NavigationTarget` — #532). Solid enforces the exclusion in the type (react/preact
do too; svelte/vue/angular enforce it at runtime only, their prop systems
preclude a strict never-union).

### Empty `routeName` Link is inactive in every router state (#1427)

`<Link routeName="">` is a misuse pattern (an empty name matches no route). The
canonical answer is `router.isActiveRoute("") === false`, and the Link honors it
in **every** state, however the empty name arrives: `""` at mount, no name at all
(only a JS caller can — the types require `routeName` or `to`), or a name unset to
`""` or `undefined` after mount. The fast-path accessor (`components/Link.tsx`)
reads the name on every change and answers an empty or absent one itself, as
`false`, so an absent name never reaches the `routeSelector`; `routeSelector("")`
answers `false` as well (Invariant 3 of `tests/property/routerProvider.properties.ts`).

```tsx
// A misused empty-name Link is never active (tracks router.isActiveRoute("")):
<Link routeName="" activeClassName="active">Home</Link>  // never "active"

// CORRECT — pass a real route name.
<Link routeName="home" activeClassName="active">Home</Link>
```

Locked by `tests/functional/Link.test.tsx` (unstarted: `""` at mount, no name, a
name unset after mount) + `tests/integration/Link.test.tsx` (inactive before
**and** after start).

### Link active state: `routeSelector` (#2947)

`RouterProvider` builds `routeSelector` with `createRouteSelector`
(`src/createRouteSelector.ts`) over the shared `createActiveNameSelector` of
`@real-router/sources`. It answers what `router.isActiveRoute(name)` answers — a
link to a route that declares `forwardTo` is lit on the page the forward lands
on — and `false` for `""`. The answers are written in the Solid batch that
writes the `useRoute()` signal, so link classes are written before the effects
that read `useRoute()` re-run (`tests/functional/routeSelector-2947.test.tsx`).

A provider holds three router subscriptions: the shared selector, held on `""`
from its creation; its route source; and a listener that delivers the answers
on an emission the route source does not pass on. The `createRouteSelector`
docblock names what this does not cover — among them, a computation that throws
in that batch with no `ErrorBoundary` above it leaves link classes stale.

### Link Props Are Captured at Init (Slow Path)

Solid components run once. Link's slow-path `isActive` subscription (`createActiveRouteSource`) captures `routeName`, `routeParams`, `activeStrict`, `ignoreQueryParams` at init time — they are **not reactive**. If the parent dynamically changes these props, the active class won't update.

The fast path (`routeSelector`) IS reactive for `routeName` because `local.routeName` is read inside the accessor each time.

**Slow path is used when:** `activeStrict=true`, `ignoreQueryParams=false`, custom `routeParams`, a `routeSearch` value, a `to` descriptor, or `hash !== undefined` (#532, #1548) — the shared `routeSelector` asks core with the name alone (no params, no query, no hash), so a `routeSearch`/`to` link needs the slow path exactly like a custom `hash`.

The `useFastPath` decision itself is also captured at init — changing `activeStrict`/`ignoreQueryParams`/`routeParams`/`routeSearch`/`hash` mid-session does NOT switch fast↔slow path. The Link stays on whichever path it chose on first render. In particular, if `hash` flips from `undefined` to a value (or vice versa) mid-session, the path decision does not flip — workaround: force remount via `<Show keyed when={...}>` (see example below).

**Workaround:** Use static props on Link. For dynamic route switching, force a fresh Link instance per route via `<Show keyed>` — Solid mounts a new subtree every time the `when` accessor's value changes by reference, which gives the slow path a fresh init capture.

**Root cause:** `createActiveRouteSource` API accepts values, not getters. Fixing this requires Sources API changes.

```tsx
// CORRECT — static props, works fine
<Link routeName="users" activeStrict />

// CAUTION — dynamic routeName on slow path, active class won't react
<Link routeName={dynamicRoute()} activeStrict />

// WORKAROUND — Show keyed forces remount when the route changes
//
// Solid has no React-style `key` prop that triggers remount; passing
// `key={...}` to Link is silently ignored. The idiomatic remount lever is
// `<Show keyed>` (or `<Index>` / `<For>` for lists), which throws away the
// inner subtree and creates a fresh one whenever the keyed value changes.
<Show keyed when={dynamicRoute()}>
  {(routeName) => <Link routeName={routeName} activeStrict />}
</Show>
```

### `<Link hash>` Prop (#532)

`hash?: string` — URL fragment (decoded, no leading `#`). Tri-state:

- `undefined` (default) — preserves the current `state.context.url.hash` on click.
- `""` — clears the hash.
- `"value"` — sets the hash; click routes through `navigateWithHash`, which adds `force: true, hashChange: true` when the requested hash differs from `state.context.url.hash` and the link points at the page the router shows, so core's `SAME_STATES` does not swallow the click (the rule and its exceptions: `navigateWithHash` in `shared/dom-utils/CLAUDE.md`).

`hash` participates in the cached `createActiveRouteSource` key on the slow path. Active state is hash-aware: when `hash` is set, the Link is active iff route matches AND `state.context.url.hash` equals expected. The fast-path `routeSelector` is hash-agnostic — passing `hash` forces the slow path (see "Link Props Are Captured at Init (Slow Path)" above for the init-capture caveat). Under hash-plugin (no `url` context namespace) a non-empty `hash` never matches, while `hash=""` matches whenever the route does.

### use:link Options Are Captured Once

The `use:link` directive calls `accessor()` once at init. If the accessor returns reactive values, subsequent changes are **not tracked** — href, active class, and click target remain initial values.

**Root cause:** Same as Link slow path — `createActiveRouteSource` accepts values, not getters.

For reactive navigation links, use the `<Link>` component instead. Called again on the
same element, from an effect for one, the directive replaces the route it opens.

> **Testing note:** the signal-reactivity gotcha is unit-tested. `link-directive.test.tsx` →
> `"should NOT track Solid signal changes"` mounts `<a use:link={{ routeName: signal() }}>`,
> flips the signal, and asserts `href` stays at its captured-once value. `vitest.config.mts`
> runs `vite-plugin-solid` — the **same** `babel-preset-solid` pipeline as production — so the
> JSX compiles for real. The test uses the object-literal form `{ routeName: signal() }` with
> the signal read inside — the only valid `use:link` form (see "use:link Takes the OBJECT
> Form" below; #976). `examples/web/solid/use-link-directive` adds an end-to-end pin (full
> Vite build + browser).

### When a `use:link` Has Its Turn (#3328)

After the handlers of what is inside the link and its own, before the `onClick` of what
is around it. The route stays closed if one of them has called `preventDefault()`, or if
one inside the link has stopped the click. Inside an `<a>` an `onClick` that stops it is
not enough: the browser would follow the `href`, so the route opens.

The handlers run before the navigation. One that calls `router.navigate()` itself loses
to the link, which navigates after it: call `preventDefault()` there.

Solid keeps an `onClick` in the element's `$$click` property, and calls the handlers of a
page from one listener at `document`, from the target up. The directive puts an accessor
there. What Solid reads from it is the directive's own handler, which calls the
consumer's and then gives the link its turn. What Solid writes to it, at a render or a
spread, becomes the consumer's.

A listener of the element gives the turn to a click that has no `onClick` on its way, or
that somebody stops at the element. `onMount` moves it to the end of the element's
listeners, after the `on:click` that the compiler adds after the directive. Where a
listener around the link stops the click before `document`, the turn is there.

When the click passes an `onClick`, the link's own or one inside it, a native listener
around the link hears it before the route opens. One that prevents it keeps the route
closed, and one that passes over prevented clicks does not pass over this one. Where that matters, write the
handler as `on:click`, before `use:link`: the turn is at the element then.

The compiler runs the attributes of an element from the last to the first, so an
`on:click` written after `use:link` listens before the directive. If such a handler
takes a `<button>` or a `<div>` off the page, the link opens nothing. Write it before
`use:link`, or as `onClick`.

### use:link Requires useRouter Context

The `link` directive calls `useRouter()` internally, so it must be used inside a component that has access to the router context (i.e., inside `<RouterProvider>`):

```tsx
// CORRECT — inside RouterProvider
<RouterProvider router={router}>
  <a use:link={{ routeName: "home" }}>Home</a>
</RouterProvider>

// WRONG — outside RouterProvider, useRouter() throws
<a use:link={{ routeName: "home" }}>Home</a>
```

### use:link Takes the OBJECT Form, Not an Accessor (#976)

Pass the options **object** directly. Solid's compiler wraps a directive value
into an accessor at compile time (`use:link={X}` → `link(el, () => X)`), so the
value you write IS the options object the directive reads:

```tsx
// CORRECT — object form (canonical). babel wraps it into the accessor.
<a use:link={{ routeName: "users", routeParams: { id: "123" } }}>User</a>

// WRONG — accessor form double-wraps into `() => (() => options)`, so the
// directive receives a FUNCTION instead of the options. The <a> never gets an
// href and clicks navigate nowhere. TypeScript rejects this with TS2322.
<a use:link={() => ({ routeName: "users", routeParams: { id: "123" } })}>User</a>
```

The `JSX.Directives.link` augmentation (in `src/directives/link.tsx`) types the
value as `LinkDirectiveOptions | undefined` and is shipped in the published
declarations, so consumers get the same TS2322 on the accessor form that the
package's own tests do — the form is rejected uniformly everywhere.

The directive captures the options **once** at init (see "use:link Options Are
Captured Once" above) — reactive values inside the object are NOT tracked. For
reactive route switching, use the `<Link>` component instead.

### Hook Caching via `@real-router/sources`

All **source** caches live inside `@real-router/sources`. The adapter keeps two caches of its own: `useRouteUtils` memoizes `RouteUtils` per router in a module-level `WeakMap<Router, { tree, utils }>` (rebuilt when the router's tree is replaced), and `RouteView`'s `helpers.tsx` holds a module-scoped `Map` of segment candidates keyed by route name. N components calling `useRouteNode("users")` against the same router share ONE source — one router subscription, one `shouldUpdate` call per navigation, not N.

| Hook / Component          | Source factory                                                                                                                                                                                                                     |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useRoute()`              | **non-cached** `createRouteSource(router)` — `RouterProvider` builds ONE instance and shares it via `RouteContext`; every `useRoute()` reads that same signal (shared per-Provider through context, **not** via the sources cache) |
| `useRouteStore()`         | **non-cached** `createRouteSource(router)` — a **fresh** source per call: each consumer gets its own router subscription + reconcile pass (NOT shared — see the note below)                                                        |
| `useRouteNode(name)`      | cached `createRouteNodeSource(router, nodeName)`                                                                                                                                                                                   |
| `useRouteNodeStore(name)` | cached `createRouteNodeSource(router, nodeName)`                                                                                                                                                                                   |
| `useRouterTransition()`   | cached `getTransitionSource(router)`                                                                                                                                                                                               |
| `RouterErrorBoundary`     | cached `createDismissableError(router)` — shared error source with integrated dismissal state                                                                                                                                      |
| Link (fast path)          | cached `createActiveNameSelector(router)`, read through `RouterContext`'s `routeSelector` — one selector per router, shared with every provider and every other adapter's links on that router                                   |
| Link (slow path)          | cached `createActiveRouteSource(router, name, params, search, opts)` — params/search hashed via `canonicalJson` (the bag's key order ignored)                                                                                             |

> **`useRoute()` vs `useRouteStore()` sharing.** `useRoute()` is shared
> per-`RouterProvider`: the Provider builds one `createRouteSource` and hands the
> same accessor to every `useRoute()` consumer through `RouteContext` — one
> route-source subscription for the whole tree. `useRouteStore()` is **not** shared:
> it calls `createRouteSource(router)` itself on every invocation (the factory
> is non-cached by design), so N store consumers create **N** sources → N router
> subscriptions, N copies of the state and N reconcile passes per navigation. The lifecycle is still
> correct (each bridge's `onCleanup` removes its own subscription — no leak), but
> for a single shared store call `useRouteStore()` once high in the tree and pass
> the store down through your own context.

Routers are WeakMap keys in sources, so per-router state is automatically released when the router is GC'd — no explicit teardown needed. Lazy sources disconnect from the router when their last listener unsubscribes, and a read made while they have no listener answers from the router ([#2909](https://github.com/greydragon888/real-router/issues/2909)) — so signals never observe stale values: the only `useRouteNode` reader of a node, behind a `<Show>` toggled off → navigate → on, reads the **current** route already in `createSignal(source.getSnapshot())`, not the stale pre-disconnect snapshot, and its first subscribe catches up as well ([#765](https://github.com/greydragon888/real-router/issues/765)). Pinned by `tests/functional/reactive-lifecycle.test.tsx` (P1: "the only useRouteNode reader behind <Show> is fresh after off → navigate → on"). No workaround needed — the sole reader may be gated behind `<Show>`.

## SSR

The client API needs no SSR variant: the same `RouterProvider`, `Link`, and hooks work under `solid-js/web` (`renderToString` / `renderToStream`) — no `if (typeof window !== "undefined")` shims, no platform branches in hot paths. The SSR-feature components and hooks live at `@real-router/solid/ssr` (see "SSR-feature surface" above).

Verified end-to-end by the SSR examples under `examples/web/solid/ssr-examples/` (their `e2e/` specs own the scenario counts), among them:

- [`examples/web/solid/ssr-examples/ssr/`](../../examples/web/solid/ssr-examples/ssr) — classical `renderToString` + `generateHydrationScript()` + cookie-based DI + `canActivate` guards + query params + nested loaders
- [`examples/web/solid/ssr-examples/ssr-streaming/`](../../examples/web/solid/ssr-examples/ssr-streaming) — `renderToStream` + `<Suspense>` + `createResource` + `<ErrorBoundary>` (true OOO Suspense placeholders + selective hydration, incl. a `<template id="...">` chunk proof)
- [`examples/web/solid/ssr-examples/ssg/`](../../examples/web/solid/ssr-examples/ssg) — `getStaticPaths` + per-route meta tags + dual-mode mount (`hydrate` vs `render` ternary) + 404.html + sitemap.xml

### Verified Patterns

- **`generateHydrationScript()` is mandatory** — Solid's only adapter-level constraint that differs from React/Vue. The function returns the inline `<script>` that bootstraps `window._$HY`, the runtime that Solid's hydration markers (`data-hk`) and OOO splice scripts (`$df(...)`) require. The server returns it as a separate `RenderResult` field; the Express layer injects it via a `<!--ssr-hydration-script-->` placeholder ahead of the body
- **`vite-plugin-solid({ ssr: true })` is mandatory** — flips `hydratable: true` for both client and server bundles and `generate: 'ssr'` for the server. Without it, the client bundle has no hydration markers and the first render mismatches
- **No adapter-specific Vite resolution** — vite-plugin-solid resolves the package's `solid` export condition (see Build) and compiles the adapter with the app's own `ssr: true` settings. The SSR examples carry no `@real-router/internal-source` or `ssr.resolve.conditions`. The ones with a dev server keep `ssr.noExternal: [/^@real-router\//]`, a monorepo-only need: in dev, vite-plugin-solid externalizes the adapter's dependencies (`sources`, `route-utils`), and Node would load them with a second copy of the workspace-linked `@real-router/core`
- **`hydrate` and `render` are different functions** — both live in `solid-js/web`. `render(fn, node)` mounts fresh; `hydrate(fn, node)` claims existing DOM. Mixing them silently produces flicker. SSG dual-mode mount: `const factory = rootElement.firstElementChild ? hydrate : render; factory(() => <RouterProvider>…</RouterProvider>, root)`
- **`onMount` is SSR-safe** — Solid guarantees that `onMount` callbacks never fire during `renderToString`/`renderToStream`. The adapter's `RouterProvider` uses `onMount` for `announceNavigation` / `scrollRestoration` / `scrollSpy` / `viewTransitions` setup; all are correctly client-only by Solid runtime contract, no manual `isServer` branching needed
- **Top-level `<Show>` for UNKNOWN_ROUTE**, not `<RouteView.NotFound>` — `<RouteView.NotFound>` as a sibling to multiple `<RouteView.Match>` blocks triggers a hydration mismatch in vite-plugin-solid 2.11.x ("Hydration Mismatch. Unable to find DOM nodes for hydration key"). The server allocates hk only for the rendered branch, the client allocates hk for every Match marker — counters drift and the first paint dies. App-level `<Show when={routeState().route.name !== UNKNOWN_ROUTE} fallback={<NotFound />}>` keeps RouteView free of conditional siblings and matches the React/Vue pattern. Issue scope: example-side workaround; root-cause investigation in vite-plugin-solid is tracked separately
- **No `browser-plugin` on the server** — register it only in `entry-client.tsx`. The server uses bare `cloneRouter(...).start(url)` with the explicit URL string; `browser-plugin` exists for client-side `popstate` + `pushState` and would touch `globalThis.history`/`window.location` during SSR

See also: [Solid Integration — Server-Side Rendering](https://github.com/greydragon888/real-router/wiki/Solid-Integration#server-side-rendering) for full server + client entry shapes, and [Streaming SSR — Solid Counterpart](https://github.com/greydragon888/real-router/wiki/Streaming-SSR#solid-counterpart) for the React/Vue/Solid comparison.

## Performance

- `useRouteNode` uses cached `createRouteNodeSource` from `@real-router/sources` — one router subscription per `(router, nodeName)` shared across all consumers
- No `memo()` needed — Solid components run once, signals handle granular updates
- No params stabilization needed — `createActiveRouteSource` hashes params via `canonicalJson` (the bag's key order ignored)
- `Link`'s fast path reads `RouterProvider`'s `routeSelector`: one router subscription for every name, one `router.isActiveRoute` call per held name per navigation, and only the links whose answer changed re-run. Falls back to cached per-(router, key) `createActiveRouteSource` under the slow-path conditions listed in "Link Props Are Captured at Init (Slow Path)".
- Source caches live in `@real-router/sources` and are auto-evicted on router GC; the adapter's own caches are `useRouteUtils`'s per-router `WeakMap` (also released with the router) and `RouteView`'s module-scoped candidate `Map` (bounded by the number of route names)
- `EMPTY_PARAMS` and `EMPTY_OPTIONS` frozen singletons avoid allocation for default props
