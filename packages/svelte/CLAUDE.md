# @real-router/svelte

> Svelte 5 bindings with compiler-driven Runes reactivity

**Perf bench (CodSpeed):** this adapter's hot-path suite lives centrally, not in-package (the cross-cutting multi-framework harness needs one prebuild + one V8-flag-wrapped process — see `benchmarks/CLAUDE.md`): `benchmarks/adapter-bench/benches/svelte.bench.mts` + `apps/svelte/` (`.svelte` components — benches: navigate-param-swap / navigate-search-active-swap, commits drained via `flushSync()` from `svelte`). Run locally: `pnpm -C benchmarks run bench:adapter svelte`. Design record: IMPLEMENTATION_NOTES "adapter-bench slot".

## Entry Points

```typescript
// Main entry — client API
import {
  RouterProvider,
  useRouteNode,
  Link,
  RouteView,
} from "@real-router/svelte";

// SSR-feature subpath — see "SSR-feature surface" below
import {
  ClientOnly,
  HttpStatusCode,
  createHttpStatusSink,
} from "@real-router/svelte/ssr";
```

**Peer dependencies:** `@real-router/core`, `svelte` >= 5.63.0 — the page switch of `RouteView` is written for it and later, and its cells hold from there on

**Architecture:** Primarily flat structure (one `utils/` subdir for `createHttpStatusSink`). All code lives in `src/`. **Two entry points** — main + `/ssr` subpath (mirrors `@real-router/react/ssr`). RouteView included but without `keepAlive` (Svelte has no equivalent).

**RouterProvider Props:**

