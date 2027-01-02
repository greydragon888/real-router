# Invariants

> Property-based invariants verified via [fast-check](https://fast-check.dev/). See `tests/property/` for implementations.

## Persistence

| #   | Invariant              | Description                                                                                                                                                     |
| --- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Single-hop persistence | A param set on route A appears in the state of route B without being explicitly passed. The plugin injects it automatically via the `forwardState` interceptor. |
| 2   | Multi-hop persistence  | A param survives two consecutive cross-route navigations. The value stored after the first transition is re-injected on the second.                             |

## Override

| #   | Invariant                             | Description                                                                                                                    |
| --- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Explicit value wins                   | When a navigation explicitly passes a value for a tracked param, that value takes precedence over the stored persistent value. |
| 2   | Override becomes new persistent value | After an explicit override, the new value becomes the stored value and is injected into all subsequent navigations.            |

## No-Clobber

| #   | Invariant                             | Description                                                                                                                                                                                             |
| --- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Route path params are not overwritten | The path bag passed to the destination route commits as bare core commits it, whatever its values hold — a `Date`, an object, `null`, `NaN` under a key the route declares nowhere. The plugin never replaces an explicitly-passed value with a stale persistent one, and never refuses a value it does not store (#2939). |
| 2   | No-clobber holds across multiple hops | The explicitly-passed `id` remains correct after a chain of navigations, regardless of how many persistent params are being injected alongside it.                                                      |

## Scope

| #   | Invariant                                            | Description                                                                                                                                                  |
| --- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Unconfigured params are not injected                 | A param that was not listed in the plugin config is never added to subsequent navigation states, even if it was passed during a previous navigation.         |
| 2   | Configured and unconfigured params coexist correctly | When both a configured and an unconfigured param are passed together, the configured one persists and the unconfigured one is absent on the next navigation. |

## Idempotency

| #   | Invariant                                           | Description                                                                                                                                                                      |
| --- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | buildPath is idempotent with respect to persistence | `buildPath` called with an explicit persistent param produces the same path as `buildPath` called without it after the param has been stored. The plugin does not double-inject. |
| 2   | Param appears exactly once in state                 | After multiple navigations, a persistent param key appears exactly once in the committed state's `search` params (`state.search` — the channel persisted query params occupy post-RFC-4 M2 / #1548). The merge logic never duplicates keys.                                    |

## Channel

| #   | Invariant                                              | Description                                                                                                                                                                                                                                          |
| --- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Persisted values ride the query channel                | A value set in the query channel (`navigate(name, {}, { lang })`) is committed to `state.search`; `state.params` carries the route's own path params — the plugin neither writes there nor reads a stored value from it. The plugin declares its keys as query (`setRootPath("?a&b")`) and injects them there, so core has nothing to re-route (#1563). A VALUE for a declared query name spelled in the path bag is refused by core outright (#1572), so there is no second spelling for this row to cover. |
| 2   | Removal markers are honored in either channel          | `{ key: undefined }` passed in `search` **or** in the path bag removes the key from the committed state AND from the built URL. One seam answers both: `mergeParams` applies the marker when it arrives in the query bag, the tracked-key loop when it arrives in the path bag — which core reads as a channel error only when it carries a VALUE. On a route with a path slot under the name, the path-bag `undefined` is the slot's and removes nothing (#2939). Neither answer hangs on what the root path declares (#2578). `search-channel-injection` owns a cell per channel (#1563) and one per root path that does not declare the key. |
| 3   | A path slot named like a tracked key never feeds the stored value | A route that declares a path slot under a tracked name (`/orgs/:org`) carries the route's value in `state.params`: it is never stored, a removal spelled in `search` on that route removes the key, and a path-bag `undefined` resets a slot that has a default and leaves the stored value in place (#2939). |

## Root Path

| #   | Invariant                                                 | Description |
| --- | --------------------------------------------------------- | ----------- |
| 1   | Every root path declares the tracked names beside its own | Core reads in the root path the names the application declares there, then the tracked ones it does not declare; a name the path binds as a slot (`/:lang`) stays the path's. It reads the same whether the application set the root path before the plugin or after it, and on a clone. `getRootPath()` answers the application's string, and the tracked names leave with the plugin (#3165). |

## Removal

| #   | Invariant                                           | Description                                                                                                                                                                                               |
| --- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Param set to undefined is absent on next navigation | Passing `undefined` for a tracked param clears its value from `#persistentParams` **once the removal navigation commits** (in `onTransitionSuccess`). Subsequent navigations do not inject it until a commit carries it again. |
| 2   | A removed key stays tracked                         | A commit without the key — an explicit `undefined`, a value an outer `search-schema-plugin` strips, or a state committed through `navigateToState`, the path of a history step under browser-, hash- and memory-plugin — clears its stored value and leaves it in `#paramNamesSet`. The next commit that carries the key stores its value again, whether a navigation passes it or a committed state carries it (#3158). |
| 3   | Removal on a rejected/cancelled transition rolls back | The removal is committed only in `onTransitionSuccess`, so a `navigate({ key: undefined })` rejected by a guard or superseded by a concurrent navigate leaves the param persisted — the never-committed transition does not drop it (#803). |
| 4   | A committed 404 is not a removal request | A committed `UNKNOWN_ROUTE` state leaves the snapshot untouched. The 404 is hand-built with both channels empty — the path matched no route, so no route declares where its keys belong — and absence there carries no intent, unlike `navigate(…, { key: undefined })`. Sibling of #3 on the axis it excludes: there the removal never commits, here a state commits that carries no channels (#1676). |

## Default Values

| #   | Invariant                                              | Description                                                                                                                                                                                   |
| --- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Object config injects defaults before any explicit set | `persistentParamsPluginFactory({ lang: "en" })` injects `"en"` on the very first navigation without the caller passing `lang`. Array config sets `undefined`; object config sets real values. |
| 2   | Explicit value overrides default and persists          | When a navigation explicitly passes a value for a param that has a default, the explicit value replaces the default and becomes the new persistent value.                                     |

## Multi-Param

| #   | Invariant                                      | Description                                                                                                                              |
| --- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Two persistent params both survive navigation  | When two params are configured and set together, both appear in the state after navigating to a different route without re-passing them. |
| 2   | Overriding one param does not affect the other | Overriding one persistent param while leaving the other untouched preserves the untouched param's value across subsequent navigations.   |

## Merge Semantics

| #   | Invariant                    | Description                                                                                                                    |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Identity                     | `mergeParams(persistent, {})` returns persistent with undefined values excluded. Empty current does not alter defined entries. |
| 2   | Current overrides persistent | For any key present in both objects, the current value appears in the result, replacing the persistent value.                  |
| 3   | Undefined removes            | Setting a key to `undefined` in current removes it from the result, even if persistent defines it.                             |
| 4   | No mutation                  | Neither persistent nor current is mutated by the merge operation. Both objects remain unchanged after the call.                |
| 5   | Arrays are handed out as copies | Each call hands a persistent array out as an unfrozen copy with equal elements, so the `search` of the state built from the result never holds the snapshot's frozen array (#3159). |

## Own-Property Extraction

| #   | Invariant             | Description                                                                                                                              |
| --- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Idempotency           | `extractOwnParams(extractOwnParams(x))` deep-equals `extractOwnParams(x)`. Extracting twice produces the same result as extracting once. |
| 2   | Own-property fidelity | Result contains exactly the own enumerable properties of the input with identical values. No keys are added or removed.                  |

## Validation

| #   | Invariant                     | Description                                                                                                      |
| --- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 1   | Valid keys accepted           | Any non-empty string without `[\s#%&/=?\\]`, other than `__proto__`, passes `validateParamKey` without throwing.                          |
| 2   | Invalid keys rejected         | Any string containing at least one character from `[\s#%&/=?\\]` causes `validateParamKey` to throw `TypeError`. |
| 3   | `__proto__` is the one charset-legal key refused | `validateParamKey("__proto__")` throws `TypeError`, while every other key without `[\s#%&/=?\\]` passes (#1810). |

## Stored Values

| #   | Invariant                                       | Description                                                                                                                                                                      |
| --- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A query value is stored as an equal value       | `storedValueOf` returns a value equal to a string, a finite number, a boolean, `null` or an array of them — what a query string carries (#3159).                                |
| 2   | A value no query string carries stores nothing  | `storedValueOf` returns `undefined` for `undefined`, a `Date`, an object, a function, a `bigint`, a `Symbol`, `NaN`, `±Infinity`, or an array holding one of them.               |
| 3   | An array is stored as a frozen copy             | The array `storedValueOf` returns is frozen and equal to its input, and is not the input itself, so the caller changing its array afterwards changes nothing stored.             |
| 4   | A primitive is stored as itself                 | A string, a finite number, a boolean or `null` comes back as the same value.                                                                                                     |
| 5   | Two stored values are equal element by element  | `isSameStoredValue(stored, value)` is true exactly when the two print the same JSON, so a URL parsed again into an equal array keeps the published snapshot.                     |

## Parity with Bare Core

| #   | Invariant                              | Description                                                                                                                                                                                                                                                             |
| --- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | navigate() commits what bare core does | Under every combination of the four query formats, a tracked key's value commits the same path and `search` with the plugin as without it, or fails with the same error, and `buildPath` prints the same href. The next navigation carries the value only when it is stored; a failed navigation keeps the stored value (#3159). |
| 2   | start() commits what bare core does    | `start()` on the URL bare core prints for a query value commits what bare core commits, and the next navigation carries what that URL parsed to — a bare key and a repeated key included (#3159).                                                                        |

## Primitive Values

| #   | Invariant                                      | Description                                                                 |
| --- | ---------------------------------------------- | --------------------------------------------------------------------------- |
| 1   | Strings, integers and booleans are primitives  | `isPrimitiveValue` answers `true` for each of them.                         |
| 2   | Non-finite numbers are not                     | `NaN`, `Infinity` and `-Infinity` answer `false`.                           |
| 3   | Other types are not                            | `null`, `undefined`, a function and a `Symbol` answer `false`.              |
| 4   | Every integer is a primitive                   | Any integer answers `true`.                                                 |
| 5   | A double is a primitive exactly when finite    | For any double, `isPrimitiveValue` answers `true` exactly when it is finite. |

## State Context

| #   | Invariant                                              | Description                                                                                                                                                                                                       |
| --- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | state.context.persistentParams is the stored snapshot | After every successful transition the plugin's snapshot is published to `state.context.persistentParams`, and it holds the tracked params alone — no route param and no untracked query key. |
| 2   | state.context.persistentParams is a subset of state.search | Every key of `state.context.persistentParams` that holds a value also exists in `state.search` with an equal value — the channel the plugin injects into (#1563) and the only one it reads a committed value from (#2939). An array is equal element by element: the snapshot holds a frozen copy, the state an array of its own (#3159). A committed `UNKNOWN_ROUTE` state is the exception: it carries no channels and publishes the snapshot unchanged (#1676). |

## Test Files

| File                                            | Invariants | Category                                                                                    |
| ----------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------- |
| `tests/property/persistentParams.properties.ts` | 25         | Persistence, Override, No-Clobber, Scope, Idempotency, Removal, Default Values, Multi-Param, Channel, Parity with Bare Core, State Context |
| `tests/property/paramUtils.properties.ts`       | 7          | Merge Semantics, Own-Property Extraction                                                    |
| `tests/property/storedValue.properties.ts`      | 5          | Stored Values                                                                               |
| `tests/property/is-primitive-value.properties.ts` | 5        | Primitive Values                                                                            |
| `tests/property/validation.properties.ts`       | 3          | Validation                                                                                  |
| `tests/property/rootPath.properties.ts`         | 1          | Root Path                                                                                   |
