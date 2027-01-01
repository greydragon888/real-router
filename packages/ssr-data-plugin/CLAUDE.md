# @real-router/ssr-data-plugin

> SSR per-route data loading via `start()` interceptor

## Exports

| Export                 | Kind     | Description                                                                                                                            |
| ---------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `ssrDataPluginFactory` | function | Plugin factory — pass loaders map, returns `PluginFactory`                                                                             |
| `getSsrDataMode`       | function | Read `state.context.ssrDataMode` with `"full"` fallback                                                                                |
| `invalidate`           | function | `(router, "data") => void` — mark `"data"` stale; next navigation re-runs the loader                                                   |
| `defer`                | function | `(opts: { critical, deferred }) => DeferredPayload` — declares a critical/deferred split returned from a loader (#610)                 |
| `isDeferred`           | function | Type guard — `true` iff value is a `defer()` payload                                                                                   |
| `DeferredPayload`      | type     | Branded `{ critical, deferred }` shape returned by `defer()`                                                                           |
| `DataLoaderFn`         | type     | Compiled loader signature: `({ params, search }, context?: { signal: AbortSignal }) => Promise<unknown> \| unknown` (RFC-4 M2 / #1548) |
| `DataLoaderTarget`     | type     | `{ params, search }` — the two destination channels handed to a loader                                                                 |
| `SsrLoaderContext`     | type     | `{ signal: AbortSignal }` — passed by the leave handler so cancellation-aware loaders can abort in-flight work                         |
| `DataLoaderFnFactory`  | type     | Factory signature: `(router, getDependency) => DataLoaderFn`                                                                           |
| `DataRouteEntry`       | type     | Per-route entry: factory (short form) or `{ ssr?, loader? }` object                                                                    |
| `DataLoaderFactoryMap` | type     | Record of route entries — pass to `ssrDataPluginFactory()`                                                                             |
| `SsrMode`              | type     | `"full" \| "data-only" \| "client-only"` — published per-route                                                                         |

### Subpath: `@real-router/ssr-data-plugin/server`

| Export                         | Kind     | Description                                                                                                                                                                                                                            |
| ------------------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `injectDeferredScripts`        | function | `(stream, deferredMap, opts?) => ReadableStream<Uint8Array>` — wraps an HTML stream with `<script>__rrDefer__("key", json)</script>` tags emitted as each promise resolves. Default `bootstrap: true` prepends the registry installer. |
| `getDeferBootstrapScript`      | function | Returns the inline JS (no `<script>` wrapper) that installs `__rrDeferRegistry__` + `__rrDefer__` / `__rrDeferError__`. Embed once in `<head>` so React hydration sees a pristine `#root`.                                             |
| `InjectDeferredScriptsOptions` | type     | `{ serialize?: Serializer; serializeError?: (e: unknown) => string; bootstrap?: boolean }` — opt-in `devalue.stringify` / `superjson.stringify` for non-JSON deferred payloads, custom error shape, or bootstrap suppression.          |
| `Serializer`                   | type     | `(value: unknown) => string \| undefined` — alias for `injectDeferredScripts`'s `serialize` slot. Stable contract: must produce a JSON-parseable string (`JSON.parse(serializer(v))` round-trips on the client); an `undefined` result — what `JSON.stringify` returns for `undefined`, a function or a symbol — is sent as `null`. Default is `JSON.stringify`. |

Server-only — Node `ReadableStream` / Web Streams. Application server (e.g.
Express + Vite middleware) splits `index.html` by `<!--defer-bootstrap-->`
in `<head>` for the bootstrap and `<!--ssr-outlet-->` inside `<div id="root">`
for the React stream piped through `injectDeferredScripts`. See
[examples/web/react/ssr-examples/ssr-streaming](../../examples/web/react/ssr-examples/ssr-streaming/).

### Subpath: `@real-router/ssr-data-plugin/errors`

| Export           | Kind     | Description                                                                                                                                                                                                                |
| ---------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LoaderRedirect` | class    | Throw from a loader to map to HTTP 30x. Fields: `target: string`, `status: 301\|302\|307\|308` (default `302`)                                                                                                             |
| `LoaderNotFound` | class    | Throw from a loader to map to HTTP 404. Field: `resource: string`                                                                                                                                                          |
| `LoaderTimeout`  | class    | Thrown by `withTimeout()` when the deadline elapses. Fields: `route: string`, `ms: number`                                                                                                                                 |
| `withTimeout`    | function | `(routeName, ms, loader, options?) => Promise<T>` — race against a deadline; passes `{ signal }` to the loader for cooperative cancellation; optional `options.upstreamSignal` composes via `AbortSignal.any` (Node 20.3+) |

Their home is `@real-router/ssr-utils` (`packages/ssr-utils/src/errors.ts`): this subpath re-exports them, and so does `@real-router/rsc-server-plugin/errors`. The discriminator is `code` (`"LOADER_NOT_FOUND" | "LOADER_REDIRECT" | "LOADER_TIMEOUT"`), so a consumer can inspect an error without importing the classes. `instanceof` holds as well, for an error from another copy of `ssr-utils` and from its other build, ESM or CJS — `ssr-utils`' CLAUDE.md says how.

## How It Works

1. `ssrDataPluginFactory(loaders)` validates loaders at factory call time, returns `PluginFactory`
2. On `router.usePlugin()`: throws before registering anything if the router already carries the plugin — a clone included, which re-runs the base's factories (`REGISTERED`); otherwise claims the `"data"`, `"ssrDataMode"`, `"ssrDataDeferred"` and `"ssrDataDeferredKeys"` namespaces via `api.claimContextNamespace()`, registers a `start` interceptor and subscribes the `subscribeLeave` revalidation listener
3. On `router.start(url)`: interceptor wraps `next(path)`, awaits the state, calls matching loader, writes result to `state.context.data` via `claim.write()`
4. Data is accessible via `state.context.data` after `await router.start(url)`

## SSR-Only by Design (with explicit CSR revalidation channel)

Intercepts only `start()`, not `navigate()`. Rationale:

- SSR needs data **before** `renderToString()` — `start()` interceptor provides this
- CSR `navigate()` changes state immediately, then the interceptor runs — data arrives after render, useless without a subscription mechanism
- CSR data fetching belongs in application layer (React Query, Suspense, `useEffect`)
- Keeping `navigate()` off the hot path avoids performance overhead

The plugin **does** register a single `subscribeLeave` listener. It does two
things on every navigation, and a third on the one `completeHydration()` marks:

1. **Publishes the SSR mode marker** when the destination route has an entry
   (#1915) — a `Map.get`, a `claim.write`, and, for the function form, the
   resolver call. Without it `getSsrDataMode` would answer `"full"` for an
   `ssr: false` route after any client navigation, which is the opposite of
   what the route declares.
2. **Re-runs the loader** for the `invalidate(router, "data")` revalidation
   channel (#605) — but only when the application has explicitly marked the
   namespace stale. That part stays a `WeakMap.get` + `Map.get` early-return
   when no flag is set.
3. **Answers the commit `completeHydration()` marks** (#3234) — the step that
   moves a hydrated router to the address after the first render — from the
   hydration payload, or with the route's loader unless its mode is
   `"client-only"`. See "The navigation that completes
   hydration" below.

The revalidation part is opt-in CSR refetch with honest semantics: it runs in the
awaited LEAVE_APPROVE phase, so fresh data lands on `state.context.data`
_before_ `TRANSITION_SUCCESS` fires.

## Configuration

```typescript
ssrDataPluginFactory({
  // Short form (backwards-compatible): factory directly. Mode defaults to "full".
  home: () => () => fetchHomeData(),

  // Object form: { ssr?, loader? }.
  "admin.dashboard": { ssr: false }, // false → "client-only", no loader
  "users.profile": {
    ssr: "data-only",
    loader:
      (router, getDep) =>
      async ({ params }) =>
        fetchUser(params.id),
  },
  "docs.detail": {
    // Function-form resolver, called once per navigation before the loader.
    ssr: (state) => (state.search.format === "pdf" ? "client-only" : "full"),
    loader:
      (router, getDep) =>
      async ({ params }) =>
        fetchDoc(params.id),
  },
});
```

Loaders/entries keyed by route name. Factory runs once at `usePlugin()` time; the returned loader is cached. `Object.entries()` walks the map at compilation time, `Map.get()` reads it at runtime, and `Object.hasOwn` gates each entry's `ssr` / `loader` — own keys on both axes (#1835). Enumerating the map by own key says nothing about how a field is read off an entry, and the `hasOwn` gate is what closes that second axis: without it an `Object.prototype.loader` supplies the route's loader for an entry that declares none, and an `Object.prototype.ssr` decides the mode for the short form, whose entry object the plugin builds itself.

Validation at factory time: rejects `null`, non-objects, entries that are neither a function nor a `{ ssr?, loader? }` object, unknown keys, invalid `ssr` types and string-form modes outside `allowedModes` with `TypeError`. Function-form `ssr` is validated at runtime per-navigation.

## Per-route SSR Mode

Three modes are supported:

| `ssr` config                | mode marker     | server/client loader behaviour |
| --------------------------- | --------------- | ------------------------------ |
| omitted / `true` / `"full"` | `"full"`        | runs (composes with #596)      |
| `"data-only"`               | `"data-only"`   | runs (composes with #596)      |
| `false` / `"client-only"`   | `"client-only"` | **skipped** unconditionally    |
| `(state) => SsrMode`        | resolver result | resolved per-navigation        |

The mode is published to `state.context.ssrDataMode` (typed via module augmentation). Read it via `getSsrDataMode(state)`:

```typescript
import { getSsrDataMode } from "@real-router/ssr-data-plugin";

const mode = getSsrDataMode(state);
if (mode === "full") {
  // render HTML server-side
} else if (mode === "data-only") {
  // ship JSON only, render shell HTML
} else {
  // mode === "client-only": no loader was called, app fetches client-side
}
```

**`"client-only"` skips the loader unconditionally** — both on the server and on the client. The application is responsible for client-side fetching (React Query, `useEffect`, Suspense, etc.) when it detects the mode marker. This is the simplest semantic: no environment detection in the plugin, fully symmetric.

The function-form resolver receives `state` **before** the mode is written to context, so resolvers should not read `state.context.ssrDataMode` (it will be `undefined`). Branch on `state.params`, `state.search`, `state.path`, or `state.name` instead.

## Module Structure

```
src/
├── factory.ts     — ssrDataPluginFactory: thin adapter that inlines validateLoaders (createLoadersValidator(ERROR_PREFIX)) + delegates to createSsrLoaderPlugin
├── getSsrDataMode.ts — getSsrDataMode(state): runtime-guarded reader of state.context.ssrDataMode ("full" fallback, never throws)
├── invalidate.ts  — invalidate(router, "data"): typed wrapper over markStale for CSR revalidation
├── types.ts       — DataLoaderFn, DataLoaderFnFactory, DataLoaderFactoryMap, DataRouteEntry, SsrLoaderContext, SsrMode (public-facing types)
├── errors.ts      — Re-export from @real-router/ssr-utils (LoaderRedirect, LoaderNotFound, LoaderTimeout, withTimeout)
├── server.ts      — Server-side wire-format helpers: injectDeferredScripts, getDeferBootstrapScript, Serializer (#610). Subpath: @real-router/ssr-data-plugin/server.
├── constants.ts   — LOGGER_CONTEXT (the plugin's logger context) and ERROR_PREFIX — internal, not exported by index.ts
├── index.ts       — Public exports + module augmentation (@real-router/core/types for StateContext, including ssrDataDeferred / ssrDataDeferredKeys)
└── shared-ssr/    — symlink → shared/ssr/ (createSsrLoaderPlugin, createLoadersValidator, defer, deferRegistryClient, deferWireFormat, staleRegistry, types)
```

The `factory.ts` is intentionally tiny (`validateLoaders` is a single-line binding) — the actual try/catch + interceptor + claim logic lives in [`shared/ssr/`](../../shared/ssr/) and is consumed by both `ssr-data-plugin` (T = `unknown`, namespaces `"data"` + `"ssrDataMode"` + `"ssrDataDeferred"` + `"ssrDataDeferredKeys"`) and `rsc-server-plugin` (T = `ReactNode`, namespaces `"rsc"` + `"ssrRscMode"`, no deferred channel).

## Gotchas

### Timing: data written after subscribers

`claim.write()` happens in the `start` interceptor **after** `await next(path)`. By that time, `onTransitionSuccess` hooks and `subscribe()` callbacks have already fired. This means:

- **Works:** `const state = await router.start(url); state.context.data` — caller sees data
- **Works:** SSR render — server does `await start()`, then reads `state.context.data`
- **Does NOT work:** `router.subscribe(({ route }) => route.context.data)` — data is `undefined` in subscribe callback

This is by design for SSR.

### No caching

Outside `hydrateRouter`, every `start()` that commits calls the route's loader afresh, unless the route's mode is `"client-only"`. Caching is the caller's responsibility (e.g., within the loader function itself).

### Teardown releases four claims

`unsubscribe()` removes the `start` interceptor, removes the `subscribeLeave` revalidation listener, and releases **all four** namespace claims:

- `"data"` — loader's resolved value (or `defer().critical`)
- `"ssrDataMode"` — resolved per-route SSR mode
- `"ssrDataDeferred"` — record of deferred promises from `defer()`
- `"ssrDataDeferredKeys"` — declared deferred-key list (SSR-serializable)

All four are claimed during `usePlugin()` and released in lock-step on teardown. A claim collision releases the claims acquired before it (`tests/functional/data-loader.test.ts` "releases 'data' namespace when 'ssrDataMode' is already claimed"); a factory compilation error releases all four ("should release every claim when factory throws during compilation"). In SSR, `router.dispose()` triggers teardown automatically.

### `defer({ critical, deferred })` — formal critical/deferred split (#610)

Loaders may return `defer({ critical, deferred })` to declare a critical
bundle (resolved before the shell renders) and a record of deferred promises
(streamed after via inline `<script>__rrDefer__("key", json)</script>` chunks).

```ts
import { defer } from "@real-router/ssr-data-plugin";

"products.detail": () => ({ params }) => {
  const product = getProduct(params.id);
  if (!product) throw new LoaderNotFound(`product:${params.id}`);

  return defer({
    critical: { product },
    deferred: {
      reviews: fetchReviews(params.id),
      related: fetchRelated(params.id),
    },
  });
}
```

The plugin writes:

- `state.context.data` — `critical` (existing contract, no consumer change)
- `state.context.ssrDataDeferred` — `Record<string, Promise<unknown>>`. On the
  server the actual loader-returned promises; on the client (post-hydration)
  registry-backed promises that resolve as the inline settle scripts land.
  Each registry promise has a no-op rejection handler from where it is
  created — the bootstrap's `E(k)` or `ensureRegistryPromise` (#3197) — so an
  error script that lands before a component reads the key, or for a key
  nobody reads, raises no `unhandledrejection`; a reader still gets the
  rejection (`deferred-error-unhandled-3197.test.ts`).
- `state.context.ssrDataDeferredKeys` — declared key list, included in the
  SSR JSON state so the client plugin can reconstruct the map.

**Reserved deferred-map keys.** `defer()` rejects with `TypeError(/is reserved/)` for any of `__proto__`, `constructor`, `prototype`. These names would corrupt the prototype chain during client-side reconstruction (`ensureRegistryPromise(key)` runs through `Object.create(null)`-backed maps already as defence-in-depth, but rejecting upstream keeps the wire-format symmetric — server payload === client reconstruction).

⚠ **Deferred key names are PAGE-GLOBAL, not per router (#2061).** The client
registry lives on `globalThis` under one key and is indexed by the bare name, and
the settle transport the server streams — `__rrDefer__("<key>", json)` — carries
that bare name too. Two routers on one page that declare the same key therefore
do not merely see equal values: they hold the SAME promise object, and whichever
payload lands first resolves it for both. The namespace is the application's —
`defer({ deferred: { reviews } })` claims `"reviews"` for the whole document —
and generic names are exactly what applications pick, so two independently
authored mounts colliding is the ordinary case rather than an exotic one.

**Give each router on a page distinct key names.** A second
claimant on a key is reported once per key with `console.warn`, but only where
the first router hydrated before the settle script of that key ran: an entry the
page bootstrap created records no claimant, and a collision on it is silent. The
promise is shared either way, because that is what the wire format allows.
Splitting it would be worse — the settle script resolves exactly one entry, so
the second promise would never settle at all. Real isolation needs a per-router
prefix in the wire format, which needs an identity surviving SSR → client that
`SerializedRouterState` does not carry; #2061 records why that was not taken.


**Shallow-snapshot freeze (security invariant).** `defer()` takes **one** shallow snapshot of the caller's deferred map, validates that snapshot, and freezes **that same object** into the payload (#1914). Three guarantees follow:

1. `Object.freeze()` doesn't surprise the caller — they still hold a mutable reference.
2. Post-`defer()` mutations to the caller's map (e.g. `userMap.evil = somePromise` or `userMap.__proto__ = ...`) **cannot** smuggle entries that bypass the reserved-key / thenable validation pass.
3. The value that is **checked** is the value that **ships**. One `[[Get]]` per declared key, and one read of `deferred` itself — so an accessor-backed bag, which is the natural spelling of a lazy deferred value, cannot answer the validator and the payload differently.

Promise references inside the snapshot are preserved (shallow), so the settle pipeline observes the same `Promise` instances the validation loop adopted: `defer()` adopts each value by core's `adoptThenable` and gives the promise it holds a no-op rejection handler (#3113), which defends against `unhandledRejection` for an eagerly-rejected promise before `injectDeferredScripts` adopts it again and reports the rejection. Point 3 is what makes that sentence true rather than merely intended: pinned by `tests/functional/defer-read-once-1914.test.ts`.

Server pipeline:

```ts
import { renderToReadableStream } from "react-dom/server";
import {
  getDeferBootstrapScript,
  injectDeferredScripts,
} from "@real-router/ssr-data-plugin/server";

const reactStream = await renderToReadableStream(<App />);
const deferred =
  (state.context as { ssrDataDeferred?: Record<string, Promise<unknown>> })
    .ssrDataDeferred ?? {};

// Wrap the React stream — settle scripts are interleaved in resolution order.
const stream = injectDeferredScripts(reactStream, deferred, {
  bootstrap: false, // emit bootstrap separately (cleaner React hydration)
});

const bootstrap = `<script>${getDeferBootstrapScript()}</script>`;
// Embed `bootstrap` in <head>, pipe `stream` into <div id="root"> body.
```

Adapter consumers:

- React: `useDeferred(key)` + `<Await>` / `<Streamed>` from `@real-router/react/ssr`
  (see [packages/react/CLAUDE.md](../react/CLAUDE.md))
- Preact: `useDeferred(key)` + `<Await>` / `<Streamed>` from `@real-router/preact/ssr`
  (see [packages/preact/CLAUDE.md](../preact/CLAUDE.md))

**Adapters that intentionally don't dogfood `defer()`:**

- **Solid** — the value of an async `createMemo` travels in the stream and hydration takes it from there, so the adapter's `<Await>` is available but `examples/web/solid/ssr-examples/ssr-streaming/` keeps an async `createMemo` per component, each under a `<Loading>` (see that example's `src/router/loaders.ts` for the rationale).
- **Vue** — `<Suspense>` + `async setup()` resolves promises _before_ emitting each chunk (chunked-blocking, no progressive HTTP-flush), and inline `<script>__rrDefer__(…)` settle scripts inside the streamed body trip Vue's hydration walker ("Hydration completed but contains mismatches"). The Vue example uses per-component `await fetchX()` in `<script setup>` instead — same `<Await>` API ships in `@real-router/vue/ssr` for cases where the consumer has already adapted their data layer to a single deferred channel.
- **Svelte** — native `{#await}` blocks have the same chunked-blocking semantics as Vue. The adapter exposes `<Await>` / `<Streamed>` via `@real-router/svelte/ssr` for symmetry, but the Svelte example uses `{#await}` directly.
- **Angular** — uses `injectDeferred()` (signal-based, asymmetric — see [packages/angular/CLAUDE.md](../angular/CLAUDE.md)) when paired with `defer()`. The streaming example uses native `@defer` blocks + incremental hydration instead, since Angular's chunk loading and per-block hydration cover the same ground without needing the wire-format bridge.

In short: `defer()` is an opt-in API for the frameworks that read a promise during the render and do not send its value to the client: React and Preact, through `<Suspense>`. Pick the framework-native pattern when the adapter ships one.

`devalue` / `superjson` integration: pass `{ serialize: devalue.stringify }`
to `injectDeferredScripts` for non-JSON deferred payloads. Pair with
`hydrateRouter(router, json, { deserialize: devalue.parse })` for the
critical-data side.

Composes with `invalidate(router, "data")`:
`router.navigate(state.name, state.params, state.search, { reload: true })`
after `invalidate(...)` re-runs the loader, overwrites both critical data and
the deferred map. The new deferred promises replace the old ones in
`state.context.ssrDataDeferred`.

### `invalidate(router, "data")` — CSR revalidation

```typescript
import { invalidate } from "@real-router/ssr-data-plugin";

// Fire-and-forget — stale until any next navigation
invalidate(router, "data");

// Explicit await — pair with a same-route reload
invalidate(router, "data");
await router.navigate(state.name, state.params, state.search, { reload: true });
```

Mechanics: `invalidate()` records a fresh mark for the namespace in a per-router `Map<namespace, mark>` (`WeakMap` keyed by router); the namespace is stale while it holds a mark. The plugin's `subscribeLeave` listener peeks the latest mark (`staleMark`) in the awaited LEAVE_APPROVE phase of every navigation. When the destination route has a loader-bearing entry, it runs the loader for `nextRoute.name`, writes fresh data to `nextRoute.context.data` and a mode marker to `nextRoute.context.ssrDataMode`, then records the refresh: the mark it answered, keyed by `nextRoute.context`. Activation guards run, `completeTransition` fires `TRANSITION_SUCCESS`, and subscribers see the new payload. The plugin's `onTransitionSuccess` clears the flag with `clearStaleMark` when the committed state carries a refresh — and only if the mark it answered is still the latest.

**Peek, refresh, clear on commit** semantics — the flag is cleared _only_ when a navigation that carries a refresh commits. So:

- **No-entry navigation** (route not in loaders map) — listener no-ops, flag preserved for the next attempt.
- **Client-only / no-loader entry** — mode marker written, loader skipped, flag preserved.
- **Cancelled navigation** (newer `navigate()` aborts the older controller) — late-resolving loader sees `signal.aborted`, skips the write, flag preserved for the new navigation to consume.
- **Refused or cancelled after its leave** (an activation guard refuses the navigation, or a newer navigation cancels one an async activation guard holds) — the loader ran and its data was written to `nextRoute.context`, but that navigation never commits, so the data never reaches the router; flag preserved, and the next navigation runs the loader again.
- **`invalidate()` after the refresh read the flag** (while its loader runs, or while an async activation guard holds the navigation) — `clearStaleMark` clears only the mark the refresh answered, so the newer mark survives that navigation's commit and the following navigation refreshes again.
- **The write itself throws** (a branded payload with no `deferred` bag, or one handed to a plugin with no deferred channel) — flag preserved (#1916). The refresh is recorded _after_ `writeLoaderResult`, so a refresh that produced a value the write refuses records nothing and does not consume the retry.
- **Loader rejection** — the leave handler awaits the refresh loader with **no `try/catch`**, so the rejection **rejects the whole `navigate()`** — a navigation that would have succeeded _without_ `invalidate`. The flag is preserved (cleared only when a navigation carrying a refresh commits), so **every** subsequent navigation to a loader-bearing route re-runs the loader and fails again until it recovers — the degradation escalates from "stale data" to "cannot navigate." Intended (ARCHITECTURE lists it among the flag-preserving outcomes; a test pins the propagation), but mitigate on the caller side: `catch` the `navigate()` rejection, or make the loader infallible (`catch` → previous payload).

Idempotent — multiple `invalidate()` calls before the next refresh collapse to a single re-run: a namespace is stale or not, however many marks it took. Cheap when not stale: a `WeakMap.get` + `Map.get` in the leave listener, plus one `WeakMap.get` in `onTransitionSuccess` per committed navigation. Survives `cloneRouter()` boundaries — the `WeakMap` is keyed by router instance, each clone has its own flag set.

#### Cancellation-aware loaders (#605)

The leave handler passes the navigation's `AbortController.signal` to the loader as the second argument:

```ts
"users.profile": () => async ({ params }, ctx) => {
  // Real-world: thread signal into fetch so the network layer cancels
  // when the navigation is superseded by a newer click.
  const response = await fetch(`/api/user/${params.id}`, {
    signal: ctx?.signal,
  });

  return response.json();
},
```

The start interceptor calls the loader **without** a context arg — SSR boot path apps that need a request-scoped signal use the existing `getDep("abortSignal")` pattern from `createRequestScope` + `withTimeout({ upstreamSignal })`.

**Important:** a signal aborted _before_ `addEventListener("abort", …)` does NOT auto-fire the listener. Robust loaders check `signal.aborted` upfront:

```ts
return async (_target, ctx) => {
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, 25);

    const onAbort = (): void => {
      clearTimeout(t);
      reject(new DOMException("aborted", "AbortError"));
    };

    if (ctx?.signal.aborted) {
      onAbort();

      return;
    }

    ctx?.signal.addEventListener("abort", onAbort, { once: true });
  });
  ...
};
```

Non-breaking change via TypeScript contravariance — existing `({ params }) => …` loaders without the second arg compile and run unchanged.

### Hydration scratchpad: the payload must describe the state it hydrates

The skip is keyed by the committed STATE, not by its route name: the payload's
own `name`, `params` and `search` must agree with what matching `payload.path`
produced, completed from the payload by `hydrateRouter` (#2060, #3234). Each value compares by core's `areParamValuesEqual`, the rule
`areStatesEqual` uses, so `9` agrees with `"9"` and an object value compares by
its key (#2918). A payload assembled by hand can disagree — `hydrateRouter`'s
object source is declared `{ path: string }` and widened by a cast — and so can
an object value, under the condition below. A payload that names another state
is not this state's answer, so the loader runs, and the plugin says so first
(#2911): one `warn` on the router's logger, under `ssr-data-plugin`, names the
route and every reason the payload went unused — another route, `params` or
`search` that disagree, no `context`, no `data` — and hands the payload's and
the committed state's `name`, `params` and `search` as its argument. The
router's `logger` options decide where it goes. Not a throw: a throw here would
land POST-COMMIT, the shape #1835 removed one branch over.
`hydration-miss-warning-2911.test.ts` holds the cells.

⚠ **Contract, because no check can enforce it.** The comparison catches a
payload that gives itself away. It cannot catch one whose envelope is
self-consistent while its `context` was built for a different state — a server
that caches payloads by route name, or an app that rewrites `path`/`params`
from the live URL and reuses cached data. The disagreement is then entirely in
opaque bytes. **Build the payload for the state you hydrate**; the usual
`serializeRouterState(state)` → `hydrateRouter` round trip does so by
construction for a scalar, an array of them and a plain object of JSON values.

⚠ **An object value whose type the serializer changes agrees only under a
serializer pair that revives it.** JSON gives a codec's `Date` back as its ISO
string, and an object never equals a scalar, so the client runs that route's
loader again. Pass `serialize` to `serializeRouterState` and the matching
`deserialize` to `hydrateRouter`, such as devalue's.

⚠ **An object core has no key for, a `Set` among them, never agrees**, whatever
carries the payload: core compares it by identity, and the client decodes its
own. `hydration-identity-2060.test.ts` holds a row for each of these shapes.

⚑ Cost: one comparison for the start `hydrateRouter` triggers, and one for the
navigation `completeHydration()` marks — the leave listener reads the
scratchpad on every navigation and compares only on that one.

⚠ One measured false mismatch, and it is a misconfiguration reporting itself: a
plugin that contributes to a channel on the CLIENT only (e.g.
`persistent-params-plugin` registered in the browser bundle and not on the
server) makes the client commit `?lang=en` where the server shipped a bare
path. The payload then does not describe the committed state, and the loader
runs once at boot, with the warning above. That app already disagrees with its
own server about the URL; the extra fetch is the symptom, not a new fault.

### The navigation that completes hydration (#3234)

When the address shows another state than the server's, `completeHydration()`
moves the router there after the first render, with the payload deposited
again and the commit marked `state.context.hydration.completes === true`. The
leave listener answers that commit — and only that one — before the stale
flag: the payload's answer when the payload names the target's route and
params, gives each query key the route declares and each key named like one of
its params the same value, and carries the namespace; the loader with the
navigation's signal otherwise. A loader rejection fails the step: the router
stays on the server's page, core logs the rejection once as an error it does
not expect, and `completeHydration()` rejects with it. There is no
`warn` of the plugin's own: a payload built for another URL is the expected
case there. A navigation the deposit outlives without the mark — one a
listener starts while the start runs, one that supersedes the step — is an
ordinary one. `tests/functional/shared-ssr/complete-hydration-3234.test.ts`
holds the cells.

### Hydration scratchpad: presence wins (`{ data: undefined }` skips the loader)

The post-hydration scratchpad-skip path uses `Object.hasOwn(context, config.namespace)` — an own key, not `!== undefined`. Contract: **scratchpad presence wins**. If the server explicitly serialised a value into `state.context.data` (even an `undefined` left over from a programmatic state object that never went through `JSON.stringify`), the plugin treats that as the server's authoritative answer and skips re-running the loader on the client. An own `undefined` still counts, which is what `!== undefined` would lose; an INHERITED key does not, which is what `in` gave away (#1838) — the context comes from `JSON.parse`, so `"toString"` was present on it and its value was a function.

In practice this only matters for in-memory hydration paths — JSON-roundtrip strips `undefined` values, so a typical `serializeRouterState(state)` → `<script>window.__SSR_STATE__=…</script>` → `hydrateRouter` flow can't carry `data: undefined` across. The contract is documented here so a future refactor that flips to `!== undefined` knows it's a behaviour change, not a bug fix. Frozen by `tests/functional/data-loader.test.ts` "treats explicit `data: undefined` in hydrated context as missing" (the test name is from the user's perspective: "no value", and the plugin honours that as "server said: no value, stop here").

**The own-key check is preceded by a non-null-object check (#762, #1835).** A hand-built partial source is type-legal via `hydrateRouter`'s `{ path: string }` object-source cast, which stashes it in the scratchpad with no runtime validation — so `context` arrives as whatever the payload carried. Anything that is not a non-null object falls through to the loader — the same answer a missing `context` gets: `Object.hasOwn` throws on `null`, and a throw there lands in a **post-commit** interceptor, where `hydrateRouter` would reject while the router stays active over a half-populated context. This is orthogonal to presence-wins, which is about presence of the _namespace key_ within an existing `context`. Frozen by `data-loader.test.ts` "runs the loader instead of crashing when the hydration source has no context" and by the `it.each` table in `shared-ssr/proto-chain-reads-1835.test.ts`.

### Loader errors propagate

If a loader throws, the error propagates through the `start()` promise. The caller's `try/catch` handles it — same as any async guard failure.

On the `start()` path the loader runs **after** `await next(path)` committed the state and emitted `TRANSITION_SUCCESS`. When that loader rejects, core does **not** roll the start back (#763): the committed state stands and `router.isActive()` stays `true` — only the `start()` promise rejects. If the router is stopped while the loader runs — `createRequestScope` stops it when the request closes — `start()` rejects with `CANCELLED` instead and the router is stopped (the wiki's [start](https://github.com/greydragon888/real-router/wiki/start#edge-cases) page, "`stop()` during start"). On SSR the per-request router is discarded so this is moot; on the client the router stays consistent with the success subscribers already observed. (The CSR `invalidate(...)` path runs the loader in the awaited LEAVE_APPROVE phase, _before_ `TRANSITION_SUCCESS`, so a rejection there fails the `navigate()` before any commit.)

## Composition with `rsc-server-plugin`

`@real-router/ssr-data-plugin` and `@real-router/rsc-server-plugin` follow the **same factory pattern** (claim-based namespaces + `start()` interceptor + `subscribeLeave` revalidation listener) and are designed to run **side-by-side** on the same router. Their namespaces are distinct:

- `ssr-data-plugin` → `state.context.data` (plain JSON / `unknown`)
- `rsc-server-plugin` → `state.context.rsc` (`ReactNode` / RSC payload)

```typescript
import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";
import { rscServerPluginFactory } from "@real-router/rsc-server-plugin";

router.usePlugin(
  ssrDataPluginFactory({
    "users.profile": () => async ({ params }) => ({
      preferences: await prefs.get(params.id),
    }),
  }),
  rscServerPluginFactory({
    "users.profile": () => async ({ params }) => {
      const user = await db.users.findById(params.id);
      return <UserProfile user={user} />;
    },
  }),
);

const state = await router.start("/users/42");

state.context.data; // JSON — hydrate via window.__SSR_STATE__
state.context.rsc;  // ReactNode — render Flight stream separately

const ssrJson = serializeRouterState(state, { excludeContext: ["rsc"] });
const flight = renderToReadableStream(state.context.rsc); // bundler's renderer
```

The two plugins **do not interfere**: distinct namespaces, independent teardown, independent claim release. Composition is verified by `rsc-server-plugin`'s property tests (invariants 14-15).
