# Architecture

> Detailed core package architecture for contributors. See [root ARCHITECTURE.md](../../ARCHITECTURE.md) for system-level overview.

## Overview

`@real-router/core` is the **main package** — a facade over namespaces and stores, with FSM-driven lifecycle, plugin system, and tree-shakeable standalone API functions. All state transitions go through a finite state machine; all events flow through a typed event emitter.

**Key role:** Router.ts is a thin facade that validates inputs and delegates to namespaces. No business logic in the facade. Standalone API functions (`getRoutesApi`, `getPluginApi`, etc.) access internals via a `WeakMap` registry, so a door nobody imports stays out of the bundle and the router carries no member that leads to its internals.

## Package Structure

```
core/
├── src/
│   ├── index.ts                     — Public API barrel
│   ├── Router.ts                    — Facade class
│   ├── createRouter.ts              — Factory function
│   ├── getNavigator.ts              — Navigator factory (WeakMap-cached)
│   ├── RouterError.ts               — Typed error class
│   ├── constants.ts                 — Error codes, events, limits
│   ├── internals.ts                 — WeakMap registry for API functions, plus the refusals the facade and the doors share
│   ├── perBuild.ts                  — What the copies of one build of core hold in common: the registry, and what else knows an object by its identity
│   ├── transitionPath.ts            — Transition path calculation (reads route param-source meta via a RouteMetaLookup callback → getMetaForState)
│   ├── helpers.ts                   — Merge, comparison and state-freeze semantics
│   ├── dependenciesStore.ts         — The dependency store: its record and the operations core runs on it
│   ├── guards.ts                    — Input guards (deps, routes) + logger-config assertion
│   ├── routerFSM.ts                 — Router FSM config (states, events, payloads)
│   ├── validation.ts                — @real-router/core/validation subpath (plugin's door to the engine)
│   ├── utils.ts                     — @real-router/core/utils subpath (core's discipline primitives, shared with the plugins)
│   ├── types/                       — Public + internal types (the /types subpath + augmentation site)
│   │
│   ├── engine/                      — Routing engine: route-tree + path-matcher + search-params layers
│   │
│   ├── pipeline/                    — Navigation delivery: canonicalize → buildURL / materialize over the opaque `Canonical`
│   │
│   ├── channels/                    — Channel correctness: the always-on guard + the registration check + the mode gate (one rule, one place)
│   │
│   ├── namespaces/
│   │   ├── RoutesNamespace/         — Route tree, path operations, forwarding
│   │   ├── StateNamespace/          — State service (the pair lives in RouterFSMContext)
│   │   ├── NavigationNamespace/     — navigate(), navigateToNotFound(), transition pipeline
│   │   ├── EventBusNamespace/       — FSM + EventEmitter, subscribe
│   │   ├── PluginsNamespace/        — Plugin lifecycle
│   │   ├── RouteLifecycleNamespace/ — canActivate/canDeactivate guards
│   │   ├── RouterLifecycleNamespace/— start()
│   │   └── OptionsNamespace/        — Router options: the frozen record, plus how the constructor adopts the caller's bags, limits and matcher options
│   │
│   ├── wiring/
│   │   ├── wireNamespaces.ts        — wire* functions: namespace cross-references
│   │   └── types.ts                — NamespaceBag (shared wiring input)
│   │
│   ├── api/                         — Standalone doors (the /api entry); nothing else in src/ imports from here
│   │   ├── getRoutesApi.ts          — Route CRUD (add/remove/update/replace/clear)
│   │   ├── getDependenciesApi.ts    — Dependency CRUD
│   │   ├── getLifecycleApi.ts       — Guard management
│   │   ├── getPluginApi.ts          — Plugin management
│   │   └── cloneRouter.ts           — SSR cloning
│   │
│   └── utils/                       — Generic engines, internal (NOT external deps)
│       ├── event-emitter/          — Typed EventEmitter with central listener-error isolation
│       ├── fsm/                    — FSM engine: the table interpreter routerFSM.ts configures
│       ├── ingest.ts               — putField / copyFields: a write under a key core did not choose
│       ├── logger/                 — RouterLogger — one instance per router
│       ├── plainBag.ts             — isPlainBag / shapeOf: whether a caller's bag is a plain object, and how a refusal names it
│       ├── reportUnhandled.ts      — reportUnawaited: start()'s net, which logs an unexpected rejection nothing subscribed to (every one, where the promise class refuses a subclass); reportUnexpected: the report of both nets and of the 404 door
│       └── thenable.ts             — adoptThenable: how core takes what a callback returned
```

SSR/SSG/hydration helpers live in the separate `@real-router/ssr-utils` package, not here — core stays a pure router with no SSR-specific surface.

## Internal Modules

Core has **zero runtime `dependencies`**. Everything it is built on lives under `src/` as an internal module, not as a workspace dep:

```mermaid
graph TD
    CORE["@real-router/core"] --> ENGINE["src/engine — route-tree + path-matcher + search-params layers"]
    CORE --> FSM["src/utils/fsm — FSM engine"]
    CORE --> EE["src/utils/event-emitter — EventEmitter"]
    CORE --> LOG["src/utils/logger — RouterLogger"]
    CORE --> TYPES["src/types — shared type definitions"]
```

| Internal module               | What it provides                                                                                                                                                                                                                                                                                                                                                         | Used by                                                                                                                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **src/engine**                | `createMatcher()`, tree ops, query parse                                                                                                                                                                                                                                                                                                                                 | `RoutesNamespace` (path matching, build); `src/engine/ARCHITECTURE.md` › Core Imports derives every importer                                                                                                       |
| **src/utils/fsm**             | `FSM` class                                                                                                                                                                                                                                                                                                                                                              | `EventBusNamespace` (router lifecycle)                                                                                                                                                                             |
| **src/utils/event-emitter**   | `EventEmitter` class                                                                                                                                                                                                                                                                                                                                                     | `EventBusNamespace` (event dispatch)                                                                                                                                                                               |
| **src/utils/logger**          | `RouterLogger` class — one instance per router                                                                                                                                                                                                                                                                                                                           | Warning/error logging across namespaces                                                                                                                                                                            |
| **src/types**                 | Shared type definitions (the `/types` subpath)                                                                                                                                                                                                                                                                                                                           | All modules                                                                                                                                                                                                        |
| **src/utils/ingest**          | Ingestion primitives — one discipline for writing into a record under a key core did not choose (the `/utils` subpath)                                                                                                                                                                                                                                                   | Every layer, and the plugins                                                                                                                                                                                       |
| **src/utils/thenable**        | `adoptThenable()` — takes what a callback returned: one read of `then`, and a promise core holds (the `/utils` subpath)                                                                                                                                                                                                                                                  | Listeners, hooks, the logger's callback, guards and their factories, both interceptor seams, checks, teardowns, the plugin factory, option callbacks, codecs, `forwardTo` callbacks and a param value's `toString` |
| **src/utils/reportUnhandled** | `reportUnawaited()` — settles as its source does, and logs a rejection core does not expect when nothing subscribed to the promise it returned, or every one where the promise class refuses a subclass (the `/utils` subpath); `reportUnexpected()` — the report of both nets and the 404 door: to `console.error` if the logger's `error` or the failure's read throws | `start()`, and a plugin for a promise it hands out; `reportUnexpected`: `reportUnawaited`, the `navigate` family's `#settle` and `navigateToNotFound()`                                                            |

(`package.json` names no other `@real-router/*` package in any dependency field, and there are no runtime `dependencies`.)

## Facade + Namespaces Pattern

```
Router.ts (facade — validates and delegates)
    │
    ├── OptionsNamespace          — frozen options record (its directory also holds the option adoption, limits and matcher options)
    ├── DependenciesStore         — DI container — a store, not a namespace
    ├── StateNamespace            — makeState(), areStatesEqual(); the committed pair is owned by the FSM context
    ├── RoutesNamespace           — route tree, matchPath(), buildPath(), forwarding
    ├── RouteLifecycleNamespace   — canActivate/canDeactivate guard registry
    ├── PluginsNamespace          — plugin lifecycle (factory → instance → hooks)
    ├── NavigationNamespace       — navigate(), navigateToNotFound(), transition pipeline
    ├── EventBusNamespace         — FSM + EventEmitter encapsulation
    └── RouterLifecycleNamespace  — start() (stop() is the STOP edge's update, not a method)
```

**Facade pattern flow:**

1. Facade method asks the checks at its `:entry` position via `runChecks` (opt-in: `@real-router/validation-plugin` registers them)
2. Delegates to namespace instance method via `getInternals(this)` (WeakMap)
3. Returns result to caller

```typescript
// Router.ts — facade (abridged)
buildPath(route: string, params?: Params, search?: SearchParams): string {
  const ctx = getInternals(this);
  runChecks(ctx.checks, POSITION["buildPath:entry"], route, params, search);
  if (this.#eventBus.diagnosticListenerCount(DIAGNOSTIC.BUILD_PATH) > 0) {
    this.#eventBus.emitDiagnostic(DIAGNOSTIC.BUILD_PATH, route, params);
  }
  const ownParams = adoptChannel(params);                  // the copy that ships
  runChecks(ctx.checks, POSITION["buildPath:params"], ownParams);
  return this.#buildPathIntent(route, ownParams ?? EMPTY_PARAMS, search); // search = query channel
}
```