| Prop                 | Type                               | Default     | Description                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------- | ---------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `router`             | `Router`                           | —           | Router instance (required)                                                                                                                                                                                                                                                                                                                                                                   |
| `announceNavigation` | `boolean \| RouteAnnouncerOptions` | `false`     | Enable WCAG-compliant screen reader announcements of each new page — another route or another path — via `aria-live` region, and give the focus to its `<h1>`. A new query or hash says nothing and moves no focus, and a control that the user is changing keeps the focus (#3349). Pass `{ prefix?, getAnnouncementText? }` to customize the announcement text — the callback falls back to the default `h1 → title → route-name` chain when it returns an empty string or throws. Read as the provider mounts; the announcer asks for the options at each announcement, so a new text takes effect, and `false` makes it silent (#3335, #3353). |
| `scrollRestoration`  | `ScrollRestorationOptions`         | `undefined` | Opt into scroll capture + restoration. Keyed by `state.path`, the form core prints the location in (#1923). Read as the provider mounts, but for `scrollContainer`.                                                                                                                                                                                                                                                                                                             |
| `scrollSpy`          | `ScrollSpyOptions`                 | `undefined` | Opt into router-coordinated `IntersectionObserver`-driven URL hash spy (#575). Shape: `{ selector, rootMargin?, scrollContainer? }`. Read as the provider mounts, but for `scrollContainer`: the spy reads the function from the props each time it asks, and an `$effect` calls it for the state that it reads and tells the spy to ask again (#3346). Empty `selector` / `undefined` = off. Requires `browser-plugin` or `navigation-plugin`; under hash-plugin / memory-plugin → warn-once + NOOP. |
| `viewTransitions`    | `boolean`                          | `false`     | Opt into View Transitions API integration via `createViewTransitions` utility. Read as the provider mounts. No-op on SSR and browsers without `document.startViewTransition`. CSS customization via `::view-transition-*` pseudo-elements                                                                                                                 |

### Source Structure

```
src/
├── composables/                          # All composables (.svelte.ts — require Svelte compiler)
│   ├── useRouter.svelte.ts
│   ├── useNavigator.svelte.ts
│   ├── useRoute.svelte.ts
│   ├── useRouteNode.svelte.ts
│   ├── useIsActiveRoute.svelte.ts        # Internal — used by Link only
│   ├── useRouteUtils.svelte.ts
│   ├── useRouterTransition.svelte.ts
│   ├── useRouteExit.svelte.ts            # Wraps subscribeLeave with the guards of its docblock, from an $effect on
│   ├── useRouteEnter.svelte.ts           # Fires at mount and on later navigations via $effect + transition.from
│   └── useDeferred.svelte.ts             # /ssr — reads state.context.ssrDataDeferred[key]
├── components/                           # Svelte components (.svelte) — 10 total (4 client + 6 SSR)
│   ├── Link.svelte
│   ├── RouteView.svelte                  # Declarative route matching via named snippets
│   ├── RouteView.helpers.ts              # getActiveSegment — the walk over the segment snippets
│   ├── Lazy.svelte                       # Lazy-load route content with fallback
│   ├── RouterErrorBoundary.svelte        # Declarative error handling — uses createDismissableError
│   ├── ClientOnly.svelte                 # /ssr — server fallback → client children swap
│   ├── ServerOnly.svelte                 # /ssr — symmetric inverse of ClientOnly
│   ├── Streamed.svelte                   # /ssr — alias for {#await} block
│   ├── Await.svelte                      # /ssr — reads useDeferred(name) via {#await}
│   ├── HttpStatusCode.svelte             # /ssr — writes sink.code at component init
│   ├── HttpStatusProvider.svelte         # /ssr — provides HttpStatusSink via setContext
│   └── generic.ts                        # /ssr — <Await> and <Streamed> under types with a name
├── attachments/                          # Attachments
│   └── link.ts                           # link — {@attach link(…)} makes an element a link
├── dom-utils/                            # Symlink to shared/dom-utils — shouldNavigate,
│                                         # targetsAnotherContext, anchorTargetsAnotherContext, isLinkActivation, isInHyperlink, leadsAway, isPropagationStopped, buildHref,
│                                         # navigateWithHash, resolveLinkTarget, buildActiveClassName, applyLinkA11y,
│                                         # shallowEqual, areLinkPropsEqual, createRouteAnnouncer, createScrollRestoration,
│                                         # createScrollSpy (#575), createViewTransitions,
│                                         # createDirectionTracker, skipPageLoadCommits,
│                                         # completeHydration (#3234)
├── utils/
│   └── createHttpStatusSink.ts           # /ssr — fresh { code: undefined } sink per request
├── RouterProvider.svelte
├── context.ts                            # Four string keys (ROUTER_KEY, NAVIGATOR_KEY, ROUTE_KEY, HTTP_STATUS_KEY — last is internal)
├── page.svelte.ts                        # Internal — the page that a component is on, for useRouteExit (#3463)
├── constants.ts                          # EMPTY_PARAMS, EMPTY_OPTIONS (frozen singletons), NOOP
├── createReactiveSource.svelte.ts        # Reactive bridge (createSubscriber from svelte/reactivity)
├── createRouteContext.svelte.ts          # Helper that builds RouteContext from a reactive source (used by RouterProvider + useRouteNode)
├── index.ts                              # Main entry — client API
├── ssr.ts                                # /ssr subpath — 8 exports mirroring @real-router/react/ssr, and their types
└── types.ts                              # The props of the components, RouteContext
```

### Build (svelte-package)

`svelte-package` outputs individual files — the consumer's bundler handles tree-shaking. The runtime goes to `dist/src`, the declarations to `dist/types`. Two entry points (`index` + `ssr`):

```
dist/
├── src/                      # Runtime
│   ├── index.js              # ESM barrel (client API)
│   ├── ssr.js                # ESM barrel (/ssr subpath: 8 exports)
│   ├── RouterProvider.svelte
│   ├── components/
│   │   ├── Link.svelte
│   │   ├── RouteView.svelte
│   │   ├── Lazy.svelte
│   │   ├── RouterErrorBoundary.svelte
│   │   ├── ClientOnly.svelte
│   │   ├── ServerOnly.svelte
│   │   ├── Streamed.svelte
│   │   ├── Await.svelte
│   │   ├── HttpStatusCode.svelte
│   │   ├── HttpStatusProvider.svelte
│   │   └── generic.js
│   ├── composables/
│   │   └── *.svelte.js       # incl. useDeferred.svelte.js
│   └── utils/
│       └── createHttpStatusSink.js
└── types/                    # Declarations, the same tree
    ├── index.d.ts
    ├── ssr.d.ts
    ├── components/
    │   └── *.d.svelte.ts     # Link.svelte → Link.d.svelte.ts
    ├── composables/
    │   └── *.svelte.d.ts
    └── utils/
        └── createHttpStatusSink.d.ts
```

An `exports` path that names no file does not fail the build: `svelte-package` prints a warning and exits 0. `lint:package` (publint) is what fails on it.

## Architecture

**Triple String Key Pattern:**

- `ROUTER_KEY` (`"real-router:router"`) — Router instance (stable, never reactive)
- `NAVIGATOR_KEY` (`"real-router:navigator"`) — Navigator (stable, derived from router)
- `ROUTE_KEY` (`"real-router:route"`) — `{ navigator, route: { current }, previousRoute: { current } }` (reactive `.current` getters update on navigation)

The page that a component is on is a context too, internal and for `useRouteExit` alone (`src/page.svelte.ts`). Its key is the router itself: a page of one router may hold a provider of another. `RouterProvider` sets the root around all the views, and each `<RouteView>` sets the page that it shows.

**Subscription Layer:** Composables use `@real-router/sources` (`createRouteSource`, `createRouteNodeSource`, `createActiveSource`, `getTransitionSource`, `createDismissableError`) via `createReactiveSource` (createSubscriber from `svelte/reactivity`).

## Composables

| Composable                         | Returns                                                                                          | Reactive?                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| `useRouter()`                      | `Router`                                                                                         | Never                                          |
| `useNavigator()`                   | `Navigator` — exposes navigate, subscribe, subscribeLeave, isLeaveApproved, and more             | Never                                          |
| `useRoute()`                       | `{ navigator, route: { current }, previousRoute: { current } }`                                  | `.current` changes on every navigation         |
| `useRouteNode(name)`               | `{ navigator, route: { current }, previousRoute: { current } }`                                  | `.current` changes when node active/inactive   |
| `useRouteUtils()`                  | `RouteUtils`                                                                                     | Never                                          |
| `useRouterTransition()`            | `{ current: RouterTransitionSnapshot }` — includes `isLeaveApproved` field                       | `.current` changes on transition start/end     |
| `useIsActiveRoute()`               | `{ current: boolean }`                                                                           | **INTERNAL ONLY**                              |
| `useRouteExit(handler, options?)`  | `void` — wraps `router.subscribeLeave` with abort, same-route and own-page guards (handler captured at init) | Never (subscription is stable)                 |
| `useRouteEnter(handler, options?)` | `void` — fires at mount and on each later navigation while mounted, via `useRoute()` + `$effect` (handler captured at init)  | Never (effect runs on `route.current` changes) |

## Exports

| Export                                                           | Type       | Description                                                  |
| ---------------------------------------------------------------- | ---------- | ------------------------------------------------------------ |
| `RouterProvider`                                                 | Component  | Context provider for router instance                         |
| `Link`                                                           | Component  | Navigation link with active state detection                  |
| `RouteView`                                                      | Component  | Declarative route matching                                   |
| `Lazy`                                                           | Component  | Lazy-load route content with fallback                        |
| `RouterErrorBoundary`                                            | Component  | Declarative navigation error handling                        |
| `useRouter()`                                                    | Composable | Get router instance                                          |
| `useNavigator()`                                                 | Composable | Get navigator (stable ref, never reactive)                   |
| `useRoute()`                                                     | Composable | Subscribe to all route changes (throws if no active state)   |
| `useRouteNode(name)`                                             | Composable | Subscribe to specific node changes                           |
| `useRouteUtils()`                                                | Composable | Get route tree utilities                                     |
| `useRouterTransition()`                                          | Composable | Subscribe to transition state                                |
| `useRouteExit(handler, options?)`                                | Composable | Subscribe to `subscribeLeave` with abort, same-route and own-page guards |
| `useRouteEnter(handler, options?)`                               | Composable | Fire at mount and on each later navigation via `$effect`                  |
| `link(params)`                                                   | Attachment | Make an element of your own a link: `{@attach link(…)}`      |
| `createDirectionTracker` / `DirectionTracker`                    | Function / Type | Optional back/forward annotation utility (#2587); install before `usePlugin(browserPlugin)` |
| `ROUTER_KEY`, `NAVIGATOR_KEY`, `ROUTE_KEY`                       | Constants  | Svelte context keys (re-exported for advanced patterns)      |
| `LinkProps`, `RouteContext`, `LinkAttachmentParams`              | Types      | Adapter-specific public types                                |
| `RouterErrorBoundaryProps`                                       | Type       | Props of `<RouterErrorBoundary>`                             |
| `RouteAnnouncerOptions`, `ScrollRestorationOptions`, `ScrollSpyOptions` | Types      | What the option props of `<RouterProvider>` take             |
| `RouteExitContext`, `RouteExitHandler`, `UseRouteExitOptions`    | Types      | `useRouteExit` API surface                                   |
| `RouteEnterContext`, `RouteEnterHandler`, `UseRouteEnterOptions` | Types      | `useRouteEnter` API surface                                  |
| `Navigator`, `RouterTransitionSnapshot`, `RouterErrorSnapshot`   | Types      | Re-exported from core/sources for convenience                |
| `RouteUtils`                                                     | Type       | Re-exported from route-utils: what `useRouteUtils()` returns |

## Published shape — what `attw` reports, and why (#2155)

`lint:types` is `attw --pack . --ignore-rules no-resolution cjs-resolves-to-esm`,
run under attw's default **`strict`** profile — the same profile `tsdown.base.ts`
pins for the tsdown-built packages. The two ignored rules cover the shape of an
ESM-only package with a subpath. With nothing ignored the table reads:

| row               | here                         | verdict                                        |
| ----------------- | ---------------------------- | ---------------------------------------------- |
| node10            | 🟢 root · 💀 on `./ssr`       | `exports` subpaths cannot resolve under node10 |
| node16 (from CJS) | ⚠️ ESM (dynamic import only) | ESM-only                                       |
| node16 (from ESM) | 🟢 (ESM)                     | —                                              |
| bundler           | 🟢                           | —                                              |

⚠ **A relative import in `src/` names its file whole**: `./context.js`,
`./composables/useRouter.svelte.js`, `./dom-utils/index.js`, and
`./components/Link.svelte` for a component. `svelte-package` adds no extension,
and the package is `"type": "module"`, where Node's rule completes none: under
`moduleResolution: nodenext` an incomplete import turns what it names into
`any`, and webpack does not find it from a `.js` file (#3450).

Two gates hold it: `lint`, `src/dom-utils/` included (`import-x/extensions` in
`eslint.config.mjs`), and `lint:types`, which reads the declarations.

⚠ **An interface for the props of a component is declared in `src/types.ts`, and
the entry of the component exports it.** One declared in the `<script>` is
exported by no file, and a library cannot put the component under a name of its
own (TS4023). A type literal in place needs no name. A generic component goes out
through `src/components/generic.ts`, since `svelte-package` declares it by an
interface that it does not export. Phase 7 of the smoke test holds both (#3454).

⚠ **An `--ignore-rules` entry is package-wide** — it also hides a FUTURE finding
under the same rule. That is the price of the two rows above, not a blanket pass.

## Differences from React, Preact, Vue, and Solid Adapters

| Aspect                    | React/Preact                            | Vue                             | Solid                       | Svelte                           |
| ------------------------- | --------------------------------------- | ------------------------------- | --------------------------- | -------------------------------- |
| Composable return types   | Values                                  | Values with ShallowRefs         | Accessors (`Accessor<T>`)   | `{ current: T }` getter objects  |
| External store bridge     | `useSyncExternalStore`, native or own   | `useRefFromSource`              | `createSignalFromSource`    | `createReactiveSource`           |
| `memo()`                  | Required                                | Not needed                      | Not needed                  | Not needed                       |
| Params stabilization      | `canonicalJson` in sources              | Same                            | Same                        | Same                             |
| Active class on Link      | `className` string concat               | `class` string concat           | `class` string concat       | `class` string concat            |
| Context count             | 3                                       | 3                               | 2                           | 3                                |
| `keepAlive` / Activity    | React `<Activity>`, React only          | Vue native `<KeepAlive>`        | Not available               | Not available                    |
| Entry points              | Main + `/ssr` + `/ink` + RSC (React) / Main + `/ssr` (Preact) | Main + `/ssr` | Main + `/ssr` | Main + `/ssr` |
| Build tool                | tsdown                                  | tsdown                          | rollup + `@solidjs/compiler` | svelte-package                   |
| Components                | JSX (.tsx)                              | `defineComponent` + `h()` (.ts) | JSX (.tsx)                  | `.svelte` SFC                    |
| Composable files          | .tsx                                    | .ts                             | .tsx                        | `.svelte.ts`                     |
| RouteView child detection | Element type markers                    | `vnode.type === Match`          | Symbol `$$type` markers     | Named snippets (rest `$props()`) |

## Promise-Based Navigation

Link navigates through `navigateWithHash` (from `dom-utils/link-utils`), which hands back `router.navigate()`'s own promise with core's handler already attached: an expected refusal is silent, any other rejection is logged once as `[router] Unexpected navigation error` whether or not it is caught, and none is left unhandled. The `.catch(NOOP)` adds nothing to that, and a handler of the adapter's own that logged would print an unexpected rejection twice:

```typescript
navigateWithHash(router, resolved.name, resolved.params ?? EMPTY_PARAMS, resolved.search, hash, routeOptions).catch(NOOP);
```

## SSR-feature surface — `@real-router/svelte/ssr`

All SSR-aware components/composables live at the `/ssr` subpath. Eight run-time exports, symmetric with `@real-router/react/ssr`, and their types: `HttpStatusSink`, the props of each component (`ClientOnlyProps`, `ServerOnlyProps`, `AwaitProps<T>`, `StreamedProps<T>`, `HttpStatusCodeProps`, `HttpStatusProviderProps`), and `AwaitComponent` and `StreamedComponent`, the types of `<Await>` and `<Streamed>` themselves:

| Export                        | Kind       | Purpose                                                                                                                                                                                |
| ----------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<ClientOnly>`                | component  | `$state(false)` + `$effect` + named snippets (`children`, `fallback`). `$effect` is browser-only — server emits fallback.                                                              |
| `<ServerOnly>`                | component  | Symmetric inverse.                                                                                                                                                                     |
| `<Streamed>`                  | component  | Cross-adapter alias for Svelte's native `{#await}` block.                                                                                                                              |
| `<Await name="key">`          | component  | Reads `useDeferred(name)` and renders the resolved value through `{#await}`.                                                                                                           |
| `<HttpStatusCode code={N}/>`  | component  | Render-time HTTP status declaration. Writes `code` to the nearest `<HttpStatusProvider>`'s sink at component init via `getContext`. Last write wins. No-op without provider.           |
| `<HttpStatusProvider {sink}>` | component  | Provides an `HttpStatusSink` via `setContext(HTTP_STATUS_KEY, sink)`.                                                                                                                  |
| `useDeferred<T>(key)`         | composable | Returns the deferred Promise from `state.context.ssrDataDeferred[key]`.                                                                                                                |
| `createHttpStatusSink()`      | utility    | Returns a fresh `HttpStatusSink` (`{ code: number \| undefined }`) — construct one per request, read `sink.code` after `await render()` from `svelte/server` to apply to the response. |

```svelte
<script lang="ts">
  import {
    ClientOnly,
    HttpStatusProvider,
    HttpStatusCode,
    createHttpStatusSink,
  } from "@real-router/svelte/ssr";

  const sink = createHttpStatusSink();
</script>

<HttpStatusProvider {sink}>
  {#snippet children()}
    <ClientOnly>
      {#snippet children()}
        <BrowserApiWidget />
      {/snippet}
      {#snippet fallback()}
        <Skeleton />
      {/snippet}
    </ClientOnly>
  {/snippet}
</HttpStatusProvider>

<!-- inside NotFound.svelte -->
<HttpStatusCode code={404} />
```

Implementation: `<HttpStatusCode>` reads `getContext<HttpStatusSink | undefined>(HTTP_STATUS_KEY)` at component init and writes `sink.code = code` once. The write is wrapped in `// svelte-ignore state_referenced_locally` because the one-time-write contract is intentional — replacing the code mid-render isn't supported (consumers should remount via `{#if}`).

## Gotchas

### `useRouteExit` / `useRouteEnter` Handler Is Captured At Init

Svelte composables run **once** at component init — the `handler` argument is
captured in closure at the call site and is **not reactive**. Replacing the
handler reference between renders has no effect (composables don't re-run on
prop changes). To vary behavior over time, read `$state` / `$derived` values
**inside** the handler body:

```svelte
<script lang="ts">
  let draft = $state<Draft | null>(null);

  useRouteExit(async ({ signal }) => {
    if (draft) await api.save(draft, { signal });
  });
</script>
```

Same applies to `useRouteEnter`. This contrasts with React/Preact, where
`useRouteExit` keeps a `handlerRef` that's updated on every render.

### `useRouteExit` Subscribes In `$effect` (#3376)

So a page that has not mounted stays out of the leave cycle: its `bind:this` is not
set yet, and a handler that reads it would throw and refuse the navigation. The rule
is the docblock of `src/composables/useRouteExit.svelte.ts`. The rest follows from the
order in which Svelte runs effects:

- **Of components that mount together, the inner one is heard first.** A layout that
  opens together with its page, at the URL the application opens at or in a section that
  a link opens, mounts after the page, and does not hear a redirect that the page makes
  as it mounts.
- **A component that throws in its `onMount`**, with no `<svelte:boundary>` around it,
  holds back the effects of the page it is in, and of a layout that mounts with the page,
  until their state changes. The exit handlers wait with them.
- **A test that calls `mount()` or `hydrate()` and navigates in the same task** calls
  `flushSync()` in between.

The cells: `tests/functional/exit-of-a-page-not-shown-3376.test.ts`.

### A `useRouteExit` Handler Hears the Exit From Its Own Page (#3463)

A page is still there, and its handler with it, while Svelte creates the next one, and for
as long as its `out:` plays. The rule is the docblock of
`src/composables/useRouteExit.svelte.ts`. How the hook knows its own exit:

- **On a page of a `<RouteView>`** a handler no longer runs once the view has opened another
  page, or none. Every view around the component is asked.
- **Elsewhere**, in a header or on a page under an `{#if}` of the application's own, it runs
  only if the component stays on the screen. In the middle of an update that is not known of
  a component that Svelte has not come to: one behind the page that it creates, or the page
  before. There the handler waits for the next microtask, and `navigate()` with it: when the
  call in a page's `<script>` returns, the router is still on that page.

Svelte does not show the route between two navigations in one task (#3484). A page of a
`<RouteView>` that the first one leaves has had its exit, and hears the second only if that
one brings the visitor back to it. A header, and a page under an `{#if}`, hear both; the
router waits for them no longer than they are there. A handler that returns a promise holds
the first one. The second cancels it then and leaves the same page, so the handlers on that
page hear both. A redirect by `forwardTo` is one navigation. By a guard, or from
`router.subscribe()` a microtask later, it is two.

What a handler reads is no dependency of an `$effect` that calls `navigate()`.

The cells: `tests/functional/exit-of-a-page-that-has-left-3463.test.ts` and
`exit-before-the-next-page-is-shown-3484.test.ts`.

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

```svelte
<script lang="ts">
  useRouteExit(({ nextRoute }) => {
    if (nextRoute.name === "checkout" && !isAuthed()) {
      // WRONG — throws REENTRANT_NAVIGATION (synchronous, inside the listener):
      //   router.navigate("login");
      queueMicrotask(() => router.navigate("login")); // CORRECT — deferred
    }
  });
</script>
```

A handler that has waited for the next microtask (the section above) is off that stack,
and a `router.navigate()` right in it goes through. Defer it all the same: the same
handler runs at once for most exits.

A `useRouteEnter` handler runs in an effect, after the router has announced the
navigation: `router.navigate()` works there.

### getContext Needs a Component That Runs

`getContext`, and with it every composable and `link()`, works while Svelte runs the component: as its `<script>` initialises, and later in its `$derived`, its `$effect` and the expressions of its template. In an event handler, in a timer and in a function after its `await` no component runs, and the call throws `lifecycle_outside_component`:

```svelte
<script lang="ts">
  import { useRouter } from "@real-router/svelte";

  // CORRECT — called during init
  const router = useRouter();
</script>

<button onclick={() => router.navigate("home")}>Home</button>

<!-- WRONG — called in a handler, throws -->
<button onclick={() => useRouter().navigate("home")}>Home</button>
```

### .svelte.ts Files Need the Svelte Compiler

Files with the `.svelte.ts` extension use Runes (`$state`, `$derived`, `$effect`, `createSubscriber`). They require the Svelte compiler — you can't import them from plain `.ts` files or run them with `tsc` alone. All composables in this package are `.svelte.ts` for this reason.

### createSubscriber Is Lazy

`createReactiveSource` uses `createSubscriber`, which only subscribes to the external source when `.current` is read inside a reactive context (a template, `$derived`, or `$effect`). Reading `.current` outside a reactive context still returns the router's current state — a lazy source with no listener answers its read from the router ([#2909](https://github.com/greydragon888/real-router/issues/2909)) — but doesn't register a subscription, so nothing re-runs when the route changes:

```svelte
<script lang="ts">
  import { useRouteNode } from '@real-router/svelte';

  const { route } = useRouteNode("users");

  // WRONG — read outside reactive context, no subscription registered
  console.log(route.current?.name);

  // CORRECT — read inside $derived, subscription registered
  const routeName = $derived(route.current?.name);
</script>

<!-- CORRECT — read in template, subscription registered -->
<p>{route.current?.name}</p>
```

**`RouterProvider` keeps the route source connected.** The block that renders its
children reads the route, from before they are created until the provider unmounts.
So `useRoute()` and `useRouteEnter()` of a page know the navigation that opened the
page even when nothing else in the application reads the route (#2946).

**Corollary — a node's readers all gone → its subscription dropped → reconciled on
re-show.** A node source has no such holder. When **every** `.current` reader of
`useRouteNode("users")` disappears at once — they sit behind an ordinary
`{#if loggedIn}` — the last subscriber unwinds and the source disconnects from the
router. When the gate re-opens, the first `.current` read re-subscribes and the
source **catches up** with the navigations made meanwhile — a read with no listener
and the first subscribe both answer from the router — so the reader sees the
**current** route, with `previousRoute` unset. The same goes for a whole
`RouterProvider` behind an `{#if}`. Unlike React (needs `<Activity>`) or Solid
(needs a lifted-source composition), Svelte reaches this hide/show cycle with an
ordinary `{#if}` around the readers.

The catch-up is that of `@real-router/sources`
([#765](https://github.com/greydragon888/real-router/issues/765),
[#2909](https://github.com/greydragon888/real-router/issues/2909)), pinned by
`tests/functional/reactive-lifecycle.test.ts` (P1); a `.current` read outside a
reactive context, by `tests/functional/untracked-read-2909.test.ts`.

### A Page That Navigates While It Renders (#2946)

A page may find that its record is missing in its `<script>` or in an
`$effect.pre`, and call `router.navigateToNotFound()` there. Svelte does not run a
block again for a change made during the block's first run, and the page renders
inside that run at the URL the application opens at, and in a section that a link has
just opened. `RouteView` looks at the route again once its blocks have run, and shows
the 404 a few microtasks after them. The cells:
`tests/functional/not-found-from-the-page-2946.test.ts` and "pages that send the
visitor on" in `tests/functional/RouteView.test.ts`.

- **A test waits for the page a visitor is sent to**, with `findBy…` or
  `await userEvent.click(…)`. Right after `flushSync()`, and after one `await tick()`
  behind a `navigate()`, the page that sends them on may still be there.
- **An `{#if}` or a `{#key}` of the application's own does not look again.** At the URL
  the application opens at, a page that it shows itself stays, and a layout that it
  puts around `RouteView` by the route is still the one of the first page when the next
  one opens in it. There, call the router from `$effect` or `onMount`, or in a guard.
- **The page goes once it has mounted**, so its clean-up runs. The exception, after a
  link, is a page that calls the router from an `$effect.pre` which reads the route:
  that effect runs again for the next route, and Svelte runs the blocks with it. The page
  may go unmounted then, as under an `{#if}` of the application's own, and no `onDestroy`
  of it runs. What an `$effect.pre` returns always runs.
- **Write `onDestroy` above an effect that navigates.** Svelte takes the page away from
  under that effect, and calls no `onDestroy` that stands below it. The handler of
  `useRouteExit` goes with the page wherever it stands.
- **Two pages that send the visitor to each other as they open** come to rest where
  `RouteView` is what opens one after the other: after a hundred in a row it shows neither
  until the next navigation, and an error names the route they stopped at. A loop that
  Svelte carries by itself, after a link or between the `$effect`s of two pages, is left
  to Svelte, which ends it with `effect_update_depth_exceeded`. When one of the two waits
  first, for an `await` or an `async` guard, nothing counts them, and they go on without
  end.

### Snippet Names Must Be Valid JS Identifiers

`RouteView` uses rest `$props()` to collect named snippets. Snippet names must be valid JavaScript identifiers and must match the route segment name exactly. `self` (exact match on `nodeName`) and `notFound` (the `UNKNOWN_ROUTE` fallback) are reserved:

```svelte
<!-- CORRECT — segment "users" matches route "users.*" -->
<RouteView nodeName="">
  {#snippet users()}
    <UsersPage />
  {/snippet}
  {#snippet notFound()}
    <NotFoundPage />
  {/snippet}
</RouteView>

<!-- WRONG — hyphens are not valid in identifiers -->
{#snippet user-profile()}
  ...
{/snippet}
```

### Svelte 5 Uses onclick, Not on:click

Svelte 5 event attributes are lowercase DOM properties (`onclick`, `onkeydown`, etc.). The Svelte 4 `on:click` directive syntax is deprecated:

```svelte
<!-- CORRECT — Svelte 5 -->
<button onclick={handleClick}>Click me</button>

<!-- WRONG — Svelte 4 syntax, deprecated in Svelte 5 -->
<button on:click={handleClick}>Click me</button>
```

### {@render children()} for Rendering Children

Svelte 5 snippets replace slots. Use `{@render children?.()}` to render children passed as a `Snippet` prop:

```svelte
<!-- CORRECT -->
{@render children?.()}

<!-- WRONG — Svelte 4 slot syntax -->
<slot />
```

### useRouter vs useRoute

```typescript
const router = useRouter(); // Stable — never reactive
const { route } = useRoute(); // { current } getter — reactive, read .current
const routeName = route.current?.name; // Read .current in reactive context
```

### useRoute throws when route is undefined

`useRoute()` returns `{ navigator, route: { current: State<P> }, previousRoute: { current: State|undefined } }` —
`route.current` is **non-nullable** at the time `useRoute()` is called. The
composable throws while the router shows no page: before the first one opens,
and after a stop or a dispose. `useRouteNode(name)` keeps its nullable
`current` — node inactivity is a legitimate business state, not lifecycle misuse.

```svelte
<!-- Unnecessary — route.current is never undefined here -->
{#if route.current}
  <p>{route.current?.name}</p>
{/if}

<!-- Correct -->
<p>{route.current.name}</p>
```

### Typed route params via generic

`useRoute<P>()` accepts an optional generic so `route.current.params` is typed without `as` casts. `RouteContext<P>` is likewise generic. Runtime is unchanged — the cast happens once inside the composable. The generic covers the **params** (path) channel only — `route.current.search` (query channel, RFC-4 M2 / #1548) is always present but stays the ambient `SearchParams` shape, read directly rather than through the generic.

```typescript
type RouteParams = { id: string } & Params;

const { route } = useRoute<RouteParams>();
const id = route.current.params.id; // typed as string — path channel
const q = route.current.search.q; // ParamValue — query channel
```

### useRouteNode Semantics

```typescript
useRouteNode(""); // Root — ALL route changes
useRouteNode("users"); // Only "users" and "users.*" routes
```

### previousRoute Is Global

```typescript
// Navigation: users.list → items → users.view
const { previousRoute } = useRouteNode("users");
previousRoute.current; // = items (not users.list!)
```

### No keepAlive

`RouteView` renders only the active snippet. On navigation, the previous component is destroyed — state is lost:

```svelte
<RouteView nodeName="">
  {#snippet users()}
    <UsersPage /> <!-- Destroyed when navigating away -->
  {/snippet}
</RouteView>
```

### activeStrict Meaning

```svelte
<!-- Current route: users.edit -->
<Link routeName="users" activeStrict={false} /> <!-- Active (ancestor) -->
<Link routeName="users" activeStrict={true} />  <!-- NOT active (not exact) -->
```

### ignoreQueryParams Default

```svelte
<!-- Default: query params don't affect active state -->
<Link routeName="users" /> <!-- Active even if ?page=2 differs -->
```

### Link Active State Is Captured At Mount

`<Link>` calls `useIsActiveRoute(routeName, routeParams, ...)` once at component
init in its `<script>` block. The underlying active source (`createActiveSource`)
is bound to the **initial** prop values — Svelte 5 reactive prop changes do NOT
recreate the source.

```svelte
<!-- WRONG — swapping routeParams reactively does not update the active class -->
<script lang="ts">
  let id = $state("1");
</script>

<Link routeName="users.view" routeParams={{ id }} activeClassName="active">
  User {id}
</Link>

<button onclick={() => (id = "2")}>Switch</button>
```

After clicking "Switch", `href` correctly updates to `/users/2` (because it's
wrapped in `$derived`), but the **`active` class continues to track the
ORIGINAL `id="1"`**. Navigating to `users.view#2` will NOT light up this Link.

**Workaround — re-mount via `{#key}`:** force a fresh `<Link>` instance every
time the params change so `useIsActiveRoute` rebinds:

```svelte
{#key id}
  <Link routeName="users.view" routeParams={{ id }} activeClassName="active">
    User {id}
  </Link>
{/key}
```

Or use `{#each items as item (item.id)}` for lists — each item gets its own
Link instance keyed by `id`.

**Why this asymmetry exists:** React/Preact `<Link>` re-renders on every prop
change and re-evaluates `useIsActiveRoute` each time (memoized via
`shallowEqual`). Svelte 5 `<script>` body runs once; making `useIsActiveRoute`
reactive would require an API change (getters instead of values) or an
internal `$effect` that recreates the source on prop change. Pinned by
`tests/integration/Link.reactive-params.test.ts`.

### `<Link hash>` Prop (#532)

`hash?: string` — URL fragment (decoded, no leading `#`). Tri-state:

- `undefined` (default) — preserves the current `state.context.url.hash` on click.
- `""` — clears the hash.
- `"value"` — sets the hash; click routes through `navigateWithHash`, which adds `force: true, hashChange: true` when the requested hash differs from `state.context.url.hash` and the link points at the page the router shows, so core's `SAME_STATES` does not swallow the click (the rule and its exceptions: `navigateWithHash` in `shared/dom-utils/CLAUDE.md`).

```svelte
<Link routeName="settings" hash="profile">Profile</Link>
<Link routeName="settings" hash="account">Account</Link>
```

`href` is reactive via Svelte 5 `$derived` — passing a `$state` rune updates the rendered href when `hash` changes. **However**, `<Link>`'s active state is captured at mount (see "Link Active State Is Captured At Mount" gotcha above) — same-Link reactive `hash` swap does NOT update the active class. For tab-style UIs, mount one `<Link>` per tab (each with a static `hash`) rather than swapping the prop on a single Link. Under hash-plugin (no `url` context namespace) a non-empty `hash` never matches, while `hash=""` matches whenever the route does.

### `target` Is Honored on Both `<Link>` and `link()`

An anchor's `target` names the browsing context the URL should load into. Three values are the router's — absent, empty, `_self` — and everything else (`_blank`, `_parent`, `_top`, `_unfencedTop`, a named frame) is handed to the browser: `<Link target="_top">` and `<a target="_blank" {@attach link(…)}>` both skip the in-app navigation.

`link()` answers <kbd>Enter</kbd> itself on an element that the browser does not click for it, such as a `<div>`. An `<a href>` needs no keyboard path, with `link()` or as a `<Link>` — the browser synthesises a click from <kbd>Enter</kbd> on it, and that click goes through the same gate.

⚠ The rule is anchor-only. `target` is anchor-specific HTML, so `<button target="_blank" {@attach link(…)}>` and `<div target="_blank" {@attach link(…)}>` still navigate in-app — the browser would do nothing with the attribute there, and deferring would leave the activation unhandled by anyone.

⚠ The split is by spelling, not by where the value resolves. `_parent` and `_top` fall back to the current context in a document with no ancestor, and `_SELF` matches `_self` case-insensitively — so all three reach the right destination by a full page load rather than an SPA transition. That is the price of the compare React Router and TanStack Router both use.

### Snippet Names `self` and `notFound` Are Reserved in `RouteView`

`self` renders when the active route name equals `nodeName`, and `notFound` is the fallback for `UNKNOWN_ROUTE`. Both are named props of `RouteView`, so the rest of its props — the segment snippets the walk reads — never holds them: even with a literal route named `self` or `notFound` (or `notFound.detail`), the snippet is **never** picked as a regular segment match. Use a different snippet name if you need to render a route literally called `self` or `notFound`.

On a 404 no segment snippet matches, whatever the `nodeName`: a view in `{#key section}` with `nodeName={section}` gets the 404's own name there and shows its `notFound`, or its `self` when it has none.

### `RouterErrorBoundary.onError` Throws Are Swallowed

If your `onError` callback throws, the boundary catches the error, logs it via `console.error`, and continues to render the fallback. Reactivity is not broken. This is intentional — analytics/logging code in `onError` should not be able to brick the boundary.

### `link()` Belongs in the Tag

```svelte
<script lang="ts">
  import { link } from "@real-router/svelte";

  let { id, canOpen }: { id: string; canOpen: boolean } = $props();
</script>

<button {@attach link({ name: "home" })}>Home</button>
<div {@attach canOpen && link({ name: "users.profile", params: { id } })}>User {id}</div>
```

In the tag it takes the router of the nearest `RouterProvider` above the element, one that the same component renders included, as `<Link>` does. Svelte calls it anew when the state that its parameters read changes, and an element that stops being a link loses the `role` and the `tabindex` that the link gave it. Called in `<script>`, `link()` takes the provider above the component, and Svelte does not call it again when the state changes.

⚠ Pass the parameters themselves, not a function that returns them. A function has a `name` too, so `link(() => ({ name: "home" }))` type-checks, and the link opens nothing.

### `link()` Delegates Events (One Set of Listeners Per Page, Not Per Element) — #1253

`link()` puts no click/keydown listeners on its element. All the links it makes on a
page, whatever their router, share **one** delegated set on `document`: for `click` and
for `keydown`, a listener in the capture phase and one after the handlers of the page.
Each element registers its router and params in a `WeakMap`, and the set finds the
nearest registered element that the event passes. This gives **O(1) listeners for any
number of links** — matching sv-router's global delegation and making `link()` the light
path for nav menus / sitemaps / paginated lists. `applyLinkA11y` stays per element (it
sets `role`/`tabindex` attributes, not listeners).

**A link is made anew when its parameters change,** so for a moment the element is none,
and the page may have no other. Two things outlast that moment (#3426):

- **The listeners.** They come with the first link and go at the first click or key press
  after the last one: a click may be on its way to `document` when the parameters change.
- **`role` and `tabindex`.** They go in a microtask, unless the element is a link again:
  Chromium takes the focus from an element that loses its `tabindex`.

**A manually-detached element does not navigate.** Removing the element from
the DOM *without* Svelte unmount (`element.remove()`) leaves its `WeakMap`
entry intact, but a click on a detached element doesn't pass `document`, so
nothing fires. Under Svelte's own lifecycle this is irrelevant: the unmount runs the
cleanup of the attachment, which unregisters the element.

### When a `link()` Has Its Turn (#3328)

At `document`, after the handlers of the page, or in a task of its own after a handler
that has stopped the event. Until then the link only watches: the event has a
`preventDefault`, a `stopPropagation` and a `stopImmediatePropagation` that do what they
always do and note whose handler has called them. So:

- **`preventDefault()`** of a handler inside the link, or of its own, keeps the route
  closed, and so does one in the capture phase. A handler around the link keeps it closed
  if it also stops the event, as a carousel does after a drag. With `preventDefault()`
  alone it does not.
- **`stopPropagation()`** of a handler inside the link keeps the route closed, and so
  does one in the capture phase. On an `<a href>` it is not enough: the browser follows
  the `href`. By the link's own `onclick`, or by one around it, it changes nothing.
- **A link that Svelte takes off the page for a handler** opens its route when the click
  was on the link itself, as on an item of a menu that closes. When it was on something
  inside the link, the link opens nothing: the page does not tell the × of a card from
  the icon of a menu item. An `<a href>` that leads to a page opens its route then too,
  for the browser follows an anchor that has left the page, by a full page load. So does
  a link that other code has removed together with what was clicked, as in the popup of a
  map.
- **Of two links, one inside the other,** the inner one opens its route.

⚠ An item with an icon or a label inside, whose own handler closes the menu, is best an
`<a href>`. For a `<button>`, `pointer-events: none` on what is inside puts the click on
the button.

⚠ A card that stays on the page after its × has closed it, under a `transition:`, opens.
Call `preventDefault()` in the handler of the ×.

## SSR

The client API needs no SSR variant: the same `RouterProvider`, `RouteView`, `Link`, and composables work under `svelte/server` (`render`) — no `if (typeof window !== "undefined")` shims, no platform branches in hot paths. The SSR-feature components and composables live at `@real-router/svelte/ssr` (see "SSR-feature surface" above).

Verified end-to-end by the SSR examples under `examples/web/svelte/ssr-examples/` (their `e2e/` specs own the scenario counts), among them:

- [`examples/web/svelte/ssr-examples/ssr/`](../../examples/web/svelte/ssr-examples/ssr) — classical `await render()` + `<svelte:head>` injection + cookie-based DI + `canActivate` guards + query params + nested loaders
- [`examples/web/svelte/ssr-examples/ssr-streaming/`](../../examples/web/svelte/ssr-examples/ssr-streaming) — RSC-like deferred-data SSR via `{#await}` blocks. **Svelte 5 stable does not stream chunked HTTP** — server ships pending UI in a single response, async resolution happens entirely on the client after hydration (the specs include Svelte-specific pending-first proofs)
- [`examples/web/svelte/ssr-examples/ssg/`](../../examples/web/svelte/ssr-examples/ssg) — `getStaticPaths` + per-route meta tags + dual-mode mount (explicit `if (firstElementChild) hydrate else mount`) + 404.html + sitemap.xml

### Verified Patterns

- **`hydrate` and `mount` are different functions in Svelte 5.** `hydrate(App, { target, props })` claims existing DOM, `mount(App, { target, props })` mounts fresh. There is **no** `mount({ hydrate: true })` option in Svelte 5 — that's the deprecated Svelte 4 compat surface via `asClassComponent`. SSG dual-mode mount must branch explicitly: `if (rootElement.firstElementChild) hydrate(...) else mount(...)`
- **Do not override `resolve.conditions` in vite config.** Setting `resolve: { conditions: ["development"] }` _replaces_ the Vite default condition list, which means the client build loses the implicit `"browser"` condition. svelte's `package.json` maps the `"."` export to `index-server.js` under the `default` condition — that's the SSR runtime, where `hydrate()`/`mount()` throw `lifecycle_function_unavailable`. Letting Vite supply "browser" for the client build and "node" for the SSR build is what routes `import { hydrate } from "svelte"` to the correct runtime per target. Use only `dedupe: ["svelte"]`
- **`render()` is `PromiseLike` even for sync components** — `RenderOutput = SyncRenderOutput & PromiseLike<SyncRenderOutput>`. `await render(App, { props })` covers both sync and async paths uniformly (top-level `await`, `<svelte:boundary pending>`, `{#await}` blocks)
- **`{#await}` blocks ship pending UI on the server, real content lands on the client.** Svelte 5 stable does NOT block the SSR response on `{#await}` resolution. The server emits the `{#await}` template's pending branch and returns immediately; the deferred resolution happens after hydration. This is RSC-like (server shell + client data), not React 19/Solid streaming (chunked HTTP + OOO placeholders)
- **`<svelte:head>` content lands in `RenderOutput.head`.** Components contribute declaratively to `<head>`; `render()` collects everything into the `head` field so the server splices it via `<!--ssr-head-->`. This is the alternative to manual `meta.ts` injection
- **`<Lazy>` is not for SSR data.** `<Lazy>` uses `$effect` to fire its loader, and `$effect` does not run on the server — SSR HTML contains only the fallback. For SSR-critical data, use `state.context.data` (via `ssr-data-plugin`) or top-level `await` in `<script>`
- **Snippet names `notFound` and `self` are reserved** in `RouteView` (see the gotcha above). Use a different name if you need a regular route segment literally called `notFound`
- **No `browser-plugin` on the server.** Register it only in `entry-client.ts`; the server uses bare `cloneRouter(...).start(url)` with the explicit URL string

See also: [Svelte Integration — Server-Side Rendering](https://github.com/greydragon888/real-router/wiki/Svelte-Integration#server-side-rendering) for full server + client entry shapes, [Streaming SSR — Svelte Counterpart](https://github.com/greydragon888/real-router/wiki/Streaming-SSR#svelte-counterpart) for the React/Vue/Solid/Svelte streaming-model comparison, and [SSR Hydration — Same flow in Svelte 5](https://github.com/greydragon888/real-router/wiki/SSR-Hydration#same-flow-in-svelte-5) for the path-only hydration round-trip.

## Performance

- `useRouteNode` uses cached `createRouteNodeSource` from `@real-router/sources` — N consumers of the same `nodeName` share one router subscription
- `useRouterTransition` uses `getTransitionSource` — shared eager source per router
- `RouterErrorBoundary` uses `createDismissableError` — shared error source with integrated dismissal state (no local `useRouterError` composable)
- `useIsActiveRoute` delegates to the shared `createActiveSource` builder from `@real-router/sources` (#1427), bridged via `createReactiveSource`. Default options + a **non-empty** name take the per-router `createActiveNameSelector` fast path (#1099 — one `router.subscribe` for any number of distinct-`routeName` Links); custom params / strict / `ignoreQueryParams: false` / hash / empty name fall to cached `createActiveRouteSource` (params hashed via `canonicalJson`, the bag's key order ignored). The `routeName !== ""` guard keeps `useIsActiveRoute("")` in sync with `router.isActiveRoute("") === false`
- No `memo()` needed — Svelte compiles to fine-grained DOM updates
- `Link` uses `$derived` for `href` and `class` derivation, `useIsActiveRoute` for active state
- Most WeakMap caches live in `@real-router/sources` — auto-evicted on router GC. The **local** ones are `link()`'s (#1253 — see its delegation gotcha): the record of the page's links, which goes with their elements, and the turn of a link, which goes with its event
- `link()` **delegates events** — one set of `click` and `keydown` listeners on `document` for the page, not two per element → O(1) listeners for any number of links (#1253)
- `EMPTY_PARAMS`, `EMPTY_OPTIONS` (frozen singletons in `src/constants.ts`) are used as default props in `Link` and as fallbacks in `link()` — avoids `{}` allocation per render / per click
- `createRouteContext` builds `route`/`previousRoute` getter objects **once** per `RouterProvider` / `useRouteNode` call — avoids the per-access object allocation of a naïve double-getter pattern
- `createSubscriber` is lazy — a node or an active source has no router subscription until `.current` is read in a reactive context; the provider's route source has one while the provider is mounted
