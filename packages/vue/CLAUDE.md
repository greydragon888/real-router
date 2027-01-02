# @real-router/vue

> Vue 3 bindings with proxy-based reactive refs

**Perf bench (CodSpeed):** this adapter's hot-path suite lives centrally, not in-package (the cross-cutting multi-framework harness needs one prebuild + one V8-flag-wrapped process — see `benchmarks/CLAUDE.md`): `benchmarks/adapter-bench/benches/vue.bench.mts` + `apps/vue.ts` (benches: navigate-param-swap / navigate-search-active-swap — Vue is the one ASYNC suite, commits settle via `await nextTick()`). Run locally: `pnpm -C benchmarks run bench:adapter vue`. Design record: IMPLEMENTATION_NOTES "adapter-bench slot".

## Entry Points

```typescript
// Main entry — client API
import {
  RouterProvider,
  useRouteNode,
  Link,
  RouteView,
} from "@real-router/vue";

// SSR-feature subpath — see "SSR-feature surface" below
import {
  ClientOnly,
  HttpStatusCode,
  createHttpStatusSink,
} from "@real-router/vue/ssr";
```

**Peer dependencies:** `@real-router/core`, `vue` >= 3.5.48. Before you lower the floor, read IMPLEMENTATION_NOTES "The Vue adapter starts at Vue 3.5.48": the suites run on the devDependency alone, and they do not show every defect of an earlier Vue.

**Architecture:** Flat structure. All code lives in `src/`. Two entry points — main (`.`) and `/ssr`; no legacy/modern split. RouteView included with native `keepAlive` support via Vue's `<KeepAlive>`.

**RouterProvider Props:**

