# @real-router/solid

> Solid.js bindings with fine-grained signal-based reactivity

**Perf bench (CodSpeed):** this adapter's hot-path suite lives centrally, not in-package (the cross-cutting multi-framework harness needs one prebuild + one V8-flag-wrapped process — see `benchmarks/CLAUDE.md`): `benchmarks/adapter-bench/benches/solid.bench.mts` + `apps/solid.tsx` (benches: navigate-param-swap / navigate-search-active-swap — the commit wrapper is Solid's `flush()`). Run locally: `pnpm -C benchmarks run bench:adapter solid`. Design record: IMPLEMENTATION_NOTES "adapter-bench slot".

## Entry Points

```tsx
// Main entry — client API (router, components, hooks, link())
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

**Peer dependencies:** `@real-router/core`, `solid-js` and `@solidjs/web` >= 2.0.5 < 3.0.0. The 0.29.x releases are the ones for Solid 1.

**Architecture:** Flat structure. All code lives in `src/`. Two entry points — main (`.`) and `/ssr` (full SSR-feature surface mirrored from `@real-router/react/ssr`); no legacy/modern split inside either entry. RouteView included but without `keepAlive` (Solid has no Activity API).

**RouterProvider Props:**

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `router` | `Router` | — | Router instance (required). Read once |
| `announceNavigation` | `boolean \| RouteAnnouncerOptions` | `false` | Enable WCAG-compliant screen reader announcements of each new page — another route or another path — via `aria-live` region, and give the focus to its `<h1>`. A new query or hash says nothing and moves no focus, and a control that the user is changing keeps the focus (#3349). Pass `{ prefix?, getAnnouncementText? }` to customize the announcement text — the callback falls back to the default `h1 → title → route-name` chain when it returns an empty string or throws |
| `scrollRestoration` | `ScrollRestorationOptions` | `undefined` | Opt into scroll capture + restoration. Keyed by `state.path`, the form core prints the location in (#1923). Read once at mount, `scrollContainer` with the rest |
| `scrollSpy` | `ScrollSpyOptions` | `undefined` | Opt into router-coordinated `IntersectionObserver`-driven URL hash spy (#575). `{ selector, rootMargin?, scrollContainer? }`. Empty `selector` / `undefined` = off. Read once at mount, `scrollContainer` with the rest. Requires `browser-plugin` or `navigation-plugin`; under hash-plugin / memory-plugin → warn-once + NOOP |
| `viewTransitions` | `boolean` | `false` | Opt into View Transitions API integration via `createViewTransitions` utility. Read once at mount. No-op on SSR and browsers without `document.startViewTransition`. CSS customization via `::view-transition-*` pseudo-elements |

Each helper is made in `onSettled` and goes with the provider. All but the view transitions follow the page on screen rather than the router — see "A Page That Waits for Its Data Keeps the One Before It" below.

**Announcer internals:** `announceNavigation` enables the shared `createRouteAnnouncer` helper from `shared/dom-utils/route-announcer.ts`. The helper supports `prefix` (default `"Navigated to "`) and `getAnnouncementText(route)` customization options; pass a `RouteAnnouncerOptions` object as `announceNavigation` (`announceNavigation={{ getAnnouncementText }}`) to override them. Whether there is an announcer is decided once, on mount. What it says follows the signals that the option is built from: an effect keeps a copy of the option's last value, and the announcer reads it at each announcement (#3335). An option that throws leaves its last answer. With `announceNavigation` set to `true` the announcer speaks `"Navigated to "` followed by the first non-empty of the page's `<h1>` text, which it waits up to a second for (#3351), `document.title`, the route name (skipped for internal `@@` routes) and `location.pathname`. A Safari-ready window of `100ms` queues early announcements (regression test: `RouterProvider.a11y.test.tsx` — `"rapid navigation before Safari-ready delay..."`); announcements are cleared after `7000ms`.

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
│   ├── useRouteExit.tsx          # Wraps subscribeLeave with the guards of its docblock, from onSettled on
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
│   ├── ClientOnly.tsx          # /ssr — createMountedSignal + <Show>
│   ├── ServerOnly.tsx          # /ssr — symmetric inverse of ClientOnly
│   ├── Streamed.tsx            # /ssr — <Loading> under the cross-adapter name
│   ├── Await.tsx               # /ssr — createMemo over a deferred promise
│   ├── HttpStatusCode.tsx      # /ssr — writes code into the nearest sink during render
│   └── HttpStatusProvider.tsx  # /ssr — provides HttpStatusSink via Solid context
├── directives/
│   └── link.tsx                # ref={link({ routeName })} — makes an element of the app a link
├── utils/
│   ├── createHttpStatusSink.ts # /ssr — fresh { code: undefined } sink per request
│   └── createMountedSignal.ts  # false on a server and in the first render, true once on the page (onSettled)
├── dom-utils/                  # Symlink → shared/dom-utils/ (see root CLAUDE.md)
│   ├── link-utils.ts           # shouldNavigate, targetsAnotherContext, anchorTargetsAnotherContext, isLinkActivation, isInHyperlink, leadsAway, isPropagationStopped, buildHref, buildActiveClassName, applyLinkA11y, shallowEqual, areLinkPropsEqual, navigateWithHash, resolveLinkTarget
│   ├── route-announcer.ts      # createRouteAnnouncer (a11y aria-live region)
│   ├── scroll-container.ts     # resolveContainer, leaveContainer: the box that `scrollContainer` names now, for the two scroll helpers (#3346)
│   ├── scroll-restore.ts       # createScrollRestoration (opt-in capture + restore)
│   ├── scroll-spy.ts           # createScrollSpy (IntersectionObserver → URL hash, #575)
│   ├── view-transitions.ts     # createViewTransitions (subscribeLeave-based VT integration)
│   ├── direction-tracker.ts    # createDirectionTracker (back/forward annotation)
│   ├── page-load.ts            # skipPageLoadCommits (#3364), completeHydration (#3234); hasSamePath — one path, without its query and the slash at its end, for the announcer and the two scroll helpers (#3349)
│   └── index.ts                # barrel
├── RouterProvider.tsx
├── createRouteSelector.ts      # RouterProvider's route signal + routeSelector over createActiveNameSelector
├── context.ts
├── page.ts                     # Internal — the page that a component is on, for useRouteExit (#3463)
├── createSignalFromSource.ts   # Signal bridge (createSignal + onCleanup)
├── createStoreFromSource.ts    # Store bridge (createProjection over a copy of each snapshot)
├── index.tsx                   # Main entry — client API
├── ssr.tsx                     # SSR-feature subpath — client/server boundary components, deferred-data hooks, HTTP status sink
├── types.ts
└── constants.ts
```

