# @real-router/validation-plugin — Invariants

Invariants verified by property-based tests (`tests/property/`). Each invariant is tested with thousands of generated inputs via fast-check.

## validateOptions

| #   | Invariant                                                               | Runs   |
| --- | ----------------------------------------------------------------------- | ------ |
| 1   | Any combination of valid enum values and valid types never throws       | 10,000 |
| 2   | Unknown option keys always throw `TypeError` ("Unknown option")         | 5,000  |
| 3   | Invalid values of the three enum domains below always throw `TypeError` | 5,000  |
| 4   | Any subset of valid fields (partial options) never throws               | 5,000  |
| 5   | Limit values outside `[min, max]` bounds always throw `RangeError`      | 3,000  |

The bag itself is never refused: the retrospective pass reads the options core
stored, and core stores them as an object of its own.

### Valid enum domains

- `trailingSlash`: `"strict"` | `"never"` | `"always"` | `"preserve"`
- `queryParamsMode`: `"default"` | `"strict"` | `"loose"`
- `urlParamsEncoding`: `"default"` | `"uri"` | `"uriComponent"` | `"none"`

The `queryParams` sub-options are **not** in that list, and their absence is the
record of #2307 rather than an omission. This package owns which of them EXIST —
`arrayFormat`, `booleanFormat`, `nullFormat`, `numberFormat`, keyed by core's own
`QueryParamsOptions` so a fifth one core adds fails to compile here. Core owns
which VALUES each admits and refuses an unknown one by name at `createRouter`
(#1318, hoisted by #1819), which is before this package's only door opens, so the
lists that used to stand here could never fire.

### Limit bounds

| Limit                  | Min | Max     |
| ---------------------- | --- | ------- |
| `maxDependencies`      | 0   | 10,000  |
| `maxPlugins`           | 0   | 1,000   |
| `maxListeners`         | 0   | 100,000 |
| `warnListeners`        | 0   | 100,000 |
| `maxLifecycleHandlers` | 0   | 10,000  |

## validateCloneArgs

| #   | Invariant                                                                             | Runs   |
| --- | ------------------------------------------------------------------------------------- | ------ |
| 1   | `undefined` always passes (no throw)                                                  | —      |
| 2   | Plain objects with primitive values never throw                                       | 10,000 |
| 3   | Non-objects (null, string, number, boolean, function, array) always throw `TypeError` | 5,000  |
| 4   | Objects with getter properties always throw `TypeError`                               | 3,000  |
| 5   | Non-plain objects (`Map`, `Set`, `Date`, class instances) always throw `TypeError`    | 3,000  |

## Navigation namespace

| #   | Invariant                                                              | Runs |
| --- | ---------------------------------------------------------------------- | ---- |
| 1   | `validateNavigateArgs`: any string never throws                        | 50   |
| 2   | `validateNavigateArgs`: non-string always throws `TypeError`           | 50   |
| 3   | `validateNavigateParams`: valid params object never throws             | 50   |
| 4   | `validateNavigateParams`: non-object params always throws `TypeError`  | 50   |
| 5   | `validateNavigateParams`: `undefined` always passes                    | —    |
| 6   | `validateNavigateToDefaultArgs`: `undefined` always passes             | —    |
| 7   | `validateNavigateToDefaultArgs`: plain objects never throw             | 50   |
| 8   | `validateNavigateToDefaultArgs`: non-object non-undefined throws       | 50   |
| 9   | `validateStartArgs`: `undefined` always passes                         | —    |
| 10  | `validateStartArgs`: paths starting with "/" never throw               | 50   |
| 11  | `validateStartArgs`: empty string never throws                         | —    |
| 12  | `validateStartArgs`: non-"/" prefix strings always throw `TypeError`   | 50   |
| 13  | `validateStartArgs`: non-string non-undefined always throws `TypeError`| 50   |

## Routes namespace

| #   | Invariant                                                                          | Runs |
| --- | ---------------------------------------------------------------------------------- | ---- |
| 1   | `validateBuildPathArgs`: non-empty strings never throw                             | 50   |
| 2   | `validateBuildPathArgs`: empty string throws `TypeError`                           | —    |
| 3   | `validateBuildPathArgs`: non-string always throws `TypeError`                      | 50   |
| 4   | `validateMatchPathArgs`: any string never throws                                   | 50   |
| 5   | `validateMatchPathArgs`: non-string always throws `TypeError`                      | 50   |
| 6   | `validateRemoveRouteArgs`: valid route name strings never throw                    | 50   |
| 7   | `validateRemoveRouteArgs`: non-string always throws `TypeError`                    | 50   |
| 8   | `validateIsActiveRouteArgs`: valid args (string, params, booleans) never throw     | 50   |
| 9   | `validateIsActiveRouteArgs`: non-string name always throws `TypeError`             | 50   |
| 10  | `validateIsActiveRouteArgs`: invalid params always throws `TypeError`              | 50   |
| 11  | `validateShouldUpdateNodeArgs`: any string never throws                            | 50   |
| 12  | `validateShouldUpdateNodeArgs`: non-string always throws `TypeError`               | 50   |
| 13  | `validateSetRootPathArgs`: any string never throws                                 | 50   |
| 14  | `validateSetRootPathArgs`: non-string always throws `TypeError`                    | 50   |
| 15  | `validateUpdateRouteBasicArgs`: valid name + plain object never throws             | 50   |
| 16  | `validateUpdateRouteBasicArgs`: non-string name always throws `TypeError`          | 50   |
| 17  | `validateUpdateRouteBasicArgs`: null/array updates throws `TypeError`              | —    |
| 18  | `validateUpdateRouteBasicArgs`: empty name throws `ReferenceError`                 | —    |

## Route batches — `replace`

`replace` discards the registered table, so nothing of it counts against the batch (#2562). Tested in `replace-batch.properties.ts`.

| #   | Invariant                                                                                                           | Runs |
| --- | ------------------------------------------------------------------------------------------------------------------- | ---- |
| 1   | A router with the plugin answers `replace(batch)` over any table the plugin installs over as it answers `add(batch)` on an empty router with the same root path — the same message, or both accepted | 300  |

The one refusal that names a different door is outside the property's name pool: a reserved `@@` name is refused as `[router.replaceRoutes]` on `replace`, the door the caller called (`validator-boundary-authority-2322.test.ts`).

## Route batches — `add` under `{ parent }`

Under `{ parent: "p" }`, a batch route `c` is the table's `p.c` (#2566). Tested in `parent-batch.properties.ts`.

| #   | Invariant | Runs |
| --- | --------- | ---- |
| 1   | A router with the plugin answers `add(batch, { parent: "p" })` as it answers `p` declared again with its children and the batch appended, over the table without `p` — the same message, or both accepted | 300  |

The property's tables never forward to `p`, whose removal would leave no table to compare against, and its batches never re-declare a child of `p`. That batch is refused both ways, with different messages: `Route "p.d0" already exists` under `{ parent }`, and `Duplicate route "p.d0" in batch` when declared again with `p`.

Its params are named as words (`:id`) or not (`:user-id`): a route is read by core's grammar whether it is the table's or the batch's (#2569).

## Route tables — the plugin against bare core

The plugin's verdict on a route table is held to bare core's, and both to what the table runs (#2577). What a route meets in its batch or in the table is core's rule alone: a name taken twice, a static `forwardTo` that names no route or that a navigation cannot follow, an absolute path that leaves out a `:param` bound above it, a URL taken twice — core's `INVARIANTS.md` § Route Management, #6 and #22–#25. So is a string `defaultRoute` that names no route of the table `createRouter()` takes (§ createRouter, #4). Tested in `route-table-oracle.properties.ts`.

| #   | Invariant | Runs |
| --- | --------- | ---- |
| 1   | One operation at one of seven doors (`createRouter`, `setRootPath`, `add`, `add` under `{ parent }`, `replace`, `update`, `remove`), then `start()`, with a `defaultRoute` of the table or none, judged with the plugin installed before the operation and again with it installed after: a router with the plugin and one without it take the table, or refuse it at the same call, in the same words | 500  |
| 2   | A table both take works: every route builds with its own URL params and matches back to itself. A route with an index route under it yields its URL to that one. A forward that a codec at either end answers for is left out | 500  |
| 3   | A table both refuse does not work: with each `forwardTo` a callback answering the same name, which registration does not judge, it is refused for something else, or it holds a route that does not build or match back | 500  |

The anchor counts what the cases reach — each door, both verdicts, a refused forward at each door and at `start()`, the tables that work only by a default, by the root path or past a route the chain could not stop at, two routes refused for one URL, two catch-alls among them, a route that yields its URL, a name and a path taken twice in a batch and taken from the table at each door that can meet them, an `update` that hands an empty `forwardTo`, and a default route gone from the table before the plugin comes (#3516) — so a generator that stops reaching one fails it.

## State namespace

| #   | Invariant                                                                  | Runs |
| --- | -------------------------------------------------------------------------- | ---- |
| 1   | `validateMakeStateArgs`: valid name + optional params/path never throws    | 50   |
| 2   | `validateMakeStateArgs`: non-string name always throws `TypeError`         | 50   |
| 3   | `validateMakeStateArgs`: invalid params always throws `TypeError`          | 50   |
| 4   | `validateMakeStateArgs`: non-string path always throws `TypeError`         | 50   |

## Plugins namespace

| #   | Invariant                                                                               | Runs |
| --- | --------------------------------------------------------------------------------------- | ---- |
| 1   | `validatePluginKeys`: plugins with only valid keys never throw                          | 50   |
| 2   | `validatePluginKeys`: plugins with unknown keys always throw `TypeError`                | 50   |
| 3   | `validatePluginLimit`: count within limit never throws                                  | 50   |
| 4   | `validatePluginLimit`: count exceeding limit always throws `RangeError`                 | 50   |
| 5   | `validatePluginLimit`: `maxPlugins=0` disables limit (never throws)                     | —    |
| 6   | `validateAddInterceptorArgs`: valid method + function never throws                      | 50   |
| 7   | `validateAddInterceptorArgs`: invalid method always throws `TypeError`                  | 50   |
| 8   | `validateAddInterceptorArgs`: valid method + non-function always throws `TypeError`     | 50   |

### Valid plugin keys

`onStart`, `onStop`, `onTransitionStart`, `onTransitionLeaveApprove`, `onTransitionSuccess`, `onTransitionError`, `onTransitionCancel`, `teardown`

### Valid interceptor methods

Core owns this set at RUNTIME (`SEAM` in `internals.ts`) and publishes the
refusal itself; this page does not mirror the members (#2088).

## Lifecycle namespace

| #   | Invariant                                                                      | Runs |
| --- | ------------------------------------------------------------------------------ | ---- |
| 1   | `validateHandler`: boolean or function never throws                            | 50   |
| 2   | `validateHandler`: non-boolean non-function always throws `TypeError`          | 50   |
| 3   | `validateHandlerLimit`: count below the limit never throws                     | 50   |
| 4   | `validateHandlerLimit`: count at/above the limit always throws `RangeError`    | 50   |
| 5   | `validateHandlerLimit`: `maxLifecycleHandlers=0` disables limit (never throws) | —    |

## Dependencies namespace

| #   | Invariant                                                                                  | Runs |
| --- | ------------------------------------------------------------------------------------------ | ---- |
| 1   | `validateDependencyName`: any string never throws                                          | 50   |
| 2   | `validateDependencyName`: non-string always throws `TypeError`                             | 50   |
| 3   | `validateSetDependencyArgs`: any string never throws                                       | 50   |
| 4   | `validateSetDependencyArgs`: non-string always throws `TypeError`                          | 50   |
| 5   | `validateDependenciesObject`: plain objects never throw                                    | 50   |
| 6   | `validateDependenciesObject`: non-objects always throw `TypeError`                         | 50   |
| 7   | `validateDependenciesObject`: non-plain objects (Map, Set, Date) always throw `TypeError`  | 50   |
| 8   | `validateDependenciesObject`: objects with getter properties always throw `TypeError`      | 50   |
| 9   | `validateDependencyLimit`: count within limit never throws                                 | 50   |
| 10  | `validateDependencyLimit`: count meeting limit always throws `RangeError`                  | 50   |
| 11  | `validateDependencyLimit`: `maxDependencies=0` disables limit (never throws)               | —    |

### `setAll` under `maxDependencies`

Core asks about every key the call adds before it stores the first one (#3279), so the plugin keeps no count of the bag (#2577). Tested in `setall-limit.properties.ts`.

| #   | Invariant | Runs |
| --- | --------- | ---- |
| 1   | `setAll(bag)` is refused exactly when the record bare core would leave is over the limit: an overwritten key and one whose value is `undefined` take no place. A refused call leaves the record as it was, and its message names the limit, what the record holds and the first number of new keys that does not fit | 100  |

## Retrospective — validateLimitsConsistency

The retrospective pass checks committed **state** (re-run on `usePlugin` and every `cloneRouter()`), so it must accept any count the live limiter lets a store REACH. The live limiter counts before the insert, so reaching exactly `maxDependencies` is legal — the boundary is `>`, not `>=` (#1225).

| #   | Invariant                                                                                   | Runs |
| --- | ------------------------------------------------------------------------------------------- | ---- |
| 1   | A store at exactly `maxDependencies` never throws (plugin ⊇ core — #1225)                    | 50   |
| 2   | A store strictly over `maxDependencies` always throws `RangeError`                           | 50   |

## Options — validateLimitValue

| #   | Invariant                                                                      | Runs |
| --- | ------------------------------------------------------------------------------ | ---- |
| 1   | Valid `maxDependencies` integer in `[0, 10000]` never throws                   | 50   |
| 2   | Non-number values (string, boolean, null, undefined, object) throw `TypeError` | 50   |
| 3   | `maxDependencies` out of bounds always throws `RangeError`                     | 50   |

A non-integer NUMBER is refused earlier in the same pass, by
`validateDependenciesStructure` over the limits core resolved.

## Cross-cutting: Idempotency

| #   | Invariant                                                                  | Runs |
| --- | -------------------------------------------------------------------------- | ---- |
| 1   | `validateNavigateArgs`: calling twice on invalid input yields same result  | 50   |
