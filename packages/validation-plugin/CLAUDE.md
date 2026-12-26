# @real-router/validation-plugin

> Opt-in runtime validation layer for Real-Router

## Exports

| Export             | Kind     | Description                                                                                                                              |
| ------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `validationPlugin` | function | Plugin factory — pass to `router.usePlugin()`. No runtime arguments; generic over the router's dependency map, normally inferred (#1621) |

## Where core asks this plugin

Core asks every refusal at a check position and raises every report as a diagnostic kind (#2388) — see _The dependency doors, `cloneRouter` and `usePlugin` refuse and report on the channels_, _The guard doors and the event bus refuse and report on the channels_, _`navigateToState`, `setRootPath`, `navigateToDefault` and `start` refuse and report on the channels_, _The render-path doors and the state builders refuse and report on the channels_ and _The route resolver reports on three kinds_ below. The route-CRUD walks are checks at `addRoute:batch`, `replaceRoutes:batch`, `removeRoute:entry` and `updateRoute:entry`.

| Kind                   | Report                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DROPPED_QUERY_KEY`    | `reportDroppedQueryKey` — the mode gate's opt-in diagnostic (#1575); what it reports and why it warns once per route+key is its docblock in `src/validators/state.ts`                                                                                                                                                                                                                                                                                                                                                                  |
| `UNDECLARED_PARAM_KEY` | `reportUndeclaredParamKey` — the undeclared-params-bag diagnostic (#1579, the params half of #1553): a key the route declares NOWHERE — no path slot its URL prints, the root's included, and no query param — stays in `state.params` as app-level data but never reaches the URL, so the state does not round-trip through its own `state.path`. Core keeps the key: dropping it would retire a documented capability, and the predicate cannot tell a typo from `navigate("users", { id })` on a parent whose child declares `:id`. |
| `CODEC_ROUND_TRIP`     | `reportCodecRoundTrip` — the codec round-trip diagnostic (#2905), which reloads a state's path through `PluginApi.matchPath`; what it reloads, compares and reports — a reload that throws included — and that it judges a state before the navigation commits are the docblocks of `roundTripLosses` and `createCodecRoundTripReporter` in `src/validators/state.ts`                                                                                                                                                                  |
| `CODEC_DECLINED`       | Read by `reportCodecRoundTrip` alone, while it reloads a path (#3017); the docblock of `createCodecRoundTripReporter` says for what                                                                                                                                                                                                                                                                                                                                                                                                    |

Which producers raise the first two kinds, and why they differ: gotcha "The two diagnostics answer the predicates differently"; their de-dup scope: "Diagnostic de-dup is per router". ⚠ **Neither of the two says anything about a route that does not exist (#1584)** — core gates both on the route being real, because the declaration registries answer `[]` for a missing route exactly as they do for a route with no declarations, and reporting that would blame the caller's bag for a typo in the ROUTE name.

## Gotchas

### The factory is generic over the dependency map (#1621)

`validationPlugin<D>()` carries the CALLER's dependency map instead of the
`DefaultDependencies` (= `object`) default. `keyof object` is `never`, so a bare
`PluginFactory` types `getDependency` as `(key: never) => never`, and TypeScript
7 — which runs a variance check TS 6 skipped — refuses to assign that where
`PluginFactory<D>` is expected for any `D` with an **index signature**. In
practice `usePlugin(validationPlugin())` stopped compiling for a consumer typing
dependencies as `Record<string, T>`; a map with concrete keys was always fine.

`PluginFactory<never>` is NOT the shorthand here, even though core uses exactly
that for `AnyOptions = Options<never>`: measured, it fails on BOTH compilers,
because this plugin actually reads dependencies. `readRoutes` is generic for
the same reason — otherwise `RoutesApi<D>` does not fit its `RoutesApi<object>`
parameter.

⚠ The same `(): PluginFactory` default is still on the other nine plugin
factories — see #1621 for the list. Anything added here should take the type
parameter from the start.

### Register before start()

`validationPlugin()` must be registered before `router.start()`. Registering after start throws `RouterError("VALIDATION_PLUGIN_AFTER_START")`. That error is not frozen, as no `RouterError` core hands out is (#2775). This is enforced because the retrospective pass needs to run before the router begins navigating.

### One router, one validator (#2349)

A registration on a router the plugin is already installed on throws
`RouterError("VALIDATION_PLUGIN_ALREADY_INSTALLED")`. A second installation
would register every check and kind a second time, so a call that passes would
run each check twice and each report would print once per installation. The
mark is a module-level `WeakSet` of routers: an installation adds its router,
and `teardown` and a retrospective pass that throws take it out, so the router
accepts an installation again after either.

⚠ **A clone needs no installation of its own.** `cloneRouter` re-runs the base's
plugin factories, so a clone arrives validated; calling `usePlugin` on it is the
shape this refuses, and the message says so. The SSR per-request clone is the
common case.

⚠ **Two copies of this package on one router are not refused.** Each copy
holds a set of its own, so a bundle that carries the package twice and installs
both copies on one router runs every check and prints every report twice.

### `undefined` path is allowed in `validateStartArgs`

`validateStartArgs(undefined)` does not throw. This is intentional: the plugin registers it at `start:entry`, which core asks **before** the interceptor pipeline runs. `browser-plugin` injects `window.location` via `addInterceptor("start", ...)`, which wraps the internal `start()` call — **after** that check. If `undefined` were rejected, `router.start()` without an argument would fail when `browser-plugin` is installed.

### Unsafe path-param value rejection (#934 / #942)

The path-bag value walk (registered as a check at each door since #2388) and `validateStartArgs` reject param **values** and start paths that cannot safely round-trip through a URL path — these are silently accepted by bare core (validator-opt-in):

| Input                                                        | Bare core (no plugin)                                                                                                                     | With plugin                                                              |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Symbol / BigInt param value (`{ id: Symbol() }`)             | path-param: silent corruption (raw Symbol in `state.params`, non-round-tripping path); query-param: raw `TypeError` from `String(symbol)` | actionable `TypeError` naming the key: `param "id" cannot be a symbol …` |
| Control char in a param value or start path (NUL / C0 / DEL) | percent-encoded into `state.path` (`%00`, `%01`) — a valid-but-unreadable URL                                                             | `TypeError("… must not contain control characters …")`                   |

Value inspection is **own-property only** (mirrors `isParams`) and runs before the generic shape check so the message pinpoints the offending value rather than reporting the generic "params must be a plain object".

### Retrospective rollback on failure

If the retrospective pass throws (e.g., on a `defaultRoute` that names no route), the router leaves the installation mark before the error propagates, and nothing is registered: the checks and kinds are registered after the pass. ⚠ A **dotted route name** is not among the throws this pass can produce (#1763). `createRouter`, `add` and `replace` each refuse a definition whose own `name` carries a dot — with core's one message, `assertNoDottedRouteName`'s in `engine/validation/route-name.ts` — so the failure lands before any plugin exists and a second check here would be unreachable. The router is left in a clean state — no partial validation active. The error surfaces at the `usePlugin()` call site.

### The two diagnostics answer the predicates differently — on purpose (#1581)

`reportDroppedQueryKey` fires from every producer that REACHES the mode gate —
`buildPath` and `canNavigateTo` always do. ⚠ `isActiveRoute` is the exception and
it matters, because it is the predicate a `<Link>` runs on every render: the sink
is read inside `canonicalize`'s slow path, and the arm for a route unrelated to
the active one answers above it. So the nav item you are NOT on raises nothing,
which is most of them. `dropped-query-key.test.ts` owns both arms.

`reportUndeclaredParamKey` fires only from the **committing** producers —
`navigate`, `navigateToDefault` and `buildNavigationState` — and every
predicate stays silent. Both are correct, and the discriminator is whether
anything was LOST:

- the mode gate DROPPED the key, so the URL `buildPath` just returned is missing
  what the caller asked for — the warning is about the answer already handed
  back, and it is exactly the broken call that pays for it;
- the undeclared-param key is KEPT in `state.params`; nothing is wrong with the
  answer, the advice is about a state you are about to commit, and a predicate
  commits nothing.

⚠ The message names the route and the key and **not** the producer. That is a
settled decision, not an omission: de-dup is per route+key, so three producers
hitting the same pair raise ONE warning, and naming a producer would name
whichever ran first while the others with the identical defect went unmentioned.

### The retired single-bag spelling is reported at two doors, not four (#2238)

A declared QUERY name carrying a value in the `params` bag is reported at
`buildPath` and `isActiveRoute`. The other two doors already answer on their own:
`navigate` throws a `TypeError` and `canNavigateTo` returns `false`.

⚑ **The report is a diagnostic kind per door, `BUILD_PATH` and
`IS_ACTIVE_ROUTE`**, raised after the door's `:entry` checks. One reporter
handles both, so a route and key warn once across the two doors.

⚠ **The silence it closes is that of a direct caller of the two doors.** A
`<Link>` is not silent: its href comes from the resolving door, which refuses
the key, so it renders none and logs why, and its click throws from
`router.navigate`. A caller that prints `router.buildPath()` into markup of its
own gets a URL without the key, and only this report says so.

⚠ **A warning, not a throw**, because neither door has an error channel — one
returns a string, the other a boolean — and #2124 measured that wiring core's
guard here changes an ANSWER rather than revealing a silence.

⚠ **The predicate is core's `findMisChanneledKey`, re-exported on
`@real-router/core/validation`, never a copy.** Its carve-outs are the drift
surface: `undefined` is the removal marker, and a name owning a path slot
(`/items/:id?id`) is absent from `queryNames` by construction.

### Diagnostic de-dup is per router, not per process (#1583)

Both diagnostics warn once per `route + key` — the gate runs on every navigation
and every `matchPath`, so an un-deduped warning would flood a dev console the
moment a route is revisited.

That cache lives in the **reporter** the plugin builds once per registration,
i.e. once per router. A module-level `Set` — one per
PROCESS — points every consequence the wrong way for a dev-time signal:

- a second router, including a `cloneRouter` per-request clone under SSR/SSG,
  never warns for a pair the first one already reported, so the diagnostic fires
  for request #1 and stays silent for the life of the process;
- `teardown()` does not clear it, so re-registering the plugin buys silence;
- nothing evicts, so it grows without bound.

It is also why this package exports no `reset*` seam: a test seam compensating
for the design is the design's own bug report.

`tests/functional/no-module-level-cache.test.ts` scans `src/` and fails on a
regression — the shape recurred once already (#1579 copied #1575's module-level
`Set` a release later), which is why the guard is a scan rather than two fixed
call sites. It flags only ACCUMULATING state: a frozen lookup table is fine, and
so is a `WeakMap` or a `WeakSet` keyed by an object, which evicts with its key.

### The reports go to the router's logger (#2975)

`reportDroppedQueryKey`, `reportUndeclaredParamKey` and `reportMisChanneledKey`
write `logger.warn` under the context `router` through the logger their factory
takes — `PluginApi.logger`, as `createCodecRoundTripReporter` takes it — so the
router's `logger` option, its `level` and its `callback`, applies to them. Core's
logger prints `[router] message`, so a message carries no head of its own.
`tests/functional/router-logger-sink-2975.test.ts` holds a cell per reporter.

### A check refuses an argument it cannot read (#3240)

A check that reads an object the caller passed reads it inside a boundary, and a
read that throws — a getter, a `Proxy` trap, a revoked proxy — is refused as this
plugin's `TypeError`, synchronously, with what the read threw as `cause`:
`[router.navigate] options cannot be read`, say.
`tests/functional/unreadable-argument-3240.test.ts` names the refusal check by
check and compares every door it drives with bare core.

⚠ **A new check that reads the caller's object takes the same boundary.** The
comparison drives the doors that file lists, so a check at any other door goes
unheld until it gains a row.

### A params value is refused by its key

A params bag that is a plain object, refused for one of its values — `NaN`,
`Infinity`, a function, a class instance, a cycle — is refused naming the key
and what the value is: `[router.navigate] param "id" is NaN — use a string, …`.
`findParamsDefect` judges each value with `isParams` on a bag of that key alone,
so `isParams` stays the one rule. A bag no single key accounts for, and one whose
read throws, keeps the shape message.
`tests/functional/params-value-refusal-names-key.test.ts` drives each refusal
that `isParams` decides, `isState`'s included.

⚠ **A new refusal that `isParams` decides takes `findParamsDefect` too.** The
test drives the doors it lists, so a refusal at any other door goes unheld until
it gains a row.

### The `navigate` family refuses through checks (#2388)

`navigate` and `canNavigateTo` register their argument refusals as checks at
four positions — `navigate:entry` / `navigate:params` and the two
`canNavigateTo` twins. Which suite holds each call is the `REGISTRATION_OWNER`
table of `validator-boundary-authority-2322.test.ts`, and deleting a core
`runChecks` at any of the four reddens a plugin suite outside that authority.

⚠ **`navigate`'s ENTRY still refuses SYNCHRONOUSLY**, from a method whose
declared return is a promise. That is the facade's own shape for programmer
error (#1572), not something the channel introduced.

⚠ **The pipeline below `navigate` asks a position of its own.**
`buildNavigateState` asks `navigate:state` about the name and params it builds
the state from, the defaults a `navigateToDefault` callback returns included,
and the check there runs `validateStateBuilderArgs`.

### The printers' value walks are checks (#2388)

`buildPath` and `buildPathResolved` register their path-bag VALUE walk with
`PluginApi.addCheck(…)`, at `buildPath:params` / `buildPathResolved:params`;
`check-channel-consumer-2388.test.ts` owns every arm plus the bare-core controls.

⚑ **The position is what core BUILT, which is why these refusals went first.** A
check there receives `ownParams`, the copy that printer prints the path from
(#2134); no interceptor can reach it, because at the call boundary that object
does not exist yet.

⚠ **Two positions, not one shared by both printers.** They are reached
independently — the href door runs the forward chain itself and lands on the
resolved one — so a shared position would make a refusal name a call that did not
happen.

⚠ **The SHAPE half is a check at each printer's `:entry` position, and that
asymmetry is load-bearing.** `validateNavigateParamsShape` must judge the
caller's bag, not core's copy — a copy launders every shape it exists to
refuse — so `buildPath:entry` and `buildPathResolved:entry` hand it the
caller's values, and only the value walk gets the copy.

⚠ **`teardown` must remove the registration**, or a torn-down plugin keeps
refusing.

### The dependency doors, `cloneRouter` and `usePlugin` refuse and report on the channels (#2388)

Each refusal of `getDependenciesApi`, `cloneRouter` and `usePlugin` is a check —
at the door's `:entry` position for the caller's arguments, at
`getDependency:value` for the value core read, at `usePlugin:plugin` for the
object a factory returned, and at `setDependency:count` /
`setDependencies:count` / `usePlugin:count` for the count before a new key or
before the call's first factory — and each report is a diagnostic kind.
`validator-boundary-authority-2322.test.ts` names, call by call, the file that
reds without it.

⚠ **No check of this plugin stands at `usePlugin:entry`.** A plugin of the
monorepo refuses its own second registration (#2974), so this plugin does not
look for a factory an earlier call registered;
`tests/functional/integration/plugin-lifecycle.test.ts` holds a repeat it lets
through.

⚑ **One count, two halves.** `validateDependencyLimit` and
`validatePluginLimit` refuse at the count positions, and
`reportDependencyCount` and `validatePluginCountThresholds` log the `warn` /
`error` thresholds from the count kinds. Core asks the count position before it
raises the count kind, so a write or call the limit refuses reports nothing.

⚠ **A `usePlugin` call refused once a factory has run has reported its count.**
`USE_PLUGIN_COUNT` is raised after the count and entry checks pass and before
the first factory, so a refusal at `usePlugin:plugin`, or a factory that throws,
follows the report.

⚠ **The per-key refusal of `setAll` fires only on an exotic call.**
`validateDependencyBatchLimit` refuses, before core writes a key, every bag
whose keys would cross the limit. Past it, `setDependencies:count` refuses only
when the record or the bag changes between that limit and core's walk — a
`Proxy` whose `ownKeys` answers one key longer on each call, for one.

### The guard doors and the event bus refuse and report on the channels (#2388)

Each refusal of the guard doors is a check — at `addActivateGuard:entry` /
`addDeactivateGuard:entry` for the caller's arguments, and at
`canActivate:count` / `canDeactivate:count` for the count before a new slot —
and each report is a diagnostic kind: the count, an overwrite, a guard's
non-boolean answer, a thenable the synchronous ask meets, and the listener
count of `subscribe`, `addEventListener` and a plugin's hooks.
`validator-boundary-authority-2322.test.ts` names, call by call, the file that
reds without it.

⚑ **One count, two halves, as for the plugins.** `validateHandlerLimit` refuses
at the count position, and `validateLifecycleCountThresholds` logs the `warn` /
`error` thresholds from the count kind. Core asks the count position before it
raises the count kind, so a guard the limit refuses reports nothing, and
`add`, `update` and `replace` ask the position before they write a route.

⚠ **`addEventListener`'s arguments are core's alone.** Core refuses an unknown
event name and a non-function callback on every router, so this plugin keeps no
copy, and both texts are the same with it installed and without it.

### `navigateToState`, `setRootPath`, `navigateToDefault` and `start` refuse and report on the channels (#2388)

Each refusal of these doors is a check — at `navigateToState:entry`,
`setRootPath:entry`, `navigateToDefault:entry` and `start:entry` for the
caller's arguments, and at `navigateToDefault:route` for the name a
`defaultRoute` callback returned — and the report of a defaults bag mutated
after `createRouter()` (#2148) is the `NAVIGATE_TO_DEFAULT` kind.
`validator-boundary-authority-2322.test.ts` names, call by call, the file that
reds without it.

⚑ **The report follows the entry checks.** Core raises `NAVIGATE_TO_DEFAULT`
after `navigateToDefault:entry` and before it resolves the defaults, so a call
the entry refuses reports nothing and the warning waits for the first call that
passes; a name the callback returns is refused after the report.

⚠ **An omitted options bag is judged as the empty one, and `null` as itself.**
Core hands both entry positions the caller's value, `undefined` included, so
the checks substitute the empty bag for `undefined` alone, and `null` stays
refused at both doors.

### The render-path doors and the state builders refuse and report on the channels (#2388)

The argument checks of `buildPath`, `buildPathResolved`, `isActiveRoute`,
`areStatesEqual`, `shouldUpdateNode` and `matchPath` stand at each door's
`:entry` position, which receives the caller's arguments. Three positions judge
what core builds a state from: `matchPath:decoded` the params a route's
`decodeParams` returned, `makeState:state` `makeState`'s arguments with core's
copy of the params, and `navigate:state` the name and params the navigation
pipeline builds its state from. The report of _The retired single-bag spelling_
above is the `BUILD_PATH` and `IS_ACTIVE_ROUTE` kinds.
`validator-boundary-authority-2322.test.ts` names, call by call, the file that
reds without it.

⚑ **The report follows the entry checks.** Core raises each door's kind after
its `:entry` position, so a call the entry refuses reports nothing and the
warning waits for the first call that passes. `buildPath`'s value walk at
`buildPath:params` comes after the report, so a call that carries a
mis-channelled key and a value the walk refuses warns and then throws.

⚠ **Core asks the listener count before it raises either kind**, so a router
with no listener of the kind builds no argument list for it on the render path.

⚠ **A report handler's throw stays inside the emitter.** The emitter logs it
through `logger.error`, and the door answers as it would without the report —
unless `console.error` throws too: that error then leaves the door as the
handler's throw would.

### The route resolver reports on three kinds (#2388)

The reports of _Where core asks this plugin_ above are the
`DROPPED_QUERY_KEY`, `UNDECLARED_PARAM_KEY` and `CODEC_ROUND_TRIP` kinds, and
the plugin subscribes to each. `validator-boundary-authority-2322.test.ts`
names, call by call, the file that reds without it. `CODEC_DECLINED` is
`matchPath`'s own kind, not the resolver's: a codec's `noMatch()` raises it.

⚠ **Absence is still the gate.** The route resolver's three sinks answer
`undefined` while their kind has no listener, so a router without one walks no
caller's bag for an undeclared key and looks up no codec for the round-trip
report.

⚠ A report handler's throw stays inside the emitter, as for the render-path
kinds above.

When `console.error` throws too, its error takes the handler's place: the
printers, the builders and `matchPath` throw it, the navigations reject with
it, `replace()` throws it and keeps the state on its old path, and
`isActiveRoute` on the active route and `canNavigateTo` catch it and answer
`false`.

### Cross-field `Options` validation

`validateOptions` + the retrospective pass diagnose combinations that individual field checks cannot catch:

| Combination                                                                   | Behavior                                                                                      | Location                                                                                                    |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `limits.warnListeners > limits.maxListeners` (and `maxListeners > 0`)         | `throw RangeError`                                                                            | `validators/options.ts::validateLimits`                                                                     |
| Static `defaultRoute: "<name>"` that does not exist in the route tree         | `throw Error` with `[validation-plugin]` prefix                                               | Retrospective pass (`validationPlugin.ts`)                                                                  |
| `DefaultRouteCallback` returning a name that does not exist in the route tree | `throw Error` with `[router.navigateToDefault]` prefix; `navigateToDefault()` rejects with it | Check at `navigateToDefault:route`, which core asks in `resolveDefault()` when `defaultRoute` is a callback |

Callbacks are intentionally **not** probed at registration time — their return value depends on dependencies that may not be set yet. The check in `resolveDefault()` catches bad return values on the first actual use.

**Logger config is not validated by this plugin.** The Router constructor consumes `options.logger` (it builds the router's own `RouterLogger` from it) and strips the key before options are stored (#724), so the retrospective pass — which reads the stored, logger-stripped options — never sees it. Logger config (`level` incl. `"none"`, `callback`, `callbackIgnoresLevel`) is therefore validated solely by core's `assertLoggerConfig` guard at construction, the only place the input exists (#789).

### `navigateToDefault()` Promise contract

`navigateToDefault()` is declared `Promise<State>` but is not `async`. Synchronous exceptions from `deps.resolveDefault()` — a callback that throws or answers a thenable, or a check at `navigateToDefault:route` that refuses a callback's return — are caught and converted to `Promise.reject` so callers can uniformly handle errors via `.catch()` / `await`.

⚠ The entry refusals are not among them: a check at `navigateToDefault:entry` throws synchronously, as one at `navigate:entry` does.

### Reaches the engine only through `@real-router/core` (#1301)

The plugin does **not** import core's routing engine (`packages/core/src/engine/`) directly. `validateRoute` (the batch route/path validator — no matcher equivalent) comes from the `@real-router/core/validation` subpath; the route validators ask existence, and the paths from the root path down to a route, by walking `PluginApi.getTree()` (a `RouteLookup`, threaded into `validateRoutes` → `validateForwardToTargets`), and the retrospective pass reads the same two answers from that lookup. A batch route is not in the table yet, so its paths come from its definition, below those of the parent it joins. Every forward check reads both ends from such paths through `missingForwardParams`, which takes the params with `buildParamMeta`, from the same subpath: both ends are read by core's grammar (#2569). The codec diagnostic asks `printsNoQueryKey`, from the same subpath, whether the query format prints a key for the value an encoder leaves (#3037). The async checks at `add`, `replace`, `update` and in the retrospective pass ask `isAsyncFunction`, from the same subpath, whether a callback is async — the predicate core's own `forwardTo` check calls (#2398). The `RouteTree` type comes from core. This keeps core the sole consumer of the routing engine. `tests/functional/engine-boundary-1301.test.ts` resolves every import in `src/` and fails on one that reaches `packages/core/` other than through a subpath core's `exports` publishes.

⚠ Those answers describe the registered table, which is what an `add` batch joins. A `replace` batch discards it, so `emptyTable` hands the same route validators the root path and no route (#2562) — judged against the registered table, a batch that keeps a route is refused as a duplicate.

⚠ **A forward check asks what a route's URL carries, which is not what `PluginApi.getUrlParams` lists (#2570).** A URL starts with the root path, whose params `getUrlParams` leaves out, and carries a splat only as its last segment, while `getUrlParams` lists the splat of a route above too. A `~` path starts its URL over.

### A message names a door that can reach it, and a walk says so (#2457)

Every `[router.<door>]` head in `src/` is checked against the doors that can
actually reach it, by `tests/functional/prefix-reachability-authority-2457.test.ts`.
The door comes from two places, none of them a list: an `addCheck("<door>:<slot>")`
position, or a `methodName` the caller hands down for a helper serving several
doors.

⚑ The register holds the two published names (`[cloneRouter]`, `[validation-plugin]`) and nothing else: a refusal no caller input can reach takes O-1's `Internal error (please report): ` marker rather than a bracketed head (#2487). "Both batch doors report `addRoute`" needs no entry either — the shared helper is reached from both batch positions, so the rule admits it unaided.

⚑ **A function is keyed by its declaration, and the TypeScript checker resolves
each call (#2545).** A name — even qualified by its file — merges two declarations
that share it: two object-literal methods, a function and a method, two nested
helpers, each reached from a different door. Through the checker a call follows
lexical scope, an import through the `type-guards` barrel, and a method to the
object or class that declares it, so no form of the collision is left for a key to
separate. The real tree's collisions are inert today, so synthetic cells hold
the key.

`route-door-prefix-2399.test.ts` stays beside it and answers a different question —
what a caller SEES, driven end to end. Its reach is the sixteen refusals it drives:
measured, flipping the door on a route-CRUD message it does not drive left the
whole suite green.

### Core's limit defaults live in ONE place here (#1879)

`helpers.ts` declares `CORE_LIMIT_DEFAULTS`, and every reader takes its fallback from it, as a `?? …` in `validationPlugin.ts`; the validators take the limit as a required argument. Core keeps `DEFAULT_LIMITS` internal, so this is a copy by decision, not by accident.

Two things keep it honest, and they answer different questions. `Readonly<LimitsConfig>` — core's own interface — is what a **key** added in core hits, as a TS2741 here and in `LIMIT_BOUNDS`. `tests/functional/limit-defaults-authority-1879.test.ts` is what a **value** hits: it reads the resolved bag off a router built with no `limits` and compares it with the copy it reads off `helpers.ts`'s syntax tree, so the core side is what core enforces rather than what any file says. The same file scans `src/` for a re-inlined literal, which is what stops the eight-copies shape coming back.

### Every declared limit is OPT-IN — except the listener pair, which bare core enforces

`LimitsConfig` declares five: `maxDependencies`, `maxPlugins`, `maxListeners`,
`warnListeners`, `maxLifecycleHandlers`. Core resolves all five in `createLimits`;
`maxDependencies`, `maxPlugins` and `maxLifecycleHandlers` are enforced only by this
plugin. That is a decision, not a gap: a limit is not critical validation, and its
absence breaks nothing — it is a diagnostic for an application that has grown a shape
worth hearing about.

⚠ **The listener pair is enforced by bare core.** `wireLimits` hands `maxListeners` /
`warnListeners` to the event bus's `EventEmitter`, which throws at the cap
(`Listener limit (N) reached for "<event>"`) and warns at `warnListeners`;
`packages/core/tests/functional/limits.test.ts` pins both on a router without this
plugin. With the plugin installed, its report on `LISTENER_COUNT` adds
warn/error thresholds below that cap — the cap itself stays core's.

⚠ **`RouteLifecycleNamespace.preflightHandlerLimit` reads as core enforcement and is
not.** It lives in core and is called from core's route-CRUD prepare phase — and asks a guard
type's count position only when a check stands there, which its own docblock states ("A
no-op for a type with no check at its count position").

So the shape to copy when a limit needs a better position — pre-flight instead of mid-loop,
say — is `preflightHandlerLimit`: core may own the PROJECTION and the call site while the
plugin owns the VERDICT. Moving a limit's enforcement into bare core would be a different
product, not a bug fix.

⚑ **`setDependencies` is the worked example (#2253).** Its limit is asked by
`validateDependencyBatchLimit`, registered at `setDependencies:entry` beside
`validateDependenciesObject` — the position core asks once, before it writes a key, so a
refusal there leaves the record as it was.
`PluginApi.getDependencyKeys()` plus `getResolvedLimits()` give it what it needs to
project (#2382). The per-key count stays too. Its report on `SET_DEPENDENCIES_COUNT`
logs the advisory `warn` / `error` thresholds as the store grows, which a projection
cannot place without replaying the batch. Its check at `setDependencies:count` refuses
only the exotic call described under _The dependency doors, `cloneRouter` and `usePlugin` refuse and report on the channels_.

⚠ A limit core owns and `LIMIT_BOUNDS` does not is not a missing check — `validateLimits` rejects it as `unknown limit`, the `plugin ⊇ core` false-reject of #1224 / #1225. That is why the bounds table is keyed by core's type and not by its own literals.

## See Also

- [ARCHITECTURE.md](ARCHITECTURE.md) — Source structure, data flow, design decisions
- [packages/core/CLAUDE.md](../core/CLAUDE.md) — How core asks this plugin to refuse or report: check positions and diagnostic kinds