### Namespaces, stores and doors

Three kinds of module make up the router, and where a file sits says which kind it is.

| kind          | what it is                                                                                                                  | where it lives                                                                                                                           | who reaches it                                                                                                                  |
| ------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **namespace** | a per-router class the facade constructs, holding private state; what it needs from the others is wired by `wireNamespaces` | `namespaces/<Name>Namespace/`                                                                                                            | the facade; the other namespaces through wiring; a door only through a store that carries it (`RoutesStore.lifecycleNamespace`) |
| **store**     | a per-router record — an interface plus functions, never a class                                                            | beside its owner: `namespaces/RoutesNamespace/routesStore.ts` (owned by `RoutesNamespace`), `dependenciesStore.ts` (owned by the router) | `RouterInternals` — `routeGetStore()`, `dependenciesGetStore()`                                                                 |
| **door**      | a standalone API function: `getRoutesApi`, `getDependenciesApi`, `getLifecycleApi`, `getPluginApi`, `cloneRouter`           | `api/` — the `@real-router/core/api` entry                                                                                               | the application and plugins; a door reaches router state only through `getInternals`                                            |

`RoutesStore` also carries the references its doors need, each in a slot sealed where it arrives, so a write through `routeGetStore()` cannot replace one — `src/namespaces/RoutesNamespace/CLAUDE.md` owns why. `DependenciesStore` carries one, the object its doors report through, sealed the same way in `createDependenciesStore`.

A door holds the mutation logic only it needs, so that logic ships in the `/api` entry rather than the main one. What a door and the facade both need lives below both — `internals.ts`, `guards.ts`, a store module — because nothing else in `src/` imports from `api/`. **Lint-enforced** by an `import-x/no-restricted-paths` zone in `packages/core/eslint.config.mjs`; the zone resolves paths rather than matching specifiers, so `src/types/api.ts`, which shares the name, is not caught by it.

### Dependency Injection

Namespaces are constructed independently and wired by `wireNamespaces()`.
`setDependencies()` **calls into no namespace**, so the `wire*` call order is
arbitrary.

**Initial-route guard factories flush last** — `flushPendingGuards()` is the final
constructor step, so a factory sees a fully-built router and read-only calls are
safe. **Contract: a guard factory must be side-effect-free with respect to the
router.** Factories re-execute on the REGISTRATION paths (`cloneRouter`,
route-CRUD), so any side effect duplicates. A factory throw disposes the instance,
so a leaked router reference is fail-closed.

⚑ **A factory does not run inside a commit.** `completeTransition`'s post-leave
cleanup and `replace()`'s swap both READ a stored compiled form instead of
re-running the factory, so no application code is in either window. Locked by
`guard-factory-compiled-once-1649.test.ts`, which counts factory invocations
across a navigation and expects zero.

### Validation Pattern

Two tiers: **invariant protection** in core, and **DX validation** opt-in via
`@real-router/validation-plugin`. Core asks at named check positions and raises
diagnostic kinds; the plugin registers its checks with `PluginApi.addCheck` and
its reports with `PluginApi.subscribeDiagnostic`, so a door calls nothing when
no check or listener is registered:

```typescript
runChecks(ctx.checks, POSITION["buildPath:entry"], route, params, search);

if (this.#eventBus.diagnosticListenerCount(DIAGNOSTIC.BUILD_PATH) > 0) {
  this.#eventBus.emitDiagnostic(DIAGNOSTIC.BUILD_PATH, route, params);
}
```

`CheckPositionMap` and `DiagnosticEventMap` (`src/types/api.ts`) declare what
each position and kind receives; `POSITION` and `DIAGNOSTIC` in `internals.ts`
are tied to them by `satisfies`.

**Lifecycle:** registered before `router.start()` — throws
`VALIDATION_PLUGIN_AFTER_START` otherwise; runs a retrospective pass and
registers its checks and kinds; `unsubscribe()` removes the registrations. One
router carries one installation: the plugin marks the routers it is installed
on, and a second registration on one throws
`VALIDATION_PLUGIN_ALREADY_INSTALLED`.

**`@real-router/core/validation` is the plugin's ONLY door to the engine.** It
re-exports `validateRoute`, the query rule `printsNoQueryKey`, the
async-callback rule `isAsyncFunction` and the `Matcher` / `RouteTree` types, so
the plugin never imports `src/engine` directly. A guard test in the plugin
blocks a `route-tree` import. `@real-router/ssr-utils` reads `printsNoQueryKey`
through the same subpath.

**Validation runs on the RAW argument, before interceptors** — which is why
the plugin's check at `start:entry` deliberately permits `undefined`: a
browser-plugin interceptor fills the path in downstream.

### WeakMap Internals Registry

Standalone API functions need access to router internals without exposing them publicly:

```typescript
// internals.ts
const internals = perBuild("routers", new WeakMap<object, RouterInternals>());

// Router constructor registers the internals bag
registerInternals(this, {
  makeState: ...,
  matchPath: ...,
  forwardState: createInterceptable("forwardState", ..., interceptorsMap),
  start: createInterceptable("start", ..., interceptorsMap),
  interceptors: interceptorsMap,  // shared ref — plugins push/splice via getPluginApi
  // ... the rest of the bag
});

// api/getRoutesApi.ts
export function getRoutesApi(router: Router): RoutesApi {
  const ctx = getInternals(router);  // access via WeakMap
  return { add: ..., remove: ..., replace: ... };
}
```

**Why WeakMap?** No member of the router leads to its internals. GC-safe. Tree-shakeable.

### Copies of One Build

One page or one process can load core twice though it is installed once. Vite's
dev server pre-bundles the root entry and serves a subpath that an adapter
imports as it is; Node loads one file for `import` and another for `require`.
Each copy evaluates its modules anew, and core knows a router, a codec's answer
or a navigation's end by the identity of an object.

`perBuild(name, own)` answers with the value every copy of one build knows as
`name`. The first copy to load puts a `Map` on `globalThis`, under a symbol that
carries the name of the build, and the later ones take their collections from
it. The name is the version and a fingerprint of the sources
(`scripts/build-name.mjs`), one for the ES modules and the CommonJS files.

- **A `WeakMap`, a `WeakSet` and a `Symbol()` go through it.** What a module
  keeps for itself all the same is listed with a reason in
  `tests/functional/per-build-authority-3399.test.ts`, which reads the sources
  and fails on anything else.
- **`Router` and `RouterError` answer `instanceof` for all copies.** Each extends
  an empty base (`perBuildBase`), whose `Symbol.hasInstance` looks for the base
  of any copy in a value's chain once the platform has said no. The copies share
  the prototypes of the bases and no class: two copies can be compiled to
  different syntax, and then one cannot extend a class of the other. The
  prototypes are in a `WeakSet`, so a copy nothing uses is collected.
  The method is not in `Router` itself: there it would keep what `Router` refers
  to in a bundle that takes a door of `/api` and makes no router.
- **Two builds share nothing**: a copy reads what another one wrote, so the two
  have to agree on its shape. A door refuses a router of another build and names
  the build of each. The router carries its own under a second symbol,
  `Symbol.for("real-router.build")`; one that has none is of an older version.
- **Core run from its sources names no build**, so its copies are separate.
- **Any code on the page can reach a router's internals** through that record.

### Wiring System

Namespaces are constructed independently, then wired via **dependency-bundle injection** — plain `wire*` functions over a shared `NamespaceBag`:

```typescript
// wireNamespaces.ts
function wireNamespaces(ns: NamespaceBag) {
  const compileFactory = createCompileFactory(ns); // shared by guards + plugins
  wireLimits(ns); // eventBus gets the listener caps
  wireRouteLifecycle(ns, compileFactory); // guard registry, both channels
  wireRoutes(ns); // routes get guard registration + state accessors
  wirePlugins(ns, compileFactory); // plugins get addEventListener, canNavigate and both channels
  wireNavigation(ns); // navigation gets state, routes, eventBus, ...
  wireRouterLifecycle(ns); // start/stop get navigate, matchPath, ...
  wireState(ns); // state gets defaultParams, buildPath, getUrlParams, getQueryParams
}
```

**Call order is arbitrary.** No `wire*` function runs user code or eagerly reads another namespace's deps, so there is no ordering constraint between them. (`wireLimits` is the one eager _write_ — it hands the listener caps to the event bus; the rest only store deps-closures.) Initial-route guard factories are flushed separately, by the constructor's `flushPendingGuards()` after all wiring completes — which is what keeps "RouteLifecycle before Routes" from being a constraint on this list.

## FSM → Event Bridge

FSM actions trigger event emission. Registered in `EventBusNamespace.#setupFSMActions()`:

```typescript
fsm.on("STARTING", "STARTED", () => emitter.emit("$start"));
fsm.on("READY", "STOP", () => emitter.emit("$stop"));

// NAVIGATE is registered on THREE states, and two of them never fire — the
// self-loops are a permission bit read through canSend(), not a transition
// (see the edge taxonomy above routerTransitions in routerFSM.ts).
fsm.on("READY", "NAVIGATE", (p) =>
  emitter.emit("$$start", p.toState, p.fromState),
);
fsm.on("TRANSITION_STARTED", "NAVIGATE" /* same action, unreachable */);
fsm.on("LEAVE_APPROVED", "NAVIGATE" /* same action, unreachable */);

fsm.on("TRANSITION_STARTED", "LEAVE_APPROVE", (p) =>
  emitter.emit("$$leaveApprove", p.toState, p.fromState),
);
fsm.on("LEAVE_APPROVED", "COMPLETE", (p) =>
  // `p.opts` is core's own frozen record, copied from the caller's bag at the
  // entry door — the announcement neither copies nor strips. The caller's
  // AbortSignal is not on it: it is an input to the navigation, not part of what
  // was committed. The TABLE still sees it, because `when: mayCommit` refuses a
  // commit whose signal was aborted, and it reads `p.externalSignal` — the
  // signal the navigation captured at its entry, never `p.opts` a second time
  emitter.emit("$$success", p.toState, p.fromState, p.opts),
);

// SYSTEM_COMMIT — the two commits that are NOT transitions. ONE state: both
// happen after start completed, so both commit from READY.
fsm.on("READY", "SYSTEM_COMMIT", handleSystemCommit);

// CANCEL owns the abort: it aborts the in-flight controller (waking the parked
// async pipeline) and only then emits. The target comes from
// ctx.inflight, not the payload — both edges are in-band only.
fsm.on("TRANSITION_STARTED", "CANCEL", handleCancel);
fsm.on("LEAVE_APPROVED", "CANCEL", handleCancel);

// FAIL — in-band only: a failure from READY, a start()'s before its navigation
// included, reports to observers rather than failing a transition, so it goes
// past the machine. The payload carries no `toState`: both registrations read
// ctx.inflight, which leaving the band through CANCEL or FAIL does not clear.
fsm.on("TRANSITION_STARTED", "FAIL", emitNavigationFail);
fsm.on("LEAVE_APPROVED", "FAIL", emitNavigationFail);
```

12 registrations, 10 of them reachable. The unreachable two are the NAVIGATE
self-loops above: they are read through `canSend()`, and their DECLARATION is
what makes supersede legal — so they are load-bearing precisely while never
firing, and trace coverage is not an argument for deleting them.

**`send*` vs `emit*` naming convention** in `EventBusNamespace`:

- `send*` — routes through FSM (triggers FSM transition, FSM action emits event)
- `emit*` — emits directly to EventEmitter (bypasses FSM)

**RouterFSM states**: `IDLE → STARTING → READY ⇄ TRANSITION_STARTED → LEAVE_APPROVED → READY | DISPOSED`

`DISPOSE` is wired from every non-DISPOSED state, so the FSM always settles at
`DISPOSED`. Healthy flows route through `IDLE`; the direct edges are the safety
net for a router that cannot be returned there. `STARTING` also accepts
`STOP → IDLE`, so a `stop()` while `start()` is parked in an async interceptor
cancels the start.

