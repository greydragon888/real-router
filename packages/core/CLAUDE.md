# @real-router/core

> **How to read this file.** It states what holds TODAY and points at the thing
> that enforces it. It carries no history: why a rule looks the way it does lives
> in the issue, the changeset and `IMPLEMENTATION_NOTES.md`, and a second copy
> here would go stale on its own schedule while sitting next to the code. It also
> carries as few numbers as possible — a count written twice rots twice, so where
> a test owns one, the test is named instead.

**One subject, one owner.** This file keeps what every core task needs: the
always-on guards, the input contract, the traps and the conventions. Everything
that describes STRUCTURE or a single subsystem lives with that subsystem and
loads only when you read files there.

| looking for                                                            | it lives in                                                                                  |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| namespaces, FSM edges, pipeline, plugins, guards, cloning, performance | [ARCHITECTURE.md](ARCHITECTURE.md)                                                           |
| per-entry-point invariants, the four sides of the input rule           | [INVARIANTS.md](INVARIANTS.md)                                                               |
| public API surface, `getNavigator`, promise semantics                  | the wiki; [README.md](README.md) links each page                                             |
| route table, CRUD during navigation, `subscribeChanges`                | [src/namespaces/RoutesNamespace/CLAUDE.md](src/namespaces/RoutesNamespace/CLAUDE.md)         |
| transition pipeline, cancellation                                      | [src/namespaces/NavigationNamespace/CLAUDE.md](src/namespaces/NavigationNamespace/CLAUDE.md) |
| `canonicalize` / `buildURL` / `materialize`                            | [src/pipeline/CLAUDE.md](src/pipeline/CLAUDE.md)                                             |
| channel correctness, the mode gate                                     | [src/channels/CLAUDE.md](src/channels/CLAUDE.md)                                             |
| matcher, trie, query engine                                            | [src/engine/CLAUDE.md](src/engine/CLAUDE.md)                                                 |
| **which doors exist, and who reaches them**                            | [tests/functional/door-census/](tests/functional/door-census/README.md)                      |

⚑ **Before arguing from "nobody calls this" or "that is not a door", read the
census.** Its tests DERIVE the door set rather than listing it, and the README's
"What each file owns" table — which `readme.test.ts` holds against the folder —
names the question each one answers. The README also states the definition of
a door in use and names the two axes it deliberately leaves to other
authorities. Every hand-written answer to these questions in this repository
has been wrong at least once; the derivation is green or it is red.

## Invariant Guards (always active, no plugin required)

Twelve, and the criterion for another is **(a)** silent corruption or **(b)** a
deferred crash in a user-facing API. (The count is written as a cardinal, not an
ordinal naming "the next one": an ordinal adds a second edit to every addition.)

The wiki's [validation-plugin § 6](https://github.com/greydragon888/real-router/wiki/validation-plugin#6-core-invariant-guards)
describes the same members for users, so a guard added or removed here is added
or removed there too.

- **`subscribe(listener)`** — `typeof listener === "function"`, so a non-function
  cannot reach the emitter and crash on the next navigation. `subscribeLeave`
  validates the same way, without the `@real-router/rx` hint.