| Prop                 | Type                               | Default     | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------- | ---------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `router`             | `Router`                           | —           | Router instance (required)                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `announceNavigation` | `boolean \| RouteAnnouncerOptions` | `false`     | Enable WCAG-compliant screen reader announcements of each new page — another route or another path — via `aria-live` region, and give the focus to its `<h1>`. A new query or hash says nothing and moves no focus, and a control that the user is changing keeps the focus (#3349). Pass `{ prefix?, getAnnouncementText? }` to customize the announcement text — the callback falls back to the default `h1 → title → route-name` chain when it returns an empty string or throws.      |
| `scrollRestoration`  | `ScrollRestorationOptions`         | `undefined` | Opt into scroll capture + restoration. Read as the provider mounts, but for `scrollContainer`: another function is taken over by the running utility. Shape: `{ mode?: "restore"\|"top"\|"native", anchorScrolling?: boolean, behavior?: ScrollBehavior, storageKey?: string, scrollContainer?: () => HTMLElement\|null }`                                                                                                                                                                                                                     |
| `scrollSpy`          | `ScrollSpyOptions`                 | `undefined` | Opt into router-coordinated `IntersectionObserver`-driven URL hash spy (#575). Shape: `{ selector: string, rootMargin?: string, scrollContainer?: () => HTMLElement\|null }`. Read as the provider mounts, but for `scrollContainer`: the utility asks the object that the props hold now (#3346). Empty `selector` / `undefined` = off. Requires `browser-plugin` or `navigation-plugin`; under hash-plugin / memory-plugin → warn-once + NOOP. |
| `viewTransitions`    | `boolean`                          | `false`     | Opt into View Transitions API integration via `createViewTransitions` utility. Read as the provider mounts. No-op on SSR and browsers without `document.startViewTransition`. CSS customization via `::view-transition-*` pseudo-elements                                                                                                                                                                                                                            |

### Source Structure

```
src/
├── composables/                # All composables
│   ├── useRouter.ts
│   ├── useNavigator.ts
│   ├── useRoute.ts
│   ├── useRouteNode.ts           # Uses cached createRouteNodeSource from @real-router/sources
│   ├── useRouteUtils.ts
│   ├── useRouterTransition.ts    # Uses cached getTransitionSource
│   ├── useRouteExit.ts           # Wraps subscribeLeave with abort + same-route guards; asks the page around it whether it has had its exit (#3484)
│   ├── useRouteEnter.ts          # Fires at mount (onMounted / onActivated) and on later landings (post-flush watch)
│   └── useDeferred.ts            # /ssr — reads state.context.ssrDataDeferred[key]
├── components/                 # Components
│   ├── Link.ts
│   ├── RouterErrorBoundary.ts  # Declarative error handling — uses createDismissableError
│   ├── ClientOnly.ts           # /ssr — ref(false) + onMounted swap
│   ├── ServerOnly.ts           # /ssr — symmetric inverse of ClientOnly
│   ├── Streamed.ts             # /ssr — cross-adapter <Suspense> alias
│   ├── Await.ts                # /ssr — async setup() over deferred[key]
│   ├── HttpStatusCode.ts       # /ssr — writes sink.code via inject(HTTP_STATUS_KEY)
│   └── HttpStatusProvider.ts   # /ssr — provides HttpStatusSink via InjectionKey
│   └── RouteView/              # Declarative route matching (with keepAlive)
│       ├── index.ts
│       ├── RouteView.ts
│       ├── types.ts
│       ├── components.ts       # Match, Self, NotFound marker components (render: null)
│       └── helpers.ts          # collectElements, buildRenderList, evaluateMatch, isSegmentMatch
├── directives/                 # Directives
│   ├── nearestRouter.ts        # Internal — the router of the provider nearest to an element
│   └── vLink.ts                # v-link directive, and the stack of the providers on the page
├── dom-utils/                  # Symlink → shared/dom-utils/ (cross-adapter DOM helpers)
│   ├── index.ts                # barrel
│   ├── link-utils.ts           # shouldNavigate, targetsAnotherContext, anchorTargetsAnotherContext, isLinkActivation, isInHyperlink, leadsAway, isPropagationStopped, buildHref, navigateWithHash, resolveLinkTarget, buildActiveClassName, shallowEqual, areLinkPropsEqual, applyLinkA11y
│   ├── route-announcer.ts      # createRouteAnnouncer — WCAG aria-live announcements
│   ├── scroll-container.ts     # resolveContainer, leaveContainer: the box that `scrollContainer` names now, for the two scroll helpers (#3346)
│   ├── scroll-restore.ts       # createScrollRestoration — opt-in scroll capture + restore
│   ├── scroll-spy.ts           # createScrollSpy — IntersectionObserver → URL hash (#575)
│   ├── view-transitions.ts     # createViewTransitions — subscribeLeave-based VT integration
│   ├── page-load.ts            # skipPageLoadCommits (#3364), completeHydration — the RouterProvider takes the hydration step in onMounted (#3234); hasSamePath — one path, without its query and the slash at its end, for the announcer and the two scroll helpers (#3349)
│   └── direction-tracker.ts    # createDirectionTracker — re-exported from src/index.ts (#2587); RouterProvider does not consume it
├── utils/
│   └── createHttpStatusSink.ts # /ssr — fresh { code: undefined } sink per request
├── RouterProvider.ts
├── context.ts                  # Five InjectionKeys — three public (RouterKey, NavigatorKey, RouteKey) + two @internal (HTTP_STATUS_KEY for /ssr, PageKey for useRouteExit)
├── useRefFromSource.ts         # Ref bridge (shallowRef + onScopeDispose)
├── useIsAwake.ts               # Internal — "mounted and awake under <KeepAlive>" check for useRouteEnter / useRouteExit
├── untracked.ts                # Internal — runs a function whose reads are no dependency of the effect around it, for useRouteExit
├── setupRouteProvision.ts      # Internal — shared route subscription setup (RouterProvider + createRouterPlugin), and the root page
├── index.ts                    # Main entry — client API
├── ssr.ts                      # /ssr — SSR-feature subpath (8 exports)
├── types.ts
├── constants.ts
└── createRouterPlugin.ts       # Vue Plugin factory (for app.use())
```

### Build (tsdown)

Dual-entry config (`index` + `ssr`):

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

## Architecture

**Triple Injection Key Pattern (public):**

- `RouterKey` — Router instance (stable, never reactive)
- `NavigatorKey` — Navigator (stable, derived from router)
- `RouteKey` — `RouteContext<P>` from `types.ts` — `{ navigator, route: Readonly<Ref<State<P> | undefined>>, previousRoute: Readonly<Ref<State | undefined>> }`. The underlying ref is created via `shallowRef` (RouterProvider/createRouterPlugin) or `computed` (useRouteNode); consumers only need `.value` read access.

A fourth `@internal` key — `HTTP_STATUS_KEY` (provider/inject pair behind `<HttpStatusProvider>` / `<HttpStatusCode>`) — lives in the same module but is not exported from `index.ts`; it is consumed exclusively by the `/ssr` subpath.

A fifth, `PageKey`, is `@internal` as well: the page that a component is on, for `useRouteExit` (#3484). `RouterProvider` and `createRouterPlugin` provide the root around all the views, and each `<RouteView>` provides the page that it shows (ARCHITECTURE.md § The Page a Component Is On).

**Subscription Layer:** `@real-router/sources` — `createRouteSource` through `setupRouteProvision`; `createRouteNodeSource`, `getTransitionSource` and `createDismissableError` through `useRefFromSource` (shallowRef + onScopeDispose); `createActiveSource` in `<Link>`, which subscribes to it from its `watch`.

## Composables

| Composable                         | Returns                                                                                                                                                                | Reactive?                               |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `useRouter()`                      | `Router`                                                                                                                                                               | Never                                   |
| `useNavigator()`                   | `Navigator` — exposes navigate, subscribe, subscribeLeave, isLeaveApproved, and more                                                                                   | Never                                   |
| `useRoute()`                       | `{ navigator, route: Readonly<Ref<State>>, previousRoute: Readonly<Ref<State \| undefined>> }` — backed by `shallowRef`                                                | route/previousRoute on every navigation |
| `useRouteNode(name)`               | `{ navigator, route: Readonly<Ref<State \| undefined>>, previousRoute: Readonly<Ref<State \| undefined>> }` — backed by `computed` over a shared `shallowRef` snapshot | Only when node active/inactive          |
| `useRouteUtils()`                  | `RouteUtils`                                                                                                                                                           | Never                                   |
| `useRouterTransition()`            | `ShallowRef<RouterTransitionSnapshot>` — includes `isLeaveApproved` field                                                                                              | On transition start/end                 |
| `useRouteExit(handler, options?)`  | `void` — wraps `router.subscribeLeave` with abort, same-route and own-page guards (handler captured in `setup()`)                                                      | Never (subscription is stable)          |
| `useRouteEnter(handler, options?)` | `void` — fires at mount (`onMounted` / `onActivated`), then on later navigations while it stays shown (a post-flush `watch` over `useRoute()`; handler captured in `setup()`) | Never (hooks and watchers are owned by the setup scope) |

## Exports

| Export                                                                                     | Type         | Description                                                              |
| ------------------------------------------------------------------------------------------ | ------------ | ------------------------------------------------------------------------ |
| `RouterProvider`                                                                           | Component    | Context provider for router instance                                     |
| `Link`                                                                                     | Component    | Navigation link with active state detection                              |
| `RouteView`                                                                                | Component    | Declarative route matching                                               |
| `RouterErrorBoundary`                                                                      | Component    | Declarative navigation error handling                                    |
| `useRouter()`                                                                              | Composable   | Get router instance                                                      |
| `useNavigator()`                                                                           | Composable   | Get navigator instance                                                   |
| `useRoute()`                                                                               | Composable   | Subscribe to all route changes                                           |
| `useRouteNode(name)`                                                                       | Composable   | Subscribe to specific node changes                                       |
| `useRouteUtils()`                                                                          | Composable   | Get route tree utilities                                                 |
| `useRouterTransition()`                                                                    | Composable   | Subscribe to transition state                                            |
| `useRouteExit(handler, options?)`                                                          | Composable   | Wraps `router.subscribeLeave` with abort, same-route and own-page guards |
| `useRouteEnter(handler, options?)`                                                         | Composable   | Fires at mount and on later landings — `onMounted` / `onActivated` + a post-flush `watch` |
| `vLink`                                                                                    | Directive    | Low-level navigation directive (`v-link`)                                |
| `createRouterPlugin`                                                                       | Factory      | Vue Plugin for `app.use()` installation                                  |
| `createDirectionTracker` / `DirectionTracker`                                              | Function / Type | Optional back/forward annotation utility (#2587); install before `usePlugin(browserPlugin)` |
| `RouterKey`/`NavigatorKey`/`RouteKey`                                                      | InjectionKey | Vue `provide`/`inject` keys for advanced integration                     |
| `LinkProps`                                                                                | Type         | Props for `<Link>`                                                       |
| `LinkDirectiveValue`                                                                       | Type         | Value type for `v-link` directive                                        |
| `RouteViewProps` / `RouteViewMatchProps` / `RouteViewSelfProps` / `RouteViewNotFoundProps` | Type         | RouteView component props                                                |
| `RouteContext<P>`                                                                          | Type         | Shape of `RouteKey` inject value — `{ navigator, route, previousRoute }` |
| `RouterErrorBoundaryProps`                                                                 | Type         | Props for `<RouterErrorBoundary>`                                        |
| `RouteAnnouncerOptions` / `ScrollRestorationOptions` / `ScrollSpyOptions`                  | Type         | What the option props of `<RouterProvider>` take                         |
| `RouteUtils` re-export                                                                     | Type         | From `@real-router/route-utils`: what `useRouteUtils()` returns          |

## Differences from React, Preact, and Solid Adapters

| Aspect                    | React/Preact                              | Solid                         | Vue                                                                                                            |
| ------------------------- | ----------------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Composable return types   | Values                                    | Accessors (`Accessor<T>`)     | `Readonly<Ref<T>>` (shallowRef / computed under the hood; `useRouterTransition` exposes `ShallowRef` directly) |
| External store bridge     | `useSyncExternalStore`, native or own     | `createSignalFromSource`      | `useRefFromSource`                                                                                             |
| `memo()`                  | Required                                  | Not needed                    | Not needed                                                                                                     |
| Params stabilization      | `canonicalJson` in `@real-router/sources` | Same                          | Same                                                                                                           |
| Active class on Link      | `className` string concat                 | `class` string concat         | `class` string concat                                                                                          |
| Context count             | 3                                         | 2                             | 3                                                                                                              |
| `keepAlive` / Activity    | React `<Activity>`, React only            | Not available                 | Vue native `<KeepAlive>`                                                                                       |
| Entry points              | Main + `/ssr` + `/ink` + RSC (React) / Main + `/ssr` (Preact) | Main + `/ssr` | Main + `/ssr` |
| Build tool                | tsdown                                    | rollup + `@solidjs/compiler`  | tsdown                                                                                                         |
| Components                | JSX (.tsx)                                | JSX (.tsx)                    | `defineComponent` + `h()` (.ts)                                                                                |
| RouteView child detection | Element type checking                     | Symbol-based `$$type` markers | `vnode.type === Match`                                                                                         |

## Promise-Based Navigation

Link navigates through `navigateWithHash` (from `dom-utils/link-utils`), which hands back `router.navigate()`'s own promise with core's handler already attached: an expected refusal is silent, any other rejection is logged once as `[router] Unexpected navigation error` whether or not it is caught, and none is left unhandled. The `.catch(() => {})` adds nothing to that, and a handler of the adapter's own that logged would print an unexpected rejection twice:

```typescript
navigateWithHash(router, resolved.name, resolved.params ?? EMPTY_PARAMS, resolved.search, props.hash, props.routeOptions).catch(() => {});
```

## SSR-feature surface — `@real-router/vue/ssr`

All SSR-aware components/composables live at the `/ssr` subpath. Eight exports total — symmetric with `@real-router/react/ssr`:

| Export                             | Kind       | Purpose                                                                                                                                                                               |
| ---------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<ClientOnly>`                     | component  | `ref(false)` + `onMounted` + slots `default`/`fallback` — server emits fallback, post-mount swap reveals children.                                                                    |
| `<ServerOnly>`                     | component  | Symmetric inverse.                                                                                                                                                                    |
| `<Streamed>`                       | component  | Cross-adapter alias for Vue's native `<Suspense>` boundary.                                                                                                                           |
| `<Await name="key">`               | component  | `async setup()` — awaits the deferred promise, hands the resolved value to the `default` scoped slot.                                                                                 |
| `<HttpStatusCode :code="N"/>`      | component  | Render-time HTTP status declaration. Writes `code` to the nearest `<HttpStatusProvider>`'s sink in `setup()`. Last write wins. No-op without provider.                                |
| `<HttpStatusProvider :sink="...">` | component  | Provides an `HttpStatusSink` to descendants via `provide()` + `InjectionKey`.                                                                                                         |
| `useDeferred<T>(key)`              | composable | Returns the deferred Promise from `state.context.ssrDataDeferred[key]`.                                                                                                               |
| `createHttpStatusSink()`           | utility    | Returns a fresh `HttpStatusSink` (`{ code: number \| undefined }`) — construct one per request, read `sink.code` after `renderToString`/`renderToWebStream` to apply to the response. |

```vue-html
<HttpStatusProvider :sink="sink">
  <RouterProvider :router="router">
    <App />
  </RouterProvider>
</HttpStatusProvider>

<!-- inside NotFound.vue -->
<HttpStatusCode :code="404" />
```

Or with the render function:

```ts
import { h } from "vue";
import {
  ClientOnly,
  HttpStatusCode,
  HttpStatusProvider,
  createHttpStatusSink,
} from "@real-router/vue/ssr";

const sink = createHttpStatusSink();
h(
  HttpStatusProvider,
  { sink },
  {
    default: () => h(HttpStatusCode, { code: 404 }),
  },
);
```

Server flow:

```ts
const sink = createHttpStatusSink();
const html = await renderToString(createSSRApp(App));
response.status(sink.code ?? 200).send(html);
```

Implementation: `<ClientOnly>`/`<ServerOnly>` use `ref(false)` + `onMounted(() => mounted.value = true)`. `<HttpStatusCode>` reads `inject(HTTP_STATUS_KEY, null)` and writes `sink.code = props.code` in `setup()` — render returns `null`, no DOM, no hydration mismatch.

## Gotchas

### `useRouteExit` / `useRouteEnter` Handler Is Captured At Init

Vue composables run **once** during `setup()` — the `handler` argument is
captured in closure at the call site and is **not reactive**. Replacing the
handler reference between renders has no effect (there are no renders). To
vary behavior over time, read refs/computeds **inside** the handler body:

```ts
const draft = ref<Draft | null>(null);

useRouteExit(async ({ signal }) => {
  if (draft.value) await api.save(draft.value, { signal });
});
```

Same applies to `useRouteEnter`. This contrasts with React/Preact, where
`useRouteExit` keeps a `handlerRef` that's updated on every render.

### Handler Errors Reach Vue's Error Pipeline (#3116)

`useRouteEnter` returns the handler's value from its `onMounted` hook at mount,
from its `onActivated` hook when a component that mounted asleep fires as its
kept-alive branch first wakes, and from its post-flush `watch` callback after
that; `RouterErrorBoundary` returns it from its `watch` callback. The value is
adopted by `adoptThenable` (`@real-router/core/utils`), and Vue reports a
rejection of what a hook or a watch callback returns as it reports a throw.
`<Link>` calls `attrs.onClick` itself (`inheritAttrs: false`), so
`invokeUserOnClick` reports through Vue's `handleError` with the Link's instance,
code 5 (`"native event handler"`) and `throwInDev: false`: a rejection where it
settles, a synchronous throw from a microtask.

The report must stay out of the click. Inside it, an `errorHandler` that
rethrows — `@sentry/vue`'s does when the app has no handler of its own —
escapes `handleClick` before the Link's `preventDefault()` and navigation, and
Vue's event invoker reports the escaped error a second time. The price of
reporting later is named in the docblock of `invokeUserOnClick` and in the
wiki's "Handler Errors": the report may already see the router on the Link's
target, and may miss an `onErrorCaptured` in the page that the navigation
unmounts.
`tests/functional/handler-error-channel.test.ts` holds both channels at each of
these places.

### useRoute Returns Refs, Not Plain Values

```typescript
const { route, previousRoute, navigator } = useRoute();

// In script — access .value
const routeName = route.value?.name;

// In template — Vue auto-unwraps refs
// <div>{{ route?.name }}</div>
```

### useRouteNode Returns the Same Shape

```typescript
const { route, previousRoute, navigator } = useRouteNode("users");

// route and previousRoute are Readonly<Ref<State | undefined>> — same shape
// as useRoute(), but implemented via `computed` over a shared `shallowRef`
// snapshot (preserves identity when the underlying source emits the same
// reference, so consumers don't see a re-render on out-of-node navigations).
watch(route, (newRoute) => {
  console.log(newRoute?.name);
});
```

### shallowRef Under the Hood (not plain `ref`)

Route snapshots are frozen objects. `setupRouteProvision` (the `useRoute` path) and `useRefFromSource` (the `useRouteNode` / `useRouterTransition` / `RouterErrorBoundary` path) use `shallowRef` so Vue tracks only the reference and never proxies the value. The composable's public return type is `Readonly<Ref<…>>` (a supertype of both `ShallowRef` and `ComputedRef`); consumers should not assume `shallowRef` semantics beyond identity tracking.

Don't swap `shallowRef` for `ref` in `useRefFromSource`: Vue passes a frozen snapshot through as is, but hands out a reactive proxy of one that is not frozen, so `.value` would stop being the source's own object.

### Storing the Router in `reactive()` / Pinia — wrap it in `markRaw`

Core identifies a router by **object identity** in an internal `WeakMap`
(`getInternals` / `getPluginApi`). Putting the router into a Vue `reactive()`
store — **including Pinia state** — wraps it in a reactive `Proxy`, and that
proxy is a _different_ object than the WeakMap key. Any code that goes through
the WeakMap API (`RouterErrorBoundary`, `useRouteUtils`, `useRouterTransition`,
plugin internals) then throws:

```
TypeError: [real-router] This is not the router itself but a stand-in, such as a
Proxy over it (Vue `reactive()` / Pinia). Core knows a router by object identity
— store the router with `markRaw`.
```

⚑ The message names this trap by construction (#2294): core marks every router
it registers with `Symbol.for("real-router.router")` and, under
`Symbol.for("real-router.build")`, with the build of core that made it. A
transparent proxy forwards both reads, so an object that carries this build and
is not in the registry stands in for a router. A router of another build gets a
message that names the build of each copy, and an object that is not a router the
generic `Invalid router instance — not found in internals registry`.

The failure is **point-wise and confusing**: bound facade methods
(`router.navigate`, `router.buildPath`, …) keep working because they captured
`this` at construction, so only the WeakMap-backed surfaces break — you get a
half-working router rather than a clean crash.
`announceNavigation` does not throw. It takes the first page for the page load,
whoever opens it, so the page after a failed `start()` is not announced (#3364).

```ts
import { markRaw, reactive } from "vue";

// WRONG — the reactive proxy breaks getInternals / getPluginApi
const store = reactive({ router });

// CORRECT — markRaw keeps the original instance out of the proxy
const store = reactive({ router: markRaw(router) });
// Pinia: return markRaw(router) from the store's state factory.
```

`markRaw` is the Vue canon for non-proxyable instances. Passing the router as a
plain `<RouterProvider :router="router">` prop is safe (Vue does not deep-proxy
prop _values_) — the breakage is specifically about making the instance itself
reactive. A defensive `toRaw(props.router)` inside `RouterProvider` /
`createRouterPlugin` would also harden the rare case where a parent has already
wrapped it.

### onScopeDispose for Cleanup

`useRefFromSource` calls `onScopeDispose` — it must be called inside a Vue reactive scope (component `setup()`, `effectScope()`, etc.). Don't call it at module level.

### useRouter vs useRoute

```typescript
const router = useRouter(); // Stable — never reactive
const { route } = useRoute(); // Readonly<Ref<State>> (shallowRef under the hood) — reactive, read .value
const routeName = route.value?.name; // Read in script
```

### useRoute throws when route is undefined

`useRoute()` returns `{ navigator, route: Readonly<Ref<State<P>>>, previousRoute: Readonly<Ref<State|undefined>> }` —
`route.value` is **non-nullable** at the time `useRoute()` is called (and remains so
unless the router is stopped/disposed mid-session, which the composable does
not observe reactively). The composable throws when the router has no active
state. `useRouteNode(name)` keeps its nullable `Ref<State|undefined>` — node
inactivity is a legitimate business state.

```ts
// Unnecessary — `route.value` is never undefined here:
const { route } = useRoute<{ id: string }>();
if (!route.value) return;
const id = route.value?.params.id;

// Correct:
const { route } = useRoute<{ id: string }>();
const id = route.value.params.id;
```

### Typed route params via generic

`useRoute<P>()` accepts an optional generic so `route.value.params` is typed without `as` casts. `RouteContext<P>` is likewise generic. Runtime is unchanged — the cast happens once inside the composable. The generic narrows only the path channel (`state.params`) — `useRoute` takes a single type parameter, so `route.value.search` (the query channel, RFC-4 M2 / #1548) stays typed as core's `SearchParams` regardless of `P`.

```typescript
const { route } = useRoute<{ id: string }>();
const id = route.value.params.id; // typed as string

// Query-string fields (e.g. ?q=&sort=) live on the untyped search channel:
const q = route.value.search.q; // ParamValue — any state value
```

### useRouteNode Semantics

```typescript
useRouteNode(""); // Root — ALL route changes
useRouteNode("users"); // Only "users" and "users.*" routes
```

### previousRoute is Global

```typescript
// Navigation: users.list → items → users.view
const { previousRoute } = useRouteNode("users");
previousRoute.value; // = items (not users.list!)
```

### Empty `segment=""` Never Matches

`RouteView.Match`'s `segment` prop is fed to `startsWithSegment(routeName, fullSegmentName)` from `@real-router/route-utils`, which returns **`false` for any empty `fullSegmentName`** (defensive guard). Practical consequence:

```typescript
// nodeName = "" + segment = ""  →  fullSegmentName = "" → never active
h(
  RouteView,
  { nodeName: "" },
  {
    default: () => [
      h(RouteView.Match, { segment: "" }, { default: () => h(Home) }),
    ],
  },
);
```

Use `<RouteView.Self>` (the dedicated marker for "this exact node") or set `segment` to the actual route name. The `Match` element with `segment=""` silently never renders — there is no warning at runtime.

Nor is any `Match` active on a 404, whatever the `nodeName`: a view keyed by the section it shows, `:key="section" :nodeName="section"`, gets the 404's own name there and shows its `NotFound`, or its `Self` when it has none.

### Async-Wrapped `Match` Is Not Detected

`RouteView` walks `slots.default?.()` and checks `vnode.type === Match`. Wrapping `RouteView.Match` in an async component (`defineAsyncComponent(...)`) or rendering it as the child of a custom component breaks the marker check — `vnode.type` then points at the async wrapper, not at `Match`. The wrapped `Match` will not match, no fallback fires, and `<RouteView.NotFound>` may light up unexpectedly.

`Match`/`Self`/`NotFound` must appear as **direct children** of `RouteView` (Fragments are unwrapped, but components and `<Suspense>` are not).

### RouteView Marker Components

`Match` and `NotFound` are real `defineComponent` instances with `render: null`. `RouteView` reads `slots.default?.()` and checks `vnode.type === Match` to identify them. Don't render them outside `RouteView`.

```typescript
// WRONG — Match renders null on its own
const el = h(RouteView.Match, { segment: "users" }, () => h(UsersPage));
// el renders nothing — it's a marker

// CORRECT — use inside RouteView only
h(
  RouteView,
  { nodeName: "" },
  {
    default: () => [
      h(RouteView.Match, { segment: "users" }, { default: () => h(UsersPage) }),
    ],
  },
);
```

### keepAlive Wrapper Components

When `keepAlive` is enabled (on `<RouteView>` or on an individual `<RouteView.Match>`), `RouteView` creates one wrapper component per segment using `defineComponent` + `markRaw`. The `markRaw` call prevents Vue from proxying the component definition. These wrappers are cached in a `Map<string, Component>` per `RouteView` instance — they're created once and reused.

```typescript
// keepAlive: false (default) — component unmounts on navigation
<RouteView nodeName="">
  <RouteView.Match segment="users">
    <UsersPage /> <!-- Unmounts when navigating away -->
  </RouteView.Match>
</RouteView>

// keepAlive: true on RouteView — ALL matches are kept alive
<RouteView nodeName="" keepAlive>
  <RouteView.Match segment="users">
    <UsersPage /> <!-- Stays alive, scroll position preserved -->
  </RouteView.Match>
</RouteView>

// Per-Match keepAlive — only UsersPage is kept alive
<RouteView nodeName="">
  <RouteView.Match segment="users" keepAlive>
    <UsersPage /> <!-- Stays alive -->
  </RouteView.Match>
  <RouteView.Match segment="settings">
    <SettingsPage /> <!-- Always remounts -->
  </RouteView.Match>
</RouteView>
```

A `<RouteView keepAlive>` keeps every match alive and reads no match's own `keepAlive`: `render` takes the root path before it looks at a match. When only some routes need state preservation, set `keepAlive` on those matches and leave it off the `<RouteView>`.

### `<KeepAlive>` deactivated subtrees stay fresh — immune to #765

Vue is the **only** adapter where a sleeping (deactivated) subtree keeps its
router subscription. `useRefFromSource` bridges via `shallowRef` +
`onScopeDispose`; under native `<KeepAlive>` a deactivated component keeps its
**effect scope alive** (Vue disposes scopes on `unmount`, not on deactivate). The
bridge subscription therefore stays connected to the router while the subtree
sleeps — a navigation during deactivation is applied to the `shallowRef` as
usual, and re-activating shows the **fresh** state with no dependence on the
source's catch-up.

Contrast: React `<Activity>` detaches effects on hide, so a source whose only
listeners sleep there disconnects, and the re-shown subtree reads its catch-up
([#765](https://github.com/greydragon888/real-router/issues/765),
[#2909](https://github.com/greydragon888/real-router/issues/2909)); Solid and
Svelte have no keepAlive analogue. The cost of staying connected: the **bridge-ref** subscriptions of
sleeping subtrees keep firing (bounded by the number of `<KeepAlive>`d nodes), so
kept-alive components are not "paused" with respect to router **state** updates —
that is exactly what keeps the sleeping subtree fresh.

**User lifecycle handlers ARE gated (#1221).** `useRouteEnter` / `useRouteExit`
run their handler only while `useIsAwake()` (`src/useIsAwake.ts`) holds: the
component is mounted, from its `onMounted` to its `onBeforeUnmount`, and awake.
Awake reads two signals, because Vue's `isDeactivated` flag lags the structure by
a post-flush callback in both directions: the structure (every `<KeepAlive>`
above shows the component's branch — under a `<Suspense>` root, its fallback once
mounted, else the page it loads or shows) and the flag (neither the component
nor an ancestor marked deactivated, except while the branch it mounted in
wakes). So a
sleeping page's analytics won't fire on foreign navs, and (critically) a sleeping
page's **async** exit handler is not spliced into every navigation's leave cycle,
where it would otherwise block the whole app. This is distinct from the
bridge-ref subscriptions above (which stay live on purpose, to keep the sleeping
subtree's *state* fresh). Waking a kept-alive page does NOT re-fire
`useRouteEnter` — it was never unmounted, so reactivation is not a mount (use
Vue's native `onActivated` for a "re-run on show" hook). The cells of the
`#3138` describes in `tests/functional/useRouteEnter.test.ts` and
`useRouteExit.test.ts` hold the layouts.

### Match `fallback` Prop (Suspense)

`RouteView.Match` accepts an optional `fallback` prop (`VNode | (() => VNode)`). When provided, the matched content is wrapped in Vue's `<Suspense>` with that node as the fallback. Use this with `defineAsyncComponent` to show a loading state while the component chunk loads.

```typescript
import { defineAsyncComponent, h } from "vue";

const LazyDashboard = defineAsyncComponent(() => import("./Dashboard.vue"));

h(
  RouteView,
  { nodeName: "" },
  {
    default: () => [
      h(
        RouteView.Match,
        { segment: "dashboard", fallback: h(Spinner) },
        { default: () => h(LazyDashboard) },
      ),
    ],
  },
);
```

In a template:

```vue
<script setup>
import { defineAsyncComponent, h } from "vue";
import Spinner from "./Spinner.vue";
const LazyDashboard = defineAsyncComponent(() => import("./Dashboard.vue"));
</script>

<RouteView nodeName="">
  <RouteView.Match segment="dashboard" :fallback="() => h(Spinner)">
    <LazyDashboard />
  </RouteView.Match>
</RouteView>
```

Works with both `keepAlive` and non-`keepAlive` modes. Without `fallback`, no `<Suspense>` boundary is added. The prop is optional.

### activeStrict Meaning

```typescript
// Current route: users.edit
<Link routeName="users" :activeStrict="false" /> // Active (ancestor)
<Link routeName="users" :activeStrict="true" />  // NOT active (not exact)
```

### ignoreQueryParams Default

```typescript
// Default: query params don't affect active state
<Link routeName="users" /> // Active even if ?page=2 differs
```

### `routeSearch` Prop (#1548)

`routeSearch?: SearchParams` — the query (search) channel of the path/query split
(RFC-4 M2), parallel to `routeParams`. Feeds the URL query string in `href`
(passed to `buildHref` at position 4) and — paired with
`:ignoreQueryParams="false"` — the active-state check.

```typescript
// Pagination link with an explicit query channel; active only on ?page=2
<Link routeName="users" :routeSearch="{ page: '2' }" :ignoreQueryParams="false" />
```

`routeSearch` is the only channel a route's declared `?query` may travel in. The
pre-split form — passing it inside `routeParams` — is **refused**: core's always-on
channel guard (#1572) throws a `TypeError` on the click, because the slot IS the
channel since RFC-4 M2. (An UNDECLARED key handed in `routeParams` still rides
along as app-level data; it just never reaches the URL — see the wiki's `Route.md`.)

### `to` Descriptor Prop (#1548)

`<Link>` accepts two forms — the channel props above (`routeName` + `routeParams` +
`routeSearch`) OR a single `to` descriptor (`NavigationTarget` — `{ name, params?,
search? }`). Vue's prop system can't express a discriminated union the way
react/preact/solid's JSX types do, so the exclusion is enforced at **runtime
only**: the shared `resolveLinkTarget` helper prefers `to` when present and
`console.warn`s if channel props leak in alongside it (`to` still wins).

```typescript
// Channel form
<Link routeName="users.view" :routeParams="{ id: '7' }" :routeSearch="{ tab: 'posts' }" />

// Descriptor form — equivalent, one object
<Link :to="{ name: 'users.view', params: { id: '7' }, search: { tab: 'posts' } }" />
```

`routeOptions` / `hash` are separate props under BOTH forms (hash is not part of
`NavigationTarget` — #532).

### Object Params and Memoization

`<Link>` stabilizes `routeParams` by **content** (`shallowEqual` — `Object.is`
per key, key-order-insensitive), so an inline `:routeParams="{ id: 1 }"` literal
that a parent re-creates on every render does **not** re-run `buildHref` or
re-subscribe the active source. This is the hot path on Link-heavy pages and the
same contract as the React adapter's `Link` `memo`.

Caveat: nested object/array param **values** are compared by reference, not deep:

```typescript
// flat params — stable across re-renders, recomputes only on real change
<Link routeName="items.item" :routeParams="{ id: 1 }" /> // {id:1} ≡ {id:1}

// nested value — fresh ref each render → href/active recompute every render
<Link routeName="search" :routeParams="{ filters: [1, 2] }" />

// stabilize nested params with a ref/computed if it matters:
const params = computed(() => ({ filters: [1, 2] }));
<Link routeName="search" :routeParams="params" />
```

### `<Link hash>` Prop (#532)

`hash?: string` — URL fragment (decoded, no leading `#`). Tri-state:

- `undefined` (default) — preserves the current `state.context.url.hash` on click.
- `""` — clears the hash.
- `"value"` — sets the hash; click routes through `navigateWithHash`, which adds `force: true, hashChange: true` when the requested hash differs from `state.context.url.hash` and the link points at the page the router shows, so core's `SAME_STATES` does not swallow the click (the rule and its exceptions: `navigateWithHash` in `shared/dom-utils/CLAUDE.md`). A `routeSearch` or `params` change that changes the URL is a real state change and is navigated as written.

```vue
<Link routeName="settings" hash="profile">Profile</Link>
<Link routeName="settings" hash="account">Account</Link>
```

`hash` is tracked by `computed`, so reactive sources (`ref`, `computed`) are picked up. Active state is hash-aware: when `hash` is set, the Link is active iff route matches AND `state.context.url.hash` equals expected — sibling tab Links light up independently. Under hash-plugin (no `url` context namespace) a non-empty `hash` never matches, while `hash=""` matches whenever the route does.

### No .vue SFC Files

All components use `defineComponent` + `h()` in plain `.ts` files. There are no `.vue` single-file components and no JSX. This keeps the build simple (tsdown, no Vue-specific transform) and avoids the SFC compiler dependency.

### The Provider Keeps the Options That It Mounts With (#3353)

`RouterProvider` makes its four utilities in `setup`, from the options of that moment, and again for another `router` alone: `watchRouter` has no other source. A utility made for a new option has not heard the navigation that the one before was to scroll for, or to announce, in a later frame.

What a utility asks for at each use may change: `prefix`, `getAnnouncementText` and whether to announce at all, and `scrollContainer` (#3335, #3346).

### Nested RouterProviders — Which Router a `v-link` Navigates

`RouterProvider`s nest like DI scopes, and a `v-link` navigates the router of
the nearest one above its element: the router that `inject(RouterKey)` returns
to a component in that place, and that `<Link>` navigates there.

```vue-html
<RouterProvider :router="page">
  <a v-link="{ name: 'home' }">Home</a> <!-- navigates `page` -->
  <RouterProvider :router="widget">
    <a v-link="{ name: 'home' }">Home</a> <!-- navigates `widget` -->
  </RouterProvider>
</RouterProvider>
```

A directive cannot `inject()`, and `binding.instance` is no substitute: it is the
component whose template holds the element, and for an element in a provider's
slot that component is above the provider. So `directives/nearestRouter.ts` looks
for the element in the trees Vue rendered. A page that a `<KeepAlive>` put to
sleep has left them, and a click can still come from it while a `<Transition>`
plays it out: there the DOM tells the provider. The docblock says where it looks,
and what answers when no provider is above the element.

**When.** The search walks the trees, so it runs as a click or <kbd>Enter</kbd>
comes to the link, not at the mount: a page can hold thousands of links. `created`
adds the listener that runs it, before Vue adds the handlers that the template
gives the element. When a user clicks, a browser runs microtasks between two
listeners, so one of those handlers can put the page to sleep before the next one
runs. The same listener takes the link's value. The navigation starts in a second
listener, after the handlers of the element and of what is inside it, unless one of
them called the event off, took the route away or gave the element a `target`. The
element's own handler can take it off the page, as a menu that closes does, and the
route opens. One inside it, as the × of a card, cannot: the click was for that. An
`<a href>` that leads to a page opens its route then too, because the browser would
load that page (#3328).

**Where nothing tells.** Some layouts leave a sleeping page outside its provider in
the DOM too. A `<Teleport>` keeps its content where it was. Vue moves what a provider
shows when its neighbours in the slot change together with the page, and leaves the
page behind. A handler that runs before the link's own listeners, such as one of a
button in the link or a capture handler, can take the page off the document. A link
there finds its provider if the component that wrote it stands below that provider.
If it stands above, a provider further out answers, or the top of the stack. The same
goes for a link in a `<Teleport>` in a slot that a library mounts in an app of its
own. On a page that is awake, one vnode can stand under several providers, as a
`v-once` in a `v-for` over them makes it do: after a provider is added before the
others, a link in it can navigate the router of another.

**The stack.** `RouterProvider` and `createRouterPlugin` put their router on a
module-level stack (`pushDirectiveRouter` in `directives/vLink.ts`), and each
takes its own entry off, in any order and however often it is asked to. The top
is for a `v-link` that the search finds no provider for, such as one in the template
of a toast that a library mounts outside the app: it takes what is on top when it
mounts, and again when its value changes. A `RouterProvider` stands on the stack with
its router, and the search looks in what each of them shows: one in a page that
sleeps, or in an app whose nodes a library has moved, is in no other tree that the
link leads to.

**SSR.** An entry has no use on a server (#779, #3166): no `v-link` mounts there,
and nothing unmounts the app of a request, so the stack would keep the router of
every request for the life of the process, and `router.dispose()` could not take it
off. `RouterProvider` puts its entry there from `onBeforeMount`, which Vue never
calls on a server. `createRouterPlugin` does from `app.use()`, which a server calls
too, so `pushDirectiveRouter` asks for a `document`. On a server that defines one,
the plugin's routers stay.

### v-link Defensive Validation

`v-link` validates `binding.value` on mount and update. Passing `null`/`undefined`/`{name: undefined}` logs `console.error` and leaves an element that navigates nowhere, instead of throwing inside a click handler. Use this if your binding is computed and may be unset transiently.

### v-link Requires a Provider on the Page

A `v-link` that mounts while the page has neither a `RouterProvider` nor an app
with `createRouterPlugin` throws `v-link directive requires a RouterProvider
ancestor`:

```vue-html
<!-- CORRECT -->
<RouterProvider :router="router">
  <a v-link="{ name: 'home' }">Home</a>
</RouterProvider>

<!-- WRONG — no provider on the page, the directive throws -->
<a v-link="{ name: 'home' }">Home</a>
```

An app without a `RouterProvider` installs `createRouterPlugin(router)` with `app.use()`. When the app unmounts, the plugin takes its router off the stack and ends its subscription, from `app.onUnmount`.

## SSR

The client API needs no SSR variant: the same `RouterProvider`, `Link`, `RouteView`, and composables work under `vue/server-renderer` (`renderToString` / `renderToWebStream`) with no platform branches in hot paths; the SSR-feature components and composables live at `@real-router/vue/ssr` (see "SSR-feature surface" above). The lone environment guard is in `pushDirectiveRouter` (`directives/vLink.ts`; it runs once per provider, not on a hot path): with no `document` it keeps the router of a request off the `v-link` stack, where nothing would take it off (#779, #3166).

Verified end-to-end by the SSR examples under `examples/web/vue/ssr-examples/` (their `e2e/` specs own the scenario counts), among them:

- [`examples/web/vue/ssr-examples/ssr/`](../../examples/web/vue/ssr-examples/ssr) — classical `renderToString` + cookie-based DI + canActivate guards + query params + nested loaders
- [`examples/web/vue/ssr-examples/ssr-streaming/`](../../examples/web/vue/ssr-examples/ssr-streaming) — `renderToWebStream` + `<Suspense>` + `async setup()` + `onErrorCaptured` boundary (incl. a chunked-transfer streaming proof)
- [`examples/web/vue/ssr-examples/ssg/`](../../examples/web/vue/ssr-examples/ssg) — `getStaticPaths` + per-route meta tags + 404.html + sitemap.xml

### Verified Patterns

- **Per-request `createSSRApp(...)`** — never reuse a Vue app across requests. `RouterProvider`'s `provide()` is scoped to the app instance, and the router clone is per-request anyway. Pair with `cloneRouter(baseRouter, deps)` for full request isolation; `dispose()` the router after the response is sent.
- **Refs read with `.value` on the server too** — composables return `Readonly<Ref<…>>` (a shallowRef or computed) under SSR identical to the client. Read `route.value.context.data`, not `route.context.data`. Vue's template auto-unwrapping also works server-side, so `{{ route.name }}` in a template stays valid in either environment.
- **`<Suspense>` is blocking in SSR** — Vue 3 (stable) emits no out-of-order placeholders. Render of content placed _after_ a `<Suspense>` boundary waits for every `async setup()` inside it before more HTML is emitted. `renderToWebStream` still helps TTFB on the shell that precedes the boundary, but you don't get React's "fallback now, real content later" model. Use `onErrorCaptured` (returning `false` to halt propagation) as the SSR-safe error boundary — it triggers symmetrically on the server-rendered tree and on hydration-time async failures.
- **SSG dual-mode mount** — when the same client entry serves both pre-rendered SSG output and dev mode (no SSR content), branch the factory: `rootElement.firstElementChild ? createSSRApp(...) : createApp(...)`. Both share the exact same `RouterProvider` setup. In either case, `await hydrateRouter(router, ssrState)` must complete _before_ `mount("#root")` — otherwise the first render reads an unstarted router and Vue logs hydration mismatches.
- **`previousRoute` is `undefined` on the server** — first render has no prior navigation, so `useRoute().previousRoute.value === undefined` server-side; design SSR-rendered components accordingly.
- **No `browser-plugin` on the server** — register it only in `entry-client.ts`. The server uses bare `cloneRouter(...).start(url)` with the explicit URL string; `browser-plugin` exists for client-side `popstate` + `pushState` and would touch `globalThis.history`/`window.location` during SSR.

See also: [Vue Integration — Server-Side Rendering](https://github.com/greydragon888/real-router/wiki/Vue-Integration#server-side-rendering) for full server + client entry shapes, and [Streaming SSR — Vue Counterpart](https://github.com/greydragon888/real-router/wiki/Streaming-SSR#vue-counterpart) for the React/Vue comparison.

## Performance

- `useRouteNode` uses cached `createRouteNodeSource` from `@real-router/sources` — N consumers of the same `nodeName` share one router subscription
- `useRouterTransition` uses `getTransitionSource` — shared eager source per router
- `RouterErrorBoundary` uses `createDismissableError` — shared error source with integrated dismissal state (no local `useRouterError` composable)
- `<Link>` resolves default-options active state through the shared per-router `createActiveNameSelector` — one `router.subscribe` for any number of distinct-`routeName` Links — via the shared `createActiveSource` fast/slow builder from `@real-router/sources`, called from its reactive `watch` (#1416, #1250). Custom params / strict / `ignoreQueryParams: false` / hash fall to cached `createActiveRouteSource` (params hashed via `canonicalJson`, the bag's key order ignored)
- No `memo()` needed — Vue tracks ref dependencies automatically
- `Link` content-stabilizes `routeParams` with `shallowEqual` (Object.is per key, order-insensitive — the same contract as the React adapter's `Link` `memo`), so an inline `:routeParams="{ id }"` literal from a re-rendering parent does **not** re-run `buildHref` or `canonicalJson` every navigation; `href` is `computed()` off the stabilized params, and the active class is `computed()` off the `isActive` ref that `watch` maintains. Same-shape navigations skip both derivations entirely
- Router-keyed caches live in `@real-router/sources` — auto-evicted on router GC. The adapter's own maps are keyed weakly, by element and by event (`links` and `activations` in `directives/vLink.ts`), or held per instance (`RouteView`'s keepAlive wrapper `Map`, below)
- `EMPTY_PARAMS` and `EMPTY_OPTIONS` frozen singletons avoid allocation for default props
- keepAlive wrapper components cached with `markRaw` to prevent Vue from proxying them
- `RouteView` runs a single O(n) pass through slot elements per render — `buildRenderList` returns `hasPerMatchKA` as a side-channel, so one walk yields both the render list and whether any `<Match>` sets `keepAlive`
- `Link` builds forwarded attrs via spread + `delete` (one allocation + one property removal) — hot-path optimisation for Link-heavy pages
- `RouterProvider` makes its four utilities (announcer / scroll-restorer / scroll-spy / view-transitions) through one helper, `watchRouter(getRouter, create)`, so the per-utility cleanup contract lives in one place
