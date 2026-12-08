# @real-router/search-schema-plugin

## 0.14.0

### Minor Changes

- [#3155](https://github.com/greydragon888/real-router/pull/3155) [`f1abf84`](https://github.com/greydragon888/real-router/commit/f1abf84d7325b36a0cdfa2daaa176e392d8a84f9) Thanks [@greydragon888](https://github.com/greydragon888)! - The schema is handed the query channel alone, `search`, and the params bag passes through untouched ([#3154](https://github.com/greydragon888/real-router/issues/3154)).

  The schema was handed every key of the params bag that names no path slot — the application's own data, a `forwardTo` hop's `defaultParams` — and its verdict was written back there. So `strict: true` deleted application data from `state.params`, and a strict schema (`z.strictObject`) rejected the whole query over a key the router never prints as a query ([#1553](https://github.com/greydragon888/real-router/issues/1553)).

  **Breaking:** a schema no longer validates or rewrites keys of the params bag. Pass query values in `search`: the third argument of `navigate()` and `buildPath()`, `routeSearch` on a link.

  - The schema and `onError` are handed the query alone, and what they return is the query: a key `onError` adds is written to `search`, never to `params`.
  - `strict: true` keeps every key of `state.params`, and a name in both bags keeps its own value in each.
  - A schema's `.default()` for a key the application passes only in the params bag now fills the query: `state.search` and the URL carry it under the default `queryParamsMode: "loose"`. A schema that requires such a key rejects the query. The same holds for `buildPath(name, { …, q })` with `q` declared as a query param, the retired single-bag spelling: the href prints the schema's default, or the restored `defaultSearch` value, for `q`.
  - A removal marker (`{ q: undefined }`) in the params bag no longer makes the router throw a `TypeError` when the schema defaults `q`: the default fills the query, as it does for the same marker in `search`, and `navigate()` and `buildPath()` agree.
  - A query param of the target route in the params bag — from a `forwardTo` hop's `defaultParams`, from the caller of a `forwardTo` route, from an inner `forwardState` interceptor, or from a plugin's own `PluginApi.forwardState` call — is refused whatever the schema answers, as it is without this plugin: the router throws its `TypeError`, and `canNavigateTo` answers `false`. The plugin used to drop such a key first when the schema rejected its value, or under `strict: true` when the schema does not output it.
  - With `persistent-params-plugin` registered after this plugin and `strict: true`, a value in the params bag that plugin refuses, such as `null`, an object or an array, now reaches it and throws its `TypeError`, as without this plugin.

## 0.13.0

### Minor Changes

- [#3140](https://github.com/greydragon888/real-router/pull/3140) [`011e0f8`](https://github.com/greydragon888/real-router/commit/011e0f8c8ec0979a83cc48658020f0e62a7d24e7) Thanks [@greydragon888](https://github.com/greydragon888)! - Refuse any thenable a schema answers with as an async answer, and handle its rejection ([#3113](https://github.com/greydragon888/real-router/issues/3113))

  `~standard.validate()` answering a thenable — a promise of another realm, or
  any object or function with a callable `then` — is adopted by core's
  `adoptThenable`, as a native `Promise` was recognised before:

  - On a navigation, the run throws `Async schema validation is not supported`,
    and the thenable's rejection is handled: logged in mode `"development"`
    without `onError`, as a native Promise's is. Such an answer was refused as not
    a Standard Schema result, and its rejection was unhandled.
  - In the `defaultSearch` check, such an answer is skipped, as a native Promise
    is, and its rejection is a `warn` with the schema's error. Another realm's
    promise made `usePlugin()` throw the not-a-result `TypeError`.
  - A `then` that throws on its read fails the run with its error, as the
    schema's own throw does.

  **Breaking Change:** a result object that also carries a callable `then` —
  `{ value, then() {} }` — is refused as an async answer, where it was read as a
  result and the navigation committed. A result does not carry a callable `then`;
  `await` on such an answer treats it as a thenable too.

## 0.12.2

### Patch Changes

- [#3134](https://github.com/greydragon888/real-router/pull/3134) [`d0bdf94`](https://github.com/greydragon888/real-router/commit/d0bdf94a2b7508b609e9e7722a6240a86c409568) Thanks [@greydragon888](https://github.com/greydragon888)! - The `defaultSearch` check covers every route of the new table on `replace()`, not only the routes of new names ([#3126](https://github.com/greydragon888/real-router/issues/3126))

  In mode `"development"` (the default) the plugin checks each route's `defaultSearch` against its `searchSchema` at `usePlugin()`, and on `getRoutesApi(router).add()`, `replace()` and an `update()` of a route's `defaultSearch`. On `replace()` it checked only the routes whose names the old table did not have. A route that `replace()` declares again under a name the old table had — as a hot module replacement (HMR) update does — went unchecked until a full reload, so an edit to its `defaultSearch` or its `searchSchema` that made the schema reject the default drew no warning.

  Now `replace()` checks the new table as `usePlugin()` does: each route declared again is checked, at any depth, and a route whose default its schema rejects, or throws on, is reported on every `replace()`, whether it changed or not, as a full reload reports it. `add()`, `update()`, `remove()`, `clear()` and the plugin API's `setRootPath()` check what they checked before.

## 0.12.1

### Patch Changes

- [#3127](https://github.com/greydragon888/real-router/pull/3127) [`3b116e9`](https://github.com/greydragon888/real-router/commit/3b116e92144b0df31bec151ac73c8564f1df2b9e) Thanks [@greydragon888](https://github.com/greydragon888)! - The `defaultSearch` check reports a schema that throws as a warning instead of failing `usePlugin()` ([#3114](https://github.com/greydragon888/real-router/issues/3114))

  In mode `"development"` (the default) the plugin checks each route's `defaultSearch` against its `searchSchema`. A schema whose `~standard.validate()` threw synchronously on the default — a hand-written one that reads a number as text, say; zod answers such a throw with a rejected Promise — was not caught:

  - `usePlugin()` threw, and neither the plugin nor the plugins registered in the same `usePlugin()` call were installed; `cloneRouter()` threw the same way;
  - on `getRoutesApi(router).add()` / `replace()` / `update()` the throw reached core's listener isolation and was logged as `[router] Error in listener for TREE_CHANGED:` at level `error`;
  - the routes after the throwing one went unchecked.

  Now the throw is a finding of the check, as a rejected answer is: one `logger.warn` under the plugin's context, `Route "<name>": the schema threw on defaultSearch.`, with the thrown value, and the check goes on to the other routes. Like the check's other findings it is a warning, so the router logger's level `"error-only"` filters it out.

## 0.12.0

### Minor Changes

- [#3011](https://github.com/greydragon888/real-router/pull/3011) [`5b57cbf`](https://github.com/greydragon888/real-router/commit/5b57cbfbbc81080f367affc1204df41313e09232) Thanks [@greydragon888](https://github.com/greydragon888)! - Refuse a second registration on a router that already carries the plugin ([#2974](https://github.com/greydragon888/real-router/issues/2974))

  `router.usePlugin(searchSchemaPlugin(options))` on a router that already
  carries the plugin, under any options, throws an `Error` with no `code` before
  it registers anything:

  ```text
  [search-schema-plugin] is already registered on this router — a clone already carries the plugins of its base router
  ```

  A clone counts: `cloneRouter`, and `createRequestScope` through it, re-run the
  base router's plugin factories, so a request router already carries the plugin.
  The first instance keeps working, and after its `unsubscribe()` the router takes
  the plugin again.

  **Breaking Change:** the repeat was accepted, so every schema ran twice and each
  rejection was reported twice; `@real-router/validation-plugin` refused only a
  repeat of the same factory object. Remove the second registration — on a request
  clone, the base router's registration already covers it.

### Patch Changes

- Updated dependencies [[`5b57cbf`](https://github.com/greydragon888/real-router/commit/5b57cbfbbc81080f367affc1204df41313e09232)]:
  - @real-router/core@0.170.1

## 0.11.0

### Minor Changes

- [#2996](https://github.com/greydragon888/real-router/pull/2996) [`749176a`](https://github.com/greydragon888/real-router/commit/749176a702f284e48ff4351a44a4e41d48fd4f2b) Thanks [@greydragon888](https://github.com/greydragon888)! - The plugin logs through the router's logger instead of `console` ([#2975](https://github.com/greydragon888/real-router/issues/2975))

  The plugin's messages go to the router's logger, under the context
  `search-schema-plugin`: in `mode: "development"` without `onError`, the report
  of rejected search params and the error of a schema that answers a search with
  a rejected Promise as `logger.error`, and in `mode: "development"`, both
  findings of the `defaultSearch` check as `logger.warn`. The router's `logger`
  option — its `level` and its `callback` — applies to them. With the default
  logger the console shows the same lines as before.

  **Breaking Change:** the messages no longer reach `console` under a `level`
  that filters them — `"none"`, and `"error-only"` for the two `defaultSearch`
  warnings. To keep them under such a level, read them in the router's
  `logger.callback` with `callbackIgnoresLevel: true`: it receives each under the
  context `search-schema-plugin`, without the `[search-schema-plugin]` head the
  console prints.

## 0.10.0

### Minor Changes

- [#2987](https://github.com/greydragon888/real-router/pull/2987) [`70ff55c`](https://github.com/greydragon888/real-router/commit/70ff55c5a7c0eb79f02b9a3eda16bd678d8ce7e8) Thanks [@greydragon888](https://github.com/greydragon888)! - Read each `~standard.validate()` answer by `issues`, as Standard Schema does, and handle the rejection of a Promise answer ([#2851](https://github.com/greydragon888/real-router/issues/2851))

  **Breaking Change:** the success member of the exported `StandardSchemaV1Result` is now `{ readonly value: Output; readonly issues?: undefined }`, as the spec types it. Code that narrows a result with `"issues" in result` and then reads `result.issues` as an array no longer compiles, since `result.issues` may be `undefined`. Test `result.issues` itself: it is truthy on a failure. A hand-written schema whose success answer carries a truthy `issues` that is not an array, such as `{ value, issues: {} }`, read as a success; it now refuses the navigation with a `TypeError`, and the type refuses it too. Answer a success without a truthy `issues`.

  **Migration:**

  ```diff
  - const issues = "issues" in result ? result.issues : [];
  + const issues = result.issues ?? [];
  ```

  - A failure that carries a `value` as well, as valibot's does, is now read as a rejection. The rejected keys are stripped and their `defaultSearch` values restored, mode `"development"` logs the rejection, and `onError` is called. Before, the failing value was written to the state and the URL.
  - So a valibot `v.string()` field handed `?q=17` settles as `"17"`: the rejected number is tried as text, as it is for zod. Before, the number `17` the failure carried was written.
  - `issues` decides. A truthy `issues`, an empty array included, is a failure. A success spelled `{ value, issues: undefined }` no longer draws a false warning from the dev `defaultSearch` check.
  - An answer object with neither a truthy `issues` nor a `value` is refused with a `TypeError` that names the route; before, it failed with `issues is not iterable`. In mode `"development"`, such a schema on a route with a `defaultSearch` makes `usePlugin()` throw. On `add`, `replace` or `update` the change commits, and core logs the error.
  - A Promise from `~standard.validate()` is still refused with a `TypeError`, and its rejection is now handled. zod answers a throw in a transform or a refinement with a rejected Promise, and that unhandled rejection ended a Node process. In mode `"development"`, the plugin logs the schema's error with `console.error` when `onError` is not set, and the dev `defaultSearch` check reports it with `console.warn` whatever `onError` is. On a navigation in mode `"production"`, or with `onError` set, the schema's error is dropped, and the refusal is all that remains. An async refinement or transform stays unsupported: when one throws, zod abandons a rejected Promise of its own in its synchronous attempt, which never reaches the plugin and stays unhandled.

## 0.9.1

### Patch Changes

- [#2942](https://github.com/greydragon888/real-router/pull/2942) [`bf8f55c`](https://github.com/greydragon888/real-router/commit/bf8f55ca3c320fb7c31eeaf96aae2e41e9375897) Thanks [@greydragon888](https://github.com/greydragon888)! - Drop the casts `@real-router/core`'s state types make redundant ([#2834](https://github.com/greydragon888/real-router/issues/2834))

  No runtime change in this package.

- Updated dependencies [[`bf8f55c`](https://github.com/greydragon888/real-router/commit/bf8f55ca3c320fb7c31eeaf96aae2e41e9375897)]:
  - @real-router/core@0.159.0

## 0.9.0

### Minor Changes

- [#2855](https://github.com/greydragon888/real-router/pull/2855) [`4550042`](https://github.com/greydragon888/real-router/commit/455004220a600c3d0270874cb729d2b1a9152eff) Thanks [@greydragon888](https://github.com/greydragon888)! - A number or boolean the schema rejects is tried once more as its text ([#2725](https://github.com/greydragon888/real-router/issues/2725))

  Under `numberFormat` / `booleanFormat: "auto"` (the default) the router decodes `?q=17` to the number `17` and `?q=true` to `true`, so a `z.string()` field rejected them and the plugin removed the key — a search for `17` did not survive a reload. The plugin now runs the schema again on the query with each rejected number or boolean — a key's value or an array element — replaced by its text, `String(value)`, and keeps the text where the schema accepts it. A schema that judges in stages — a discriminated union, a refinement that runs once the object parses — names a number only once another value is text, so a run follows for each value it names next; no value is tried twice. `?q=17` now gives `{ q: "17" }`, and `?step=2&code=123456` on a discriminated union `{ step: "2", code: "123456" }`, as under `"none"`. A key the text does not fix goes back as decoded, and the repair goes by the schema's issues on that query: where step 2 needs a six-digit code, `?step=2&code=abc` now gives `{ step: "2" }`, as under `"none"`, while the rejected number `step` used to make way for its `defaultSearch` value, `{ step: "1", code: "abc" }`. A number or boolean the caller passes is tried the same way, under every format: `navigate("search", {}, { q: 17 })` keeps `q: "17"`, and `buildPath("search", {}, { q: 17 })` prints `?q=17`.

  - Under `booleanFormat: "empty-true"` a key without a value decodes to `true`, so a `z.string()` field now keeps it as `"true"` and the URL prints `?q=true`. Declare the field `z.boolean()` to read it as a flag.
  - `buildPath(name, params)` without a search argument threw `TypeError: Cannot convert undefined or null to object` whenever the plugin kept a key of `params` that is not a path slot — a query key the route declares, or one it does not. It now builds the path, and a `<Link routeParams>` holding a query key of the route gets its `href` back without a URL plugin.

  **Breaking change:**

  - `onError` is called after the text runs, and only when issues are left: a query the text fixes no longer reaches it. Its `params` hold each key the text fixed as text and every other key as decoded, and its issues are the schema's own on those `params`. An `onError` that turned such values into text itself can drop that code.
  - Each validation runs the schema once more per round of texts, and once more on the query the runs settle on when the text fixed some of the keys it tried and not the others, where it ran at most twice: up to four times for a schema that reports every issue at once, and a round per value for one that stops at its first issue. A side effect in the schema runs again.
  - A schema that throws, or answers with a Promise, on a query that holds a text — which every run after the first can, the repair's included — now refuses where the number was removed or handed to `onError`: the navigation rejects, `buildPath()` and `router.buildUrl()` throw, `canNavigateTo()` answers `false` and a `<Link>` gets no `href`. zod hands a throw in a transform or a refinement back as a rejected Promise, which the plugin refuses with the async `TypeError` and leaves unhandled, so a Node process without an `unhandledRejection` handler ends; a schema that throws itself refuses with its own error. Report an issue instead of throwing.
  - A number or boolean passed in the params bag for a query key of the route — or of the route a `forwardTo` alias leads to — was removed as rejected. Its text is now accepted, so core refuses it as it refuses any value in that bag: through an alias, `navigate("old", { q: 17 })` rejects and `canNavigateTo("old", { q: 17 })` answers `false`; under a URL plugin, `router.buildUrl(name, { q: 17 })` throws. A `<Link routeParams={{ q: 17 }}>` gets no `href` under a URL plugin, and through an alias without one, the alias's own path. Pass the query in the search argument or `routeSearch`.
  - In `mode: "development"` the `console.error` message is new. It lists each issue with the value it is about in that query; under each listed key the text did not fix, what the last text run said about it, with its values as text, and each element tried as text that none of those issues names, marked `no issue reported` — a rule may name only the first element it refuses, or the array as a whole; and it explains the decoding when a rejected value is a number, a boolean or `null`. A key the text fixes is listed only when an issue on that query names it. Its first line reads `Route "…": the schema rejected these search params` where it read `Route "…": invalid search params`, so a test or a log filter that matches the old text has to match the new one; the issues are still the second argument.

## 0.8.0

### Minor Changes

- [#2846](https://github.com/greydragon888/real-router/pull/2846) [`47a0d9d`](https://github.com/greydragon888/real-router/commit/47a0d9d47cb772d97295193e4ebe5ca1653ea9ba) Thanks [@greydragon888](https://github.com/greydragon888)! - Keys kept after a failed validation now carry the schema's output ([#2824](https://github.com/greydragon888/real-router/issues/2824))

  When validation fails, the plugin strips the rejected keys and restores their `defaultSearch` values, as before, and now validates that repaired query once more and writes back what the schema outputs for it. The keys the schema had accepted used to come back as decoded:

  - `z.coerce.number()` under `numberFormat: "none"`: `?status=nope&page=2` gave `{ page: "2" }` and now gives `{ page: 2 }`, as `?page=2` does.
  - Transforms and `.default()` apply: `?q=%20shoes%20&status=nope` gave `{ q: " shoes " }` and now gives `{ q: "shoes", sort: "name" }`.

  The second run happens only when the first one fails, and never when `onError` is set. A repaired query the schema still rejects — a path-less `refine` issue, for one, names no key to repair — is written back as decoded, as before.

  **Breaking change:** the documentation said a failed validation leaves the other keys as decoded and, under `strict: true`, keeps the keys the schema does not declare. When the repaired query passes:

  - The kept keys are the schema's output, as after a valid query: code that read `"2"` there reads `2`.
  - `strict: true` drops the keys the schema does not declare. Declare a key in the schema to keep it.
  - An absent key takes the schema's `.default()` ahead of its `defaultSearch` value, as on a valid query. Where the two differ, keep one.

  On every repair, a rejected key's `defaultSearch` value goes through the schema, so write it in the form the schema outputs (`page: 1`, not `"1"`); a schema that throws on it refuses the navigation. The schema runs twice, so a side effect in it runs twice.

## 0.7.0

### Minor Changes

- [#2299](https://github.com/greydragon888/real-router/pull/2299) [`9b088dd`](https://github.com/greydragon888/real-router/commit/9b088dd8571f51da88c0703fef7b1d96bfaefa45) Thanks [@greydragon888](https://github.com/greydragon888)! - Declare `@real-router/core` as a peer, not a dependency ([#2294](https://github.com/greydragon888/real-router/issues/2294))

  Core identifies a router by object identity in a module-level `WeakMap`, so two
  copies in one dependency tree mean two registries and a router built by one is
  refused by the other. As a plain `dependency` the second copy is installable by
  ordinary resolution: a caret range on a `0.x` version pins to the MINOR, and this
  package bumps its minor whenever core does.

  As a peer the installer keeps ONE copy. `@real-router/route-utils`,
  `@real-router/ssr-data-plugin` and `@real-router/rsc-server-plugin` already
  declared it this way; this finishes the migration for the rest.

  Applications that already list `@real-router/core` explicitly are unaffected.
  npm installs peers automatically since v7, and pnpm does when `auto-install-peers`
  is on (its default since v8). **Yarn does not** — a Yarn project must add
  `@real-router/core` to its own dependencies.

### Patch Changes

- Updated dependencies [[`9b088dd`](https://github.com/greydragon888/real-router/commit/9b088dd8571f51da88c0703fef7b1d96bfaefa45)]:
  - @real-router/core@0.135.0

## 0.6.10

### Patch Changes

- Updated dependencies [[`f9d41fc`](https://github.com/greydragon888/real-router/commit/f9d41fc60760436f6a1fd5d98744e368f6a78142)]:
  - @real-router/core@0.134.0

## 0.6.9

### Patch Changes

- Updated dependencies [[`907fa45`](https://github.com/greydragon888/real-router/commit/907fa45276873c40e802ba4d5f0f66d4ba1142e0)]:
  - @real-router/core@0.133.0

## 0.6.8

### Patch Changes

- Updated dependencies [[`64fef0e`](https://github.com/greydragon888/real-router/commit/64fef0ef6156dc38cb7bef68edbd0530474bef26)]:
  - @real-router/core@0.132.0

## 0.6.7

### Patch Changes

- Updated dependencies [[`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec)]:
  - @real-router/core@0.131.0

## 0.6.6

### Patch Changes

- Updated dependencies [[`be181b8`](https://github.com/greydragon888/real-router/commit/be181b876a28627aaac4d14f2ba3b4332f1623c8)]:
  - @real-router/core@0.130.0

## 0.6.5

### Patch Changes

- Updated dependencies [[`8266141`](https://github.com/greydragon888/real-router/commit/8266141e61597bf4cd83ba7d6c38a0f11db31c1c)]:
  - @real-router/core@0.129.0

## 0.6.4

### Patch Changes

- Updated dependencies [[`5ea7504`](https://github.com/greydragon888/real-router/commit/5ea75040d87450269f7990dd1f5bcfcff26b59ff)]:
  - @real-router/core@0.128.0

## 0.6.3

### Patch Changes

- Updated dependencies [[`2cf4754`](https://github.com/greydragon888/real-router/commit/2cf4754458284abf5b89be09f88ecf55b5c31ae9)]:
  - @real-router/core@0.127.0

## 0.6.2

### Patch Changes

- [#2101](https://github.com/greydragon888/real-router/pull/2101) [`48ac003`](https://github.com/greydragon888/real-router/commit/48ac0035f14e7ba8ddf073b96d6df9c2acfe90fd) Thanks [@greydragon888](https://github.com/greydragon888)! - Documented: the schema now governs what other plugins inject, too ([#1938](https://github.com/greydragon888/real-router/issues/1938))

  `CLAUDE.md`, `ARCHITECTURE.md` and `README.md` carried a caveat naming
  `persistent-params-plugin`'s SECOND interceptor — one this plugin could not
  reach, registered on `buildPath` below the route-default merge. That plugin has
  stood down from it, so the caveat named something that no longer exists.

  No code change here: the seam this plugin already registers is the one both doors
  run (core [#2087](https://github.com/greydragon888/real-router/issues/2087)), and the guarantee is pinned from the other side by
  `schema-governs-the-href-1938` in `persistent-params-plugin`, whose CONTROL cell
  shows an ACCEPTED value still reaching the href.

- Updated dependencies [[`48ac003`](https://github.com/greydragon888/real-router/commit/48ac0035f14e7ba8ddf073b96d6df9c2acfe90fd)]:
  - @real-router/core@0.126.0

## 0.6.1

### Patch Changes

- Updated dependencies [[`b34ff6c`](https://github.com/greydragon888/real-router/commit/b34ff6cb71fea684105f69839c653e369a0aa6a0)]:
  - @real-router/core@0.125.0

## 0.6.0

### Minor Changes

- [#2096](https://github.com/greydragon888/real-router/pull/2096) [`a859a82`](https://github.com/greydragon888/real-router/commit/a859a82b900124f6ade96e32056a7b9f5828b848) Thanks [@greydragon888](https://github.com/greydragon888)! - The schema now governs `router.buildPath` too ([#2087](https://github.com/greydragon888/real-router/issues/2087))

  Not one line of this package changed. Core's href door runs the `forwardState`
  seam this plugin already registers, so the schema reaches `router.buildPath`
  without a new hook — which reverses a position three of this package's documents
  recorded as deliberate:

  > `buildPath` is a pure URL builder. Validation is a navigation-time concern.

  That held only while the builder printed what navigation prints. With a route
  `defaultSearch` it did not — the href and the click disagreed — and a builder
  that prints a different URL is not one anyone can use. `ARCHITECTURE.md`,
  `CLAUDE.md` and `README.md` now say so, and the four tests that pinned the bypass
  assert the agreement instead.

  **What changes for you.** `router.buildPath(...)` output is now schema-shaped:
  unknown keys are stripped under `strict`, defaults are applied, and transforms
  run. Under `strict` a value the schema rejects no longer reaches the href — it is
  replaced by the route default, or dropped, exactly as it is on `navigate`.

  One channel is still out of reach: `persistent-params-plugin`'s own `buildPath`
  interceptor runs below the merge and after this schema, so a stored value the
  schema rejects can still reach the printed URL. That closes with [#1938](https://github.com/greydragon888/real-router/issues/1938).

### Patch Changes

- Updated dependencies [[`a859a82`](https://github.com/greydragon888/real-router/commit/a859a82b900124f6ade96e32056a7b9f5828b848)]:
  - @real-router/core@0.124.0

## 0.5.43

### Patch Changes

- Updated dependencies [[`0fd94e5`](https://github.com/greydragon888/real-router/commit/0fd94e56611b763280b277063171f57c93b4fc73)]:
  - @real-router/core@0.123.0

## 0.5.42

### Patch Changes

- Updated dependencies [[`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2), [`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2)]:
  - @real-router/core@0.122.0

## 0.5.41

### Patch Changes

- Updated dependencies [[`1cff33c`](https://github.com/greydragon888/real-router/commit/1cff33cee5656c264a02ded60a895909d837166f)]:
  - @real-router/core@0.121.0

## 0.5.40

### Patch Changes

- [#2076](https://github.com/greydragon888/real-router/pull/2076) [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2) Thanks [@greydragon888](https://github.com/greydragon888)! - The plugin's frozen surface reads a captured `Object.freeze` ([#2073](https://github.com/greydragon888/real-router/issues/2073))

  A value this package freezes at RUNTIME was frozen through the live
  `Object.freeze`, so an application that re-pointed the intrinsic after boot got
  back an object that is not frozen at all. It now reads a module-load capture.

  ⚠ Capture narrows the window from "any time after boot" to "before this module
  loads"; a shim evaluated ahead of the router still wins ([#1798](https://github.com/greydragon888/real-router/issues/1798)). It is robustness
  against polyfills, instrumentation, extensions and test doubles, not a security
  boundary. Module-scope constants are out of scope by the same argument — they are
  frozen before any application code can run.

- Updated dependencies [[`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2), [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2)]:
  - @real-router/core@0.120.1

## 0.5.39

### Patch Changes

- Updated dependencies [[`b35222d`](https://github.com/greydragon888/real-router/commit/b35222d062fad5b17c1939f64c685ac7ace27931)]:
  - @real-router/core@0.120.0

## 0.5.38

### Patch Changes

- Updated dependencies [[`9553b9f`](https://github.com/greydragon888/real-router/commit/9553b9f879e4a7d6535b2243bc8e9fbbbc41a9b1)]:
  - @real-router/core@0.119.0

## 0.5.37

> ⚠ **Never published** — there is no `0.5.37` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.5.38**.

### Patch Changes

- Updated dependencies [[`c6aff93`](https://github.com/greydragon888/real-router/commit/c6aff93137d7833df2adec104790187ff2d19399)]:
  - @real-router/core@0.118.0

## 0.5.36

### Patch Changes

- Updated dependencies [[`505ec29`](https://github.com/greydragon888/real-router/commit/505ec29c62b5bb80492378e3d12cd89556a6226f)]:
  - @real-router/core@0.117.0

## 0.5.35

### Patch Changes

- Updated dependencies [[`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e)]:
  - @real-router/core@0.116.0

## 0.5.34

### Patch Changes

- Updated dependencies [[`9134481`](https://github.com/greydragon888/real-router/commit/913448155c181b6f712a9e9d0da4b949d80703a4)]:
  - @real-router/core@0.115.0

## 0.5.33

### Patch Changes

- Updated dependencies [[`fda4b60`](https://github.com/greydragon888/real-router/commit/fda4b60c0fe87b03d45d9058af150ae55d250a4c)]:
  - @real-router/core@0.114.0

## 0.5.32

### Patch Changes

- Updated dependencies [[`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493)]:
  - @real-router/core@0.113.0

## 0.5.31

### Patch Changes

- Updated dependencies [[`96d0400`](https://github.com/greydragon888/real-router/commit/96d0400d823c3aed9d9afc0044ebee663b8669bb)]:
  - @real-router/core@0.112.0

## 0.5.30

### Patch Changes

- Updated dependencies [[`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6)]:
  - @real-router/core@0.111.0

## 0.5.29

### Patch Changes

- Updated dependencies [[`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc)]:
  - @real-router/core@0.110.0

## 0.5.28

### Patch Changes

- [#1995](https://github.com/greydragon888/real-router/pull/1995) [`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195) Thanks [@greydragon888](https://github.com/greydragon888)! - Deciding intrinsics are read from a module-load capture ([#1971](https://github.com/greydragon888/real-router/issues/1971))

  6 reads of `Object.keys` / `hasOwn` / `entries` / `values` /
  `getPrototypeOf` in this package went to the live global, where an application
  can re-point them after boot. They are now read once at module load — the
  doctrine `@real-router/core`'s `guards.ts` states, extended across the repository
  by the sweep in [#1971](https://github.com/greydragon888/real-router/issues/1971).

  The reads are the plugin's two rebuild loops — `#writeBack`, which reassembles
  `params` and `search` from the validated result, and `omitKeys`. Both BUILD a
  fresh bag from what they enumerate, so a re-pointed `entries` does not let a key
  through unvalidated: it makes the key vanish. The schema runs, reports success,
  and its coerced output reaches neither `state.search` nor the URL — while the
  caller's own untouched keys are dropped alongside it.

  ⚠ **What capture does NOT buy**, stated because the doctrine states it: it
  narrows the window from "any time after boot" to "before the module loads". A
  shim evaluated ahead of the module still wins ([#1798](https://github.com/greydragon888/real-router/issues/1798)).
  This is robustness against polyfills, RUM/APM instrumentation, browser extensions
  and test doubles — not a security boundary, since re-pointing `Object.keys`
  already requires script execution.

  No behaviour change in a healthy environment: an intrinsic nobody touched answers
  the same either way.

- Updated dependencies [[`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195)]:
  - @real-router/core@0.109.2

## 0.5.27

### Patch Changes

- Updated dependencies [[`1ff2fc2`](https://github.com/greydragon888/real-router/commit/1ff2fc24ec85219c894e3886a85808180211ce49)]:
  - @real-router/core@0.109.0

## 0.5.26

### Patch Changes

- Updated dependencies [[`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7)]:
  - @real-router/core@0.108.0

## 0.5.25

### Patch Changes

- Updated dependencies [[`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60), [`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60)]:
  - @real-router/core@0.107.0

## 0.5.24

> ⚠ **Never published** — there is no `0.5.24` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.5.25**.

### Patch Changes

- Updated dependencies [[`7136e7f`](https://github.com/greydragon888/real-router/commit/7136e7f999560f8a617a7d6c2d1aa6c49c3f89fc)]:
  - @real-router/core@0.106.0

## 0.5.23

### Patch Changes

- Updated dependencies [[`5e7d2d8`](https://github.com/greydragon888/real-router/commit/5e7d2d8e4f2042af8d51797cac9b230437bae39e)]:
  - @real-router/core@0.105.0

## 0.5.22

### Patch Changes

- Updated dependencies [[`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4), [`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4)]:
  - @real-router/core@0.104.0

## 0.5.21

### Patch Changes

- Updated dependencies [[`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6), [`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6)]:
  - @real-router/core@0.103.0

## 0.5.20

### Patch Changes

- Updated dependencies [[`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038), [`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038)]:
  - @real-router/core@0.102.0

## 0.5.19

### Patch Changes

- Updated dependencies [[`7f24406`](https://github.com/greydragon888/real-router/commit/7f24406ac163810e616bf6fa0960478af2fea10b)]:
  - @real-router/core@0.101.0

## 0.5.18

### Patch Changes

- [#1905](https://github.com/greydragon888/real-router/pull/1905) [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855) Thanks [@greydragon888](https://github.com/greydragon888)! - A validated schema result no longer disappears between the plugin and the URL ([#1852](https://github.com/greydragon888/real-router/issues/1852))

  The plugin rebuilds `params` and `search` key by key with `dst[key] = value`,
  under names taken from the route and from the caller's state. That is `[[Set]]`,
  so an accessor on `Object.prototype` under one of those names took the write.
  Measured on `/users/:id`:

  - a getter-only or non-writable property REJECTED the navigation outright;
  - a getter+setter pair lost the path slot silently and left core reporting
    `[SegmentMatcher.buildPath] Missing required param 'id'` about a value the
    caller had supplied;
  - on the query side the schema ran, reported success, and its output reached
    neither `state.search` nor the printed URL.

  `omitKeys` (`helpers.ts`) was the first site any non-path key reached and was
  not in the original sweep — found by probing each write rather than reasoning
  from the one that was reported. All four now use `putField` from
  `@real-router/core/utils`.

  Part of [#1901](https://github.com/greydragon888/real-router/issues/1901).

- Updated dependencies [[`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855)]:
  - @real-router/core@0.100.0

## 0.5.17

### Patch Changes

- Updated dependencies [[`e093c82`](https://github.com/greydragon888/real-router/commit/e093c82931ab92ae0651b482e52d12e797265966)]:
  - @real-router/core@0.99.0

## 0.5.16

### Patch Changes

- Updated dependencies [[`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2)]:
  - @real-router/core@0.98.0

## 0.5.15

### Patch Changes

- Updated dependencies [[`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759), [`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759)]:
  - @real-router/core@0.97.0

## 0.5.14

### Patch Changes

- Updated dependencies [[`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c)]:
  - @real-router/core@0.96.0

## 0.5.13

### Patch Changes

- Updated dependencies [[`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93)]:
  - @real-router/core@0.95.0

## 0.5.12

### Patch Changes

- Updated dependencies [[`38d4059`](https://github.com/greydragon888/real-router/commit/38d40595953c5bb09e4158f28ca3e821ed93e3f8)]:
  - @real-router/core@0.94.0

## 0.5.11

### Patch Changes

- Updated dependencies [[`52c8108`](https://github.com/greydragon888/real-router/commit/52c81087cb09adcca8951ca6d06e2aa18336b1c2)]:
  - @real-router/core@0.93.0

## 0.5.10

### Patch Changes

- Updated dependencies [[`11f22b1`](https://github.com/greydragon888/real-router/commit/11f22b1d161b8d3c1bc8a676f0e01cbdeb2febc7)]:
  - @real-router/core@0.92.0

## 0.5.9

### Patch Changes

- Updated dependencies [[`69beff3`](https://github.com/greydragon888/real-router/commit/69beff3f6b2c0f4348a71366be113ea2a05c5936)]:
  - @real-router/core@0.91.0

## 0.5.8

### Patch Changes

- Updated dependencies [[`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a)]:
  - @real-router/core@0.90.0

## 0.5.7

### Patch Changes

- Updated dependencies [[`76a4dfb`](https://github.com/greydragon888/real-router/commit/76a4dfb4337bfc46a24ac0aac45819484d171992)]:
  - @real-router/core@0.89.0

## 0.5.6

### Patch Changes

- Updated dependencies [[`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161)]:
  - @real-router/core@0.88.0

## 0.5.5

### Patch Changes

- Updated dependencies [[`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084)]:
  - @real-router/core@0.87.0

## 0.5.4

### Patch Changes

- Updated dependencies [[`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a)]:
  - @real-router/core@0.86.0

## 0.5.3

### Patch Changes

- Updated dependencies [[`9df8c95`](https://github.com/greydragon888/real-router/commit/9df8c95d243a56c548be367390513400585e2e6b)]:
  - @real-router/core@0.85.0

## 0.5.2

### Patch Changes

- Updated dependencies [[`f8ae8a6`](https://github.com/greydragon888/real-router/commit/f8ae8a6b34e587180dcdcfb0a21c5387309325f5)]:
  - @real-router/core@0.84.0

## 0.5.1

### Patch Changes

- Updated dependencies [[`585f435`](https://github.com/greydragon888/real-router/commit/585f4358d1beec9dccae8688d3878f5d589fad89)]:
  - @real-router/core@0.83.0

## 0.5.0

### Minor Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Channel-aware `defaultSearch` recovery and dev-time validation ([#1549](https://github.com/greydragon888/real-router/issues/1549))

  Follows core's `Route.defaultSearch` split. The plugin now recovers stripped
  invalid query values from the **channel that holds the query** — `defaultSearch`,
  and only `defaultSearch`. Before, recovery always read `defaultParams`, which
  silently restored nothing once a route's query defaults moved to `defaultSearch`.

  ⚠ The `defaultParams` arm this entry originally kept for the State→URL (navigate)
  direction is gone, in the same release: core no longer separates channels, and a
  `defaultParams` naming a declared query key is refused at registration, so
  whatever a `defaultParams`-minus-path-slots subtraction still yields is undeclared
  PATH-channel data. Pouring it into the query channel would be the plugin
  re-creating the repair core removed.

  Dev-time config validation now targets `defaultSearch`: `usePlugin()`-time and
  `TREE_CHANGED` (`add` / `replace`, and `update` when `patch.defaultSearch`
  changed) re-validate a route's `defaultSearch` against its `searchSchema`, with
  a warning that names the consequence (`defaultSearch` is trusted config injected
  by core below the interceptor seam, so an invalid default still reaches state and
  the URL at runtime — [#802](https://github.com/greydragon888/real-router/issues/802)).

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Validate the query channel on the URL→State path ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  Under the params/search split the matched query arrives on `state.search`. The
  `forwardState` interceptor is now channel-aware: it validates `state.search` on
  the URL→State (matchPath) path and the params bag on the navigate path, so
  `router.start(url)` and popstate-driven URLs validate their query against the
  schema — closing the previously-deferred gap (the un-skipped
  "validate params from URL on router.start()" test).

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Validate the query channel, not a bag picked by call shape ([#1564](https://github.com/greydragon888/real-router/issues/1564))

  The `forwardState` interceptor chose what to validate from `routeSearch !== undefined`, which is a question about the CALL, not about where the query lives. It now subtracts the route's path slots — its own and its ancestors', read off the engine's `paramMeta` via `getTree()` and cached per tree identity — and validates everything else, `search` merged over the params bag.

  - **A path param is never handed to the schema.** A transforming schema no longer rewrites `state.params.id`, and `strict: true` no longer deletes it — which used to abort the navigation with `[SegmentMatcher.buildPath] Missing required param 'id'` on a v1 single-bag `navigate(name, { id, q })`.
  - **The query channel is validated on both directions.** Anything an inner interceptor injected into `search` — `@real-router/persistent-params-plugin` since [#1563](https://github.com/greydragon888/real-router/issues/1563) — is now schema-checked on `navigate` as well as on the URL→State direction. Before this, exactly one direction was covered, and which one flipped with [#1563](https://github.com/greydragon888/real-router/issues/1563).
  - Validated values are written back to the bag they came from, so an undeclared key still rides where core puts it ([#1553](https://github.com/greydragon888/real-router/issues/1553) untouched); a key the schema invents lands in `search`.
  - Recovery after issues fills from the route's query-channel defaults: `defaultSearch` (the M2 home) and a `defaultParams` entry for a declared query key, minus the path slots.

### Patch Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - The LIFO injection leak is closed by core ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  An interceptor registered after the schema could inject a declared query key
  into the `params` bag; core's `forwardState` seam then moved it into `search`,
  so an unvalidated value reached the channel this plugin owns. The suite
  documented that as a `LEAKS` test rather than a fix, because the plugin could
  not see the injection — it happened after its own interceptor ran.

  Core now refuses the mis-channelled bag instead of moving it, so an interceptor
  that wants to write the query channel has to write `search`, where the schema
  can see it. The test is rewritten to pin the refusal.

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Move the documented examples to the query channel ([#1572](https://github.com/greydragon888/real-router/issues/1572))

  Core's channel guard now throws when a key a route declares with `?name`
  arrives in the `params` bag, so this package's README and guide examples — which
  showed the legacy single-bag form — no longer describe working code.

  Examples and tests moved to the explicit query argument:
  `navigate("products", {}, { lang: "en" })`. No runtime change in this package.

  An UNDECLARED tracked key is unaffected: the guard only fires on names the route
  declares with `?`.

- Updated dependencies [[`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507)]:
  - @real-router/core@0.82.0

## 0.4.23

### Patch Changes

- Updated dependencies [[`4ded052`](https://github.com/greydragon888/real-router/commit/4ded052cea81388ea1085653a26631a83da119ca)]:
  - @real-router/core@0.81.0

## 0.4.22

### Patch Changes

- Updated dependencies [[`22e7d44`](https://github.com/greydragon888/real-router/commit/22e7d4441fbf5f70c55f50a8ab08615991a4d427)]:
  - @real-router/core@0.80.0

## 0.4.21

### Patch Changes

- Updated dependencies [[`9b7e541`](https://github.com/greydragon888/real-router/commit/9b7e541f12a2a65148a777eb57ed0212821ab1e0)]:
  - @real-router/core@0.79.0

## 0.4.20

### Patch Changes

- Updated dependencies [[`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122)]:
  - @real-router/core@0.78.0

## 0.4.19

### Patch Changes

- Updated dependencies [[`9d1b1b7`](https://github.com/greydragon888/real-router/commit/9d1b1b77a85442cdb46a5ec9dea798a09f6c8243)]:
  - @real-router/core@0.77.0

## 0.4.18

### Patch Changes

- Updated dependencies [[`943fa4e`](https://github.com/greydragon888/real-router/commit/943fa4efc26a68ad7b5d75d6a4a91ac485cdd10d)]:
  - @real-router/core@0.76.0

## 0.4.17

### Patch Changes

- Updated dependencies [[`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc), [`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc)]:
  - @real-router/core@0.75.0

## 0.4.16

### Patch Changes

- Updated dependencies [[`2e5bb3d`](https://github.com/greydragon888/real-router/commit/2e5bb3d6e26524745fd1539b56b64ed708a23910)]:
  - @real-router/core@0.74.0

## 0.4.15

### Patch Changes

- Updated dependencies [[`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab), [`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab)]:
  - @real-router/core@0.73.0

## 0.4.14

### Patch Changes

- Updated dependencies [[`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33)]:
  - @real-router/core@0.72.0

## 0.4.13

### Patch Changes

- Updated dependencies [[`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2), [`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2)]:
  - @real-router/core@0.71.0

## 0.4.12

### Patch Changes

- Updated dependencies [[`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da), [`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da)]:
  - @real-router/core@0.70.0

## 0.4.11

### Patch Changes

- Updated dependencies [[`381c597`](https://github.com/greydragon888/real-router/commit/381c5974fd0899390f37bc0b793f2c728f494fa3)]:
  - @real-router/core@0.69.0

## 0.4.10

### Patch Changes

- Updated dependencies [[`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730)]:
  - @real-router/core@0.68.0

## 0.4.9

### Patch Changes

- Updated dependencies [[`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3)]:
  - @real-router/core@0.67.0

## 0.4.8

### Patch Changes

- Updated dependencies [[`e07838f`](https://github.com/greydragon888/real-router/commit/e07838f7ad20e5bb3352735bb11f260f686d7c22)]:
  - @real-router/core@0.66.0

## 0.4.7

### Patch Changes

- Updated dependencies [[`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47)]:
  - @real-router/core@0.65.0

## 0.4.6

### Patch Changes

- Updated dependencies [[`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8), [`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8)]:
  - @real-router/core@0.64.0

## 0.4.5

### Patch Changes

- Updated dependencies [[`25d6fd8`](https://github.com/greydragon888/real-router/commit/25d6fd856c68d8d75cecd14815972415480a7677)]:
  - @real-router/core@0.63.0

## 0.4.4

### Patch Changes

- [#1120](https://github.com/greydragon888/real-router/pull/1120) [`d94ee79`](https://github.com/greydragon888/real-router/commit/d94ee79f3ef8de43f4ceadbe3b7d2e85191644b5) Thanks [@greydragon888](https://github.com/greydragon888)! - Document the `defaultParams` runtime contract and sharpen the dev warning ([#802](https://github.com/greydragon888/real-router/issues/802))

  The plugin's runtime guarantee ("invalid params never reach `state`") is scoped to
  user **input**. `defaultParams` are trusted developer config injected by the router
  core _below_ the interceptor seam the plugin hooks, so a `defaultParams` value that
  violates its own `searchSchema` still reaches `state` and the URL at runtime — in every
  `mode`, including `production`. This is now documented as a contract in the README and
  wiki, and the dev-time warning states the consequence (the value still reaches state)
  plus the fix (make `defaultParams` satisfy `searchSchema`). No behavior change.

## 0.4.3

### Patch Changes

- Updated dependencies [[`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5)]:
  - @real-router/core@0.62.0

## 0.4.2

### Patch Changes

- Updated dependencies [[`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4), [`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4)]:
  - @real-router/core@0.61.0

## 0.4.1

### Patch Changes

- Updated dependencies [[`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6)]:
  - @real-router/core@0.60.0

## 0.4.0

### Minor Changes

- [#893](https://github.com/greydragon888/real-router/pull/893) [`acc8e7d`](https://github.com/greydragon888/real-router/commit/acc8e7da82fbaccc9058fc9d350868ba57cc0d6e) Thanks [@greydragon888](https://github.com/greydragon888)! - Support updating `searchSchema` via `routes.update()` ([#797](https://github.com/greydragon888/real-router/issues/797))

  `RouteConfigUpdate` is now augmented with `searchSchema` (`| null` to remove),
  symmetric with the existing `Route` augmentation.
  `getRoutesApi(router).update(name, { searchSchema })` swaps the schema with
  precise typing; the next navigation validates against it (the schema is read
  lazily per navigation). Previously the patch was silently dropped by core and
  navigation kept validating against the stale schema.

### Patch Changes

- Updated dependencies [[`acc8e7d`](https://github.com/greydragon888/real-router/commit/acc8e7da82fbaccc9058fc9d350868ba57cc0d6e)]:
  - @real-router/core@0.59.5

## 0.3.3

### Patch Changes

- Updated dependencies [[`e3caf73`](https://github.com/greydragon888/real-router/commit/e3caf7398daf17a85fc652fd4209aa6c5acd6cc1)]:
  - @real-router/core@0.59.0

## 0.3.2

### Patch Changes

- Updated dependencies [[`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b)]:
  - @real-router/core@0.58.0

## 0.3.1

### Patch Changes

- Updated dependencies [[`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16)]:
  - @real-router/core@0.57.0

## 0.3.0

### Minor Changes

- [#717](https://github.com/greydragon888/real-router/pull/717) [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae) Thanks [@greydragon888](https://github.com/greydragon888)! - Migrate dev-time defaultParams validation from the `add` interceptor to `TREE_CHANGED` ([#702](https://github.com/greydragon888/real-router/issues/702))

  The plugin now observes route-tree mutations through
  `getRoutesApi(router).subscribeChanges()` instead of the `add` interceptor. This
  closes a verified gap: dynamically changing a route's `defaultParams` via
  `update()`, or swapping the route set via `replace()`, now re-runs the dev-time
  `searchSchema` check. `add` (including parented adds and children) keeps working;
  `remove`/`clear` are no-ops. Production mode registers no subscription. The
  runtime `forwardState` validation path is unchanged.

### Patch Changes

- Updated dependencies [[`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae)]:
  - @real-router/core@0.56.0

## 0.2.9

### Patch Changes

- Updated dependencies [[`268dc3e`](https://github.com/greydragon888/real-router/commit/268dc3e7cb29e41f5f524f5644ad64be23eadde4)]:
  - @real-router/core@0.55.0

## 0.2.8

### Patch Changes

- Updated dependencies [[`5313156`](https://github.com/greydragon888/real-router/commit/531315635e0635f1fe98975e74d3bb0d1e14421f)]:
  - @real-router/core@0.54.0

## 0.2.7

### Patch Changes

- Updated dependencies [[`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c)]:
  - @real-router/core@0.53.0

## 0.2.6

### Patch Changes

- Updated dependencies [[`99a8c3f`](https://github.com/greydragon888/real-router/commit/99a8c3f4722c16d78d322eccb775fb29cc0fd783)]:
  - @real-router/core@0.52.0

## 0.2.5

### Patch Changes

- Updated dependencies [[`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a), [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a)]:
  - @real-router/core@0.51.0

## 0.2.4

### Patch Changes

- Updated dependencies [[`8e4551f`](https://github.com/greydragon888/real-router/commit/8e4551f36af69732c0889f92a08e593a723b76c6)]:
  - @real-router/core@0.50.0

## 0.2.3

### Patch Changes

- Updated dependencies [[`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23), [`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23)]:
  - @real-router/core@0.49.0

## 0.2.2

### Patch Changes

- [#481](https://github.com/greydragon888/real-router/pull/481) [`39697e4`](https://github.com/greydragon888/real-router/commit/39697e4128614605ee7dcd81a34e48cb62bb4c4f) Thanks [@greydragon888](https://github.com/greydragon888)! - Document schema ↔ format coercion in README ([#465](https://github.com/greydragon888/real-router/issues/465))

  Added "Schema ↔ Format Coercion" section explaining:
  - The plugin validates decoded (typed) values, not raw URL strings
  - How `queryParams` options (booleanFormat, numberFormat, arrayFormat) interact with schema types
  - Gotcha: `z.boolean()` with `booleanFormat: "none"` breaks because schema receives strings
  - Workaround: `z.coerce.boolean()` / `z.coerce.number()` for mismatched configs
  - Recommended baseline: keep `queryParams` defaults for typical Zod/Valibot schemas

  Cross-reference to `@real-router/core` Params Contract section.

- Updated dependencies [[`39697e4`](https://github.com/greydragon888/real-router/commit/39697e4128614605ee7dcd81a34e48cb62bb4c4f), [`39697e4`](https://github.com/greydragon888/real-router/commit/39697e4128614605ee7dcd81a34e48cb62bb4c4f)]:
  - @real-router/core@0.48.1

## 0.2.1

### Patch Changes

- Updated dependencies [[`cd12f8a`](https://github.com/greydragon888/real-router/commit/cd12f8a5046e95dff8d162b9264076684a838b38)]:
  - @real-router/core@0.48.0

## 0.2.0

### Minor Changes

- [#443](https://github.com/greydragon888/real-router/pull/443) [`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `@real-router/internal-source` export condition for monorepo-internal src resolution ([#431](https://github.com/greydragon888/real-router/issues/431))

  A new scoped export condition `@real-router/internal-source` is added to the package exports. Monorepo-internal TypeScript checking (via `tsconfig.json` `customConditions`) and Vitest (via the `workspaceSourceAliases` helper) now resolve `@real-router/*` imports to their `src/*.ts` files directly — no `dist/` artifacts required.

  External consumers (Vite, Webpack, Node.js) don't recognize this scoped condition name, so they continue to resolve via `import` / `require` → `dist/` exactly as before. The `@real-router/internal-source` entry is invisible to non-monorepo tools and doesn't change published package behavior.

  This structurally eliminates the race condition that caused flaky CI type-checks ([#431](https://github.com/greydragon888/real-router/issues/431)) and makes the monorepo resilient to incomplete `.d.ts` generation from tsdown + rolldown RC ([#425](https://github.com/greydragon888/real-router/issues/425)).

### Patch Changes

- Updated dependencies [[`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97)]:
  - @real-router/core@0.47.0

## 0.1.3

### Patch Changes

- Updated dependencies [[`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1), [`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1)]:
  - @real-router/core@0.46.0

## 0.1.2

### Patch Changes

- [#424](https://github.com/greydragon888/real-router/pull/424) [`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove `"development"` export condition that broke Vite consumers ([#421](https://github.com/greydragon888/real-router/issues/421))

- Updated dependencies [[`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33)]:
  - @real-router/core@0.45.2

## 0.1.1

### Patch Changes

- [#419](https://github.com/greydragon888/real-router/pull/419) [`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c) Thanks [@greydragon888](https://github.com/greydragon888)! - Exclude `src/` from npm tarball to prevent Vite resolving source files ([#418](https://github.com/greydragon888/real-router/issues/418))

- Updated dependencies [[`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c)]:
  - @real-router/core@0.45.1

## 0.1.0

### Minor Changes

- [#406](https://github.com/greydragon888/real-router/pull/406) [`027fd5f`](https://github.com/greydragon888/real-router/commit/027fd5f300b6abdd365580f7f2d0c1229822f76f) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `@real-router/search-schema-plugin` — runtime search parameter validation via Standard Schema V1 ([#406](https://github.com/greydragon888/real-router/issues/406))

  New plugin that validates search parameters against Standard Schema V1 (Zod 3.24+, Valibot 1.0+, ArkType) using the `forwardState` interceptor.

  Features:
  - Automatic strip of invalid params + merge with `defaultParams` for recovery
  - `mode: "development"` (console.error) / `"production"` (silent strip)
  - `strict` mode to remove unknown params
  - Custom `onError` callback for full control
  - Dev-time `defaultParams` validation at `usePlugin()` time
  - Dynamic route validation via `add` interceptor

### Patch Changes

- Updated dependencies [[`027fd5f`](https://github.com/greydragon888/real-router/commit/027fd5f300b6abdd365580f7f2d0c1229822f76f)]:
  - @real-router/core@0.45.0