- **`RoutesApi.subscribeChanges(handler)`** — `typeof handler === "function"`
  (#2246). The SAME emitter as the two above, reached on an internal-only
  `TREE_CHANGED` key — tree mutations, not transitions — with the same isolation,
  so an unguarded non-function registers cleanly, hands back a working
  `Unsubscribe`, and logs on every structural mutation for the life of the router
  while the mutation itself reports success. No rx hint either, and for a sharper
  reason than `subscribeLeave`'s: rx exposes the Observable pattern for
  transitions, and a tree change is not one.
- **`navigateToNotFound(path)`** — `typeof path === "string"`. ⚑ **Nothing commits
  before the start navigation begins, and that is the WINDOW's rule rather than this
  primitive's**: there the call is refused, because a 404 landing in that window
  is a phantom the boot overwrites a tick later. A `navigateToNotFound` from a
  guard OF the start navigation still commits — it aborts that navigation first.
  The window covers the navigate family too, held by two mechanisms rather than a
  predicate: a counted dispatch (`#assertNotReentrant`) and the table itself,
  since neither `NAVIGATE` nor `SYSTEM_COMMIT` is declared on `STARTING`. The
  refusal sites name the phase, because a bare `NOT_STARTED` reads as "you forgot
  to call `start()`" to a caller who is inside `start()`.
- **`start(path)`** — `typeof path === "string"`, AFTER the interceptor chain, so
  a browser-plugin's location injection still wins. Turns a cryptic `codePointAt`
  crash into `[router.start] path must be a string`.
- **`claimContextNamespace(namespace)`** — throws
  `CONTEXT_NAMESPACE_ALREADY_CLAIMED` on a second claim, `TypeError` on a
  non-string or empty namespace. `claim.write` goes through `putField`, so a
  namespace lands as a genuine own key whatever the prototype chain says. The
  record stores the CLAIM, and both `write` and `release` verify they are still
  the holder, so a released claim is inert rather than acting on whoever
  re-claimed the namespace after it (#2059 / #1929). Writing a namespace you do
  not hold is still possible through the documented `state.context[ns] = value`
  escape hatch — the claim was never the only door, only the owned one.
- **`addEventListener(eventName, cb)`** — refuses both arguments. The name is
  checked against the set the emitter can dispatch (#1888); the callback against
  `typeof` (#2088), because the emitter stores whatever it is handed and isolates
  the call, so a non-function logs `cb is not a function` on every emit of that
  event for the life of the router — a registration that reported success and
  never works. Core is the only tier that refuses either, so both texts are the
  same with `@real-router/validation-plugin` installed and without it;
  `invalid-event-name-1888.test.ts` and `observable/addEventListener.test.ts`
  hold them.
- **`addInterceptor(method, fn)`** — refuses both arguments (#2088), because the
  door meets BOTH halves of the criterion at once: a name no seam reads registers
  cleanly, never fires and hands back a working `Unsubscribe` (a), and a
  non-function is admitted here and thrown from whichever navigation reaches the
  seam first (b). Membership is asked of `SEAM` in `internals.ts` — the object the
  `create*Interceptable` call sites take their own names from, so the set that
  decides is the set that acts. `satisfies { [K in keyof
InterceptableMethodMap]: K }` ties it to the type in both directions: a seam
  added to the map fails the object to compile, and a value drifting from its key
  is an error rather than a silent alias. ⚠ Nothing COERCES the name — `hasOwn`
  performs `ToPropertyKey`, and the message renders a non-string by its type
  rather than through `String()`, so neither half runs the caller's `toString`.
- **`addCheck(position, check)`** — refuses both arguments (#2388), by criterion
  **(a)** and for the reason its `addInterceptor` sibling gives: a position no
  call site reads registers cleanly, never fires and hands back a working
  `Unsubscribe`. Membership is asked of `POSITION` in `internals.ts`, tied to
  `CheckPositionMap` by `satisfies` in both directions, and neither half coerces
  the name. ⚑ The channel is REFUSAL-ONLY — a check may throw and may do nothing
  else — which is what separates it from a seam: measured, no shipped interceptor
  refuses and no validator refusal replaces an argument. A check that returns a
  thenable refuses its door instead; `CheckFn`'s docblock owns why (#2836).
- **`addActivateGuard("")` / `addDeactivateGuard("")`** — refuse the root node
  (#2895), by criterion **(a)**: the root is no segment, so no transition
  activates or deactivates it, and a guard there would register cleanly and
  never run. `removeActivateGuard("")` / `removeDeactivateGuard("")` stay
  accepted: they clear the external lane, which never holds a guard on `""`.
- **`extendRouter(extensions)`** — the argument must be a plain object (#2243).
  Criterion **(a)**, and the refused write lands on the router ITSELF rather than
  in an internal registry: own enumerable keys are copied onto the live router,
  and a string's are `"0"`, `"1"`, … — names a router does not hold, so the
  loop assigns them. The predicate is `isPlainBag`, shared with the dependency
  door, so `Object.create(null)` is admitted at both and an array at neither.
- **`createRouter(routes, { defaultRoute })`** — a string names a route of
  `routes`, or the call throws (#3516), by criterion **(b)**: otherwise the
  failure waits for `navigateToDefault()`, and core logs nothing for a call
  nobody awaits. It is judged there and nowhere else. `navigateToDefault()`
  meets a route that has left the table since, and asks a callback on every
  call; a clone takes the base's default as it is.
- **channel guard** — `params ∩ queryNames(name) ≠ ∅`: a key the route declares as
  a **query** param supplied in the **path** bag. A **detector, never a
  normaliser**, with two positions and deliberately different reactions:
  - **P3 — `navigateToState` REJECTS** (`WRONG_CHANNEL`): rejected promise plus
    `TRANSITION_ERROR`, mirroring the `ROUTE_NOT_FOUND` guard beside it, because
    URL plugins call it from popstate handlers and a new sync throw would change
    an existing method's failure shape. `start()` commits through the same
    primitive, so the guard sits on every start including SSR hydration.
  - **P1 — `navigate` / `makeState` / `buildNavigationState` THROW** a
    `TypeError`, synchronously, on the caller's RAW argument. This is an
    argument-shape defect at the API boundary; rejecting would let a `.catch()`
    written for navigation failures swallow a programming error.
  - `undefined`-blind **by VALUE** — an `undefined`-valued key is the documented
    removal marker, not a mis-channel; inherits the `/items/:id?id` carve-out from
    `getQueryParams`; short-circuits on a route with no query declarations; and
    **never becomes the thing that throws** — an accessor-backed bag whose read
    throws is left to the consumer that actually needed the value.
  - ⚠ An **absent BAG** is a separate fact from an absent value, and both spellings
    count: `undefined` and `null`. `navigate(name, null)` is supported runtime
    input while the signature admits neither, so the predicate tests for it
    explicitly — without that arm `Object.hasOwn` performs `ToObject` and the
    guard becomes the thing that throws (#1822). The rule is not the guard's
    alone — `normalizeChannel` carries it for `buildPath` and `isActiveRoute`,
    which reach it without passing the guard, and `adoptForeignBag` for a State
    handed in from outside. INVARIANTS "Supported input shapes" #5 owns the rule
    and names what guards it.
  - ⚠ It does **not** run on the predicates, and the reason is the ANSWER rather
    than the cost. `buildPath` prints exactly what the caller's bag means and
    `isActiveRoute` judges the location that bag builds, so a declared query name
    carrying a value there is not a silence to break: wiring the guard reddens the
    location-predicate pin in `tests/functional/utils.test.ts`, and a location
    predicate answering `false` for the URL the user is already on breaks
    `<Link hash>` (#1978).
  - ⚠ Cost is NOT what keeps it out. Wired at both doors, the guard costs
    nanoseconds per call — negligible in a frame even at a hundred `<Link>`s —
    and `benchmarks/seam-rig/README.md` ("What was recorded, 2026-09-10") holds
    the per-arm figures, so the question is not re-argued from shape. The
    dominant term is the `getQueryParams` lookup; the predicate itself reads the
    route's cached query names and short-circuits on a route that declares none,
    so it never walks the caller's bag.
  - `canNavigateTo` is not blind regardless — it consults the same predicate and
    answers `false`.

**Param-value type validation stays opt-in.** Bare core tolerantly accepts values
that cannot round-trip through a URL path (a `Symbol` path param, a lossy
`BigInt`, a percent-encoded control char). These are exotic programmer errors, so
the plugin rejects them rather than core paying a per-navigate value scan.

### Who refuses — core or the analyser (#2322)

> **Core refuses an input only when it cannot keep working correctly without
> refusing, or when the input never reaches the analyser. Otherwise core stays
> neutral — it falls back, tolerates, or prints what it was given — and
> `@real-router/validation-plugin` is what refuses.**
>
> — owner decision, 2026-09-14. It is the boundary rule; the guard criterion
> above is what selects the exceptions on core's side of it.

⚑ **The analyser's REACH is the discriminator, and it is mechanical.** `logger`
is consumed and stripped at construction (#724), so the retrospective pass at
`usePlugin` never sees it — core refuses an unknown key there because nothing
else can (#789). `queryParams` IS in what that pass reads, so core stays
neutral and the plugin names a mis-spelled option — the `⚠` in
`src/namespaces/OptionsNamespace/adoption.ts` states that slot's side of this
and names the test that pins the reach.

⚑ **A string `defaultRoute` is the exception the owner made (#3516,
2027-01-02).** The analyser reads it, and core could go on without refusing. A
default that names no route where it is declared is a mistake at that line, as a
static `forwardTo` is (#3063), and a route the table gets later has a spelling
of its own, the callback.

⚠ **Neutral is not the same as silently broken.** What bare core prints on a
value it cannot round-trip is still readable by core itself — its own
`matchPath` matches the path its own `buildPath` produced. `@real-router/validation-plugin`
› _Unsafe path-param value rejection_ owns the per-input table.

⚠ **The rule LICENSES a divergence; it cannot predict one.** Which inputs a
door refuses with the plugin installed differs door by door, so a per-door
table is the only honest form — `predicate-totality-2245.test.ts` derives the
doors that claim totality from INVARIANTS and pins both arms for them.

⚠ **A dev-only refusal is a dev-only signal.** The documented posture is
`__DEV__ && validationPlugin()`, so a door that refuses with the plugin and
answers without it diverges between the build the author tests and the build
the user runs. That is the intended shape — the analyser is stricter — and it
is the reason a refusal belongs to the plugin only where core can keep working.

⚑ **Worked application — three plugin-facing doors (#2247).** The rule answers
each without a check position:

| door                              | outcome                      | measured reason                                                                                                                                                                           |
| --------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PluginApi.addInterceptor`        | always-on                    | `assertInterceptableSeam` — core cannot run a seam it cannot call                                                                                                                         |
| `PluginApi.claimContextNamespace` | always-on                    | a non-string or empty namespace would key the claim registry on nothing, so core cannot keep working                                                                                      |
| `PluginApi.getRouteConfig`        | neither — core stays neutral | `hasRoute` gates before the lookup, so `__proto__`, `constructor`, `toString`, a Symbol, `42`, `null` and an unknown name all answer `undefined`. Nothing to corrupt and nothing to print |

⚠ **`claim.write(state, value)`'s VALUE is unchecked by every tier, and it does
not meet the guard criterion.** Measured: a function, a `Symbol`, `undefined` and
a `__proto__`-carrying bag are all accepted and stored BY REFERENCE.
`Object.prototype` is not reached — the bag lands as data in `state.context`, the
documented plugin carve-out — so the radius is the writing plugin's own namespace.

## Supported Input Shapes

> **Own enumerable properties only.** Inherited and non-enumerable properties of a
> caller-supplied object are **not** supported input.
>
> — owner decision, 2026-08-18. Revisit only on a concrete precedent where a valid
> case is refused, and revisit on the basis of the functionality that then exists.

The rule constrains a bag's KEY surface, not its values: `dependencies` may hold
`Map`s, class instances and pools; route configs may hold functions.

**`Proxy`-backed bags keep working.** Vue `reactive()` and Svelte `$state` are
pass-through Proxies over plain objects — they report own-enumerable keys
normally.

⚠ **What the TARGET is still decides, and a `Proxy` cannot talk its way out of
it (#2282).** The shape gates read the prototype, which a proxy traps, so to
that read a proxy over an ARRAY looks plain, and its indices would be copied.
The predicates therefore ask `Array.isArray` as well — the one question the
spec makes a proxy answer for its target. A proxy over a plain object is
unaffected; a proxy over a class instance, a `Map` or a `Date` is still
admitted and still inert, because none of them has own enumerable keys to copy
except the fields the instance's own author declared.

⚠ **The `queryParams` CONFIG bag is exempt, deliberately.** Its format names are
read by NAME rather than spread, so the lookup walks the prototype chain and one
config layered over another is supported input there. `snapshotQueryParams`
collapses that to plain own data at construction, and
`query-strategy-formats-1796.test.ts` owns what the door reads.

⚠ **A class instance is the shape that bites.** `new VM("7")` with a `get q()` on
the prototype and the constructor argument stored as an own field prints the
internal field, not the accessor. The fix is one line — return an own-keyed
object — and it matters for what a route's **codecs RETURN**, the one source
that reaches the matcher without passing through the normaliser.

⚠ **A route DEFINITION is the one place this is REFUSED rather than degraded.**
`guardRouteStructure` asks the caller's own object whether it is a plain object
and whether it carries accessors, on every registration door, always-on — so a
class instance or a `{ get name() }` definition throws instead of being read. It
has to run there because a spread answers both questions the same way whatever it
was made from — which is why that walk judges the caller's value and RETURNS its
own snapshot in the same visit, rather than a guard pass followed by a copy pass
over the container a second time (#2139). A `Proxy` reports an ordinary data descriptor and is admitted, which
is what the snapshot is left to answer for.

The rule has four sides — READ, WRITE, HAND-OUT and ENTRY — each enforced by a
DERIVED guard rather than a list. INVARIANTS "Supported input shapes" states them
and names the guards.

⚑ **The WRITE side has a reflex, and it is the one a fixer reaches for wrongly.**
A write under a key core did not choose goes through `putField` / `copyFields`
(`@real-router/core/utils`) — never a spread, and never `dst[k] = v` with the one
name skipped: the skip converts a `[[DefineOwnProperty]]` into a `[[Set]]`, which
is the OTHER axis of the same class and throws on an inherited accessor under an
ordinary name (#1856). `computed-key-write-authority-1852` derives the site set
and owns the rule; `shared/` is held by one `authority-1838` guard per directory,
in the tests of one package that links it (#1838).

### The two enforcement postures

**Where a report is cheap, report it.** At construction and registration time,
`@real-router/validation-plugin` says that a supplied bag carries readable keys
outside its own-enumerable surface.

**Where it is not cheap, stay silent.** On the per-navigation bags a
prototype-surface comparison costs a chain walk on the render path. Those bags are
object literals in practice, and the silence is the decision: a key that is not
own-enumerable is absent, and absence is not an error condition on the query
channel.

The visible asymmetry between the channels follows from that: a path slot the
route DECLARES cannot be left empty, so an absent `params` key is
`Missing required param`; a query key is optional by construction, so an absent
`search` key is just a shorter URL.

⚠ **A name blocklist is not the mechanism**, and cannot be:
`new URLSearchParams("__proto__=1")` yields that key from a URL a browser can
produce, and `?q=toString` is a legitimate search query — the same string is data
in one position and an identifier in another. Under this rule the name axis closes
without a list, because all twelve `Object.prototype` own members are
non-enumerable. Where a hard throw IS right it stays narrow and at registration
time: route names, declared param names, context namespaces, enum option values.

⚠ **Omitting a guard needs OWNERSHIP, not reachability.** "No foreign input can
get here" is a claim about an object core does not own, and it breaks when
anything upstream changes. "Every bag this site is handed is one core BUILT"
survives a hole upstream and is checkable from the call graph. Write the
second reason or write the guard.

### The guards live in the `RouterInternals` adapter (#2259)

⚠ **A door's guards belong in the `RouterInternals` ADAPTER, not in the
namespace primitive, because `PluginApi` delegates to the adapter.** The chain
is three layers — `PluginApi` is a thin arrow onto the adapter in `Router.ts`,
the adapter holds the guards, and the namespace method it calls is the
primitive. Guarding the adapter costs its callers (the facade, `PluginApi` and
`getRoutesApi`'s revalidation); guarding the primitive would also charge the
navigation pipeline, which reaches `matchPath` through a DIFFERENT adapter in
`wiring/wireNamespaces.ts` and must not pay for a caller-facing check.

⚠ **`forwardState` is the exception, and it is one because core reaches that
seam itself.** `matchPath` resolves a forward through it, so a guard on the
adapter fires `validateStateBuilderArgs` on an internal intermediate — which
`tests/functional/routes/matchPath.test.ts` pins as deliberately NOT validated.
Its guards stay on `PluginApi`. Where a door is reached internally, the adapter
is not a boundary.

### What earns a member a place on `PluginApi` (#2339)

> **A member belongs on `PluginApi` when BOTH hold: (a) shipped code outside core
> reaches it, and (b) its signature is expressible in already-published types.**

Derived from the surface as it stands, not invented. Designing a member for
`PluginApi` out of one that fails (b) is the same work as choosing a published
type for it — `getAdoptedOrigins` passes (b) because `AdoptedOrigins` is
published (#2339).

**(b) is derived by `door-census/membership.test.ts`** (#2350): it asks the
compiler which types every member of every handed-out surface references, and
which of them a subpath publishes. That cell owns the verdict and the
counter-example — the `RouterInternals` members carrying a type no subpath
publishes — so neither is restated here.

**(a) is derived by `door-census/consumers.test.ts`** (#2383): a typed census
asks the compiler what each receiver IS, so the idiom a surface arrives by — a
local, a typed parameter, a class field, a field of a dependency bag — stops
deciding whether its reach is seen. The cell owns the verdict for `PluginApi`.

A member that loses its last shipped caller goes, also when a published release
of a plugin still calls it: before 1.0 that keeps none (#2577, #2578).

⚠ **Two columns in that file answer different questions, and only one is the
clause.** The reverse column is `src ∪ tests`, so a member only a test reaches
counts as reached there; the clause asks about shipped code alone. And the
syntactic walk beside the typed one still undercounts — what it cannot see is
asserted as a difference rather than described, so a new invisible idiom is an
event rather than a silence.

⚑ **The rule refuses on ADDITIONS (#2388).** A candidate that fails a clause
reddens a census cell — `addCheck` waited on a shipped consumer for clause (a),
`subscribeDiagnostic` on `DiagnosticEventMap` reaching a published subpath for
clause (b) — and the conjunction judges a candidate when it appears, so a census
of the existing surface has nothing to refuse. Every refusal on record is a
failed clause: no member satisfying both has been kept off `PluginApi`, and when
one is, write that refusal down here.

### Before adding an aggregating entity, ask what could REFUSE a member

> **An interface, bag, store or vocabulary that cannot refuse a proposed member
> will accrete. Name what refuses, or the entity grows by default rather than by
> decision.**

Derived from a census, not asserted: measured 2026-09-16, every aggregating type
in shipped source carrying eight members or more was checked for members the
declaring package never uses — the mechanical form of "it landed because someone
else needed it". The majority came back clean, and the clean ones all have a
construction that can say no: a dependency bag admits nothing without a call site
that reads it, and a store admits only state its namespace owns and references
its doors read.

⚠ **Size is not the signal, and neither is a member with one reader.** Both were
tried and both failed: `NavigationDependencies` carries 29 members with over half
of them read exactly once, which is the CORRECT shape for an injected dependency,
and `RoutesStore` has no unread member at all. What separates an accreting entity
from a large one is the absence of a refusal.

**The two that accreted are the two that had no rule.** `RouterInternals`'
members landed by default rather than by decision (#2339); its rule is
`tests/functional/router-internals-shrinks-2387.test.ts` — the bag takes no new
member, and a door gets a new capability through the store that carries it.
`PluginApi`'s is the section above. A declared VOCABULARY is the same shape and
fails the same way — #2362 and #2363 are values a public type promises and
nothing produces.

## Gotchas

### Guards Cannot Redirect

All guards are `GuardFn` (`boolean | Promise<boolean>`) — no State return. Both
route config and `addActivateGuard` / `addDeactivateGuard` accept a
`GuardFnFactory`, whose signature is `(router, getDependency) => GuardFn`.

Only `true` allows. A `State`, a route name or any other non-boolean — returned,
or settled by a thenable — refuses on every reader of the answer, and a
transition rejects with `CANNOT_ACTIVATE` / `CANNOT_DEACTIVATE`; `INVARIANTS.md`
guard row 8 owns the rule.

⚠ **The async half is a THENABLE, not `Promise.prototype` (#2251).** A promise
from another realm — a `vm` context, an iframe, a worker bridge, a federated
module — is awaited exactly as a native one is, and a `then` that throws on read
fails the navigation as a throw of the guard's own does: the caller gets what it
threw. `INVARIANTS.md` guard row 5 owns the rule.

```typescript
// WRONG — a State is not `true`: the navigation is refused, not redirected
lifecycle.addActivateGuard(
  "admin",
  (router) => () => getPluginApi(router).makeState("login"),
);

// CORRECT
lifecycle.addActivateGuard(
  "admin",
  (router, getDep) => () => getDep("isAuthenticated") === true,
);
```

### Frozen factory surfaces (#1805)

**Cached ⟹ frozen.** `getNavigator`, `getRoutesApi` and `getPluginApi` hand back a
frozen object, because one instance is shared by every consumer of a router and a
single member assignment rewires it for all of them. The two UNCACHED factories
(`getLifecycleApi`, `getDependenciesApi`) are not frozen and need not be — a write
to a per-call object reaches nobody. Classification DERIVED by
`factory-surface-freeze-authority-1805.test.ts`.

⚑ **The rule reaches the RETURN VALUES too, not only the surfaces.** A member of
`getInternals(router)` that hands back a cached object is bound by it for the
same reason — one write rewires every consumer — and a member that mints a fresh
object per call is not, because a freeze there would certify nothing.
`adopted-origins-handout-2195.test.ts` owns that table and states which side each
member falls on.

⚠ **Frozen is not the same as current, and the name registries are the shape
where that bites (#2255).** `getQueryParams` and its siblings hand back a
SNAPSHOT taken when the tree was last built, so a caller that stores the array
keeps describing the route as it was. Every tree rebuild mints a new one:
`replace`, `add`, `remove`, `clear` and a `setRootPath` that moves the root all
hand back a different object afterwards, and `update` and a `setRootPath` that
leaves the routes where they stand — which rebuild nothing — hand back the same
one. **Reference identity is therefore an exact rebuild signal**, so a consumer
either re-reads per use or memoises on `===`; copying per call would destroy
that signal rather than repair the staleness. ⚑ All six announce what they change —
`setRootPath` through its own `op: "rootPath"` (#1752), which is the one member
of the union carrying no routes, because it leaves every route in place and
sends every one of them to a new URL.

⚑ **`rootPath` is a member of the union, and that overrides an RFC decision.**
О-6 of `.claude/rfc-tree-mutation-event.md` resolves to "no emission" and
prescribes a separate `ROOT_PATH_CHANGED` channel instead. A consumer keyed by
`href` restales on **any** structural mutation — `preload-plugin`'s `default`
branch does, and absorbs the new `op` with no edit (#805) — so a separate channel
would lose that repair and grow a public subscription door for one consumer. The
union's own docblock tells consumers to tolerate future ops.

⚑ **The root path in force and the one asked for are two values (#3165).**
`setRootPath` is interceptable: the store keeps what the interceptors made of the
root path as `rootPath`, and what the caller asked for as `requestedRootPath`.
The tree, the in-flight gate and the event read the first; `getRootPath()`
answers the second, so a caller that reads it and sets it again hands no
interceptor its own part back. An interceptor acts on a call alone, so a plugin
calls `api.setRootPath(api.getRootPath())` once it has registered one, and again
once it has removed it. `cloneRouter` copies both values and runs no chain.

⚑ **What `setRootPath` still does NOT do is rebuild the state the router is
already on, and that is a recorded decision rather than an omission (#1752 gap
B).** A path-half change on a started router leaves `getState().path` holding a
URL the router no longer routes — `matchPath(state.path)` answers nothing while
`isActiveRoute(name)` still answers `true`, because the NAME survived and only
the PATH moved. The next navigation rebuilds under the new root and the state is
consistent again, so it is a window rather than corruption; what does not heal is
the history entry a URL plugin already wrote from `toState.path`.

⚠ **Revalidating it like `replace()` would be worse, not better.** That
revalidation re-matches the OLD path, and under a root move EVERY committed path
fails to match — it would commit `UNKNOWN_ROUTE` for states whose routes are
alive. Rebuilding from the committed NAME instead is correct and buys nothing
measured: the shipped callers change only the query names the root declares,
which moves no paths at all, so the commit would change nothing on every call.
And the in-flight gate already refuses the path-half change everywhere except on
an idle router, which is the only shape that reaches this at all.

⚠ **A test does not stub a member of these surfaces, and does not move the stub
one layer down onto `getInternals(router)` either (#2486).** It drives the public
surface and asserts what the router did. The door is a test's subject only where
the door itself is the question: `plugin-api-stub-seam-authority-1805.test.ts`,
for one, derives what a spy there would intercept.

### areStatesEqual ignores query params by default

Query params live in `state.search`; `ignoreQueryParams` (default `true`) controls
whether that channel participates. `state.params` participates on both arms — but
⚠ the DEFAULT arm compares the route's declared SLOTS, not the whole bag, so an
own key the route declares nowhere is invisible there and visible only with
`ignoreQueryParams: false`. So is the value of a splat above the route, whose URL
does not hold it (#2578). `areStatesEqual.test.ts` owns both arms.

⚑ **Both arms decide from the key LIST `Object.keys` returned** (#1815) — the
READ rule above, applied to a comparison. Not `key in bag`, not
`Object.hasOwn(bag, key)`, not `propertyIsEnumerable`: those are one family
because the CALLER picks the key and the bag is asked about that key directly —
`in` through `[[HasProperty]]`, the other two through `[[GetOwnProperty]]`, and
on a Proxy each is a trap free to vouch for a key `ownKeys` never listed.
`Object.keys` asks `ownKeys` FIRST and consults descriptors only for what it
returned. That is #1854's argument, and this is the same bag it names. The declared-slot
arm is the whole-bag reader restricted to the route's slots.
INVARIANTS `areStatesEqual` #10 owns the statement and names the pins; the cost
is on the matching-name comparison only, since the name check short-circuits
first.

⚠ **`areStatesEqual(…, false)` and `isActiveRoute(…, false)` answer different
questions.** This one is state IDENTITY — its `false` polarity compares the WHOLE
`params` bag. `isActiveRoute` asks about the LOCATION. Its own reach is derived,
not restated — INVARIANTS `isActiveRoute` #10 names the test.

**`undefined` is absence on both sides of the default merge.** `mergeDefined` is
the single owner of "route default UNDER the value": a key survives only when its
winning value is defined. So a caller's explicit `undefined` means "I said
nothing" and the route default keeps the slot, and a default that itself carries
`undefined` behaves exactly like no entry. The rule lives in the merge rather than
in a separately-ordered normalize stage, which is what makes it order-insensitive
and true for every producer. `normalizeChannel` is the entry guard for BOTH
channels and collapses an empty bag onto that channel's own `EMPTY_*` singleton —
the singleton is a PARAMETER, so the two channels must not be handed each other's.

**One source of declarations, and two questions asked of it.** The matcher's
`declaredQueryParams` is the only registration. `getQueryParams` subtracts the
route's `urlParams` and answers **which channel owns a key** — a name that also
occupies a path slot (`/items/:id?id`) stays path-owned, so only an explicit
`search` twin reaches the query channel. The mode gate asks whether the build
will PRINT a key, and reads the declarations UNSUBTRACTED because the
query-string build does (#1932); the two answers differ on exactly that collision
shape. Both views are **frozen where they live** (#2137) — a mutation would edit
the tables the guard and the gate consult, not a copy.

**The caller beats the default**, within a channel. `undefined` is absence on both
sides, so a removal marker does not count as "filled".

**Value comparison is provenance-tolerant, not `===`.** The URL direction parses
query values while an intent keeps whatever the caller passed, so a strict
comparison would report two states on the SAME location as unequal.
`areParamValuesEqual` treats values as equal when they print into the same URL:
`string` / `number` / `boolean` by printed form, arrays element-wise, and a
singleton array against a bare scalar. `null` and `undefined` stay strict — they
print differently, so tolerating them would equate different URLs. Two objects
compare by the key `objectComparisonKey` gives each, by identity when it gives
none, and an object never equals a scalar (#2905); its docblock in `helpers.ts`
owns the key. Storage is untouched; comparison is the single place that knows
both domains describe one location.

### Hook Execution Order

For `users.profile` → `admin.dashboard`: deactivate `users.profile`, deactivate
`users`, activate `admin`, activate `admin.dashboard` — innermost first on the way
out, innermost last on the way in.

### Navigation Cancels Previous

```typescript
const p1 = router.navigate("users");
const p2 = router.navigate("admin"); // p1 rejects with TRANSITION_CANCELLED
```

The last call of the application decides the page, one for the page shown
included: it is refused with `SAME_STATES`, and it cancels a navigation that
leaves that page (#3513). `PluginApi.navigateToState()` and
`readPath().navigate()` cancel nothing when they are refused.

### Plugins After start() Miss onStart

Register plugins BEFORE `start()` — `onStart` will not be called otherwise.

### A match prints the state it hands out (#3017)

`matchPath()` prints each route's state it makes, with the printer `buildPath()`
uses, and a state that does not print refuses the URL: an `encodeParams` that
throws, a path param the decoder left out. The rule holds at both values of
`rewritePathOnMatch`, which decides only whether `state.path` is the printed URL
or the one matched. INVARIANTS "pluginApi — matchPath" #3 owns it.

Under `rewritePathOnMatch: true` with `trailingSlash: "preserve"`, the defaults,
the source path's trailing slash goes back onto the printed URL
(`matchSourceTrailingSlash()`). The reverse case is unreachable with the current
matcher.

### A codec says "not my URL" with `noMatch()` (#3017)

`throw noMatch()` from a route's `decodeParams` sends the URL where one no route
matches goes: to a catch-all route, or to no route. Any other throw refuses the
URL, under `allowNotFound` too — a door that navigates rejects with it, and
`matchPath()` throws it. INVARIANTS "pluginApi — matchPath" #4 owns the rule.

## Code Conventions

### Adding New Methods

**Facade methods:** namespace instance method → facade method that delegates →
bind in the constructor if it touches private fields.

**Standalone API methods:** module-private CRUD function in `api/get*Api.ts` →
method on the returned object → reach internals via `getInternals(router)`.

**Adding validation** goes on the two channels (#2388): a refusal on the check
channel and a report on the diagnostic channel, and a consultation that does
both is split between them. Whether a refusal belongs to core rather than to
the plugin is decided under _Who refuses — core or the analyser_ above.

- **A refusal is a check at a named position.** Declare the argument tuple in
  `CheckPositionMap` (`src/types/api.ts`) and the key in `POSITION`
  (`src/internals.ts`) — `satisfies` fails type-check until both carry it — and
  call `runChecks(ctx.checks, POSITION["<door>:<slot>"], …)` where core judges
  the value. The map's entries say what each slot means.
- **A report is a diagnostic kind.** Declare it in `DiagnosticEventMap` and
  `DIAGNOSTIC`, in the same files, and raise it with
  `EventBusNamespace.emitDiagnostic`. Each kind takes its own key; the map's
  docblock says why.
- **The plugin** implements the leaf in `@real-router/validation-plugin`'s
  `src/validators/<namespace>.ts` and registers it in that package's
  `validationPlugin.ts` with `api.addCheck` or `api.subscribeDiagnostic`,
  calling the returned remover in `teardown`.

**Message prefixes:** name the facade call the message comes from, not the class
raising it — `[router.buildPath]`, or bare `[router]` where several doors reach
one raiser. `tests/functional/message-prefix-authority-1845.test.ts` derives the
rule and owns ONE register rather than carve-outs: the refusals that carry no
prefix at all (#2456). It is EMPTY (#2459). A refusal no caller input can reach
takes O-1's `Internal error (please report): ` marker
instead of a class-name prefix (#2487).

**Logger channels take the same rule, and the vocabulary is the DOOR** — `clear`
logs and raises under `router.clear` (#2461). The route-CRUD names that keep
core's verb to match the plugin's wording, `router.addRoute` and its siblings,
are a set `door-reachability-authority-2479.test.ts` holds.
The channel is the first argument of every `logger.*` call, printed as
`[channel] message` and handed to the consumer's `callback` verbatim, so it is
observable surface rather than an internal label.
`tests/functional/logger-channel-authority-2461.test.ts` fails on a channel that
names anything but `router` or `router.<door>`, and judges three forms: a literal,
a `` `router.${method}` `` template, and a `…CONTEXT` / `…CTX` constant at its
declaration, because the call site of an imported one holds only the name.
Neither authority asks which calls REACH a site;
`log-site-channel-2821.test.ts` pins the sites #2821 found, call by call.

**A module keeps nothing for itself.** A `WeakMap`, a `WeakSet` and a `Symbol()`
go through `perBuild("<name>", …)` (`src/perBuild.ts`), and a class that a caller
or core asks `instanceof` about extends a `perBuildBase("<name>", …)`, as
`RouterError` does: one page can load two copies of one build, and a collection
of a module's own splits them, often without an error (#3399). What a module has
to keep all the same — a `let`, a filled collection, an object that core compares
by identity — needs a line in `OWN` of
`tests/functional/per-build-authority-3399.test.ts`, with the reason why a
second copy gives the same answer. The operations two copies are held to are in
`two-copies-3399.test.ts`, one at least per function of `/api`.

### Modifying Existing Methods

Validation changes go in `@real-router/validation-plugin`'s
`src/validators/<namespace>.ts`; logic changes in the namespace method or the
`api/` function. `Router.ts` only ASKS — `runChecks` at a position,
`emitDiagnostic` for a kind — and implements no check.

### Type Locations

| Kind                     | Location                                                                                                 |
| ------------------------ | -------------------------------------------------------------------------------------------------------- |
| Shared public types      | `src/types/` — the `types/index.ts` barrel IS the `/types` subpath and the augmentation declaration-site |
| Public types of a module | beside the module, published by the root, `/api`, `/utils` or `/validation` (below)                      |
| Core-internal types      | `src/types/internal.ts` (`RouterEventMap`, `Limits`) — deliberately NOT re-exported                      |
| Namespace-internal types | `namespaces/XxxNamespace/types.ts`                                                                       |

The barrel publishes every name a `.ts` file under `src/types/` declares,
`internal.ts` aside; `tests/functional/door-census/reachability.test.ts` holds
it. Besides the root's `Router` / `RouterError` classes (the Gotcha below), the
public types declared beside their module are `RouteTree`
(`engine/builder/types.ts`) and `Constants` / `ErrorCodes` (`constants.ts`),
which the root publishes; `/api`'s own `PluginApi` (`api/types.ts`) and
`CloneOptions` (`api/cloneRouter.ts`); `/utils`'s `Raiser`, `Receiver` and
`InternalDefect` (`RouterError.ts`); and `Matcher` (`engine/createMatcher.ts`),
which `/validation` publishes with `RouteTree` and `RouteDefinition`
(`engine/builder/types.ts`). The same census pins each entry's exports by name.

⚠ **Augmentation invariant.** The augment-target interfaces (`StateContext`,
`NavigationOptions`) are declared **lexically in `types/index.ts`**, and nowhere
else, so every file that refers to them imports that entry and it enters a
consumer's program with the root. A plugin's
`declare module "@real-router/core/types"` needs exactly that: TS merges it only
while the entry is in the program, the `declare module` does not add it, and
with no import reaching the entry it is dropped without an error (measured on
TS 6.0.3, where a re-export of any form merges once the entry is there). Core's
tsdown build is two-pass to keep this true in `dist`, and the passes must stay
SEQUENTIAL; `scripts/check-dts-augment-targets.mjs` fails the bundle if the
declarations move or duplicate. The type-only import cycle this creates is
deliberate.

⚠ **Gotcha:** the root exports the `Router` / `RouterError` **classes**, which
shadow the same-named interfaces. Import the `Router` **interface** from
`@real-router/core/types`, not the root.

### `Options<Dependencies>` vs `AnyOptions`

`Options` is generic over the router's dependency map, so the three resolver
callbacks receive a typed `getDependency`. Two rules:

- **Resolves callbacks → takes `Options<D>`** — `createRouter`, the constructor,
  `OptionsNamespace`, `RouterInternals.getOptions` / `getCloneState`,
  `resolveOption`, `resolveDefault`.
- **Reads configuration → takes `AnyOptions`** — `PluginApi.getOptions`, the
  matcher, the URL builders, the navigation and lifecycle dependency bags. These
  never resolve a callback, so parameterising them would be noise.

`AnyOptions = Options<never>`, and the `never` is load-bearing: `keyof never` is
`PropertyKey`, so the erased accessor takes ANY key and returns `never` — a wider
parameter and a narrower return, which is what contravariance needs for
`Options<D>` to flow in for every `D`. Every field stays visible; only the
callbacks become uncallable, which is honest — a plugin has no dependency map to
resolve them against.

### Test Coverage

100% required. Use `/* v8 ignore next N -- @preserve: reason */` sparingly, for V8
tool limitations, race-condition guards in async operators, security guards and
transpiler artifacts.

**`@preserve` means "intentionally kept after a v8-ignore audit — do not remove
without re-auditing".** Do NOT use it for defensive guards against
TypeScript-enforced invariants, and always give the reason.

### Mutation testing (Stryker)

The score stops short of 100 %, and the remainder is structurally not worth
disabling: **entangled** mutators (a killed and a survived variant on one line)
and **equivalents** (no test can kill them).

- **`survived ≠ equivalent`.** Disable ONLY after proving equivalence empirically.
  Silencing an unproven survivor hides a real gap — the exact anti-pattern
  mutation testing exists to catch.
- A **killable** survivor is closed with a **test**, never a `disable`.
- A **proven** equivalent gets `// Stryker disable next-line <Mutator>: reason`,
  listing only mutators with no killed sibling on that line.
- Score is a proxy for test strength, not a target.

Full record: `.claude/mutation-audit-2026-06-22.md`.

## See Also

- [ARCHITECTURE.md](ARCHITECTURE.md) — this package's structure and subsystem boundaries
- [INVARIANTS.md](INVARIANTS.md) — property-based invariants per entry point
- [README.md](README.md) — the landing; its table links the wiki pages that hold the public API
- [src/namespaces/RoutesNamespace/CLAUDE.md](src/namespaces/RoutesNamespace/CLAUDE.md) — route table, CRUD, mutation events
- [src/namespaces/NavigationNamespace/CLAUDE.md](src/namespaces/NavigationNamespace/CLAUDE.md) — transition pipeline, cancellation
- [src/pipeline/CLAUDE.md](src/pipeline/CLAUDE.md) — navigation delivery pipeline
- [src/channels/CLAUDE.md](src/channels/CLAUDE.md) — channel-correctness subsystem, the mode gate
- [src/engine/CLAUDE.md](src/engine/CLAUDE.md) — routing engine
- [src/utils/fsm/CLAUDE.md](src/utils/fsm/CLAUDE.md) — FSM engine internals
- [packages/validation-plugin/CLAUDE.md](../validation-plugin/CLAUDE.md) — where core asks the plugin
- [root ARCHITECTURE.md](../../ARCHITECTURE.md) · [IMPLEMENTATION_NOTES.md](../../IMPLEMENTATION_NOTES.md) — system design, and the home of every "why it is this way"
