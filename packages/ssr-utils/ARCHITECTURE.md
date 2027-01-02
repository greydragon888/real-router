# @real-router/ssr-utils

> Router-level SSR/SSG/hydration helpers, kept outside `@real-router/core`

## Source Structure

```
src/
├── serializeState.ts        — Self-contained: XSS-safe JSON escape, no core dependency
├── serializeRouterState.ts  — State → JSON, imports `State` from @real-router/core/types
├── hydrateRouter.ts         — JSON/object → the server's state, started by router.start(); imports getPluginApi from @real-router/core/api, adoptThenable and reportUnawaited from @real-router/core/utils
├── adoption.ts              — The forwardState interceptor that completes the start's state from the payload
├── completeHydration.ts     — The address hold, completeHydration() and its listeners, HydrationMark
├── hydrationScratchpad.ts   — Module-private WeakMap; getHydrationState (exported) and the deposit hydrateRouter uses
├── getStaticPaths.ts        — Leaf-route enumeration, imports getPluginApi from @real-router/core/api, printsNoQueryKey from @real-router/core/validation
├── createRequestScope.ts    — Per-request router clone, stopped by the request's signal; imports cloneRouter and getPluginApi from @real-router/core/api, RouterError and errorCodes from @real-router/core
├── errors.ts                — Loader errors and withTimeout, no core dependency
└── index.ts                 — Public exports (incl. SerializedRouterState re-export from core)

tests/
├── functional/   — one file per source module (the scratchpad is exercised through hydrateRouter.test.ts), plus clone-behaviour-1893 (100% coverage)
├── property/     — getStaticPaths (model-based leaf-enumeration oracle), hydrateRouter (scratchpad), serializeRouterState (fast-check invariants), withTimeout (race semantics)
├── stress/       — get-static-paths-scale, start-hydrate-cycles, serialize-state-xss (heap/timing regression guards), with-timeout-fan-out (no unhandled rejection from late loaders)
└── helpers/      — testRouters.ts (fixture router builder, public-API-only)
```

## Why This Package Exists

A package of their own keeps the SSR helpers out of core, so core stays a pure
router: no SSR-specific code ships in the core bundle. Nothing ties them to
core's internals — their runtime dependencies come from core's public entry
points: `cloneRouter` and `getPluginApi` from `@real-router/core/api`,
`printsNoQueryKey` from `@real-router/core/validation`, `adoptThenable`,
`isExpectedRejection` and `reportUnawaited` from `@real-router/core/utils`,
`RouterError`, `errorCodes`, `events` and `UNKNOWN_ROUTE` from
`@real-router/core`.

- The whole SSR surface sits outside core under two speaking names:
  `ssr-utils` (router-level, published) + `shared/ssr` (plugin-level,
  inlined) — see "Sibling, not merged, with `shared/ssr`" in CLAUDE.md.
- ⚠ `@real-router/core/utils` is not the SSR home. That subpath publishes
  core's discipline primitives for plugins, `putField` / `copyFields` among
  them; nothing SSR-related lives there, and this package takes three names
  from it: `adoptThenable`, to await a `deserialize` that answers a thenable,
  `reportUnawaited`, the net over the promise `hydrateRouter` returns, and
  `isExpectedRejection`, which tells a refusal or a cancel the router expects
  from any other failure of `completeHydration()`.

## Dependency Direction

```
@real-router/ssr-utils
    │
    ├── @real-router/core              (RouterError, errorCodes, events, UNKNOWN_ROUTE; types Router, RouteTree)
    ├── @real-router/core/api          (cloneRouter, getPluginApi)
    ├── @real-router/core/utils        (adoptThenable, isExpectedRejection, reportUnawaited)
    ├── @real-router/core/validation   (printsNoQueryKey)
    └── @real-router/core/types        (State, Router, SerializedRouterState, ...)
```

One-way: `ssr-utils` depends on `core`'s public entry points, `core` has zero
runtime edge back. `SerializedRouterState` is defined in `core/src/types/base.ts`
— the shape is core's own `State` — and imported here from
`@real-router/core/types`. No cycle: the type flows core → ssr-utils.

## Hydration scratchpad

`hydrationScratchpad.ts` owns a module-private `WeakMap` keyed by router.
`hydrateRouter` and the `completeHydration()` it installs are its only
writers: the first deposits the parsed state around the `router.start()` it
triggers, the second deposits it again around the navigation it makes, and
each restores the previous value in `finally`. `getHydrationState(router)` is the only exported door, and it reads.
SSR loader plugins call it from their `start` interceptor and from the leave
listener that answers the navigation of `completeHydration()`, so writer and
reader must resolve the same copy of this package — `ssr-data-plugin` and
`rsc-server-plugin` declare it as a `dependency` for that reason.

## Hydration: adopt, then move

The first render has to match the server's HTML, and the address the browser
opened may show another state than the one the server rendered — a page built
once and served for a URL with a query, a hash the server never receives.
Hydration therefore takes two steps, with the address held between them.

