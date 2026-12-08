# Invariants

> Property-based invariants verified via [fast-check](https://fast-check.dev/). See `tests/property/` for implementations.

## getInvalidKeys

| #   | Invariant                                    | Description                                                                                                                                               |
| --- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Exact equality with expected keys            | Result Set equals exactly the set of `String(issue.path[0])` keys from all issues with non-empty path. No keys missing, no keys invented.                 |
| 2   | Path-less issues ignored                     | Issues without `path` or with `path.length === 0` contribute no keys to the result. Only issues with a non-empty path produce output.                     |
| 3   | Object segment extraction                    | When `path[0]` is `{ key: K }`, the extracted key equals `String(K)`. When `path[0]` is a bare `PropertyKey`, the extracted key equals `String(path[0])`. |
| 4   | Idempotency                                  | Calling `getInvalidKeys` twice on the same issues produces the same Set. The function has no side effects.                                                |
| 5   | Issues without path produce no keys stripped | When no issue has a `path`, `omitKeys(params, getInvalidKeys(issues))` holds exactly the own keys of `params`, each with the same value.                  |

## omitKeys

| #   | Invariant                   | Description                                                                                                               |
| --- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 1   | Exclusion guarantee         | No key from the `keys` Set appears in the result object. `Object.keys(result)` ∩ `keys` = ∅.                              |
| 2   | Retention guarantee         | Every own key of `params` NOT in `keys` appears in the result with the same value. No data is lost for non-excluded keys. |
| 3   | No mutation                 | The input `params` object is not modified. A fresh object is always returned.                                             |
| 4   | Empty exclusion is identity | `omitKeys(params, new Set())` deep-equals `params` (same own keys and values).                                            |

## pickKeys

| #   | Invariant              | Description                                                                                                |
| --- | ---------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1   | Selection guarantee    | The result holds exactly the own keys of `params` that are in `keys`, each with the same value.            |
| 2   | Complement of omitKeys | `{ ...omitKeys(params, keys), ...pickKeys(params, keys) }` has exactly the own keys and values of `params`. |

## Validation Pipeline (forwardState interceptor)

| #   | Invariant                                | Description                                                                                                                                                                                              |
| --- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Valid params pass-through                | With a subset schema (simulating Zod strip mode), validated keys are preserved with correct values AND extra keys pass through in non-strict mode. Tests with non-echo schema to avoid tautology.        |
| 2   | Invalid key stripping                    | When the schema rejects a key for good — its value is `null`, which is never tried as text — the key is absent from result AND each key alongside it carries the schema's output for the repaired query — or its value as the repair built it when that query fails too.  |
| 3   | defaultSearch recovery                   | When the schema rejects keys for good and the route has `defaultSearch`, each rejected key takes its default AND each key of the repaired query carries the schema's output — or its value as the repair built it when that query fails too. A default for a key that was not rejected is merged as given. |
| 4   | Strict mode output isolation             | With `strict: true`, on valid params and on a repaired query the schema accepts, result params equal the schema's output exactly. No keys from the original params leak through.                        |
| 5   | Non-strict mode: override + preservation | With `strict: false`, schema-transformed values (uppercased) override originals for known keys, while extra keys pass through unchanged. Tests with transforming schema to prove override, not identity. |
| 6   | Async rejection                          | If `~standard.validate()` returns a Promise, TypeError is thrown, and the plugin never awaits. A rejection of that Promise — zod's answer to a throw in the schema — reaches no `unhandledRejection` listener, and its error is logged once per navigation in mode `"development"` and never in mode `"production"` — the property sets no `onError`. The property draws resolves / rejects × development / production and requires every combination (#2851). |

Rows 1–5, and Decoded Text row 1, run each schema in the three forms a library answers in — zod's `{ value }` / `{ issues }`, valibot's (`typed` on both, and a failure that carries a `value` of its own) and a success that spells `issues: undefined` — and each requires every form to have answered (#2851). The "Answer forms" cell checks the wrapper itself: each form answers as its library does, and every form is drawn.

## Channel Isolation

| #   | Invariant                                   | Description                                                                                                                                                                                                                                                                                                                             |
| --- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The schema is handed the QUERY channel only | For either call shape (`navigate(name, params)` or `navigate(name, params, search)`) and either `strict` setting, the schema is handed the `search` the caller passed and no key of the params bag — path slot or application data; a declared query name in `params` is refused before the schema runs. On a route without defaults, the committed `state.params` is the bag the caller passed and `state.search` the schema's output, so a name in both bags keeps each bag's own value (#1564, #3154). |

## Decoded Text

| #   | Invariant                    | Description                                                                                                                                                                                                                                                                      |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A text schema ignores format | A schema that accepts only text, each value by an arbitrary predicate over it, settles a URL to the same `search` and `path` under the default formats as under `numberFormat` / `booleanFormat: "none"` — for a key's value and for an array element. A control cell shows the two formats decode `?a=17` apart. The property counts the runs where a decoded value — a number, a boolean, a key's value, an array element, each counted apart — was handed to the schema and its key kept, the case the text decides, and requires each count to be above zero. |
| 2   | The issues are the schema's own | For a text schema with a rule that judges the whole query and may name a key or the query itself, `onError` is handed either the decoded query or the last query the schema was handed, and its issues are exactly what the schema answers on that query. The property counts the calls that got the only query, the decoded one after text runs, the last text run's, and a run of its own with a value back as decoded, and the calls after text runs whose issues hold the rule's; it requires each count to be above zero. |

## Factory Options Validation

| #   | Invariant                | Description                                                                                                |
| --- | ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| 1   | Valid mode accepted      | `"development"` and `"production"` do not throw. `undefined` does not throw (defaults to `"development"`). |
| 2   | Invalid mode rejected    | Any string that is not `"development"` or `"production"` causes `TypeError`.                               |
| 3   | Valid strict accepted    | `true`, `false`, and `undefined` do not throw.                                                             |
| 4   | Invalid strict rejected  | Any non-boolean, non-undefined value causes `TypeError`.                                                   |
| 5   | Valid onError accepted   | A function or `undefined` does not throw.                                                                  |
| 6   | Invalid onError rejected | Any non-function, non-undefined value causes `TypeError`.                                                  |

## Dev-time defaultSearch Check

| #   | Invariant                      | Description |
| --- | ------------------------------ | ----------- |
| 1   | `replace()` checks as a reload | For an arbitrary old and new table, up to three levels deep, of routes whose default the schema accepts, rejects or has nothing to judge — no `defaultSearch`, or no `searchSchema` — the messages the router logs on `replace()` are, in order, the messages `usePlugin()` logs on the new table from scratch; from scratch, the check warns about each rejected default of the new table, parent before child in definition order, and about nothing else (#3126). The property counts the routes the old table had by name whose default the new table's schema rejects, at the top level and below it, and requires each count to be above zero. |

## Test Files

| File                                      | Invariants | Category                                       |
| ----------------------------------------- | ---------- | ---------------------------------------------- |
| `tests/property/helpers.properties.ts`    | 11         | getInvalidKeys, omitKeys, pickKeys             |
| `tests/property/validation.properties.ts` | 6          | Factory Options Validation                     |
| `tests/property/pipeline.properties.ts`   | 9          | Validation Pipeline (forwardState interceptor), Channel Isolation, Decoded Text |
| `tests/property/dev-check.properties.ts`  | 1          | Dev-time defaultSearch Check                   |
