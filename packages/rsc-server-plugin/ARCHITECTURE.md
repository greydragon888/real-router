# Architecture

> Detailed architecture for AI agents and contributors

## Overview

`@real-router/rsc-server-plugin` loads per-route `ReactNode` (RSC payload) during SSR by intercepting `router.start()`. After route resolution, the matching loader runs and its result is written to `state.context.rsc` via the claim-based API. The caller is responsible for piping the published `ReactNode` through the bundler's Flight renderer.

**Core role:** An interceptor that bridges route resolution and Server Component dispatch. Contains no rendering, no Flight serialization, no bundler logic — keeping the plugin fully bundler-agnostic.

**Mirror of `ssr-data-plugin`:** `rscServerPluginFactory` and `ssrDataPluginFactory` are thin adapters over the same shared code in `shared/ssr/`, and they differ in what they pass to it:

1. Namespaces `"rsc"` and `"ssrRscMode"` instead of `"data"` and `"ssrDataMode"`
2. Loader value type `ReactNode` instead of `unknown`
3. SSR modes `"full"` and `"client-only"` — `"data-only"` is rejected
4. No deferred namespaces: the plugin throws a `TypeError` on a loader's `defer()` payload
5. Two namespace claims where `ssr-data-plugin` holds four

**Integration points with the core:**

- `api.claimContextNamespace("rsc" | "ssrRscMode")` — claims exclusive ownership of `state.context.rsc` and of the mode marker `state.context.ssrRscMode`
- `addInterceptor("start", ...)` — wraps `start()` to load the ReactNode after route resolution
- `router.subscribeLeave(...)` — registers a leave listener that writes the `ssrRscMode` marker on every navigation after `start()` to a route with an entry, and re-runs the loader while the `invalidate(router, "rsc")` stale flag is set (CSR revalidation channel)
- `claim.write(state, node)` — writes the loader result to the state's context
- `claim.release()` — releases each namespace claim on teardown
- `api.logger.warn(...)` — reports a hydration payload the plugin does not use, before the loader it falls through to runs
- Plugin hooks (`onTransitionSuccess`, `teardown`) — `onTransitionSuccess` clears the `invalidate()` stale flag when the committed state carries a refresh; `teardown` removes the interceptor and the leave listener and releases both claims

## Package Structure

```
rsc-server-plugin/
├── src/
│   ├── index.ts            — Public API + StateContext module augmentation (rsc, rscAction, ssrRscMode)
│   ├── factory.ts          — rscServerPluginFactory: thin adapter over createSsrLoaderPlugin (validateLoaders inlined)
│   ├── actionFactory.ts    — rscActionPluginFactory: claims "rscAction" namespace, publishes Server Action result
│   ├── buildRscPayload.ts  — buildRscPayload(state, rootOverride?): wire-format helper for { root, returnValue, formState }
│   ├── invalidate.ts       — invalidate(router, "rsc"): typed wrapper over markStale
│   ├── getSsrRscMode.ts    — getSsrRscMode(state): runtime-guarded reader of state.context.ssrRscMode
│   ├── types.ts            — RscLoaderFn, RscLoaderFnFactory, RscLoaderFactoryMap, RscActionResult, RscPayload
│   ├── errors.ts           — Re-export of LoaderRedirect / LoaderNotFound / LoaderTimeout / withTimeout from @real-router/ssr-utils (subpath: /errors)
│   ├── constants.ts        — LOGGER_CONTEXT, ERROR_PREFIX, ALLOWED_RSC_MODES (single source of truth shared by factory/validation/getter)
│   └── shared-ssr/         — symlink → shared/ssr/ (factory, validator, stale registry)
```

## Module Dependency Graph