### Build (rollup + @solidjs/compiler)

One `input` holds both entries (main + `/ssr`); two builds emit it into two directories:

```
dist/
├── esm/      index.mjs · ssr.mjs · <shared>-[hash].mjs · index.d.mts · ssr.d.mts
└── source/   index.jsx · ssr.jsx · <shared>-[hash].jsx   (types stripped, JSX kept)
```

**ES modules only**, as `solid-js` 2 and `@solidjs/web` themselves are. `exports` names the DOM output under `default`, so a `require` matches it too.

**Both entries in one `input`, in every build.** Rollup bundles each build's module graph on its own, so an input per entry copies every shared module into both entries — `context.ts` included — and `/ssr`'s `useDeferred` / `<Await>` then read contexts the main entry's `RouterProvider` never provides (#2583). `tests/functional/rollup-chunks-2583.test.ts` loads `rollup.config.mjs` the way `rollup -c` does, generates in memory, and requires that no module loads twice when both subpaths resolve through one condition — the targets plus every chunk they import.

**The `solid` export condition.** `esm` is compiled by `@solidjs/compiler` for the DOM, not hydratable; a server that loads it throws "Client-only API called on the server side" at module load. `dist/source` (`@babel/preset-typescript` only, rollup `jsx: "preserve"`) is published under `solid`: `@solidjs/vite-plugin` resolves it, bundles the package into SSR builds, and compiles it for the consumer's target (DOM, hydratable or SSR). The key sits after `@real-router/internal-source` and `types` and ahead of `default` — a bundler takes the first key its conditions match. The same test pins that order, which file and format each target is, and that only what `solid` loads holds JSX.

**Externals are derived, not listed.** `externalFrom` in `rollup.external.mjs` builds the rule from `package.json`: every `dependencies` and `peerDependencies` entry, with its subpaths, stays an import — the rule tsdown applies to the other adapters. Rollup copies anything else into `dist` without a warning. `tests/functional/rollup-external-2300.test.ts` walks `src/`, the `dom-utils` symlink included, requires every bare specifier to be external, and requires every entry in `rollup.config.mjs` to pass that rule.

## Architecture

**Dual Context Pattern:**

- `RouterContext` - `{ router, navigator, routeSelector }` (all stable, never reactive). `routeSelector(routeName)` is the active-route test consumed by Link's fast path: it answers `router.isActiveRoute(routeName)` through the shared `createActiveNameSelector` (see "Link active state: `routeSelector`" below).
- `RouteContext` - `Accessor<RouteState>` (reactive signal, updates on every navigation)