- **Adopt.** The router starts at the payload's `path`. While that start runs,
  the `forwardState` interceptor of `adoption.ts` completes the state the path
  matches: each `params` or `search` key the state lacks takes the payload's
  value, when the state names the payload's route and prints the path the
  payload's own fields print. A key a route's `encodeParams` keeps off the URL
  is hydrated as the server rendered it.
- **Hold.** With a URL plugin, `hydrateRouter` reads the address through the
  plugin's `getLocation()`. An address that shows the server's state is where
  the router starts, and nothing else happens. Any other address is held
  through the plugin's `holdAddress()`: the start's commit writes no URL.
- **Move.** Before that start, `installCompletion` registers its listeners and
  puts `completeHydration()` on the router. The adapters take the step after
  the UI's first render; every call returns one promise, and the step runs
  once, a microtask after the first call. It moves the router to the state the
  address `hydrateRouter` read shows — core reads it, with `readPath` — by a
  navigation that replaces the entry, and marks the commit
  `state.context.hydration = { completes: true, keepsPage }` while its
  listeners run. The adapters' announcer and view transitions skip a commit
  that keeps the page, scroll restoration captures nothing on it, and the
  loader plugins answer it from the payload when the payload describes it.

A navigation of the application wins over the step. The step waits for a
navigation that runs, and moves only while the router is still on the
server's state and the browser on the address it opened. After a newer call
ends the step's own navigation, it moves once more: another navigation
supersedes that one, and a call for the page shown cancels it. Once the
application has left the server's state, the step moves nothing and only reads
the address: one a callback of its route refuses fails the step, since nothing
else names that refusal. Its promise resolves once the router shows what the
address shows, once the application has left a page whose address can be read, or
once the router has stopped. A step that fails rejects it with the failure, also
when the application then moves the router or stops it. A failure of the
start's own transition removes the step and ends the hold at once, so a
navigation that commits in its place writes its URL. So does a navigation made in
the place of a start whose path shows no page.

## The promise `hydrateRouter` returns

`hydrateRouter` is not `async`: it asks `getPluginApi` for the router first,
then returns `reportUnawaited` over an inner `async` body. The body awaits a
thenable answer of `deserialize` before `start()` runs and restores the
scratchpad after `start()` settles, so it cannot hand back `start()`'s own
promise.

## Loader errors

`errors.ts` holds `LoaderRedirect`, `LoaderNotFound` and `LoaderTimeout`, which
a loader throws for the server's handler to map to an HTTP status, and
`withTimeout`, which rejects with a `LoaderTimeout` once its deadline passes.
The SSR plugins' `./errors` subpaths re-export the four names.

Each instance carries a mark under `Symbol.for("@real-router/ssr-utils/loader-error")`,
whose value is its class's `code`. `Symbol.hasInstance` of each class admits
what the prototype chain admits, and, when `instanceof` asks the class itself,
a value that carries the class's mark as well; a subclass reads the chain
alone. Two copies of this package in one process, or its ESM and CJS
builds, therefore hold different class objects and one answer to `instanceof`
for every error their constructors make; an object built on a class's
prototype without the constructor passes in its own copy alone, and a subclass
still admits only its own instances. The key string and the three
values are the contract between versions: a copy that spells either
differently does not recognise this copy's errors.

## Consumers

| Consumer | How |
|----------|-----|
| `@real-router/angular` | TransferState SSR bridge: `startServerRouter` serializes the server's state, `provideClientRouter` hydrates from it |
| `@real-router/ssr-data-plugin` | `getHydrationState` in the loader's `start` interceptor and leave listener (runtime); `./errors` re-exports the loader errors and `withTimeout`; `hydrateRouter` + `serializeRouterState` in test fixtures |
| `@real-router/rsc-server-plugin` | Same, through the shared loader scaffolding and its own `./errors` |
| The three URL plugins | Their `getLocation()` and `holdAddress()` router extensions, which `hydrateRouter` uses when it finds both |
| The six framework adapters | Call `router.completeHydration?.()` after the first render and read `state.context.hydration`, both through `shared/dom-utils/page-load.ts`, which does not import this package |
| 6 SSR/SSG/streaming/mixed example apps × 6 frameworks (React, Preact, Solid, Vue, Svelte, Angular) | `entry-client` / `entry-server` boilerplate |

Not consumed by `@real-router/core` itself, and not merged into
`shared/ssr` — see CLAUDE.md for the layering rationale.

## Isomorphism

| Function | Server | Client |
|----------|--------|--------|
| `serializeState` / `serializeRouterState` | ✅ primary use | usable, rarely needed |
| `hydrateRouter` | usable, rarely needed | ✅ primary use |
| `getStaticPaths` | ✅ SSG build step | not typically called |
| `createRequestScope` | ✅ a request's `signal`, Web or Node | N/A (no request object) |
| `withTimeout`, loader errors | ✅ in a loader the server runs | usable in a loader the client runs |

No platform-specific imports (`window`, `document`, Node built-ins) appear in
any module — `createRequestScope` reads only the `signal` of its `request`
argument — a Web `Request`'s, or a Node `IncomingMessage`'s on the Node
versions the wiki's `createRequestScope` section names — rather than importing
`node:http` types.
