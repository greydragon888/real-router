# Architecture

> Detailed architecture for AI agents and contributors

## Overview

`@real-router/ssr-data-plugin` loads per-route data during SSR by intercepting `router.start()`. After route resolution, the matching loader runs and its result is written to `state.context.data` via the claim-based API, accessible on the returned state object.

**Core role:** An interceptor that bridges route resolution and data loading on the server. Contains no rendering, serialization, or framework logic.

**Integration points with the core:**

- `api.claimContextNamespace("data" | "ssrDataMode" | "ssrDataDeferred" | "ssrDataDeferredKeys")` — claims exclusive ownership of all four state.context namespaces written by the plugin
- `addInterceptor("start", ...)` — wraps `start()` to load data after route resolution (SSR boot path)
- `router.subscribeLeave(...)` — registers a leave listener that writes the `ssrDataMode` marker on every navigation after `start()` to a route with an entry, and re-runs the loader while the `invalidate(router, "data")` stale flag is set (CSR revalidation channel)
- `claim.write(state, data)` — writes loader result + mode marker + deferred payload to the state's context
- `claim.release()` — releases each namespace claim on teardown
- `api.logger.warn(...)` — reports a hydration payload the plugin does not use, before the loader it falls through to runs
- Plugin hooks (`onTransitionSuccess`, `teardown`) — `onTransitionSuccess` clears the stale flag when the committed state carries a refresh; `teardown` removes interceptor + leave listener and releases all four claims

## Package Structure

```
ssr-data-plugin/
├── src/
│   ├── index.ts            — Public API + StateContext module augmentation (data, ssrDataMode, ssrDataDeferred, ssrDataDeferredKeys)
│   ├── factory.ts          — ssrDataPluginFactory: thin adapter over createSsrLoaderPlugin (validateLoaders inlined here, single-line binding)
│   ├── invalidate.ts       — invalidate(router, "data"): typed wrapper over markStale
│   ├── getSsrDataMode.ts   — getSsrDataMode(state): runtime-guarded reader of state.context.ssrDataMode
│   ├── server.ts           — injectDeferredScripts + getDeferBootstrapScript + Serializer type: streaming wire-format helpers (subpath: /server)
│   ├── errors.ts           — Re-export of LoaderRedirect / LoaderNotFound / LoaderTimeout / withTimeout from @real-router/ssr-utils (subpath: /errors)
│   ├── types.ts            — DataLoaderFn, DataLoaderFnFactory, DataLoaderFactoryMap, DataRouteEntry, SsrLoaderContext, SsrMode
│   ├── constants.ts        — LOGGER_CONTEXT and ERROR_PREFIX (internal)
│   └── shared-ssr/         — symlink → shared/ssr/ (createSsrLoaderPlugin, createLoadersValidator, defer, deferRegistryClient, deferWireFormat, staleRegistry, types)
```

## Module Dependency Graph

```
index.ts
    ├── factory.ts
    │       ├── constants.ts (ERROR_PREFIX, LOGGER_CONTEXT)
    │       ├── shared-ssr/createLoadersValidator.ts (inlined validateLoaders binding)
    │       ├── shared-ssr/createSsrLoaderPlugin.ts
    │       │       ├── shared-ssr/staleRegistry.ts (staleMark + clearStaleMark)
    │       │       ├── shared-ssr/defer.ts (isDeferred — slow-path branch in writeLoaderResult)
    │       │       └── shared-ssr/deferRegistryClient.ts (ensureRegistryPromise — client-side hydration path)
    │       └── types.ts
    ├── invalidate.ts → shared-ssr/staleRegistry.ts (markStale)
    ├── getSsrDataMode.ts → shared-ssr (ALL_SSR_MODES, SsrMode)
    └── (re-exports defer, isDeferred, DeferredPayload from shared-ssr)

server.ts → shared-ssr/deferWireFormat.ts (formatSettleScript, getDeferBootstrapScript, escapeForScript) — server-only, kept out of the client `.` chunk
errors.ts → @real-router/ssr-utils (LoaderRedirect, LoaderNotFound, LoaderTimeout, withTimeout)
```

External dependencies:

| Dependency                        | What it provides                                                                | Used in                                |
| --------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------- |
| `@real-router/core/api`           | `getPluginApi`                                                                  | `shared-ssr/createSsrLoaderPlugin.ts`  |
| `@real-router/core/validation`    | `areParamValuesEqual` (the hydration check compares values by core's rule)      | `shared-ssr/createSsrLoaderPlugin.ts`  |
| `@real-router/ssr-utils`          | `getHydrationState` (read-only access to the hydration scratchpad)              | `shared-ssr/createSsrLoaderPlugin.ts`  |
| `@real-router/ssr-utils`          | `LoaderRedirect`, `LoaderNotFound`, `LoaderTimeout`, `withTimeout` (re-exported as `./errors`) | `errors.ts` |
| `@real-router/core/types`              | `StateContext` (module augmentation target), `Plugin`, `PluginFactory`, `State` | `index.ts`, all factories              |

## Shared SSR Scaffolding

The plugin's factory + validation logic lives in [`shared/ssr/`](../../shared/ssr/) and is consumed via a git-tracked symlink at `src/shared-ssr` (same pattern as `shared/browser-env/` for browser/hash/navigation-plugin and `shared/dom-utils/` for framework adapters).

The shared module exports:

- `createSsrLoaderPlugin<T, D>(loaders, config)` — generic factory implementing the validate-compile-loop + start-interceptor + subscribeLeave-handler + claim/teardown pattern; `config` is an `SsrLoaderPluginConfig` (`shared/ssr/types.ts`). Parameterised over the loader's value type `T` and dependency map `D`.
- `createLoadersValidator(errorPrefix, allowedModes?)` — generic shape validator; its rules are in [Validation](#validation).
- `markStale` / `staleMark` / `clearStaleMark` — per-router stale registry backing the `invalidate()` helper. WeakMap-keyed by router instance; a `Map<string, number>` per router holds each stale namespace's latest mark.

`@real-router/rsc-server-plugin` consumes the same helpers with `T = ReactNode`, namespaces `"rsc"` and `"ssrRscMode"`, `allowedModes = ALLOWED_RSC_MODES` and no deferred namespaces. Because the shared logic is symlinked source (not a published package), bug fixes in one plugin's behaviour automatically apply to the other. Each published package bundles its own copy of the stale registry; namespace isolation comes from the per-router `Map`'s namespace keys, so `invalidate(router, "data")` and `invalidate(router, "rsc")` operate independently even where one copy serves both plugins.

## Factory Pattern

The plugin uses a plain closure (not a class) — the one collection it mutates after construction, `refreshes`, lives in that closure. The closure logic itself lives in [`shared/ssr/createSsrLoaderPlugin.ts`](../../shared/ssr/createSsrLoaderPlugin.ts); `ssrDataPluginFactory` is a thin adapter that runs validation and forwards to the shared factory:

```
ssrDataPluginFactory(loaders)                ← factory.ts
        │
        │  1. validateLoaders(loaders)        ← inline binding of createLoadersValidator(ERROR_PREFIX)
        │  2. createSsrLoaderPlugin<unknown, Dependencies>(loaders, {
        │       namespace: "data",
        │       modeNamespace: "ssrDataMode",
        │       deferred: {
        │         valueNamespace: "ssrDataDeferred",
        │         keysNamespace: "ssrDataDeferredKeys",
        │       },
        │       errorPrefix,
        │       registered: REGISTERED,    ← factory.ts's WeakSet of the routers it is registered on
        │     })
        │
        └── createSsrLoaderPlugin returns PluginFactory (closure)
                │
                │  Called by router.usePlugin():
                │
                ├── registered.has(router)? → throws, nothing claimed
                ├── api = getPluginApi(router)
                ├── try:
                │       ├── dataClaim          = api.claimContextNamespace("data")
                │       ├── modeClaim          = api.claimContextNamespace("ssrDataMode")
                │       ├── deferredClaim      = api.claimContextNamespace("ssrDataDeferred")
                │       ├── deferredKeysClaim  = api.claimContextNamespace("ssrDataDeferredKeys")
                │       └── compile factories → compiledLoaders Map
                │               └── factory(router, getDependency) per entry
                │               └── typeof check on each returned loader
                │   catch: release every claim acquired so far + rethrow
                ├── removeStartInterceptor = api.addInterceptor("start", ...)
                │       └── scratchpad-hit OR (warn on a hydration miss) await loader → write critical/mode/deferred/keys
                ├── removeLeaveListener = router.subscribeLeave(...)
                │       └── write mode → the commit completeHydration() marks? the payload's answer, or await loader
                │           otherwise: peek staleMark → await loader → write critical/deferred/keys → record the refresh in refreshes
                ├── registered.add(router)
                └── return { onTransitionSuccess, teardown }
                        ├── onTransitionSuccess: committed state carries a refresh → clearStaleMark
                        └── teardown: registered.delete(router)
                            + removeStartInterceptor() + removeLeaveListener()
                            + dataClaim.release() + modeClaim.release()
                            + deferredClaim.release() + deferredKeysClaim.release()
```

**Why a closure instead of a class?**

- Bindings are write-once at construction (`dataClaim`, `modeClaim`, `deferredClaim`, `deferredKeysClaim`, `compiledLoaders`, listener removers) — after `usePlugin()` returns, the only instance state that changes is the contents of `refreshes`, which carries each refresh from the leave listener to `onTransitionSuccess`.
- One set is shared across instances: `REGISTERED` of `factory.ts`, the routers the plugin is registered on. Every other binding lives in one instance's closure, and `refreshes` is the one two methods share: the leave listener records a refresh, `onTransitionSuccess` clears the flag it answered.
- Fewer files, fewer abstractions — proportional to the plugin's complexity.

## Data Flow

### start() interceptor

```
router.start(url)
        │
        ▼
  start interceptor
        │
        ├── state = await next(path)
        │     └── core resolves route: guards → state change → State object
        │
        ├── entry = compiledLoaders.get(state.name)
        │   not found: skip (no data / no mode for this route)
        │
        ├── mode = resolveMode(entry.ssr, state)          (function-form resolver called once here)
        ├── modeClaim.write(state, mode)
        │
        ├── mode === "client-only"? skip loader (no data written)
        │
        ├── hydration scratchpad hit?
        │       └── reuse server-resolved data + reconstruct deferred map
        │           from `ssrDataDeferredKeys` via ensureRegistryPromise(key)
        │           (registry-backed promises that settle as
        │           `<script>__rrDefer__(...)</script>` lands)
        │   hydrating, but the payload is not used, and the entry has a loader?
        │       └── api.logger.warn(LOGGER_CONTEXT, the route + every reason,
        │           { payload, committed }) — then the loader below runs
        │
        ├── data = await entry.loader({ params: state.params, search: state.search })
        │
        ├── isDeferred(data)?
        │     yes: dataClaim.write(state, data.critical)
        │          deferredClaim.write(state, data.deferred)
        │          deferredKeysClaim.write(state, Object.keys(data.deferred))
        │     no:  dataClaim.write(state, data)
        │
        └── return state
```

The loader runs **after** the page has opened. When a guard refuses the page, `next()` rejects and no loader runs. When one redirects, `next()` resolves with the page it leads to, and that page's loader runs.

### subscribeLeave handler — CSR revalidation

A second listener registered alongside the start interceptor answers the per-router stale flag set by `invalidate(router, "data")`, and the plugin's `onTransitionSuccess` hook clears the flag when that navigation commits, unless a newer mark arrived meanwhile. The listener runs in the awaited LEAVE_APPROVE phase, so fresh data lands on `nextRoute.context` *before* `TRANSITION_SUCCESS` fires.

Before the stale flag, the same listener answers the commit `completeHydration()` marks (`state.context.hydration`), the step that moves a hydrated router to the address after the first render: from the hydration payload when the payload describes the target, with the loader and the navigation's signal otherwise. A navigation without that mark is never answered from the payload, deposited or not.

```
router.navigate(...) (any CSR navigation)
        │
        ▼
  deactivation guards
        │
        ▼
  sendLeaveApprove → awaitLeaveListeners
        │
        ▼
  subscribeLeave handler
        │
        ├── compiledLoaders.get(nextRoute.name)? entry → modeClaim.write(nextRoute, mode)
        │
        ├── mark = staleMark(router, "data")? undefined → return (cheap WeakMap.get + Map.get)
        │
        ├── no entry / client-only / no-loader entry → return (flag preserved)
        │
        ├── data = await loader({ params: nextRoute.params, search: nextRoute.search })
        │
        ├── signal.aborted? yes → return (flag preserved for the new nav)
        │
        ├── writeLoaderResult(nextRoute, data)   ← a throw records nothing (flag preserved)
        └── refreshes.set(nextRoute.context, mark)
        │
        ▼
  activation guards → completeTransition → TRANSITION_SUCCESS
        │
        ▼
  onTransitionSuccess(toState)
        │
        └── refreshes.get(toState.context)? mark → clearStaleMark(router, "data", mark)
                                                   (clears only if mark is still the latest)
```

**Peek, refresh, clear on commit**: the handler records the mark its loader answered against `nextRoute.context`, and `onTransitionSuccess` clears the flag with `clearStaleMark` only when the committed state carries that record. This makes `invalidate()` survive every outcome that commits no refresh — no-entry hops, client-only mode, mode-only entries, cancellation by a newer navigation, loader rejections, a throwing write, and a navigation that an activation guard refuses or a newer navigation cancels after its leave all leave the flag for the next attempt. `clearStaleMark` clears only the latest mark, so a mark made after the handler read the flag survives that refresh's commit.

The flag itself lives in `shared/ssr/staleRegistry.ts` — a module-level `WeakMap<Router, Map<string, number>>`, each stale namespace mapped to its latest mark, so per-router isolation comes free from WeakMap key identity (`cloneRouter()` clones get their own flags).

### Accessing data

```
const state = await router.start(url);
state.context.data    ← loader result, or undefined if no loader matched
```

Data lives directly on the state object's context. No separate retrieval method needed.

## SSR Usage Flow

```
// Server: per-request
const router = cloneRouter(baseRouter, deps);
router.usePlugin(ssrDataPluginFactory(loaders));
                                                    ← factory validates loaders (once)
                                                    ← usePlugin throws before claiming anything if baseRouter carries the plugin too: a clone carries its base's plugins (REGISTERED)
                                                    ← usePlugin claims the four namespaces, registers the interceptor + leave listener

const state = await router.start(url);
                                                    ← interceptor: next(url) → state resolved
                                                    ← loader runs → claim.write(state, data)

const data = state.context.data;
                                                    ← data lives on state.context, no separate lookup

const html = renderToString(<App />);
router.dispose();
                                                    ← teardown: removes the interceptor + leave listener, releases the four claims
```

## Teardown Lifecycle

```
unsubscribe() or router.dispose()
        │
        ▼
  Plugin.teardown()
        │
        ├── removeStartInterceptor()
        │     └── array.splice — cannot throw
        │
        ├── removeLeaveListener()
        │     └── array.splice on #leaveListeners — cannot throw
        │
        ├── dataClaim.release()
        │     └── releases "data" namespace
        │
        ├── modeClaim.release()
        │     └── releases "ssrDataMode" namespace
        │
        ├── deferredClaim.release()
        │     └── releases "ssrDataDeferred" namespace
        │
        └── deferredKeysClaim.release()
              └── releases "ssrDataDeferredKeys" namespace
```

All operations are synchronous and infallible. No try/catch needed (unlike `persistent-params-plugin` which calls `setRootPath` during teardown). The stale flag in the per-router `WeakMap` is **not** cleared on teardown — markStale entries are GC'd along with the router. A subsequent `usePlugin(ssrDataPluginFactory(...))` on the same router would inherit any pending flag (which is consistent with "the next refresh wins" semantics).

**Error path.** If a claim collides or a loader factory fails, every claim acquired so far is released before the error propagates — see [Error-safe compilation](#error-safe-compilation). `tests/functional/data-loader.test.ts` checks both paths: "should release every claim when factory throws during compilation" re-claims all four namespaces, and "releases 'data' namespace when 'ssrDataMode' is already claimed" re-claims `"data"`, the one claim acquired before the collision.

## Validation

Validation runs at **three** layers, each throwing `TypeError` with the `[@real-router/ssr-data-plugin]` prefix on violation.

**Factory-time** (when `ssrDataPluginFactory(loaders)` is called, before `PluginFactory` is returned):

| Check                                                | Rule                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- |
| Top-level type                                       | Must be non-null, non-array object                                              |
| Each entry shape                                     | Must be a function (short form) or an `{ ssr?, loader? }` object (long form)    |
| Object-form unknown keys                             | Keys other than `ssr` / `loader` rejected (`unexpected key "Y"`)                |
| Object-form `loader` type                            | When present, must be a function                                                |
| Object-form `ssr` type                               | Must be `SsrMode` string, boolean, or `(state) => SsrMode` resolver             |
| Object-form `ssr` string range                       | String values restricted to `ALL_SSR_MODES` (`full \| data-only \| client-only`) |

**Plugin-registration-time** (during `usePlugin()`, in the compilation loop):

| Check                            | Rule                                       |
| -------------------------------- | ------------------------------------------ |
| Factory return type              | Each factory must return a function loader |
| Thenable answer                  | An async function written in place of a factory is refused as one; the promise it returned is consumed |

**Runtime** (per-navigation, for function-form `ssr` resolvers):

| Check                                      | Rule                                                                  |
| ------------------------------------------ | --------------------------------------------------------------------- |
| Resolver return value within allowed modes | `ssr(state)` result must be in `ALL_SSR_MODES`                        |

Loader return values are written as-is to `state.context.data` via `dataClaim.write()`. `defer()` payloads (detected via `isDeferred(value)`) take the split branch — critical → `data`, deferred map → `ssrDataDeferred`, key list → `ssrDataDeferredKeys`.

## Design Decisions

### Claim-based API for state.context.data

- `api.claimContextNamespace("data")` ensures exclusive ownership — no other plugin can write to the same namespace
- `claim.write(state, data)` writes loader result directly to `state.context.data`
- Data lives on the state object itself — no external store, no lookup by reference
- `claim.release()` on teardown frees the namespace for other plugins
- Module augmentation on `@real-router/core/types` provides type safety for `state.context.data`

### Prototype safety via Object.entries

Prototype safety is ensured at two levels: `Object.entries(loaders)` at compilation time only iterates own enumerable properties (inherited prototype keys are excluded), and `compiledLoaders.get(state.name)` at runtime looks up only compiled entries. If `loaders` inherits properties (e.g., `toString`), they won't be compiled as route loaders.

### No caching layer

Caching is intentionally omitted:

- SSR routers are short-lived (per-request `cloneRouter` → `dispose`)
- Caching across requests requires application-level concerns (cache invalidation, TTL, per-user data)
- Loaders can implement their own caching internally

### Error-safe compilation

The claim acquisitions and the compilation loop share one `try/catch`. If a claim collides, a loader factory throws during `factory(router, getDependency)`, or the returned value is not a function:

- Every claim acquired so far is released — all four once the claims have succeeded
- The error is re-thrown to the `usePlugin()` caller
- No interceptor is registered (it runs after the loop)
- No leave listener is registered (it runs after the loop)

This prevents permanently blocking any of the plugin's namespaces when a factory has a bug.

### DI Access via getDependency

Loader factories follow the same DI pattern as `GuardFnFactory` and `LifecycleHookFactory`:

```typescript
const loaders: DataLoaderFactoryMap<{ db: Db }> = {
  "users.profile": (router, getDependency) => async ({ params }) => {
    const db = getDependency("db");
    return db.query("SELECT * FROM users WHERE id = ?", params.id);
  },
};
```

The map's type argument is the router's dependency map, and it is what types `getDependency`: a map declared without one leaves the key `never`, so `getDependency("db")` does not compile.

The factory receives `(router, getDependency)` once at `usePlugin()` time. The returned loader is cached in a `Map` and reused on every `start()` call. This mirrors the lazy compilation pattern used by `lifecycle-plugin` and `preload-plugin`, except ssr-data-plugin compiles eagerly (all factories at registration, not on first use).

## Stress Test Coverage

One stress test validates the core SSR invariant: **per-request isolation under concurrency**.

500 parallel `cloneRouter` → `usePlugin` → `start(/users/{i})` → `state.context.data` → `dispose()` cycles run simultaneously via `Promise.all`. Each request receives a unique URL and must retrieve its own data — no cross-request leakage.

This tests:

| Concern                     | What could go wrong                                        |
| --------------------------- | ---------------------------------------------------------- |
| Claim isolation             | Shared claim between clones would mix data                 |
| Interceptor registration    | Clone reuses parent's interceptor chain instead of own     |
| Teardown under load         | `dispose()` of one clone corrupts another's state          |
| Loader dispatch correctness | Wrong `state.name` → wrong loader called under concurrency |

Property-based tests in `tests/property/` complement functional and stress tests — INVARIANTS.md lists and counts them, including the security-critical `escapeForScript` family (`numRuns: 1000`, 8 invariants), the `defer()` / `isDeferred` payload-constructor invariants (9, incl. anti-bypass + key-order), the stale-registry algebra (`markStale`/`staleMark`/`clearStaleMark` idempotency, a clear with an older mark leaving a newer one + per-router/per-namespace isolation), `getSsrDataMode` totality + idempotency, `validateLoaders` structural acceptance/rejection, `formatSettleScript`/`getDeferBootstrapScript` HTML safety, and `invalidate()` cloneRouter isolation. The stress test covers the one dimension unit tests cannot: concurrent access patterns that mirror real SSR server load.

## Related Documents

- [ARCHITECTURE.md](../../ARCHITECTURE.md) — System architecture of the monorepo
- [core/ARCHITECTURE.md](../core/ARCHITECTURE.md) — Core architecture (Plugin API, addInterceptor)
- [persistent-params-plugin/ARCHITECTURE.md](../persistent-params-plugin/ARCHITECTURE.md) — Example of a more complex interceptor plugin
- [examples/web/react/ssr-examples/ssr](../../examples/web/react/ssr-examples/ssr) — Full SSR example using this plugin (classical, non-streaming)
- [examples/web/react/ssr-examples/ssr-mixed](../../examples/web/react/ssr-examples/ssr-mixed) — Hybrid SSR + data-only + client-only on one server, demonstrates `invalidate(router, "data")`
- [examples/web/react/ssr-examples/ssr-streaming](../../examples/web/react/ssr-examples/ssr-streaming) — React 19 streaming with `defer()` + `injectDeferredScripts`