```
index.ts
    ├── factory.ts
    │       ├── constants.ts (ERROR_PREFIX, ALLOWED_RSC_MODES, LOGGER_CONTEXT)
    │       ├── shared-ssr/createLoadersValidator.ts (inlined validateLoaders binding)
    │       ├── shared-ssr/createSsrLoaderPlugin.ts
    │       │       ├── shared-ssr/staleRegistry.ts (staleMark + clearStaleMark)
    │       │       └── shared-ssr/defer.ts (isDeferred — this plugin has no deferred
    │       │                                 channel, so a defer() payload is REFUSED
    │       │                                 rather than written to the rsc slot)
    │       └── types.ts
    ├── actionFactory.ts
    │       ├── constants.ts (ERROR_PREFIX)
    │       └── @real-router/core/api (getPluginApi)
    ├── buildRscPayload.ts → types.ts (RscActionResult, RscPayload)
    ├── invalidate.ts → shared-ssr/staleRegistry.ts (markStale)
    └── getSsrRscMode.ts → constants.ts (ALLOWED_RSC_MODES) + types.ts (RscSsrMode)

errors.ts → @real-router/ssr-utils (LoaderRedirect, LoaderNotFound, LoaderTimeout, withTimeout)
```

External dependencies:

| Dependency                        | What it provides                                                              | Used in                                |
| --------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------- |
| `@real-router/core/api`           | `getPluginApi`                                                                | `actionFactory.ts`, `shared-ssr/createSsrLoaderPlugin.ts` |
| `@real-router/core/validation`    | `areParamValuesEqual` (the hydration check compares values by core's rule)    | `shared-ssr/createSsrLoaderPlugin.ts`  |
| `@real-router/ssr-utils`          | `getHydrationState` (read-only access to the hydration scratchpad)            | `shared-ssr/createSsrLoaderPlugin.ts`  |
| `@real-router/ssr-utils`          | `LoaderRedirect`, `LoaderNotFound`, `LoaderTimeout`, `withTimeout` (re-exported as `./errors`) | `errors.ts` |
| `@real-router/core/types`              | `StateContext` (module augmentation target), `Plugin`, `PluginFactory`, `State` | `index.ts`, all factories              |
| `react`                           | `ReactNode` type only (peer dep)                                              | `types.ts`, `index.ts`, `buildRscPayload.ts` |

**No** `react-server-dom-*`, **no** `@vitejs/plugin-rsc`, **no** `react-dom`.

## Shared SSR Scaffolding

The plugin's factory + validation logic lives in [`shared/ssr/`](../../shared/ssr/) and is consumed via a git-tracked symlink at `src/shared-ssr` (same pattern as `shared/browser-env/` for browser/hash/navigation-plugin and `shared/dom-utils/` for framework adapters).

The shared module exports:

- `createSsrLoaderPlugin<T, D>(loaders, config)` — generic factory implementing the validate-compile-loop + start-interceptor + subscribeLeave-handler + claim/teardown pattern; `config` is an `SsrLoaderPluginConfig` (`shared/ssr/types.ts`). For this plugin: `T = ReactNode`, namespaces `"rsc"` and `"ssrRscMode"`, `allowedModes = ALLOWED_RSC_MODES`, no deferred namespaces.
- `createLoadersValidator(errorPrefix, allowedModes?)` — generic shape validator; its rules are in [Validation](#validation).

Sibling plugin `@real-router/ssr-data-plugin` consumes the same helpers with `T = unknown`, namespaces `"data"` and `"ssrDataMode"`, the default `allowedModes` (`ALL_SSR_MODES`) and the deferred namespaces `"ssrDataDeferred"` and `"ssrDataDeferredKeys"`. Because the shared logic is symlinked source (not a published package), bug fixes apply to both plugins automatically.

## Variant B — `ReactNode`, not Flight bytes

The plugin publishes a `ReactNode` (Variant B), not a pre-rendered Flight payload — `Uint8Array` / `ReadableStream` (Variant A):

1. **Streaming.** `renderToReadableStream` returns `ReadableStream<Uint8Array>` that can be piped in parallel with HTML SSR — Variant A would block the loader on Flight render
2. **Bundler-agnosticism.** `react-server-dom-{webpack,turbopack,parcel,esm}` have incompatible signatures; pushing the choice up to the caller eliminates an n-way DI matrix in the plugin
3. **Industry alignment.** RR7 `unstable_RSCStaticRouter` and TanStack Start `renderServerComponent` both store `ReactNode` and render Flight separately
4. **Transport.** `state.context.rsc` is intentionally non-JSON-serializable; transport via `serializeRouterState({ excludeContext: ["rsc"] })`

The Flight render step is **the caller's**: it happens _outside_ the plugin via the bundler-specific `renderToReadableStream`. The cost: `state.context.rsc` is non-JSON-serializable (functions/symbols inside React elements), which is what the `excludeContext` option of `serializeRouterState` (`@real-router/ssr-utils`) is for. The benefit: streaming TTFB, bundler agnosticism, and zero `react-server-dom-*` peer dep.

## Factory Pattern

Same closure-based factory as `ssr-data-plugin` — no class; after `usePlugin()` returns, the only instance state that changes is the contents of `refreshes`, which carries each refresh from the leave listener to `onTransitionSuccess`. The closure logic itself lives in [`shared/ssr/createSsrLoaderPlugin.ts`](../../shared/ssr/createSsrLoaderPlugin.ts); `rscServerPluginFactory` is a thin adapter:

```
rscServerPluginFactory(loaders)              ← factory.ts
        │
        │  1. validateLoaders(loaders)         ← inlined binding of createLoadersValidator(ERROR_PREFIX, ALLOWED_RSC_MODES) (one consumer, no other importer)
        │  2. createSsrLoaderPlugin<ReactNode, Dependencies>(loaders, { namespace: "rsc", modeNamespace: "ssrRscMode", errorPrefix, allowedModes, registered: REGISTERED })
        │
        └── createSsrLoaderPlugin returns PluginFactory (closure)
                │
                │  Called by router.usePlugin():
                │
                ├── registered.has(router)? → throws, nothing claimed
                ├── api = getPluginApi(router)
                ├── acquired: ContextNamespaceClaim[] = []
                ├── try:
                │       ├── claim       = api.claimContextNamespace("rsc")          → acquired.push(claim)
                │       ├── modeClaim   = api.claimContextNamespace("ssrRscMode")   → acquired.push(modeClaim)
                │       └── compile factories → compiledLoaders Map
                │               └── factory(router, getDependency) per entry
                │               └── typeof check on each returned loader
                │   catch: rollback() — release ALL acquired claims + rethrow
                ├── api.addInterceptor("start", ...)
                │       └── claim.write(state, await loader({ params: state.params, search: state.search })) + modeClaim.write(state, resolveMode(...))
                ├── router.subscribeLeave(...)
                │       └── write mode → peek staleMark → await loader → write ReactNode → record the refresh in refreshes
                ├── registered.add(router)
                └── return { onTransitionSuccess, teardown }
                        ├── onTransitionSuccess: committed state carries a refresh → clearStaleMark
                        └── teardown: registered.delete(router) + removeStartInterceptor() + removeLeaveListener() + claim.release() + modeClaim.release()
```

## Sibling: `rscActionPluginFactory` (Server Actions)

For RSC apps that ship Server Actions, a second plugin in this package
publishes the action result to `state.context.rscAction` using the same
claim-based pattern. It coexists with `rscServerPluginFactory` on the
same router (distinct namespaces — `"rsc"` vs `"rscAction"`).

```
rscActionPluginFactory(getResult)             ← actionFactory.ts
        │
        │  factory-time:
        │    1. typeof getResult === "function"  → else throw TypeError
        │
        └── PluginFactory closure
                │
                │  Called by router.usePlugin():
                │
                ├── REGISTERED.has(router)? → throws, nothing claimed
                ├── api = getPluginApi(router)
                ├── claim = api.claimContextNamespace("rscAction")
                ├── api.addInterceptor("start", async (next, path) => {
                │       state = await next(path);
                │       result = getResult();
                │
                │       per-start runtime guard:
                │         result === undefined          → return state (skip-write)
                │         typeof result !== "object" |
                │           result === null |
                │           Array.isArray(result) |
                │           result.then === function    → throw TypeError
                │
                │       claim.write(state, result);
                │       return state;
                │   })
                ├── REGISTERED.add(router)
                └── return { teardown: REGISTERED.delete(router) + removeStartInterceptor + claim.release }
```

**Why a separate factory?** Server Action results are produced *outside*
the loader pipeline (typically in the request fetch handler, before the
router exists for that request). They have no per-route mapping, so they
don't fit `RscLoaderFactoryMap`. Closing over a `let actionResult` in
the request handler is the natural API.

**Two layers of validation, mirroring `rscServerPluginFactory(loaders)`:**

- Factory-time: `getResult` is a function (eager fail before the namespace
  is claimed).
- Per-start runtime: the *return value* must be `undefined` or a
  plain object (not Promise/thenable, not array, not primitive). The
  most common consumer mistake is wiring an `async getResult` — the
  guard surfaces that as a typed error pointing back at the call site.
  The thenable is asked first, by core's `adoptThenable`, so an array
  or a function with a callable `then` is refused as a thenable, and
  the promise the adoption holds is consumed.

### `buildRscPayload(state, rootOverride?)` — wire-format helper

`buildRscPayload` reads `state.context.rsc` and `state.context.rscAction`
and returns a `RscPayload<TReturn, TFormState>` ready for the bundler's
Flight renderer. `returnValue` and `formState` are **omitted** (not set
to `undefined`) when their source is missing — the result type-checks
under `exactOptionalPropertyTypes: true` consumers without ceremony.
A strict `=== undefined` `rootOverride` check preserves an explicit
`null` override as "render nothing" instead of collapsing to the default.

## Data Flow

### start() interceptor

```
router.start(url)
        │
        ▼
  start interceptor
        │
        ├── state = await next(path)
        │     └── core resolves route: matchPath → forwardState → guards → State
        │
        ├── loader = compiledLoaders.get(state.name)
        │     found: rsc = await loader({ params: state.params, search: state.search })
        │            claim.write(state, rsc)            ← state.context.rsc = ReactNode
        │     not found: skip
        │
        └── return state
              │
              ▼
       caller receives state with state.context.rsc populated
              │
              ▼
       const flight = renderToReadableStream(state.context.rsc)   ← caller's bundler
              │
              ▼
       pipe flight to HTTP response
```

The loader runs **after** the page has opened. When a guard refuses the page, `next()` rejects and no loader runs. When one redirects, `next()` resolves with the page it leads to, and that page's loader runs.

### subscribeLeave handler — CSR revalidation

A second listener registered alongside the start interceptor answers the per-router stale flag set by `invalidate(router, "rsc")`, and the plugin's `onTransitionSuccess` hook clears the flag when that navigation commits, unless a newer mark arrived meanwhile. The listener runs in the awaited LEAVE_APPROVE phase, so a fresh `ReactNode` lands on `nextRoute.context` *before* `TRANSITION_SUCCESS` fires.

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
        ├── mark = staleMark(router, "rsc")? undefined → return (cheap WeakMap.get + Map.get)
        │
        ├── no entry / client-only / no-loader entry → return (flag preserved)
        │
        ├── rsc = await loader({ params: nextRoute.params, search: nextRoute.search })
        │
        ├── signal.aborted? yes → return (flag preserved for the new nav)
        │
        ├── writeLoaderResult(nextRoute, rsc)   ← writes ReactNode to nextRoute.context.rsc; a throw records nothing (flag preserved)
        └── refreshes.set(nextRoute.context, mark)
        │
        ▼
  activation guards → completeTransition → TRANSITION_SUCCESS
        │
        ▼
  onTransitionSuccess(toState)
        │
        └── refreshes.get(toState.context)? mark → clearStaleMark(router, "rsc", mark)
                                                   (clears only if mark is still the latest)
```

**Peek, refresh, clear on commit**: the handler records the mark its loader answered against `nextRoute.context`, and `onTransitionSuccess` clears the flag with `clearStaleMark` only when the committed state carries that record. Every outcome that commits no refresh — no-entry hops, client-only mode, mode-only entries, cancellation by a newer navigation, loader rejections, a throwing write, a navigation that an activation guard refuses or a newer navigation cancels after its leave — leaves the flag set for the next attempt. `clearStaleMark` clears only the latest mark, so a mark made after the handler read the flag survives that refresh's commit.

The flag itself lives in `shared/ssr/staleRegistry.ts` — a module-level `WeakMap<Router, Map<string, number>>`, each stale namespace mapped to its latest mark. Per-router and per-namespace isolation comes free from the WeakMap key + Map key pairing: `invalidate(router, "data")` and `invalidate(router, "rsc")` are independent, and `cloneRouter()` clones get their own flags.

### Accessing the RSC payload

```typescript
const state = await router.start(url);
state.context.rsc; // ReactNode | undefined
```

The `ReactNode` lives directly on the state object's context. No separate retrieval method needed.

## SSR Usage Flow

```
// Server: per-request
const router = cloneRouter(baseRouter, deps);
router.usePlugin(rscServerPluginFactory(loaders));
                                                    ← factory validates loaders (once)
                                                    ← usePlugin throws before claiming anything if baseRouter carries the plugin too: a clone carries its base's plugins (REGISTERED)
                                                    ← usePlugin claims "rsc" + "ssrRscMode", registers the interceptor + leave listener

const state = await router.start(url);
                                                    ← interceptor: next(url) → state resolved
                                                    ← loader runs → claim.write(state, ReactNode)

if (state.context.rsc) {
  const flight = renderToReadableStream(state.context.rsc);
                                                    ← caller's bundler renders Flight bytes
  // pipe `flight` to HTTP response
}

const ssrJson = serializeRouterState(state, { excludeContext: ["rsc"] });
                                                    ← client hydration JSON, "rsc" stripped
                                                    ← nothing for the client to reuse: the plugin is registered on the server only

router.dispose();
                                                    ← teardown: removes the interceptor + leave listener, releases both claims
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
        │     └── releases "rsc" namespace
        │
        └── modeClaim.release()
              └── releases "ssrRscMode" namespace
```

All operations are synchronous and infallible. The stale flag in the per-router `WeakMap` is **not** cleared on teardown — markStale entries are GC'd along with the router.

## Validation

`validateLoaders(loaders)` runs at factory call time (before `PluginFactory` is returned). Implementation lives in `shared-ssr/createLoadersValidator.ts`; `factory.ts` binds it with `ERROR_PREFIX` + `ALLOWED_RSC_MODES`.

| Check                                | Rule                                                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Top-level type                       | `loaders` must be a non-null object AND not an array — `Array.isArray` rejection is explicit                        |
| Per-route value: function form       | `typeof entry === "function"` → accepted as shorthand factory                                                       |
| Per-route value: object form         | `entry` must be a non-null object and not an array — else `entry for route "X" must be a function or { ssr?, loader? } object` |
| Object-form keys                     | Only `"ssr"` and `"loader"` allowed — any other own key throws `unexpected key "X" in route "Y" config`             |
| Object-form `loader` (if present)    | Must be a function                                                                                                  |
| Object-form `ssr` (if present)       | One of: `function`, `boolean`, or a string in `ALLOWED_RSC_MODES` (`"full"` \| `"client-only"`). Anything else — including `"data-only"`, `null`, `number` — throws |
| `ssr` string outside allowed set     | Specific error: `mode "X" is not allowed for route "Y". Allowed: full, client-only` (uses the bound `allowedModes` list) |

Throws `TypeError` with `[@real-router/rsc-server-plugin]` prefix on violation. The validator is shared with `ssr-data-plugin` (same source file in `shared-ssr/`), bound with `ALL_SSR_MODES` there instead of `ALLOWED_RSC_MODES`.

Factory-time validation checks the `loaders` object. Plugin-registration-time validation (in the compilation loop) checks that each factory returns a function; an async function written in place of a factory is refused as one, and the promise it returned is consumed. Loader return values (any `ReactNode` — element, fragment, null, string, etc.) are written as-is to `state.context.rsc` via `claim.write()`.

## Design Decisions

### Claim-based API for `state.context.rsc`

- `api.claimContextNamespace("rsc")` ensures exclusive ownership — no other plugin can write to the same namespace
- `claim.write(state, node)` writes the ReactNode directly to `state.context.rsc`
- The ReactNode lives on the state object itself — no external store
- `claim.release()` on teardown frees the namespace
- Module augmentation on `@real-router/core/types` provides type safety: `state.context.rsc?: ReactNode`

### Sync return allowed

`RscLoaderFn = ({ params, search }) => Promise<ReactNode> | ReactNode` — many Server Components are pure, synchronous functions. Forcing `async` would be ceremonial. `claim.write(state, await loader(...))` correctly handles both cases (`await` on a non-Promise resolves synchronously).

### Prototype safety via `Object.entries`

Same as `ssr-data-plugin`: `Object.entries(loaders)` at compilation time only iterates own enumerable properties. `compiledLoaders.get(state.name)` at runtime looks up only compiled entries. Inherited prototype keys (e.g. `toString`) cannot be triggered as loaders.

### Error-safe compilation (all-or-nothing claim rollback)

The claim acquisitions and the `compile()` call (whose per-route loop lives in `compile()` in `shared-ssr/createSsrLoaderPlugin.ts`) run inside a shared `try/catch` (the one wrapping the `claim()` calls and `compile()` in `createSsrLoaderPlugin.ts`, whose `catch` calls `rollback()` and rethrows) with an `acquired: ContextNamespaceClaim[]` array. Claims are pushed onto `acquired` as they're successfully obtained from `api.claimContextNamespace(...)` — `"rsc"` first, then `"ssrRscMode"` (and, in the `ssr-data-plugin` build of the same shared factory, additional `value`/`keys` claims under a configured `deferred` channel).

If a claim collides, any factory throws, or a factory returns a non-function:

- `rollback()` calls `claim.release()` on EVERY successfully-claimed namespace — atomic all-or-nothing semantics
- The error is re-thrown to the `usePlugin()` caller
- No interceptor is registered (it runs after the loop)
- No leave listener is registered (it runs after the loop)

This prevents permanently blocking ANY of the plugin's namespaces when a factory has a bug. A single `claim.release()` would leak the partner namespace on factory failure: the plugin holds two, `"rsc"` and `"ssrRscMode"`.

For `rsc-server-plugin` specifically, `acquired.length` is 2 once both claims have succeeded (no `deferred` channel configured). The `ssr-data-plugin` path can grow it to 4 — see the `if (config.deferred !== undefined)` branch inside that same `try` in `shared-ssr/createSsrLoaderPlugin.ts` (the `value`/`keys` claims acquired when the config names a `deferred` channel).

### No bundler dependency

The plugin imports only:

- `@real-router/core/api` (peer)
- `@real-router/core/validation` (peer, `areParamValuesEqual` in `shared-ssr`)
- `@real-router/core/types` (the subpath it augments) and `@real-router/core` (type-only)
- `@real-router/ssr-utils` (the one regular dependency: `getHydrationState` in `shared-ssr`, and the loader errors and `withTimeout` that `errors.ts` re-exports)
- `react` (peer, type-only `ReactNode` import)

The Flight renderer is **never** imported. The caller chooses
`@vitejs/plugin-rsc/rsc`, `react-server-dom-webpack/server.edge`,
`react-server-dom-turbopack/...`, `react-server-dom-parcel/...`, etc.

### DI access via `getDependency`

Loader factories follow the same DI pattern as `GuardFnFactory` / `LifecycleHookFactory` / `DataLoaderFnFactory`:

```typescript
const loaders: RscLoaderFactoryMap<{ db: Db }> = {
  "users.profile": (router, getDependency) => async ({ params }) => {
    const db = getDependency("db");
    const user = await db.users.findById(params.id);
    return <UserProfile user={user} />;
  },
};
```

`getDependency` takes its key type from `RscLoaderFactoryMap`'s type argument, the router's dependency map; with none the key is `never`, and `getDependency("db")` is a type error.

Factory receives `(router, getDependency)` once at `usePlugin()` time. The returned loader is cached in a `Map` and reused on every `start()` call.

## Stress Test Coverage

Per-request isolation under concurrency: 500 parallel `cloneRouter` → `usePlugin` → `start(/users/{i})` → `state.context.rsc` → `dispose()` cycles. Each request must receive its own ReactNode — no cross-request leakage.

Additional stress suites cover error handling (failing/throwing loaders), slow loaders, and full lifecycle churn — symmetric copies of `ssr-data-plugin/tests/stress/*`.

## Related Documents

- [ARCHITECTURE.md](../../ARCHITECTURE.md) — System architecture of the monorepo
- [core/CLAUDE.md](../core/CLAUDE.md) — Core architecture (Plugin API, addInterceptor)
- [ssr-data-plugin/ARCHITECTURE.md](../ssr-data-plugin/ARCHITECTURE.md) — Sibling plugin (plain JSON data)