`PageContext` of `src/page.ts` is internal: the page that a component is on, for `useRouteExit`. `RouterProvider` gives the root around all the views, and each `<RouteView>` gives the page that it shows.

**Subscription Layer:** Hooks use `@real-router/sources` (`createRouteSource`, `createRouteNodeSource`, `createActiveRouteSource`, `getTransitionSource`, `createDismissableError`) via `createSignalFromSource` (createSignal + onCleanup) or `createStoreFromSource` (createProjection over that signal). `RouterProvider` builds its route signal and `routeSelector` with `createRouteSelector`, over `createRouteSource` and `createActiveNameSelector`.

## Hooks

| Hook                               | Returns                                                                                                                     | Reactive?                            |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `useRouter()`                      | `Router`                                                                                                                    | Never                                |
| `useNavigator()`                   | `Navigator` — exposes navigate, subscribe, subscribeLeave, isLeaveApproved, and more                                        | Never                                |
| `useRoute()`                       | `Accessor<RouteState>`                                                                                                      | Every navigation                     |
| `useRouteNode(name)`               | `Accessor<RouteState>`                                                                                                      | Only when node active/inactive       |
| `useRouteUtils()`                  | `RouteUtils`                                                                                                                | Never                                |
| `useRouterTransition()`            | `Accessor<RouterTransitionSnapshot>` — includes `isLeaveApproved` field                                                     | At the start and the end of a transition that waits for something |
| `useRouteStore()`                  | `RouteState` (store)                                                                                                        | Granular — per-property              |
| `useRouteNodeStore(name)`          | `RouteState` (store)                                                                                                        | Granular — per-property, node-scoped |
| `useRouteExit(handler, options?)`  | `void` — wraps `router.subscribeLeave` with abort, same-route and own-page guards (handler captured at hook call)           | Never (subscription is stable)       |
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
| `useRouteExit(handler, options?)`  | Hook      | Wraps `router.subscribeLeave` with abort, same-route and own-page guards                                                                                                                                                                                                             |
| `link(options)`                    | Function  | `ref={link({ routeName })}` makes an element of the app a link: its `href`, a11y attributes, active class and clicks                                                                                                                                                    |
| `RouterContext`                    | Context   | Solid context carrying `RouterContextValue` (`{ router, navigator, routeSelector }`). Prefer `useRouter` / `useNavigator` for read-only access — consume `RouterContext` directly only for advanced composition (custom hook bridges, testing, multi-provider wrappers). |
| `RouteContext`                     | Context   | Solid context carrying `Accessor<RouteState>` — the reactive route snapshot. Prefer `useRoute` for normal use; consume directly when building custom hooks that need to layer effects on the existing accessor.                                                          |
| `RouterContextValue`               | Type      | Shape of `RouterContext` — `{ router, navigator, routeSelector }`. Re-exported for type-only consumers writing their own provider wrappers.                                                                                                                              |
| `RouterProviderProps`              | Type      | Props of `RouterProvider`. The option types it names are exported too: `RouteAnnouncerOptions`, `ScrollRestorationOptions`, `ScrollSpyOptions`.                                                                                                                          |
| `RouteUtils` re-export             | Type      | From `@real-router/route-utils`: what `useRouteUtils()` returns.                                                                                                                                                                                                         |
| `createDirectionTracker`           | Function  | Optional back/forward annotation utility, re-exported with its `DirectionTracker` type (#2587). Install it before `usePlugin(browserPlugin)`; `RouterProvider` does not consume it.                                                                                     |

## Differences from React and Preact Adapters

| Aspect                    | React/Preact                            | Solid                            |
| ------------------------- | --------------------------------------- | -------------------------------- |
| Hook return types         | Values                                  | Accessors (`Accessor<T>`)        |
| `useSyncExternalStore`    | Native, or the adapter's own            | `createSignalFromSource`         |
| `memo()`                  | Required                                | Not needed — components run once |
| `useCallback`             | Required for stable refs                | Not needed                       |
| Params stabilization      | `canonicalJson` in sources              | `canonicalJson` in sources       |
| Active class on Link      | `className` string concat               | `class` array                    |
| Context count             | 3 (Router, Navigator, Route)            | 2 (Router+Navigator, Route)      |
| `keepAlive` / Activity    | React `<Activity>`, React only          | Not available                    |
| Entry points              | Main + `/ssr` + `/ink` + RSC (React) / Main + `/ssr` (Preact) | Main + `/ssr` |
| Build tool                | tsdown                                  | rollup + `@solidjs/compiler`     |
| RouteView child detection | Element type checking                   | Symbol-based `$$type` markers    |

## Promise-Based Navigation

Link navigates through `navigateWithHash` (from `dom-utils/link-utils`), which hands back `router.navigate()`'s own promise with core's handler already attached: an expected refusal is silent, any other rejection is logged once as `[router] Unexpected navigation error` whether or not it is caught, and none is left unhandled. The `.catch(() => {})` adds nothing to that, and a handler of the adapter's own that logged would print an unexpected rejection twice:

```typescript
navigateWithHash(router, name, params ?? EMPTY_PARAMS, search, props.hash, props.routeOptions ?? EMPTY_OPTIONS).catch(() => {});
```

## SSR-feature surface — `@real-router/solid/ssr`

All SSR-aware components/hooks live at the `/ssr` subpath. Eight exports total — symmetric with `@real-router/react/ssr`:

| Export | Kind | Purpose |
| --- | --- | --- |
| `<ClientOnly fallback={…}>` | component | The server and the first render of the browser give `fallback`; `children` take its place once the component is on the page |
| `<ServerOnly fallback={…}>` | component | Symmetric inverse |
| `<Streamed fallback={…}>` | component | Solid's `<Loading fallback={…}>` under the cross-adapter name |
| `<Await<T> name="key">{(value) => …}</Await>` | component | Reads a deferred promise — pairs with `defer()` from `ssr-data-plugin`. The `<Loading>` around shows its fallback while the promise is pending, and a rejection goes to the nearest `<Errored>`. **Falsy values reach the render-prop**: `0`, `false`, `null` and `""` call `children(value)` as any other |
| `<HttpStatusCode code={N}/>` | component | Render-time HTTP status declaration. Writes `code` to the nearest `<HttpStatusProvider>`'s sink during render and returns `null`. Last write wins. No-op without provider |
| `<HttpStatusProvider sink={...}>` | component | Provides an `HttpStatusSink` to descendant `<HttpStatusCode />` instances via Solid context |
| `useDeferred<T>(key)` | hook | Returns an `Accessor<Promise<T>>`; `createMemo(useDeferred("key"))` gives the value. **Missing key → forever-pending promise** (`NEVER_PROMISE` sentinel): a key that the loader and the component spell differently shows as a `<Loading>` fallback that stays, rather than a silent runtime error |
| `createHttpStatusSink()` | utility | Returns a fresh `HttpStatusSink` (`{ code: number \| undefined }`) — construct one per request, read `sink.code` once the render has given its HTML |

The boundary components stand on `onSettled` + `<Show>`: a server runs no `onSettled`, so its HTML and the first render of the browser hold the same branch. `<HttpStatusCode>` reads `useContext` and writes during render — no DOM, no hydration mismatch. In a stream the status leaves with the first chunk: a `<HttpStatusCode>` that waits inside a `<Loading>` comes too late, and the docblock of `src/components/HttpStatusCode.tsx` says what to do.

The same docblock has the server entry that reads the sink.

## Gotchas

### The Page Follows a Navigation in the Next Microtask

Solid batches writes: right after `router.navigate()` the components still show the
route before. `await router.navigate(…)` is enough before a test reads the DOM, and
`flush()` of `solid-js` shows the route at once.

Two navigations in one task are shown in one go. The page in between is never mounted, and
`useRouteEnter` runs once, for the last one. What a `useRouteExit` handler hears of them is
in "A `useRouteExit` Handler Hears the Exit From Its Own Page" below. `useRouterTransition()`
does not report a navigation that waits for nothing: it has ended before its readers run.

### A Page That Waits for Its Data Keeps the One Before It

Data or a `lazy()` chunk that a page waits for holds the navigation back on screen: the
page before it stays, and so do `useRoute()` and the classes of the links, while
`router.getState()` and the address have moved on. `<RouteView.Match fallback>` shows its
fallback instead. A `<Loading>` around the `<RouteView>` does so only with
`on={route().route.name}`: without it, a `<Loading>` that has shown a page keeps it.

These follow the page on screen, not the router: `useRouteEnter`, the announcement and
its focus, the scroll position and the anchors of the scroll spy (`createPageQueue` in
`src/RouterProvider.tsx`; `tests/functional/RouterProvider.waiting-page.test.tsx` holds
it). A view transition does not wait: it plays at the commit, and the page comes after it
without an animation.

### An Error in a Page Stops the App Without an `<Errored>` Above It

An error that a page throws as it renders, or in the second function of a `createEffect`,
goes to the nearest `<Errored>`. With none above, Solid halts every signal of the app: the
router goes on, and the page stays as it is. The handlers of `useRouteEnter` and `onError`
of `<RouterErrorBoundary>` run in such an effect, so theirs go the same way. Put an
`<Errored>` around the `<RouteView>`: its fallback stands until the next navigation, which
brings its page. `<RouterErrorBoundary>` shows failed navigations and catches none of these.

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

### `useRouteExit` Subscribes In `onSettled`

So a page that Solid has not shown yet stays out of the leave cycle. The rule is the
docblock of `src/hooks/useRouteExit.tsx`; the cells of the `#3138` describe in
`tests/functional/useRouteExit.test.tsx` hold it.

### A `useRouteExit` Handler Hears the Exit From Its Own Page (#3463)

A page is still there, and its handler with it, while Solid creates the next one, and for
as long as that one waits for its data. The rule is the docblock of
`src/hooks/useRouteExit.tsx`. How the hook knows its own exit:

- **On a page of a `<RouteView>`** a handler no longer runs once the view has chosen another
  page, or none. Every view around the component is asked.
- **Elsewhere**, in a header or on a page under a `<Switch>` of the application's own, it
  runs only if the component stays on the screen. In the middle of an update Solid does
  not say that yet, so the handler waits for the next microtask, and `navigate()` with it:
  a page under a `<Switch>` of the application's own is mounted for that moment.

Of two navigations in one task Solid does not show the route between them (#3484). A page of
a `<RouteView>` that the first one leaves has had its exit, and does not hear the second,
unless that one brings the visitor back to it. A header and a page under a `<Switch>` hear
both, and the router waits for them no longer than they are there. A handler that returns a
promise holds the first one. The second cancels it then and leaves the same page, so the
handlers on that page hear both. A redirect by `forwardTo` is one navigation. By a guard, or
from `router.subscribe()` a microtask later, it is two.

A handler runs outside the page that navigates. It may write a signal, and what it reads
is no dependency of an effect that calls `navigate()`.

The cells: `tests/functional/exit-of-a-page-that-has-left-3463.test.tsx` and
`exit-before-the-next-page-is-shown-3484.test.tsx`.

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

A handler that has waited for the next microtask (the section above) is off that stack,
and a `router.navigate()` right in it goes through. Defer it all the same: the same
handler runs at once for most exits.

A `useRouteEnter` handler runs in an effect, after the router has announced the
navigation: `router.navigate()` works there.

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

`useRouteStore()` and `useRouteNodeStore()` copy the plain data of every snapshot; the
docblock of `copySnapshot` in `src/createStoreFromSource.ts` says why. What follows from it:

- **Read the field that you show.** `params`, `search` and `context` are one object from
  route to route: what reads `store.route.params` alone does not re-run when its `id`
  changes, and what reads `store.route.params.id` does.
- **Compare rows by `id`, not by reference.** An object published under two paths
  (`{ rows, current: rows[1] }`) is two objects in the store. Solid matches the rows of a
  list by `id`; one without an `id`, or with the `id` of a row before it, is matched by its
  index. What two states share is two objects as well, `route.context.user` and
  `previousRoute.context.user` for one.
- **Call the hook once and hand the store down.** Every call copies the state for itself
  at each navigation, and keeps its copy.
- **What is more than plain data goes in as it is, and stays live**: a class instance, an
  object with a getter, what a Solid store holds, a list with a class or a field of its
  own, and an object that is inside itself, such as a menu whose items have a `parent`.
  When the next state has another one in its place, what reads it re-runs, and new row
  objects in it are built again. What is beside it stays granular.
- **The store shows a class instance through a proxy.** `instanceof`, its getters and its
  methods work, and a write through the store is ignored. A method that reads a `#private`
  field throws: publish `markRaw(instance)`, and the store gives the instance itself.
- **A store does not see what is written into `state.context` after the navigation was
  announced**: a loader's data under `start()`, for a store created before it. Nothing
  tells a component of such a write, so mount what shows it after `start()` has resolved.
- **Give `navigate()` plain data**: `{ ...snapshot(store.route.search), page: "2" }`, with
  `snapshot` of `solid-js`. The objects of a store are proxies. A URL plugin cannot write
  one into the history entry, and the address stays where it was; and a state that got a
  list of the store changes with the store.
- On a server nothing is copied: the store there holds the router's own objects. A
  comparison by reference that marks a row in the server's HTML marks none in the browser.

### `RouterErrorBoundary` Builds the Fallback per Error (#3188)

The fallback gets the error itself, as in the other adapters, and is called again for each
new error object; Solid's own `<Errored>` keeps one fallback and gives it an accessor.
What the fallback held — the focus, the text of an input — starts over, so state that
outlives an error belongs outside it. Whatever the fallback starts, a redirect for one,
starts again with each error. `SAME_STATES` is one shared error object: a repeated one
keeps the fallback. Another function in the `fallback` prop takes the place of the one on
the page.

`onError` hears the errors that the page shows: of two navigations that fail in one task,
the last.

### createSignalFromSource Ownership

`createSignalFromSource` calls `onCleanup` — it must be called inside a reactive owner (component, `createRoot`, etc.). Don't call it at module level.

### An Effect Can Run Again With an Equal Value

A bundler leaves out the parts of Solid that nothing in the app asks for, and with them
the one that drops a write taken back in the same batch. In production an effect over
`useRouterTransition()` therefore runs again after a navigation that waits for nothing,
with the value it has had. The tests load all of Solid and do not show it: an effect of
the adapter has to stand a value that it has seen.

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

**Precedence inside one RouteView (`pickWinner` in `helpers.tsx`):**

1. `<Match>` first-wins — if any `<Match>` activates, both `<Self>` and `<NotFound>` are suppressed
2. `<Self>` first-wins — only the first `<RouteView.Self>` contributes; later instances are ignored
3. `<NotFound>` first-wins — only the first `<RouteView.NotFound>` contributes; later instances are ignored (#1439, symmetric with `<Self>`)
4. `<NotFound>` wins over `<Self>` if both would fire: on a 404 in a view whose `nodeName` follows the route, `<Show keyed when={section()}>` around it, the `nodeName` is `UNKNOWN_ROUTE`. With no `<NotFound>` such a view shows its `<Self>`

Accepts an optional `fallback` prop (`JSX.Element`) — symmetric with `<Match fallback>`, wraps children in `<Loading>`. Use with `lazy()` to defer the index chunk.

### Match `fallback` Prop (`<Loading>`)

`Match` accepts an optional `fallback` prop (`JSX.Element`). When provided, the matched content is wrapped in Solid's `<Loading>` with that element as the fallback: it shows while the chunk of a `lazy()` component, or the data that the page reads, is on its way.

```tsx
import { lazy } from "solid-js";

const LazyDashboard = lazy(() => import("./Dashboard"));

<RouteView nodeName="">
  <RouteView.Match segment="dashboard" fallback={<Spinner />}>
    <LazyDashboard />
  </RouteView.Match>
</RouteView>;
```

Without `fallback` no `<Loading>` is added, and the page before stays on screen until the new one is ready.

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
on — and `false` for `""`. The `useRoute()`
signal and the answers that changed are written during one emission of the
router, and Solid runs their readers in the flush after it, so an effect over
`useRoute()` finds the classes of the links written
(`tests/functional/routeSelector-2947.test.tsx`).

A provider holds one router subscription, of its route source. The shared selector
has one of its own while a link reads it.

### Link Props Are Captured at Init (Slow Path)

Solid components run once. Link's slow-path `isActive` subscription (`createActiveRouteSource`) captures `routeName`, `routeParams`, `activeStrict`, `ignoreQueryParams` at init time — they are **not reactive**. If the parent dynamically changes these props, the active class won't update.

The fast path (`routeSelector`) IS reactive for `routeName` because `props.routeName` is read inside the accessor each time.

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
// `<Show keyed>` (or `<For>` for lists), which throws away the inner subtree
// and creates a fresh one whenever the keyed value changes.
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

### `link()` Reads Its Options Once

`ref={link({ routeName })}` reads the options where `link()` is called, once for the
element. A signal or a prop read in them is **not tracked** — href, active class and click
target remain initial values, and the development build of Solid warns of the read
(`[STRICT_READ_UNTRACKED]`). `"should NOT track Solid signal changes"` in
`tests/functional/link-directive.test.tsx` holds it.

**Root cause:** Same as Link slow path — `createActiveRouteSource` accepts values, not getters.

For reactive navigation links, use the `<Link>` component instead. Of two links applied to
one element the last wins.

### When `link()` Has Its Turn (#3328)

After the handlers of what is inside the link and its own, before the `onClick` of what
is around it. The route stays closed if one of them has called `preventDefault()`, or if
one inside the link has stopped the click. Inside an `<a>` an `onClick` that stops it is
not enough: the browser would follow the `href`, so the route opens.

The handlers run before the navigation. One that calls `router.navigate()` itself loses
to the link, which navigates after it: call `preventDefault()` there.

Solid keeps an `onClick` in the element's `_$$click` property, and calls the handlers of a
page from one listener at the element that it renders into, from the target up. The link
puts an accessor there. What Solid reads from it is the link's own handler, which calls the
consumer's and then gives the link its turn. What Solid writes to it, at a render or a
spread, becomes the consumer's.

`_$$click` and the `_$SOLID_EVENT_OWNER` mark that Solid leaves on the event are private
names of Solid. The cells of the `#3328` describe in `tests/functional/link-directive.test.tsx`
go red on a release that changes them.

A listener of the element gives the turn to a click that has no `onClick` on its way, or
that somebody stops at the element. `onSettled` moves it to the end of the element's
listeners, after those that a `ref` written after the link adds. Where a listener around
the link stops the click before Solid's, the turn is there.

When the click passes an `onClick`, the link's own or one inside it, a native listener
around the link hears it before the route opens. One that prevents it keeps the route
closed, and one that passes over prevented clicks does not pass over this one. Where that
matters, make the handler a listener as well,
`ref={[link({ … }), (el) => el.addEventListener("click", handler)]}`: the turn is at the
element then.

The order in the array of `ref` is the order of the listeners. If a listener before the
link takes a `<button>` or a `<div>` off the page, the link opens nothing. Write it after
`link()`, or as `onClick`.

### `link()` Requires `useRouter` Context

`link()` calls `useRouter()` internally, so it must be called inside a component that has access to the router context (i.e., inside `<RouterProvider>`):

```tsx
// CORRECT — inside RouterProvider
<RouterProvider router={router}>
  <a ref={link({ routeName: "home" })}>Home</a>
</RouterProvider>

// WRONG — outside RouterProvider, useRouter() throws
<a ref={link({ routeName: "home" })}>Home</a>
```

### `link()` Takes the Options Object, Not an Accessor (#976)

```tsx
// CORRECT
<a ref={link({ routeName: "users", routeParams: { id: "123" } })}>User</a>

// WRONG — a function has no `routeName`: TypeScript refuses it, and at run time
// the <a> gets no href and the console an error.
<a ref={link(() => ({ routeName: "users", routeParams: { id: "123" } }))}>User</a>
```

### A Server Gives a `link()` Element No `href`

Solid runs no `ref` on a server: the HTML has the element without its `href`, a11y
attributes and active class, and the element gets them as the page hydrates. Use `<Link>`
where the HTML needs them.

### Hook Caching via `@real-router/sources`

All **source** caches live inside `@real-router/sources`. The adapter keeps two caches of its own: `useRouteUtils` memoizes `RouteUtils` per router in a module-level `WeakMap<Router, { tree, utils }>` (rebuilt when the router's tree is replaced), and `RouteView`'s `helpers.tsx` holds a module-scoped `Map` of segment candidates keyed by route name. N components calling `useRouteNode("users")` against the same router share ONE source — one router subscription, one `shouldUpdate` call per navigation, not N.

| Hook / Component          | Source factory                                                                                                                                                                                                                     |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useRoute()`              | **non-cached** `createRouteSource(router)` — `RouterProvider` builds ONE instance and shares it via `RouteContext`; every `useRoute()` reads that same signal (shared per-Provider through context, **not** via the sources cache) |
| `useRouteStore()`         | **non-cached** `createRouteSource(router)` — a **fresh** source per call: each consumer gets its own router subscription and copy of the state (NOT shared — see the note below)                                                        |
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
> subscriptions and N copies of the state per navigation. The lifecycle is still
> correct (each bridge's `onCleanup` removes its own subscription — no leak), but
> for a single shared store call `useRouteStore()` once high in the tree and pass
> the store down through your own context.

Routers are WeakMap keys in sources, so per-router state is automatically released when the router is GC'd — no explicit teardown needed. Lazy sources disconnect from the router when their last listener unsubscribes, and a read made while they have no listener answers from the router ([#2909](https://github.com/greydragon888/real-router/issues/2909)) — so signals never observe stale values: the only `useRouteNode` reader of a node, behind a `<Show>` toggled off → navigate → on, reads the **current** route already in `createSignal(source.getSnapshot())`, not the stale pre-disconnect snapshot, and its first subscribe catches up as well ([#765](https://github.com/greydragon888/real-router/issues/765)). Pinned by `tests/functional/reactive-lifecycle.test.tsx` (P1: "the only useRouteNode reader behind <Show> is fresh after off → navigate → on"). No workaround needed — the sole reader may be gated behind `<Show>`.

## SSR

The client API needs no SSR variant: the same `RouterProvider`, `Link`, and hooks work under `renderToString` and `renderToStream` of `@solidjs/web` — no `if (typeof window !== "undefined")` shims. The one platform branch, `isServer` in `createStoreFromSource`, is a constant of the build. The SSR-feature components and hooks live at `@real-router/solid/ssr` (see "SSR-feature surface" above).

Verified end-to-end by the SSR examples under `examples/web/solid/ssr-examples/` (their `e2e/` specs own the scenario counts), among them:

- [`examples/web/solid/ssr-examples/ssr/`](../../examples/web/solid/ssr-examples/ssr) — awaited `renderToStream` + `generateHydrationScript()` + cookie-based DI + `canActivate` guards + query params + nested loaders
- [`examples/web/solid/ssr-examples/ssr-streaming/`](../../examples/web/solid/ssr-examples/ssr-streaming) — `renderToStream` in chunks: `<Loading>` fallbacks first, then each section as its data comes, out of order; async `createMemo` + `<Errored>`
- [`examples/web/solid/ssr-examples/ssg/`](../../examples/web/solid/ssr-examples/ssg) — `getStaticPaths` + per-route meta tags + dual-mode mount (`hydrate` vs `render` ternary) + 404.html + sitemap.xml

### Verified Patterns

- **`renderToString` does not wait for data, an awaited `renderToStream` does.** `renderToString` sends the fallback of a `<Loading>` whose data is not there yet, and the browser fetches it after hydration. `await renderToStream(…)` gives the whole HTML once every `<Loading>` has its data; `.readable`, `pipe` and `pipeTo` of the same call send it in chunks. One of these per call
- **`generateHydrationScript()` is mandatory** — Solid's only adapter-level constraint that differs from React/Vue. The function returns the inline `<script>` that keeps the clicks made before hydration and that the scripts of a stream call. Without it `hydrate()` throws, and so do the inline scripts of a stream. The server returns it as a separate `RenderResult` field; the Express layer injects it via a `<!--ssr-hydration-script-->` placeholder in the `<head>`
- **`solid({ ssr: true })` of `@solidjs/vite-plugin` is mandatory** — it compiles the client bundle hydratable and the server bundle to strings
- **No adapter-specific Vite resolution** — `@solidjs/vite-plugin` resolves the package's `solid` export condition (see Build) and compiles the adapter with the app's own settings. The SSR examples carry no `@real-router/internal-source`, `ssr.noExternal` or `ssr.resolve.conditions`
- **One tree on both sides** — Solid finds the server's elements by ids (`_hk`) that count the components above them. A provider on one side only, `<HttpStatusProvider>` for one, changes them all: `hydrate()` finds none of the elements, and the server's page stays without its handlers. Mount it in the browser too, with a throwaway sink
- **An `<Errored>` around the pages, inside the app** — a page that throws gets an error page, its 500 through `<HttpStatusCode>`, and its log line from the `onError` of `renderToStream`. The fallback resets the boundary on the next navigation: a page that has failed on the server has not run in the browser, and nothing in it hears that navigation. With no `<Errored>` above a `<Loading>` that still waits, such an error ends the server process (`@solidjs/web` 2.0.6)
- **`hydrate` and `render` are different functions** — both live in `@solidjs/web`. `render(fn, node)` mounts fresh; `hydrate(fn, node)` claims existing DOM. `render` over the server's HTML leaves the page there twice. SSG dual-mode mount: `const factory = rootElement.firstElementChild ? hydrate : render; factory(() => <RouterProvider>…</RouterProvider>, root)`
- **`onSettled` is SSR-safe** — a server never runs it. The adapter's `RouterProvider` makes the helpers of `announceNavigation` / `scrollRestoration` / `scrollSpy` / `viewTransitions` in it, so they are client-only with no `isServer` branching
- **No `browser-plugin` on the server** — register it only in `entry-client.tsx`. The server uses bare `cloneRouter(...).start(url)` with the explicit URL string; `browser-plugin` exists for client-side `popstate` + `pushState` and would touch `globalThis.history`/`window.location` during SSR

See also: [Solid Integration — Server-Side Rendering](https://github.com/greydragon888/real-router/wiki/Solid-Integration#server-side-rendering) for full server + client entry shapes, and [Streaming SSR — Solid Counterpart](https://github.com/greydragon888/real-router/wiki/Streaming-SSR#solid-counterpart) for the React/Vue/Solid comparison.

## Performance

- `useRouteNode` uses cached `createRouteNodeSource` from `@real-router/sources` — one router subscription per `(router, nodeName)` shared across all consumers
- No `memo()` needed — Solid components run once, signals handle granular updates
- No params stabilization needed — `createActiveRouteSource` hashes params via `canonicalJson` (the bag's key order ignored)
- `Link`'s fast path reads `RouterProvider`'s `routeSelector`: one router subscription for every name, one `router.isActiveRoute` call per held name per navigation, and only the links whose answer changed re-run. Falls back to cached per-(router, key) `createActiveRouteSource` under the slow-path conditions listed in "Link Props Are Captured at Init (Slow Path)".
- Source caches live in `@real-router/sources` and are auto-evicted on router GC; the adapter's own caches are `useRouteUtils`'s per-router `WeakMap` (also released with the router) and `RouteView`'s module-scoped candidate `Map` (bounded by the number of route names)
- `EMPTY_PARAMS` and `EMPTY_OPTIONS` frozen singletons avoid allocation for default props