The events of a transition and of the router's lifecycle are consequences of FSM
transitions, never manual calls. One report is made past the machine: a
`TRANSITION_ERROR` for a failure that has no transition to fail
([Error Routing](#error-routing)). No boolean lifecycle flags.

**The table owns the committed state.** `current` / `previous` are fields of
`RouterFSMContext`, written by four edge `update`s and nothing else — `readonly`
there, so a foreign write is `TS2540`. Writer set derived by
`committed-state-authority.test.ts`.

⚑ **`SYSTEM_COMMIT` is a tenth event with exactly ONE edge, on `READY`.** It
carries the two commits that are not transitions — `navigateToNotFound`'s bypass
and the `replace()` revalidation. A `send` with no edge is a silent table no-op,
which is why the commit sites ask `canSend` first and throw.

⚠ **There is no `READY → FAIL` edge, and its absence is deliberate.** A failure
before the announce, the 404 door's and an address `PluginApi.readPath` could
not read are REPORTS to observers rather than failures of a transition, so they
go past the machine ([Error Routing](#error-routing)).

⚠ **There is no `STARTING → FAIL` edge either.** Whether the router runs does not
depend on its first navigation: a `start()` that fails before it completes the
launch and then reports, past the machine as above. Only `STOP` and `DISPOSE`
take a router that was asked to start out of it.

## Navigation Pipeline

### The delivery pipeline (`src/pipeline/`)

"Navigation intent → committed State + URL" is owned by one module of three primitives over one opaque type, rather than re-composed at each entry point:

```ts
canonicalize(port, name, params, search?, opts?) // ① forwardTo resolution + ③ route defaults → Canonical
buildURL(canonical, port)                        // ⑤a — the URL of that intent
materialize(canonical, path)                     // ⑤b — the State of that intent
materializePending(canonical, path)              // ⑤b — same shape, writable shell
```

`opts.resolveForward: false` selects the LITERAL form — the route the caller NAMED, no chain, no seam — taken by `buildPath`, `isActiveRoute`'s literal arm and `makeState`.

`Canonical` carries a `unique symbol` brand that is never exported, so it cannot be fabricated outside `canonicalize` — "build a URL or a State out of un-defaulted channels" is unrepresentable, not merely discouraged. The module reaches the routes layer through a narrow port (`RouteResolver`), implemented by the router at wiring time.

**Port wiring (deliberate, measured).** The two ends are wired differently on purpose — one interceptable, one not — and changing either is a behaviour change rather than a refactor. `src/pipeline/port.ts` owns both reasons and they are not restated here.

**Coverage.** Every producer of a URL or a State is on the pipeline: `navigate`, `matchPath`, `canNavigateTo`, `buildNavigationState`, `buildPath`, `isActiveRoute` and `makeState` — the last is not a second terminal beside `canonicalize` but its literal form. The one deliberate exception is `navigateToNotFound`: it wraps a URL string rather than building a state from an intent, so it has no channels to canonicalise.

### Enhanced State Object: TransitionMeta

```typescript
state.transition;
// { reload?, replace?, redirected?, phase, from, reason, blocker,
//   segments: { deactivated, activated, intersection } }
```

`replace` is also auto-modified by core; `redirected` is **only ever what the
caller passed** — core never sets it, not on a `forwardTo` and not on a guard
redirect. `blocker` is reserved. `TransitionMeta` and its nested objects are
deeply frozen.

#### `transition.replace` vs `state.context.navigation.navigationType`

They measure different things from different sources and coexist.

| Question                     | Core portable signal                         | navigation-plugin only          |
| ---------------------------- | -------------------------------------------- | ------------------------------- |
| replace?                     | `transition.replace === true`                | `navigationType === "replace"`  |
| reload?                      | `transition.reload === true`                 | `navigationType === "reload"`   |
| redirect?                    | **Not answerable** — only what caller passed | —                               |
| traverse (browser back/fwd)? | **Not covered**                              | `navigationType === "traverse"` |
| push?                        | by elimination                               | `navigationType === "push"`     |

Read `transition.*` for what the caller asked; read the plugin field for how the
browser classified it. A navigation with no options between two routes at one
path carries no flag, and the plugin field says `"replace"`.
`shared/dom-utils/scroll-restore.ts` reads both, and dropping either side
silently regresses one case.

### navigate() Flow

```
 router.navigate(name, params, search, opts)
           │
           ▼
┌──────────────────────┐
│  Validate arguments  │  the checks at navigate:entry, then at
│  (a no-op unless     │  navigate:params, which
│   the plugin is on)  │  @real-router/validation-plugin registers
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│  Check canNavigate() │  FSM canSend("NAVIGATE") → false = ROUTER_NOT_STARTED
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│  Build target state  │  buildNavigateState(): the checks at navigate:state, then src/pipeline: canonicalize → buildURL + materialize
│  + force replace     │  substituteForcedReplace(opts, forcedReplace)
│  + SAME_STATES check │  the route name and the canonical path of the page shown
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│  Cancel in-flight    │  if TRANSITION_STARTED: abort prev controller, send CANCEL
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│  IMMEDIATE PATH      │  !hasGuards && !suspendable → completeImmediate():
│                      │    sendLeaveApprove + completeTransition, then RETURN
│                      │    Nothing below runs. The cancellation machinery is
│                      │    not skipped here — it is ABSENT: no controller, no
│                      │    liveness closure, and the return is a bare State
└──────────┬───────────┘
           │ (suspendable or guarded)
           ▼
┌──────────────────────┐
│  AbortController     │  ADOPTED, not manufactured — allocated only when this
│                      │  navigation has guards, or (on the guard-free arc)
│                      │  only if hasLeaveListeners(). An external opts.signal
│                      │  makes a navigation suspendable without giving it
│                      │  anything to hand a signal to, so a `take()` that
│                      │  created the controller would allocate on those arcs.
│                      │  Every site opens it through one door, openController,
│                      │  which is idempotent and aborts on birth when the
│                      │  CANCEL action already recorded a cancelReason on the
│                      │  plan — the lazy slot cannot swallow a cancellation
│                      │  that arrived before its first consumer
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│  FSM send(NAVIGATE)  │  → TRANSITION_STARTED → emitTransitionStart(toState, fromState)
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│  Deactivation guards │  for each segment in toDeactivate (innermost → outermost):
│                      │    guardFn(toState, fromState, signal), a thenable awaited
│                      │    anything but true → RouterError(CANNOT_DEACTIVATE)
│                      │    a throw or a rejection → that error, as thrown
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│  LEAVE_APPROVED      │  FSM send(LEAVE_APPROVE) → emit $$leaveApprove
│                      │    → subscribeLeave() callbacks fire (sync or async)
│                      │    listeners receive { route, nextRoute, signal: AbortSignal }
│                      │    async listeners block pipeline (Promise.allSettled)
│                      │    route state has NOT changed yet
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│  Activation guards   │  for each segment in toActivate (outermost → innermost):
│                      │    guardFn(toState, fromState, signal), a thenable awaited
│                      │    anything but true → RouterError(CANNOT_ACTIVATE)
│                      │    a throw or a rejection → that error, as thrown
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│  Build TransitionMeta│  { reload?, replace?, redirected?, phase, from, reason, segments }
│  + deep freeze       │  the three flags come off the PLAN — the entry read
│                      │  them before the announce, because the CALLER's object
│                      │  may be accessor- or Proxy-backed and reading it is a
│                      │  call into application code. Nothing here runs any
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│  ask the table       │  canCommitTransition(commit) → CommitPermit | undefined
│                      │  ⚠ ABOVE the cleanup, not below: the cleanup is
│                      │  destructive, so a refusal below it is too late —
│                      │  and the permit makes the lower position not compile
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│  Cleanup deactivated │  clearCanDeactivate(name, permit) for inactive segments
│                      │  bookkeeping only — re-derives the compiled slot
│                      │  by READING the survivor, never running a factory
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│  fire                │  FSM send(COMPLETE)
│                      │  → commit update writes the pair → READY
│                      │  → emitTransitionSuccess(state, fromState, opts)
└──────────┬───────────┘
           │
           ▼
  Promise resolves with finalState
```

### Error Routing

**A failed navigation leaves by one exit.** Every door hands the failure of its navigation to `failNavigation` (`transition/errorHandling.ts`) and the caller gets what comes back, so the caller and every observer get one object, reported once:

| What failed the navigation                                                                                                    | What the caller and the observers get                                   |
| ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| A decision of the router — a guard that answers anything but `true`, a route that is not there, a cancellation                | A `RouterError` with its `code`                                         |
| What application or plugin code threw, or rejected with; what core threw on input it cannot use, such as a missing path param | That object, as it was thrown                                           |
| A thrown value that is not an `Error`, or cannot be read                                                                      | An `Error` with the value as its `cause`                                |
| The `RouterError` core ended another navigation with, thrown by a guard or a leave listener that waited on it                 | A copy of it coded `CANNOT_ACTIVATE` / `CANNOT_DEACTIVATE` by the phase |

The exit takes one of two roads, by whether the code that hands it the failure holds the plan of an announced navigation:

| Road                 | When                                                                                                                                                                                                                                                             | Effect                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Via FSM**          | An announced navigation failed                                                                                                                                                                                                                                   | Inside the band, `FAIL`, whose action emits `$$error`; for a cancellation, `CANCEL`, whose action emits `$$cancel` — unless it has already fired |
| **Past the machine** | A failure before the announce — a refusal (`ROUTE_NOT_FOUND`, `SAME_STATES`, the P3 channel guard) or application code that throws there; a navigation ended inside its own announce, which is a cancellation; the 404 door's; an address that could not be read | Emits `$$error`, FSM state unchanged; a cancellation emits nothing                                                                               |

A `start()` that fails before its navigation takes the second road, over a router that runs: an address that could not be read or that no route matches, an interceptor that throws before `next()`, or a static `forwardTo` whose target the URL of its route cannot open. The first is reported by `RouterLifecycleNamespace`, a microtask after the address was read: an observer attached on the line after `start()` hears it, and a navigation that runs or has opened a page by then supersedes the start, so nobody is told of the address. The other two are reported by `Router.#unwindFailedStart` at the end of the interceptor chain, over a completed launch. What an interceptor throws after `next()` has begun a navigation, or was refused, reaches the caller alone, and a `stop()` while the start is the router's last one outranks all of it: the start rejects with `TRANSITION_CANCELLED`. `failure-report-authority-3088.test.ts` holds the places that report.

A call the router refuses before it has a navigation is reported to nobody: one refused as `ROUTER_NOT_STARTED`, one made inside a window of the reentrancy ban, a `start()` refused as `ROUTER_ALREADY_STARTED`, and the facade's synchronous refusals.

A listener tells a transition's own failure from every other report by the `context` of the `toState`. The FAIL action on `TRANSITION_STARTED` / `LEAVE_APPROVED` emits `ctx.inflight.toState`: the object `TRANSITION_START` carried, or the committed copy once `completeTransition` has written it back — and both carry that transition's `context`. A report made past the machine carries `undefined` or a state with a `context` of its own, and may arrive while a transition is in flight. `tests/property/transitionAttribution.properties.ts` holds the rule against `isTransitioning()`.

There is no `READY --FAIL--> READY` edge, so a stale `FAIL` in `READY` is a table no-op structurally — and since the emit rides the edge's action, it emits nothing at all rather than being filtered.

### navigateToNotFound() — Pipeline Bypass

`navigateToNotFound(path?)` is **synchronous**. Bypasses the entire navigate() pipeline:

1. Check `isActive()` → throw ROUTER_NOT_STARTED if false
2. Resolve path → `path ?? currentState.path`
3. Build the UNKNOWN_ROUTE state and freeze its shell and its `transition` meta; the channels are the frozen empty singletons, and `context` stays writable
4. **Ask the current route's `canDeactivate`** → `CANNOT_DEACTIVATE` if it refuses, what it threw if it throws. Either leaves by the exit ([Error Routing](#error-routing)): `TRANSITION_ERROR` carries the object the door throws, and a failure core does not expect is logged
5. `systemCommit()` — a `SYSTEM_COMMIT` edge that writes the committed pair and announces it as ONE table fact
6. Return State synchronously

**No ACTIVATION guards, no AbortController, and only `TRANSITION_SUCCESS` is emitted** (no `TRANSITION_START`) — plugin authors must not assume every `onTransitionSuccess` is preceded by `onTransitionStart`. Only the ACTIVATION half of "bypasses the pipeline" follows from being a 404: there is nothing to activate at `UNKNOWN_ROUTE`, but there is very much something to deactivate, and a Back onto an address of no route commits this page through `PluginApi.readPath`.

### Reading an Address

A door that navigates to an address — `start()`, and a URL plugin through `PluginApi.readPath(path)` — has it read by `readAddress` and decided by `refusalOf` (`namespaces/RoutesNamespace/readAddress.ts`): a route's state, the not-found page, or a refusal. The refusal is what the match threw, or `ROUTE_NOT_FOUND` when no route matches and `allowNotFound` is off.

A match (`RoutesNamespace.matchPath`) ends in one of three ways:

- **a state that prints.** The match prints each route's state it makes, with the printer `buildPath` uses, so the router commits no state from an address that `buildPath` would refuse to print. `rewritePathOnMatch` decides only whether the state carries the printed path or the one matched;
- **no route.** A route's `decodeParams` says so for its own pattern by throwing `noMatch()`: the matcher is asked again without that route and offers only a catch-all;
- **a throw:** a codec's, a `forwardTo` callback's, a `forwardState` interceptor's, core's refusal of what one of them returned, or the printer's for a state that does not print.

`readPath` hands back a `PathReading` — `state`, `refused` and `navigate(options)` — and reports nothing by itself. `navigate()` acts on that reading without a second one: it commits the state, commits the not-found page unless the router shows it at that path, or rejects with the refusal through the exit. With options the not-found page is a transition's target, as a `State` handed to `navigateToState` is. An address with no route's state travels to the pipeline as an `UnresolvedAddress`, which `navigateToState` hands to `NavigationNamespace.navigateToUnresolved`. `PluginApi.matchPath` is for a caller that only looks; the register in `door-census/consumers.test.ts` holds which shipped code does.

### Transition Path Calculation

`getTransitionPath(toState, fromState)` determines which route segments to deactivate and activate:

```typescript
// users.profile → admin.dashboard
{ intersection: "", toDeactivate: ["users.profile", "users"], toActivate: ["admin", "admin.dashboard"] }

// users.list → users.profile
{ intersection: "users", toDeactivate: ["users.list"], toActivate: ["users.profile"] }

// orders.list?status=new → orders.list?status=closed, where `orders` declares `?status`
{ intersection: "", toDeactivate: ["orders.list", "orders"], toActivate: ["orders", "orders.list"] }
```

A segment both states share differs when a name it declares changes value in either channel; [INVARIANTS.md](INVARIANTS.md) "navigate / transition.segments" row 1 states the rule. The root node is not a segment, so a name the root declares (`setRootPath`) belongs to none: its change alone deactivates and activates nothing.

**`nameToIDs()` fast paths:** Optimized for 0-4 segments via `indexOf()`-based scanning (avoids `split()`). 5+ segments use general path.

**Two-entry cache:** `getTransitionPath()` caches the last two results by reference equality — eliminates N-1 redundant computations when `shouldUpdateNode()` calls it N times per navigation.

### Cancellation

```
User signal (opts.signal)  ──┐
Concurrent navigation  ──────┤
Call for the page shown  ────┤──→  internal AbortController.abort()
router.stop()  ──────────────┤      │
router.dispose()  ───────────┘      ▼
                               Guard receives signal as 3rd param
                               A guard failure after the abort → TRANSITION_CANCELLED
```

**Every source reaches the machine, and one owner answers "was it already aborted?".** The caller's `opts.signal` reaches FSM `CANCEL` through a bridge registered at one of two moments — the `NAVIGATE` edge's action when the announce or the leave dispatch can abort, after the walk is planned when only guards can. The split is structural: `hasGuards` is unknowable when the edge fires, because `planPhases` runs after the announce so that a `TRANSITION_START` listener can still register a guard. A registration is only as good as the instant it happens, because `addEventListener` never fires retroactively, and there is a live window in front of the earliest one: after the entry has read `opts.signal` it walks the rest of the caller's `opts`, which is a call into application code when it is accessor- or Proxy-backed, and superseding a navigation in flight runs that one's listeners. The pipeline closes that window by asking ONCE, inline immediately after the announce — the first moment the machine can answer, since `CANCEL` is declared on `TRANSITION_STARTED` / `LEAVE_APPROVED` only. Neither registration carries a copy of the question. A second ask later is refused rather than re-emitted (`sendCancelIfPossible` is `canCancel()`-guarded), so the navigation announces exactly one `TRANSITION_CANCEL`.

**A call for the page shown cancels without a navigation of its own.** It is refused with `SAME_STATES` before the announce, so nothing supersedes the navigation in flight. `NavigationNamespace.#navigate` sends the `CANCEL` instead, once the refusal is reported, and only to a navigation that leaves the page shown (`sendCancelIfLeaving`): a reload of that page is what the visitor asked for. `navigateToState` sends none. A URL plugin also hands that door the steps a script or the visitor takes inside the page — the Back that closes a dialog — and those leave a navigation alone.

**The cancellability scope is opened and closed by the machine.** The scope travels with the plan; the `NAVIGATE` edge adopts it in its `update` and OPENS it in its action, and the ACTION of whichever terminal edge the navigation leaves the band through — `CANCEL`, `FAIL` or `COMPLETE` — closes it. The pipeline decides no part of that lifetime: it only asks for the late registration, which is a question about this transition's guards rather than about the scope's lifetime. Opening from the action is what makes that true — a `NAVIGATE` the table refuses fires no action, so the navigation the machine never adopts carries nothing to close, and the announce window stays covered because the action runs before `TRANSITION_START` is emitted. `DISPOSE` is not in the closing set, and its absence is architecture rather than an omission: its `update` zeroes `inflight` before an action would run and it carries no payload, and there is nothing there to close in any case, because `dispose()` and `stop()` both send `sendCancelIfPossible` before anything else, so the band is only ever left through an edge that does close. Both registration sites require the caller's snapshotted signal, and exactly one of them owns "is a bridge already standing?" — duplicating that test makes the owner's branch unreachable. A late registration is refused once the machine has cancelled the navigation, because a listener installed after the terminal edge is one nothing removes.

**Fire-and-forget safety:** `navigate()`, `navigateToDefault()`, and the `navigateToState()` plugin primitive leave no rejection to the platform as unhandled: each promise they return carries core's `.catch()`. An expected error (`SAME_STATES`, `TRANSITION_CANCELLED`, `ROUTER_NOT_STARTED`, `ROUTE_NOT_FOUND`, `CANNOT_ACTIVATE`, `CANNOT_DEACTIVATE`, `ROUTER_ALREADY_STARTED`) is not logged; any other is logged once, `[router] Unexpected navigation error`, whether or not the caller catches it. A line the console cannot print, as Node's cannot print an `Error` whose `cause` is a revoked `Proxy`, goes out again with what the console threw in place of the rejection; a console that throws on that line too leaves its throw unhandled. Past the facade's own synchronous refusals, a throw out of the work of any of the three rejects the call rather than leaving it synchronously. A guard's refusal is an expected outcome, not an internal error — `await` the call (or subscribe via an `onTransitionError` plugin) to observe it. What a guard throws is judged as any rejection is, so a bug in one is logged — unless the navigation was cancelled meanwhile: its caller then gets `TRANSITION_CANCELLED`, and the bug is neither reported nor logged.

**Only a LIVE navigation reports.** Both failure arcs in `transition/executeNavigation.ts` — the asynchronous `finishAsyncNavigation` catch and the synchronous `handleNavigateError` — check liveness before `failNavigation`, and restate a lost-liveness failure as `TRANSITION_CANCELLED` via `errorHandling.asCancellation` (an outcome that already carries the code passes through, keeping its `reason`). That navigation has announced its cancellation, so its caller gets it too, rather than the guard's verdict. Both arcs ask whether the machine cancelled THEIR navigation, from different facts: the async one owns its `AbortController` and reads `signal.aborted`; the sync one, which may run where no controller exists, reads the navigation's `cancelReason`, which only the `CANCEL` action writes. A phase read (`isTransitioning()`) would answer for whichever navigation the machine holds — after a guard redirects to a route an async guard holds and then refuses, the redirect's. A live failure that is itself a cancellation — a `RouterError(TRANSITION_CANCELLED)` from a guard or a `subscribeLeave` listener, unless the value is another navigation's end (`navigationEnds.ts`) — leaves through `CANCEL` and is announced with `TRANSITION_CANCEL`, as a navigation a newer one cancels is. An `AbortError` is not one: on a live navigation it fails like any other error, because liveness, not the value, says whether a navigation was cancelled. That send is taken only while the machine still carries the navigation, compared by reference as `FAIL`'s condition compares it. `FAIL` is declared inside the band alone, and outside it the navigation has committed: no failure follows a commit.

**Atomicity:** **State change is atomic** — `router.getState()` updates in one step via `completeTransition`. Either the full pipeline completes or nothing changes. The transition does have one observable intermediate phase: after deactivation guards pass and before activation guards run, the FSM sits in `LEAVE_APPROVED`. This is the moment for safe side-effects — scroll preservation, fetch abort, analytics. Route state has not yet changed.

## Plugin System

Plugin hooks are bound to router events via `addEventListener()`:

| Plugin method              | Router event     | When                                                |
| -------------------------- | ---------------- | --------------------------------------------------- |
| `onStart`                  | `$start`         | The router runs, before its first navigation        |
| `onStop`                   | `$stop`          | `stop()`, `dispose()`, a `start()` that begins anew |
| `onTransitionStart`        | `$$start`        | Navigation begins                                   |
| `onTransitionLeaveApprove` | `$$leaveApprove` | Deactivation guards passed, before activation       |
| `onTransitionSuccess`      | `$$success`      | Navigation completes                                |
| `onTransitionError`        | `$$error`        | Navigation fails                                    |
| `onTransitionCancel`       | `$$cancel`       | Navigation cancelled                                |

**Note:** `onTransitionSuccess` can fire without a preceding `onTransitionStart` — via `navigateToNotFound()`.

**Note:** `onTransitionError` can fire without a preceding `onTransitionStart` — for a navigation that fails before it starts, a `navigateToNotFound()` that does not leave, a `start()` that fails before its navigation, or an address a URL plugin could not read — and while another transition is in flight. See [Error Routing](#error-routing) for how to tell the two apart.

#### What a plugin is

```typescript
const myPlugin: PluginFactory = (router, getDependency) => ({
  onStart,
  onStop,
  onTransitionStart,
  onTransitionLeaveApprove,
  onTransitionSuccess,
  onTransitionError,
  onTransitionCancel,
  teardown,
});
```

**Plugins are observers** — they react to events but cannot modify the transition.

**Hook error isolation, sync and async.** A synchronous throw is caught and
logged; an `async` hook that rejects is isolated the same way, so it does not
escape as an `unhandledRejection`. A hook must not rely on its rejection
propagating anywhere. `teardown` is held to the same rule: a throw, or a
rejection of the promise it returns, is logged, and nothing waits for that
promise.

**Conditional registration:** `usePlugin()` silently skips falsy values, so
`__DEV__ && validationPlugin()` works inline.

### Interception

Plugins intercept router methods via `addInterceptor()` on `PluginApi`:

| Interceptable method | Used by                                                                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `start`              | browser-plugin, hash-plugin, navigation-plugin (path-optional); ssr-data-plugin, rsc-server-plugin (SSR loaders); ssr-utils; validation-plugin |
| `forwardState`       | persistent-params-plugin, search-schema-plugin, ssr-utils                                                                                      |
| `setRootPath`        | persistent-params-plugin                                                                                                                       |

Multiple interceptors per method execute in **LIFO** order (last-registered wraps first). Each receives `next` plus the method's arguments. Chains stored in `RouterInternals.interceptors` (`Map<string, InterceptorFn[]>`).

`addInterceptor` refuses a method outside that table and a non-function
interceptor, both with a `TypeError` at registration. Membership is asked of
`SEAM` in `internals.ts` — the object the `create*Interceptable` call sites take
their own names from — and `satisfies { [K in keyof InterceptableMethodMap]: K }`
makes the runtime object and the type fail to compile apart. Neither half coerces
the name: `Object.hasOwn` performs `ToPropertyKey`, so a `typeof` test precedes
it, and the message renders a non-string by its type.

**On `setRootPath`, an interceptor receives the root path asked for and passes on
the one the routes are to stand under.** The store keeps both. The gate, the tree
and the `rootPath` event take the second; `getRootPath()` answers the first, so a
root path that is read and set again carries no interceptor's part. An
interceptor acts on a call alone: a plugin that adds to the root path asks for
the current one again when it registers its interceptor and when it removes it.

**On `forwardState`, `next()` hands back a core-owned SNAPSHOT.** Both channel
bags are stripped of `"__proto__"` and copied into a fresh literal at every hop,
because merging the result is this seam's documented idiom and an own
`"__proto__"` riding through swaps the merging plugin's own prototype. Spread it
as before; do not rely on its identity.

**An interceptor may NOT start a navigation.** The four navigation entry points,
and a `start()` the router would not refuse as `ALREADY_STARTED`, called while a
navigation is being prepared — from a `forwardState` interceptor, a route's
`encodeParams` or dynamic `forwardTo` callback, an option callback — or from the
`$start` dispatch throw `REENTRANT_NAVIGATION` synchronously. Defer instead.

- ⚠ **`decodeParams` is NOT in that list** — it serves the URL→state direction and
  runs from `matchPath`, which prepares no navigation.
- Not affected: a **guard** the pipeline runs (it runs after the announce, so
  the classic guard-redirect stays an ordinary supersede) and `matchPath()`. A
  guard `navigateToNotFound()` consults is in a window of its own (`INVARIANTS.md`
  "Reentrancy & dispatch").
- ⚑ The two halves throw the same code with DIFFERENT messages, because "you are
  inside a listener" is false in the pre-start window. Locked by an AST scan over
  `src` (`reentrancy-ban-messages.test.ts`), so no further window can ship bare.

A **`start` interceptor is async** and must return a `Promise<State>`. One that
returns neither `next(...)`'s result nor a thenable is a misuse: `Router.start()`
rejects with an actionable `TypeError` rather than leaving the FSM stuck in
`STARTING`. A **`forwardState` interceptor is synchronous**, and one that
returns a thenable is refused with an actionable `TypeError`, checked at every
hop and at the chain's exit.

### Router Extension

```typescript
const removeExtensions = api.extendRouter({ buildUrl, matchUrl });
router.buildUrl("users", { id: "1" }); // via declare module augmentation
removeExtensions();
```

`extendRouter(extensions)` on `PluginApi` assigns properties directly to the
router instance. The argument must be a **plain object** — the predicate a
dependency bag goes through — and anything else is a `TypeError` before a key is
read, because own enumerable keys is what gets copied and a string's are indices.
On collision it throws `RouterError(PLUGIN_CONFLICT)`. **Both
halves are atomic**: every key is checked before any is assigned, and every VALUE
is read before any is written — the bag is the caller's, so a getter that throws
part way must leave nothing installed. An installed key that no record tracks has
no unsubscribe, survives `dispose()` and refuses its name to every later plugin.
Extensions are tracked in `RouterInternals.routerExtensions` and removed on
unsubscribe, with a `dispose()`-time safety net.

## Guards

### Guard Origin Tracking

`RouteLifecycleNamespace` tracks guard origins via **four `Map` collections** split by origin × phase — `#definitionActivateFactories`, `#externalActivateFactories`, `#definitionDeactivateFactories`, `#externalDeactivateFactories`:

- **Definition guards** — from route config (`canActivate`/`canDeactivate` in a route definition), stored in the `#definition*Factories` Maps
- **External guards** — registered via `getLifecycleApi().addActivateGuard()` / `addDeactivateGuard()`, stored in the `#external*Factories` Maps

Resolution is **external-wins regardless of registration order**: when a route holds both, the compiled slot is the external guard. `clearDefinitionGuards()` (run by `replace()`) clears only the two definition Maps and re-derives the compiled slot from the surviving external guard, so external guards survive route replacement. Four further Maps hold each factory's compiled form beside it under the same origin×type split, which is what makes every re-derivation a READ: clearing a guard is bookkeeping and runs no application code, so neither `replace()`'s swap nor `completeTransition`'s post-leave cleanup can be torn down from inside itself.

### Guards vs Plugins — which mechanism to reach for

|                     | Guards              | Plugins            | subscribeLeave                             |
| ------------------- | ------------------- | ------------------ | ------------------------------------------ |
| When                | Before state change | After state change | Between deactivation and activation guards |
| Can block           | Yes                 | No                 | No                                         |
| Can redirect        | No                  | No                 | No                                         |
| Can transform state | No                  | No                 | No                                         |
| Scope               | Per-route           | Global             | Global                                     |

**`subscribeLeave(listener)`** fires after all deactivation guards pass —
**departure is approved, not committed**: an activation guard can still reject, so
treat the leave as tentative for non-idempotent side effects. Payload:
`{ route, nextRoute, signal }`.

**Async semantics.** Listeners are **awaited** (`Promise.allSettled`) — the only
subscription that blocks the pipeline. A sync throw rejects `navigate()` with that
**original error** — a value that is not an `Error`, or cannot be read, arrives
wrapped in one — and emits `TRANSITION_ERROR`; it is not converted to
`TRANSITION_CANCELLED`, and the first sync throw wins. The exception is a
listener throwing or rejecting with a
`RouterError(TRANSITION_CANCELLED)`: that cancels the navigation — `navigate()`
rejects with the same error, and `TRANSITION_CANCEL` is emitted instead of
`TRANSITION_ERROR`. Neither holds for the error the router ended ANOTHER
navigation with: a listener throwing or rejecting with it was waiting on that
navigation's work, and the navigation fails with `CANNOT_DEACTIVATE`, as a
`canDeactivate` guard holding one does.

The `signal` aborts when the navigation is **cancelled or fails**, and **never** on
success — a listener that captured it still observes `aborted === false` after the
commit.

**`subscribe(listener)`** — `TRANSITION_SUCCESS`, post-commit, fire-and-forget.
Listeners are invoked synchronously; returned promises are not awaited, and a
rejected one is isolated centrally to the same `onListenerError` sink a
synchronous throw flows through, so it does not leak as a Node
`unhandledRejection`. The same isolation covers **raw plugin hooks** and the
handlers of `subscribeChanges` and `subscribeDiagnostic`.

A **synchronous** reentrant navigation from inside a transition listener is
**banned**, a `start()` the router would not refuse as `ALREADY_STARTED`
included, and so is one from an `abort` listener of a navigation's signal while
core cancels that navigation or settles its synchronous failure: those aborts are
counted dispatches too. Deferred navigation is allowed.

A `replace()` from inside a `TRANSITION_SUCCESS` listener commits its
revalidation there, and the event bus announces it once that dispatch returns:
every listener, the caller included, hears the navigation's state and then the
revalidated one, in commit order. A commit equal by value to the announcement
before it is not announced. Past `MAX_DEFERRED_SUCCESS` deferred announcements
in one dispatch, the states committed later are not announced, and the logger
reports it. Nothing deferred is announced once a listener stops the router or a
throw escapes the dispatch.

**`navigateToNotFound()` bypasses plugins and ACTIVATION guards** — plugins see
only `onTransitionSuccess`, and there is nothing to activate at `UNKNOWN_ROUTE`.

### Segment Cleanup After Deactivation

After successful navigation, a deactivated segment's **external** (component-managed) `canDeactivate` guard is automatically cleaned up — the mount/unmount contract: a guard added via `getLifecycleApi().addDeactivateGuard()` is dropped once its component leaves. Only segments that are fully deactivated (not re-activated) are cleared, and only the **external** slot: a **definition** guard from route config survives the leave, so re-entry stays guarded — symmetric with definition `canActivate`, which lives as long as the route is in the tree. Uses `Array.includes()` instead of `Set` — faster for 1-5 elements.

## Dispose Lifecycle

`router.dispose()` — idempotent, safe to call multiple times. Cleanup order:

1. Cancel the in-flight transition — the FSM `CANCEL` action aborts its controller
2. Stop the router (if READY or transitioning)
3. FSM → DISPOSED (terminal state) — **the edge's `update` zeroes the committed pair here**, before plugin teardown, so a `teardown()` reading `getPreviousState()` sees `undefined`
4. Clear event listeners
5. Dispose plugins (remove listeners + call `teardown()`)
6. Clean up remaining router extensions, context claims, and interceptors (per-plugin safety nets)
7. Clear routes + lifecycle guards
8. Clear dependencies
9. Replace mutating methods with `throwDisposed()`

## Clone Router (SSR)

`cloneRouter(router, deps?, opts?)` creates an isolated instance for server-side rendering:

| What              | How cloned                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Route definitions | Extracted via `routeTreeToDefinitions()`, re-built                                                                                                                                                                                                                                                                                                                                                                          |
| Route config      | Shallow-copied (`Object.assign` for each map)                                                                                                                                                                                                                                                                                                                                                                               |
| Options           | Shallow-copied via spread, with four substitutions: the clone builds its own logger config from the source router's live logger, and it takes `urlParamsEncoding`, `limits` and `queryParams` already-resolved from the source rather than re-deriving them from the raw options. The `limits` substitution is restricted to the keys the caller actually passed, so a clone never reports a default the base did not carry |
| Dependencies      | Shallow-copied, then merged with user overrides                                                                                                                                                                                                                                                                                                                                                                             |
| All guards        | Re-registered (both definition and external)                                                                                                                                                                                                                                                                                                                                                                                |
| Plugins           | Re-instantiated (factories re-run)                                                                                                                                                                                                                                                                                                                                                                                          |
| State             | Fresh (no state — must call `start()`)                                                                                                                                                                                                                                                                                                                                                                                      |

Route tree is re-built from definitions (not shared) — each clone has independent tree.

### Cloning semantics

`cloneRouter(router, deps?, opts?)` builds an independent router for per-request
isolation — one base per process, one clone per request. Always constructed fresh
(FSM `IDLE`, no committed state); cloning a disposed router throws.

| Subsystem                      | Clone behavior                                                                                                                                                                                                                    |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Route tree                     | **Rebuilt** from serialized definitions — not shared                                                                                                                                                                              |
| Root path                      | **Carried over**, the one asked for and the one in force, so the clone builds and matches under the same sub-path and `getRootPath()` answers as on the base                                                                      |
| Options                        | Shallow spread with four substitutions: the clone's own logger config, the base's snapshotted `urlParamsEncoding` key, the base's snapshot of `queryParams`, and the base's resolved `limits` restricted to the KEY SET it passed |
| Dependencies                   | **Shallow merge** through `ingestDependencies`, the same door the constructor uses. ⚠ An explicit `undefined` from the caller is ABSENCE, not a removal marker                                                                    |
| Dependency overrides           | `opts.dependencyOverrides` merges over the caller's bag through the same door, before guards and plugins are re-run, so their factories read it                                                                                   |
| Config (codecs / defaults / …) | `Object.assign` shallow — per-route objects **shared by reference**, copied BEFORE guards and plugins so re-run factories see the full config                                                                                     |
| Lifecycle guards               | Re-registered **preserving origin**; effective guard is **external-wins**, so the clone runs the same guard as the base                                                                                                           |
| Plugins                        | Factories re-run — fresh instances, fresh `state.context` claims                                                                                                                                                                  |
| State / FSM / emitter / claims | **Reset** per clone                                                                                                                                                                                                               |

⚠ **The `limits` substitution carries the base's KEY SET, not the whole resolved
bag** — materialising the unset defaults puts `warnListeners: 1000` beside a small
`maxListeners`, a pair `validation-plugin` refuses at install.

**Shared-by-reference is intentional.** A `Map`, class instance or nested object in
`base.dependencies` is the SAME instance in every clone. `structuredClone` is
deliberately not applied — it breaks class instances, functions, singleton pools
and circular refs. Rule: **singletons → `base.dependencies`; per-request mutable
state → the `deps` override** (or `createRequestScope`).

⚠ **Guard-factory closures are shared** — do not capture per-request state in a
guard registered on the base router.

**Not re-applied on the clone:** `extendRouter` / `addInterceptor` called OUTSIDE a
plugin factory. Full reference: `wiki/clone.md`.

**Per-clone footprint** ≈ a fresh `createRouter(routes)` of the same size, because
the clone rebuilds its own tree and matcher precisely so route-CRUD on a clone
never touches the base.

## Boundaries

### Namespace Rules

- Namespaces **never** call each other directly at construction time — all cross-references are wired via dependency-bundle injection in `wireNamespaces()`
- `NavigationNamespace` is the **only** namespace that orchestrates multi-namespace operations (state + routes + eventBus + lifecycle)
- `EventBusNamespace` is the **only** namespace that holds the FSM instance and EventEmitter
- A store is not a namespace — see [Namespaces, stores and doors](#namespaces-stores-and-doors)
- Structural guards remain in namespace folders (`OptionsNamespace`, `PluginsNamespace`). DX validators live in `@real-router/validation-plugin`, registered at check positions and diagnostic kinds

### Route-Name Type Gates

A route name reaches core's tables as a PROPERTY KEY, so `ToPropertyKey` runs
`toString` on anything that is not one — a call into application code, and a
value that answers differently between reads is admitted as one route and
indexed as another. Core does not type-check the name at its doors by default.
A gate is earned, and one rule decides which doors carry one:

> A door gates the name when a **stably-coercing** non-string already does
> damage there — it runs application code as a side effect, it produces an
> object whose own fields disagree, or it ACCEPTS a registration that can then
> never take effect. A door that merely answers what the value's `toString`
> named does not gate: it degrades, and `@real-router/validation-plugin`
> diagnoses it at the call, before any read.

`navigateToDefault` is on the damaging side and gates: an unchecked
`defaultRoute` resolving through `forwardTo` NAVIGATES, so a value that names no
route moves the router — `forwardState` resolves the coerced name to a real
target, so nothing downstream refuses it. Its gate is the only thing between an
unchecked `defaultRoute` and that transition.

The third clause is what separates a door that RETURNS from one that does not.
Degrading means handing back the answer the coercion named, and a door that
returns nothing has no answer to hand back — its only degradation is silence,
which the caller can neither inspect nor act on. A registration door is therefore
on the damaging side without running application code or building an object: the
caller is told nothing, and the thing it believes it installed never runs.

The four `getLifecycleApi` guard doors carry that gate. They share the route-CRUD
wording through `assertRouteNameIsString`; the `@@` prefix rule does not travel
with it, because registering a guard on a system route is a declared capability.

`isActiveRoute`, `forwardState`, `buildNavigationState` and `navigate` are on
the other side, and **no type predicate may be re-introduced on them**. Each
answers, resolves or refuses what a STABLY-coercing value's `toString` named,
which is what degrading means here; the validator throws on every one of them at
zero reads, so a `typeof` in core would restate an answer the opt-in layer
already gives — permanently, on the render path, for a shape TypeScript already
rejects.

⚠ A value that answers differently between reads is outside that criterion. At
`isActiveRoute` a bag whose FIRST read names a route with no `forwardTo` still
answers `true` for a later read's forward target, so the answer belongs to a
read the caller never sees. The criterion governs what a door does with a value
that holds still; the opt-in validator is what refuses one that does not.

⚠ A refusal's SHAPE is not a gate, and the route-CRUD doors are where the two
get confused. The constructor, `add`, `replace`, `remove` and `update` refuse a
non-string name and always have — their always-on reserved-prefix backstop is a
string method, so the value never had anywhere to go. What that backstop
type-checks is its own input, so it can answer in the router's vocabulary and
name the door instead of a private local. No door that ANSWERED starts refusing,
which is the only thing this section governs; the wording it answers with is
`@real-router/validation-plugin`'s, byte for byte, so the two builds report the
same error.

The asymmetry is the design, not a gap: a caller that hands core a non-string
name can see one door answer and another refuse, because the two doors differ in
what the value DOES there, not in how much they distrust it.

### Subsystem Rules (`src/channels`, `src/pipeline`)

- `src/channels` **never** imports a namespace, the engine or the pipeline. Declared query names arrive as DATA (`readonly string[]`, or a `queryNamesOf` accessor), so this directory cannot grow a derivation of its own — the caller derives every list it passes, and owns which view of the declarations each consumer gets. **Lint-enforced** — `eslint.config.mjs` fails the import with that reason
- `src/pipeline` reaches the routes layer only through its `RouteResolver` port, implemented by the router at wiring time. Same inversion, same reason: the module stays pure and mock-testable

`src/channels` is a subsystem rather than a namespace method because the rule has
no owning module, and it imports nothing from the namespaces, the engine or the
pipeline — declared query names arrive as DATA, never as a matcher, enforced by a
`no-restricted-imports` boundary in `packages/core/eslint.config.mjs`. Canon:
[src/channels/CLAUDE.md](src/channels/CLAUDE.md).

**SSR/SSG/hydration helpers live outside core**, in `@real-router/ssr-utils`.
They consume core through its public subpaths only. ⚠ The
`@real-router/core/utils` specifier is live and holds something else entirely —
core's discipline primitives, `putField` / `copyFields` and `adoptThenable` among them.

**Hydration scratchpad** lives there too, and core holds no slot for it:
`hydrateRouter` deposits the parsed state for the duration of its `start()`, and
`completeHydration()` deposits it again for the navigation it makes after the
first render. SSR loader plugins read it through `getHydrationState(router)` —
from their `start` interceptor, and for that navigation from their leave
listener — reusing the parsed value instead of invoking the loader.

### Facade Rules

- Facade **never** contains business logic — only validation + delegation
- Facade validation asks the checks at a named position (`runChecks`) — with no check registered it calls nothing
- All facade methods access internals via `getInternals(this)` — never via direct namespace field access

### API Function Rules

- API functions access internals **only** via `getInternals(router)` WeakMap
- API functions **never** import a namespace class as a value — the one namespace instance they use, `RouteLifecycleNamespace`, reaches them through the `RoutesStore` that `getInternals` hands out
- Nothing else in `src/` imports from `api/` — **lint-enforced**; see [Namespaces, stores and doors](#namespaces-stores-and-doors)
- Each API function returns a frozen or plain object — never exposes `RouterInternals`

## Performance Characteristics

| Optimization                            | Purpose                                                                  |
| --------------------------------------- | ------------------------------------------------------------------------ |
| `nameToIDs()` fast paths (0-4 segments) | Avoids `split()` for most common route depths                            |
| Two-entry transition path cache         | N-1 redundant computations eliminated per navigation                     |
| validation-plugin opt-in                | DX validation via `@real-router/validation-plugin` (skip in production)  |
| Per-router suppressors, split by owner  | One allocation per router; `start()` wraps each promise it returns       |
| Freeze at origin or at publication      | No recursive walk: the commit freezes a state's shell and nothing below  |
| `Array.includes()` for segment cleanup  | Faster than `new Set()` for 1-5 elements                                 |
| FSM `canSend()` — O(1)                  | Cached `#currentTransitions` lookup                                      |
| `createInterceptable()` fast path       | Empty-array check skips iteration when no interceptors                   |
| `canonicalize` fast-path gate: 2 reads  | One fact per side — no caller query bag, no route default on either slot |
| `store.hasAnyForward` — tree-wide gate  | isActiveRoute skips the forwardTo maps when nothing forwards             |
| Lazy event listeners                    | No allocation until first subscription                                   |
| Cached error rejections                 | Pre-allocated `Promise.reject()` for common errors                       |
| Async leave: no-abort on sync path      | AbortController.abort() skipped when all leave listeners are sync        |
| One context bag per navigation          | `NavigationPlan` IS the `NavigationContext` — no second literal          |
| Async leave: `isCurrentNav` scoped      | Closure moved to guards block — not allocated on no-guards path          |

### Measured notes

The hot path is `navigate` and the render-path predicates. Everything here is a
measured trade; the measurements live in the issues and in each site's own
docblock, and are deliberately not restated.

- **Optimistic sync execution** — no AbortController, no async/await and no
  microtask delay on the guard-free, listener-free arc.
- **`hasGuards` is per-TRANSITION, not per-router.** `planPhases` asks whether a
  segment THIS transition walks carries a guard, not whether the router holds one
  anywhere — otherwise one `canActivate` on an admin route arms the full
  cancellation machinery for every public navigation. ⚠ The two branches are
  behaviourally equivalent, so it is pinned by COUNTING controllers
  (`guards-off-path.test.ts`), never by timing.
- **FSM `send()` is table-driven**, and `forceState()` exists nowhere in core —
  locked in two layers by `fsm-state-authority.test.ts`. An invalid transition is
  a table no-op, so the FSM cannot be resurrected out of `IDLE` / `DISPOSED`.
  Deliberate trade (owner decision): a measurable cost on `navigate/*` bought for
  structural determinism.
- **The commit-gate is `when: mayCommit` on the `COMPLETE` edge**, asked from
  `completeTransition` on every arc. It is asked ONCE, **above** the destructive
  post-leave cleanup — a cancelled navigation must not unregister the guard of the
  route the user is staying on. ⚠ That ordering is enforced by the TYPE: the ask
  returns a `CommitPermit` that `clearCanDeactivate` demands, so moving it back
  down is `TS2448` rather than a red test.
- ⚑ **A snapshot verdict is sound only because the window below it is inert.** The
  meta's three flags are read once at the entry, so `completeTransition` reads no
  `opts` field. ⚠ The claim is not "no application code runs in
  `completeTransition`" — the announce below the verdict runs plenty; it is that
  between the ask and the send there is bookkeeping and nothing else. Pinned by
  `commit-window-empty-1719.test.ts`, which counts the caller's getter
  invocations.
- ⚑ **The TABLE evaluates `mayCommit` TWICE** — once inside `canSend`, once inside
  the `send` it permits — so it may only read what cannot change between them. It
  asks `payload.externalSignal`, the signal captured at the entry, never the
  caller's `opts`.
- **Explicit params instead of `...args`** in both dispatch primitives: a rest
  parameter materialises an array per call, and these run several times per
  navigation.
- **Cached error rejections**, a cached `[deactivate, activate]` tuple, reused
  segment arrays, and lazily-created closures on the guard branch only.
- **Empty-channel reuse** — `normalizeChannel(bag, empty)` returns the shared
  frozen singleton the CALLER named, so an empty-params navigation allocates zero
  transient objects.
- **`isActiveRoute`'s `forwardTo` arm is gated tree-wide before per-route.**
  `RoutesStore.hasAnyForward` answers with one boolean load, because the per-route
  gate touches two `Object.create(null)` maps that V8 keeps in dictionary mode
  whatever their size. ⚠ Derived state: a stale `false` switches the arm off
  silently, so the flag moves only alongside `resolvedForwardMap` through
  `adoptForwardState` — a new writer of forward config belongs there, not in a
  second derivation.
- **`canonicalize`'s fast-path gate is TWO facts, one per side** — the CALLER
  brought no query bag, and the ROUTE carries no default on either slot. Between
  them stage ③ and the mode gate are provably identity. ⚠ The two defaults are read
  ABOVE the gate deliberately: they are its route half AND the slow path's first
  input.
- **Options are frozen at construction**, and so are the `limits`,
  `defaultParams` and `defaultSearch` bags the caller passed, which core copies
  one level deep, and the defaults core fills an absent slot with, which every
  router built without that slot shares — so `getOptions()` is safe to return
  directly, and `buildPath`
  options are cached per router instance. ⚠ What lies below core's copies is the
  CALLER's — `queryParams`, which core keeps as the caller's object, and a value
  inside an adopted bag, an array for one — and core writes to none of it, so a
  write there is accepted: the matcher keeps its construction-time snapshot of
  `queryParams`, while `navigateToDefault` reads an array inside `defaultSearch`
  live. The census in `options-ownership-1832.test.ts` owns the door list.
- Fire-and-forget suppressors are split by owner — the navigate family's is
  built once per router, `start()`'s net once per call — and both classify
  through one shared `isExpectedRejection`.

#### Async subscribeLeave overhead

With **0 listeners** the leave arc is not on the hot path at all. With **N sync
listeners** a controller is created and released unaborted, plus a frozen
`LeaveState` and N try/catch. Benchmarks: `navigate/leave-1` / `navigate/leave-3`
in `tests/benchmarks/default.bench.ts`.

---

## Stress Test Coverage

153 stress tests across 47 files in `tests/stress/` validate behavior under extreme conditions (both numbers as reported by `pnpm -F @real-router/core test:stress`, which is the authority — a `*.stress.ts` glob counts top-level files only, which is neither what the runner loads nor what it reports). The suite spans these categories (see `tests/stress/` for the current file set — per-category counts drift, so they are not enumerated here):

| Category              | What they verify                                                            |
| --------------------- | --------------------------------------------------------------------------- |
| Memory & leaks        | Heap stable across thousands of navigations; dispose releases all resources |
| Concurrent navigation | Fire-and-forget storm, AbortController churn, mixed concurrent operations   |
| Guards under load     | Guard execution under load, removal mid-execution, 1000+ error cycles       |
| Route CRUD            | Add/remove/replace under load, atomic replace, 1000+ route trees            |
| Lifecycle             | Rapid start/stop cycles, FSM transition correctness under churn             |
| Edge cases            | Deep forwarding chains, unknown route handling, utility function stress     |
| FSM & Events          | Event depth limits, listener cleanup, FSM state correctness                 |
| Utilities & Helpers   | Hot path utilities, navigator caching, state equality, active route checks  |

## See Also

- [root ARCHITECTURE.md](../../ARCHITECTURE.md) — system-level overview, FSM state diagram, package dependencies
- [INVARIANTS.md](INVARIANTS.md) — property-based test invariants (240+ invariants verified via fast-check)
- [src/utils/fsm/ARCHITECTURE.md](src/utils/fsm/ARCHITECTURE.md) — FSM engine
- [src/utils/event-emitter/ARCHITECTURE.md](src/utils/event-emitter/ARCHITECTURE.md) — event emitter
- [src/engine/ARCHITECTURE.md](src/engine/ARCHITECTURE.md) — routing engine (route tree + Segment Trie matching + query string handling)
