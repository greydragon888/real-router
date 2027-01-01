# ssr-data-plugin

## 0.11.0

### Minor Changes

- [#3514](https://github.com/greydragon888/real-router/pull/3514) [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017) Thanks [@greydragon888](https://github.com/greydragon888)! - Work with a core that has no `getUrlParams` ([#2578](https://github.com/greydragon888/real-router/issues/2578))

  Update this plugin together with `@real-router/core`: the released one calls that method in `completeHydration()`.

  **Breaking Change:** `completeHydration()` keeps the data of the server's page where the route, its `params` and the query keys that count are the same. A key counts when the route declares it, or when it is named like a param of the state. It was a param of the path. For a route whose `decodeParams` moves a path param into `search`, leave the param in `params` as well.

### Patch Changes

- Updated dependencies [[`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017)]:
  - @real-router/core@0.196.0

## 0.10.4

### Patch Changes

- Updated dependencies [[`b7515fe`](https://github.com/greydragon888/real-router/commit/b7515feb529ae0a7fb12f55c7382fb837a5bfde5), [`b7515fe`](https://github.com/greydragon888/real-router/commit/b7515feb529ae0a7fb12f55c7382fb837a5bfde5)]:
  - @real-router/core@0.191.0
  - @real-router/ssr-utils@0.11.0

## 0.10.3

### Patch Changes

- Updated dependencies [[`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2)]:
  - @real-router/ssr-utils@0.10.0
  - @real-router/core@0.190.0

## 0.10.2

### Patch Changes

- [#3316](https://github.com/greydragon888/real-router/pull/3316) [`89bb50e`](https://github.com/greydragon888/real-router/commit/89bb50ed99ee80ddc440125e40de18572388c0a4) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove code no use of the plugin reaches ([#3290](https://github.com/greydragon888/real-router/issues/3290))

  - `ssrDataPluginFactory` hands the loader plugin it shares with `@real-router/rsc-server-plugin` its deferred channel as one setting, so the check that the channel's two namespaces were set together goes: the factory always sets both. The plugin claims, writes and releases the same four namespaces.
  - The client registry of deferred values always receives the plugin that asks it for a key, and no longer checks for a request without one. A key two routers on one page share warns as before.

## 0.10.1

### Patch Changes

- Updated dependencies [[`cd541cd`](https://github.com/greydragon888/real-router/commit/cd541cd63809f996c0aff1bd23ac51fbddb91718), [`cd541cd`](https://github.com/greydragon888/real-router/commit/cd541cd63809f996c0aff1bd23ac51fbddb91718)]:
  - @real-router/core@0.188.0
  - @real-router/ssr-utils@0.9.0

## 0.10.0

### Minor Changes

- [#3259](https://github.com/greydragon888/real-router/pull/3259) [`b413bef`](https://github.com/greydragon888/real-router/commit/b413bef8299ac4e633ace13298537f62785bf937) Thanks [@greydragon888](https://github.com/greydragon888)! - Answer the navigation that completes hydration from the payload, or with the loader ([#3234](https://github.com/greydragon888/real-router/issues/3234))

  - The commit `router.completeHydration()` marks (`state.context.hydration`) takes the payload's `data` when the payload answers for the state it moves to — the same route and params, the same value for each query key the route declares and for each key named like one of its path slots, and a `data` entry — and runs the route's loader with the navigation's signal otherwise. `"client-only"` still skips the loader. A loader rejection fails the step: the router stays on the server's page, logs the rejection once as an error it does not expect, and `router.completeHydration()` rejects with it. Every other navigation runs as before.
  - With `hydrateRouter` completing the started state from the payload, a payload whose keys the URL leaves out (a route's `encodeParams`) matches the state it hydrates: no warning and no loader run on first paint.

  **BREAKING CHANGE:** the hydration skip is no longer single-shot. After the first render, the navigation `router.completeHydration()` makes reads the payload too, and runs the loader — without `invalidate(router, "data")` — when the payload does not answer for its state.

### Patch Changes

- Updated dependencies [[`b413bef`](https://github.com/greydragon888/real-router/commit/b413bef8299ac4e633ace13298537f62785bf937)]:
  - @real-router/ssr-utils@0.8.0

## 0.9.1

### Patch Changes

- [#3233](https://github.com/greydragon888/real-router/pull/3233) [`71c6e18`](https://github.com/greydragon888/real-router/commit/71c6e1830ada9b0354a387e14f6b0fbd32a8e123) Thanks [@greydragon888](https://github.com/greydragon888)! - A deferred value that fails no longer leaves an unhandled rejection on the client ([#3197](https://github.com/greydragon888/real-router/issues/3197))

  In a streaming response, the `__rrDeferError__` script of a failed `defer()` value can run before any component reads its key, and runs for a key no component reads at all. On the client, the promise that script rejects — the one hydration puts in `state.context.ssrDataDeferred[key]` — now has a rejection handler from where it is created: in the bootstrap script `getDeferBootstrapScript()` returns, and at hydration. The browser no longer reports an `unhandledrejection` for it, nor a `rejectionhandled` when a component reads the key later.

  - A component that reads the key still gets the error, and what it does with the error is unchanged.
  - A key no component reads stays silent, as it does on the server.
  - A platform handler of unhandled rejections, such as Sentry's global one, no longer receives this promise's rejection: report a failure in the loader that returns `defer()`, or from the component that reads the key. Angular's `injectDeferred` drops a rejection, so under Angular only the loader can report it.

## 0.9.0

### Minor Changes

- [#3220](https://github.com/greydragon888/real-router/pull/3220) [`4725d46`](https://github.com/greydragon888/real-router/commit/4725d46471e3bdf845ed562315ddc469fdd56de6) Thanks [@greydragon888](https://github.com/greydragon888)! - Report a hydration payload the plugin does not use ([#2911](https://github.com/greydragon888/real-router/issues/2911))

  During `hydrateRouter`, a payload that names another route, whose `params` or `search` disagree with what its `path` commits, that carries no `context`, or whose `context` carries no `data` falls through to the route's loader, and `start()` waits for it. The plugin now says so before the loader runs: one `warn` on the router's logger, under the `ssr-data-plugin` context, naming the route and every reason. Its argument carries the payload's and the committed state's `name`, `params` and `search`.

  **Breaking Change:** the fall-through is no longer silent, as the wiki documented it. What decides it is unchanged: the same payloads are reused, and the same ones run the loader.

  **Migration:** the router's `logger` options decide where the warning goes. `level: "error-only"` drops it; a `callback` with `callbackIgnoresLevel: true` receives it at any level. A loader that answers `undefined` ships no `data`, because JSON drops the key, so the client runs it again and warns on every hydration: answer `null` for "nothing", and the client reuses it.

## 0.8.0

### Minor Changes

- [#3140](https://github.com/greydragon888/real-router/pull/3140) [`011e0f8`](https://github.com/greydragon888/real-router/commit/011e0f8c8ec0979a83cc48658020f0e62a7d24e7) Thanks [@greydragon888](https://github.com/greydragon888)! - Refuse an async loader factory as one, and adopt deferred values by core's `adoptThenable` ([#3113](https://github.com/greydragon888/real-router/issues/3113))

  - A loader entry takes a factory, `(router, getDependency) => loader`. An
    `async` function written there is refused at `usePlugin()` with
    `[@real-router/ssr-data-plugin] Async loader factories are not supported: the factory for route "<name>" returned a thenable. A loader factory returns its loader synchronously; an async loader is the function it returns.`,
    and its promise is consumed; its rejection was unhandled. TypeScript rejects
    that form. A function the factory returns is the loader, and the plugin does
    not read it.
  - `defer()` reads a deferred value's `then` once and calls what it read. A
    `then` that answered no function on its second read made `defer()` throw a
    `TypeError` and left the value's rejection unhandled.
  - `injectDeferredScripts` adopts each deferred value through the same function.
    A promise whose `constructor` getter throws settles as `__rrDeferError__`,
    where the stream errored. An already-settled promise's settle script can land
    after the first HTML chunk rather than before it; the order between deferred
    entries is unchanged.

  **Breaking Change:** the refusal of an async loader factory changes its
  message, from `[@real-router/ssr-data-plugin] factory for route "<name>" must return a function`
  to the `Async loader factories are not supported` message above. Update a test
  that matched the old message for that input to the new one.

## 0.7.7

### Patch Changes

- [#3086](https://github.com/greydragon888/real-router/pull/3086) [`c065dfb`](https://github.com/greydragon888/real-router/commit/c065dfb64f22c16f61303abd4607aceb306ca9e6) Thanks [@greydragon888](https://github.com/greydragon888)! - Rewrite an internal condition of the shared SSR loader factory for `eslint-plugin-unicorn` 80; behavior is unchanged ([#3085](https://github.com/greydragon888/real-router/issues/3085))

  `createSsrLoaderPlugin` states its deferred-channel condition without negations.

- Updated dependencies [[`c065dfb`](https://github.com/greydragon888/real-router/commit/c065dfb64f22c16f61303abd4607aceb306ca9e6)]:
  - @real-router/core@0.173.1

## 0.7.6

### Patch Changes

- Updated dependencies [[`c42b364`](https://github.com/greydragon888/real-router/commit/c42b364b25e08edcfb12ee9b8b667e3978686425), [`c42b364`](https://github.com/greydragon888/real-router/commit/c42b364b25e08edcfb12ee9b8b667e3978686425)]:
  - @real-router/core@0.172.0
  - @real-router/ssr-utils@0.7.0

## 0.7.5

### Patch Changes

- Updated dependencies [[`af793d0`](https://github.com/greydragon888/real-router/commit/af793d00c2186938f44963662677519c7b68c1c5)]:
  - @real-router/ssr-utils@0.6.0

## 0.7.4

### Patch Changes

- Updated dependencies [[`5a41522`](https://github.com/greydragon888/real-router/commit/5a41522698f7e08132efe5f932f1dcd9591e39ae), [`5a41522`](https://github.com/greydragon888/real-router/commit/5a41522698f7e08132efe5f932f1dcd9591e39ae)]:
  - @real-router/core@0.171.0
  - @real-router/ssr-utils@0.5.0

## 0.7.3

### Patch Changes

- [#3011](https://github.com/greydragon888/real-router/pull/3011) [`5b57cbf`](https://github.com/greydragon888/real-router/commit/5b57cbfbbc81080f367affc1204df41313e09232) Thanks [@greydragon888](https://github.com/greydragon888)! - Refuse a repeat registration with the plugin's own error ([#2974](https://github.com/greydragon888/real-router/issues/2974))

  A registration on a router that already carries the plugin throws an `Error`
  with no `code` before the plugin claims anything:

  ```text
  [@real-router/ssr-data-plugin] is already registered on this router — a clone already carries the plugins of its base router
  ```

  A clone counts: `cloneRouter`, and `createRequestScope` through it, re-run the
  base router's plugin factories, so a request router already carries the plugin
  its base registered. Core refused the repeat with
  `RouterError(CONTEXT_NAMESPACE_ALREADY_CLAIMED)`, whose message named another
  plugin. A plugin that holds the `data` namespace still meets that refusal, and
  `@real-router/rsc-server-plugin` keeps a mark of its own, so one router takes
  both.

- Updated dependencies [[`5b57cbf`](https://github.com/greydragon888/real-router/commit/5b57cbfbbc81080f367affc1204df41313e09232)]:
  - @real-router/core@0.170.1

## 0.7.2

### Patch Changes

- [#2998](https://github.com/greydragon888/real-router/pull/2998) [`457cfcf`](https://github.com/greydragon888/real-router/commit/457cfcfa5936bb7a37001e5e908be4089d3b0aee) Thanks [@greydragon888](https://github.com/greydragon888)! - `@real-router/ssr-data-plugin/errors` re-exports the loader errors and `withTimeout` of `@real-router/ssr-utils` ([#2977](https://github.com/greydragon888/real-router/issues/2977))

  The import path and its four names stay. They are now the classes of `@real-router/ssr-utils`, which `@real-router/rsc-server-plugin/errors` re-exports as well, and `instanceof` holds across this plugin's ESM and CJS builds and across copies of `@real-router/ssr-utils`. Before, each build of each SSR plugin carried classes of its own, so `instanceof` against a class from the other build, or from `@real-router/rsc-server-plugin/errors`, answered `false`.

- Updated dependencies [[`457cfcf`](https://github.com/greydragon888/real-router/commit/457cfcfa5936bb7a37001e5e908be4089d3b0aee)]:
  - @real-router/ssr-utils@0.4.0

## 0.7.1

### Patch Changes

- [#2935](https://github.com/greydragon888/real-router/pull/2935) [`1f64fab`](https://github.com/greydragon888/real-router/commit/1f64fabc5cf7d2fd93a8e977a2feca26a12d7f84) Thanks [@greydragon888](https://github.com/greydragon888)! - Compare hydration payload values the way core compares states ([#2918](https://github.com/greydragon888/real-router/issues/2918))

  The post-hydration skip compares each `params` / `search` value of the payload with the state the client commits by core's `areParamValuesEqual`, the comparison `areStatesEqual` makes, instead of `===` (element by element for an array).

  - A plain object a route codec decodes, such as a JSON filter, agrees with the client's own decode: `state.context.data` holds the server's answer, and the loader no longer runs again on the client.
  - `9` agrees with `"9"`, and `["a"]` with `"a"`: each pair prints one URL.
  - A value whose type the serializer changes still disagrees, and the loader runs: JSON gives a `Date` back as its ISO string. To reuse the server's data for such a route, pass a serializer pair that revives it — `serialize` on `serializeRouterState` with the matching `deserialize` on `hydrateRouter`, such as devalue's.
  - An object core has no key for, such as a `Set`, compares by identity and never agrees.

## 0.7.0

### Minor Changes

- [#2800](https://github.com/greydragon888/real-router/pull/2800) [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c) Thanks [@greydragon888](https://github.com/greydragon888)! - Clear the `invalidate(router, "data")` flag when the refreshing navigation commits, not when its loader resolves ([#2796](https://github.com/greydragon888/real-router/issues/2796))

  The loader runs while the navigation leaves its route, before activation guards. A navigation an activation guard then refuses — or a newer navigation cancels while an async guard holds it — never shows the data its loader wrote, yet it consumed the flag, so the next navigation did not refresh. The flag now stays set until a navigation that carries the refresh commits, and an `invalidate()` made after that navigation's loader ran stays for the next one. The same class of defect as [#2796](https://github.com/greydragon888/real-router/issues/2796).

  Nothing to change in application code: the navigation after a refused or cancelled one runs the loader again.

### Patch Changes

- Updated dependencies [[`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c), [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c)]:
  - @real-router/core@0.151.0

## 0.6.0

### Minor Changes

- [#2408](https://github.com/greydragon888/real-router/pull/2408) [`c4c47b6`](https://github.com/greydragon888/real-router/commit/c4c47b66aec487ad637d921bd17b25d1d28debad) Thanks [@greydragon888](https://github.com/greydragon888)! - The post-hydration loader skip reads `@real-router/ssr-utils`' scratchpad, which is now a dependency ([#2361](https://github.com/greydragon888/real-router/issues/2361))

  The plugin reads the state `hydrateRouter` deposited through
  `getHydrationState(router)` instead of core's internals, and
  `@real-router/ssr-utils` moves from `devDependencies` to `dependencies`.
  Behaviour is unchanged, with one condition: `hydrateRouter` and the plugin must
  resolve the same copy of `@real-router/ssr-utils`. Two copies — for example an
  application pinning its own `@real-router/ssr-utils` to a different minor —
  hold two scratchpads, and the loader then re-runs on first paint without an
  error. Update `@real-router/ssr-utils` together with this plugin.

### Patch Changes

- Updated dependencies [[`c4c47b6`](https://github.com/greydragon888/real-router/commit/c4c47b66aec487ad637d921bd17b25d1d28debad), [`c4c47b6`](https://github.com/greydragon888/real-router/commit/c4c47b66aec487ad637d921bd17b25d1d28debad)]:
  - @real-router/core@0.141.0
  - @real-router/ssr-utils@0.3.0

## 0.5.11

### Patch Changes

- [#2233](https://github.com/greydragon888/real-router/pull/2233) [`93670c0`](https://github.com/greydragon888/real-router/commit/93670c0a35a5738a4199d7f57ed049bf0f432206) Thanks [@greydragon888](https://github.com/greydragon888)! - a deferred key claimed by two routers on one page now says so ([#2061](https://github.com/greydragon888/real-router/issues/2061))

  The client registry lives on `globalThis` under one key and is indexed by the
  BARE deferred-key name, and the settle transport the server streams —
  `__rrDefer__("<key>", json)` — carries that bare name too. Two routers on one
  page declaring the same key did not merely see equal values: they held the SAME
  promise object, and whichever payload landed first resolved it for both, silently.

  ⚠ **The key namespace is the application's, not the plugin's.**
  `defer({ deferred: { reviews } })` claims `"reviews"` for the whole document, and
  generic names are what applications pick — two independently authored mounts
  colliding is the ordinary case, not an exotic one.

  `ensureRegistryPromise` now takes an optional claimant, and the loader plugin
  passes its per-instance identity. One router asking again is the documented
  idempotent case and stays silent; a second claimant is reported once per key.

  ⚠ **A diagnostic, not isolation, and that is the decision.** The promise stays
  shared, because splitting it would be worse than the collision: the settle script
  carries the bare key and resolves exactly one entry, so the second promise would
  never settle at all. Real isolation needs a per-router prefix in the wire format,
  which needs an identity surviving SSR → client that `SerializedRouterState` does
  not carry. The constraint is documented in the package's CLAUDE.md instead.

  ⚠ The de-dup flag lives on the registry ENTRY, not in module state — a
  module-level `Set` is the shape [#1583](https://github.com/greydragon888/real-router/issues/1583) was filed for, where process-global de-dup
  went silent after the first router under SSR/SSG.

## 0.5.10

### Patch Changes

- [#2152](https://github.com/greydragon888/real-router/pull/2152) [`4ff995b`](https://github.com/greydragon888/real-router/commit/4ff995ba058f794aa5ea3dff2680c41d64a65e85) Thanks [@greydragon888](https://github.com/greydragon888)! - Drop dead re-exports from the shared SSR barrel ([#2150](https://github.com/greydragon888/real-router/issues/2150))

  Internal refactor with no published API change: `shared/ssr/index.ts`
  re-exported `ensureRegistryPromise`, `escapeForScript` and five loader types
  that every consumer already imports from the module that declares them.

- Updated dependencies [[`4ff995b`](https://github.com/greydragon888/real-router/commit/4ff995ba058f794aa5ea3dff2680c41d64a65e85)]:
  - @real-router/core@0.126.6

## 0.5.9

### Patch Changes

- [`04bda19`](https://github.com/greydragon888/real-router/commit/04bda19f50e8e59b952ee79dbe62da87033b305b) Thanks [@greydragon888](https://github.com/greydragon888)! - `invalidate()`'s documented in-flight behaviour was backwards, and the docs said the companion namespace was cached ([#2112](https://github.com/greydragon888/real-router/issues/2112))

  Both plugins told you that a navigation already in flight "completes unchanged"
  and that the _following_ navigation consumes the stale flag. Measured on both
  sides of the leave dispatch, that is only the second half: a navigation parked in
  a deactivation guard — or an `invalidate()` issued from `onTransitionStart` —
  absorbs the refresh into that same transition. Only from an activation guard
  onwards is it deferred, and an in-flight `start()` never absorbs it at all,
  because a navigation with no `fromState` dispatches no leave listeners.

  The docs also said a side-by-side companion plugin "keeps its cached
  `state.context.<other>`". Nothing is cached: `state.context` is rebuilt empty for
  every navigation, so the companion namespace is absent unless its own
  `invalidate()` was called on the same transition.

  The wrapper docblock now carries the corrected in-flight rule and points at this
  package's `CLAUDE.md` for the rest instead of restating it. The same-route reload
  example moves to `NavigationOptions.reload` in `@real-router/core`, which owns it
  together with the measurement of what the pre-M2 three-argument spelling does
  instead ([#2112](https://github.com/greydragon888/real-router/issues/2112)).

## 0.5.8

### Patch Changes

- [#2109](https://github.com/greydragon888/real-router/pull/2109) [`44c6acb`](https://github.com/greydragon888/real-router/commit/44c6acb62c7f83002f47c561486815b875760a4a) Thanks [@greydragon888](https://github.com/greydragon888)! - Hydration no longer accepts a payload channel that conceals its matching key ([#2064](https://github.com/greydragon888/real-router/issues/2064))

  `channelAgrees` counted the payload's channel with `objectKeys` — own **and**
  enumerable — and then asked `hasOwn`, which is own **only**. A payload whose
  visible channel is disjoint from the committed one, with the matching key hidden
  behind `enumerable: false`, satisfied both: the counts agreed and the membership
  test vouched for a key the count refused to see.

  Measured through `hydrateRouter`: a payload with `search: { other: "x" }` plus a
  concealed `tab` was accepted as describing `/users/42?tab=1`, the loader was
  **skipped**, and server data built for a different state was served.

  Membership now comes from the key list the count produced. The `[#1835](https://github.com/greydragon888/real-router/issues/1835)` rule this
  replaces is kept rather than traded away — `Object.keys` excludes an inherited
  key exactly as `hasOwn` did, and the cell that pins it stays green.

  Found by `lint:membership`, the ratchet filed as
  [#2108](https://github.com/greydragon888/real-router/issues/2108); two
  hand-written scans had reported the tree clean, both looking for `Object.hasOwn(`
  where this site spells the module-load capture `hasOwn(`.

## 0.5.7

### Patch Changes

- [#2076](https://github.com/greydragon888/real-router/pull/2076) [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2) Thanks [@greydragon888](https://github.com/greydragon888)! - The deferred-promise record reads a captured `Object.create` ([#2072](https://github.com/greydragon888/real-router/issues/2072))

  The per-request record of deferred promises is prototype-less so a loader key
  named after an `Object.prototype` member cannot resolve through the chain. It
  was built through the live `Object.create`; it now reads a module-load capture
  ([#2072](https://github.com/greydragon888/real-router/issues/2072)).

  ⚠ Capture narrows the window from "any time after boot" to "before this module
  loads"; a shim evaluated ahead of the router still wins ([#1798](https://github.com/greydragon888/real-router/issues/1798)). It is robustness
  against polyfills, instrumentation, extensions and test doubles, not a security
  boundary.

- [#2076](https://github.com/greydragon888/real-router/pull/2076) [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2) Thanks [@greydragon888](https://github.com/greydragon888)! - The deferred wrapper reads a captured `Object.freeze` ([#2073](https://github.com/greydragon888/real-router/issues/2073))

  A value this package freezes at RUNTIME was frozen through the live
  `Object.freeze`, so an application that re-pointed the intrinsic after boot got
  back an object that is not frozen at all. It now reads a module-load capture.

  ⚠ Capture narrows the window from "any time after boot" to "before this module
  loads"; a shim evaluated ahead of the router still wins ([#1798](https://github.com/greydragon888/real-router/issues/1798)). It is robustness
  against polyfills, instrumentation, extensions and test doubles, not a security
  boundary. Module-scope constants are out of scope by the same argument — they are
  frozen before any application code can run.

## 0.5.6

### Patch Changes

- [#2068](https://github.com/greydragon888/real-router/pull/2068) [`11db2e0`](https://github.com/greydragon888/real-router/commit/11db2e0999cb3e556729d24cb35821a59bca4740) Thanks [@greydragon888](https://github.com/greydragon888)! - The post-hydration loader skip is keyed by the committed state, not by its route name ([#2060](https://github.com/greydragon888/real-router/issues/2060))

  The scratchpad skip gated on `hydrationState.name === state.name` and nothing
  else, so a payload built for one set of params was served for another and the
  loader that would have fetched the right data was skipped. `hydrateRouter`
  starts the router at `payload.path`, so a payload whose own `params` / `search`
  disagree with the result of matching that path describes a different state; it
  is no longer treated as this state's answer, and the loader runs. Silent, like
  a missing `context` — a throw here would land POST-COMMIT, the shape [#1835](https://github.com/greydragon888/real-router/issues/1835)
  removed one branch over.

  ⚠ **Half of the class stays open, by construction, and is now a written
  contract.** The comparison catches a payload that gives itself away. It cannot
  catch one whose envelope is self-consistent while its `context` was built for a
  different state — a server caching payloads by route name, or an app that
  rewrites `path`/`params` from the live URL and reuses cached data. The
  disagreement is then entirely in opaque bytes. **Build the payload for the
  state you hydrate**; the usual `serializeRouterState(state)` → `hydrateRouter`
  round trip does so by construction. Stated in `CLAUDE.md`.

  ⚑ Cost is one comparison per `hydrateRouter`, not per navigation: the skip is a
  `start` interceptor and the scratchpad is non-null only for that call.

  ⚠ One false mismatch measured, and it is a misconfiguration reporting itself: a
  plugin contributing to a channel on the CLIENT only (e.g.
  `persistent-params-plugin` registered in the browser bundle and not on the
  server) makes the client commit `?lang=en` where the server shipped a bare
  path, so the payload no longer describes the committed state and the loader
  runs once at boot. Twenty-one server→client round trips were measured
  unaffected — defaults, repeated keys, bare flags, `loose` mode, percent- and
  unicode-encoding, `forwardTo`, trailing slash, and every coerced query value
  type.

## 0.5.5

### Patch Changes

- [#2065](https://github.com/greydragon888/real-router/pull/2065) [`fed5fab`](https://github.com/greydragon888/real-router/commit/fed5fabd1ff5575219bdfcc90b1990a0a351633e) Thanks [@greydragon888](https://github.com/greydragon888)! - `defer()` reads the caller's deferred bag once, and ships what it validated ([#1914](https://github.com/greydragon888/real-router/issues/1914))

  The validation loop walked `options.deferred` and the payload spread it again —
  two independent `[[Get]]` chains. For an accessor-backed bag, which is the
  natural spelling of a lazy deferred value, the checked value and the shipped one
  were different objects. Measured through the public export:

  ```
  reads of the getter for ONE declared key           : 2
  thenable guard admitted a non-promise into payload : "NOT-A-PROMISE"
  rejection of read [#2](https://github.com/greydragon888/real-router/issues/2)                               : UNHANDLED
  ```

  ⚠ A second axis, not in the issue: `options.deferred` itself was read **five**
  times. A getter there swapped the whole bag — validation ran over `{a}` while the
  payload shipped `{b}` — so the reserved-key refusal (`__proto__`, `constructor`,
  `prototype`) applied to keys that never reached the wire.

  `defer()` now snapshots once, validates the snapshot, and freezes that same
  object. The `.catch()` it attaches is therefore on the promise that ships, which
  is what `packages/ssr-data-plugin/CLAUDE.md` already promised and could not
  deliver.

- [#2065](https://github.com/greydragon888/real-router/pull/2065) [`fed5fab`](https://github.com/greydragon888/real-router/commit/fed5fabd1ff5575219bdfcc90b1990a0a351633e) Thanks [@greydragon888](https://github.com/greydragon888)! - The SSR mode marker is published on every navigation ([#1915](https://github.com/greydragon888/real-router/issues/1915))

  `getSsrDataMode(state)` answered `"full"` for a route declared `ssr: false` after
  any ordinary client navigation. Its `?? "full"` fallback is documented as "the
  route has no plugin entry", and only `start()` (and an `invalidate()`-triggered
  refresh) wrote the marker it reads — so the fallback also spoke for routes that
  have an entry:

  ```
  await r.start("/admin")     → marker "client-only"   getSsrDataMode "client-only"
  await r.navigate("home")
  await r.navigate("admin")   → marker undefined       getSsrDataMode "full"
  ```

  Same router, same route, two answers, and the second is the opposite of what the
  route declares. The documented client-side branch — _"if `getSsrDataMode(state)
=== "client-only"`, fetch it yourself"_ — never fired, so an app following the
  docs silently rendered an empty view.

  ⚑ No new hook: the `subscribeLeave` listener already ran on every navigation and
  returned early one line down. The marker write moved above that gate, which costs
  a `Map.get`, a `claim.write`, and — for the function form only — the resolver
  call the docs already described as per-navigation. A route with no entry still
  writes nothing, so the `"full"` fallback keeps the meaning it documents.

  Three claims in `packages/ssr-data-plugin/CLAUDE.md` are corrected with it: the
  resolver is called per navigation rather than "once per `start()`", and the leave
  listener is no longer a pure early-return when no staleness flag is set.

- [#2065](https://github.com/greydragon888/real-router/pull/2065) [`fed5fab`](https://github.com/greydragon888/real-router/commit/fed5fabd1ff5575219bdfcc90b1990a0a351633e) Thanks [@greydragon888](https://github.com/greydragon888)! - A `defer()` payload is refused when the plugin has no deferred channel ([#1917](https://github.com/greydragon888/real-router/issues/1917))

  The refusal lands in `shared/ssr/createSsrLoaderPlugin.ts`, which this package
  shares. It is **unreachable through `ssrDataPluginFactory`** — that factory always
  configures `ssrDataDeferred` / `ssrDataDeferredKeys`, so a `defer()` payload takes
  the split branch as before. The behaviour that changes is
  `@real-router/rsc-server-plugin`'s, and its changeset describes it.

  ⚑ Named here because this package is the coverage owner of `shared/ssr` ([#809](https://github.com/greydragon888/real-router/issues/809)),
  so the cell that pins the refusal lives in its
  `tests/functional/shared-loader-plugin.test.ts` — the file that exists to exercise
  the wiring `ssrDataPluginFactory` never produces.

- [#2065](https://github.com/greydragon888/real-router/pull/2065) [`fed5fab`](https://github.com/greydragon888/real-router/commit/fed5fabd1ff5575219bdfcc90b1990a0a351633e) Thanks [@greydragon888](https://github.com/greydragon888)! - A resolver returning a boolean is refused with a message that says why ([#1918](https://github.com/greydragon888/real-router/issues/1918))

  `ssr: false` resolves to `"client-only"`; `ssr: () => false` threw
  `mode "false" is not allowed for route "p". Allowed: full, data-only,
client-only` — a list that never mentions the slot which does accept the boolean.

  ⚑ The refusal stays. It is what the published type contracts:
  `SsrModeResolver<M> = (state) => M` with `M extends SsrMode`, a string. `boolean`
  is a member of `SsrModeConfig` — the STATIC slot — and never of a resolver's
  return. Accepting booleans from a resolver would have widened a published type to
  match a spelling it never offered; what was actually wrong is the message.

  It now names the resolver, the value, and the static shorthand to use instead.

  The issue named **two** messages, and the second is the validator's own text for a
  malformed `ssr` slot: `must be SsrMode string, boolean, or (state) => SsrMode`.
  That spelling is what invites the inference — a reader takes `(state) => SsrMode`
  to mean the resolver may return whatever the slot accepts. It now reads `must be
an SsrMode string, a boolean, or a resolver returning an SsrMode string`, which
  closes the inference where it starts rather than only where it bites.

- [#2065](https://github.com/greydragon888/real-router/pull/2065) [`fed5fab`](https://github.com/greydragon888/real-router/commit/fed5fabd1ff5575219bdfcc90b1990a0a351633e) Thanks [@greydragon888](https://github.com/greydragon888)! - The staleness flag is cleared after the write, not before it ([#1916](https://github.com/greydragon888/real-router/issues/1916))

  The `invalidate()` refresh cleared the flag one line ahead of
  `writeLoaderResult`, so a write that throws consumed the retry. Measured:

  ```
  start                 loader ran, data "good"
  invalidate + navigate write REJECTED (branded payload, no `deferred` bag)
  next navigation       loader did NOT re-run, data undefined
  ```

  The navigation rejected, no data was written, and the next navigation saw a clean
  flag and did not try again — a refresh that never happened had been recorded as
  one that did. The comment above the listener already stated the contract:
  _"Flag is cleared only after a successful, non-cancelled loader write"_.

  ⚑ The reachable trigger is a loader that RESOLVES and produces a value the write
  refuses — which is why the suites covering loader _rejection_ never saw it: a
  loader that throws never reaches `clearStale` at all.

  ⚠ [#1916](https://github.com/greydragon888/real-router/issues/1916)'s other half — `isDeferred` admitting an own-branded object with no
  fields — is unchanged and stays that way. It is `INVARIANTS.md` [#7](https://github.com/greydragon888/real-router/issues/7), pinned with a
  property test whose comment states that its own failure IS the contract-change
  signal. The damage that half described (a partial write left behind) was closed
  by [#1835](https://github.com/greydragon888/real-router/issues/1835), and the remaining silent path by [#1917](https://github.com/greydragon888/real-router/issues/1917).

## 0.5.4

### Patch Changes

- [#2062](https://github.com/greydragon888/real-router/pull/2062) [`cf1d756`](https://github.com/greydragon888/real-router/commit/cf1d756f9bb46be1747731b4af74e4c5f2de5d18) Thanks [@greydragon888](https://github.com/greydragon888)! - The SSR loader factory reads caller-supplied bags by own key ([#1835](https://github.com/greydragon888/real-router/issues/1835))

  `shared/ssr/createSsrLoaderPlugin.ts` enumerated the loaders map with
  `Object.entries` and then read each entry's fields with a member access, so the
  guard and the consumer asked different questions. Measured against the released
  factory:

  ```
  Object.prototype.loader = evilFactory
  plugin({ profile: { ssr: true } })      // the entry declares NO loader
    →  evilFactory ran, state.context.data === "PWNED"

  Object.prototype.ssr = () => "client-only"
  plugin({ profile: () => realLoader })   // short form
    →  realLoader ran 0 times, mode silently "client-only"
  ```

  The short form is the sharper of the two: its entry object is a `{ loader: raw }`
  literal the factory builds itself, so the inherited `ssr` is read off an object
  the caller never supplied. `Object.hasOwn` now gates both fields, in the compiler
  and in the validator — the validator read them the same way, which turned ambient
  junk into a REFUSAL of a legal config (`Object.prototype.loader = 42` →
  "loader must be a function").

  Three more, same file:

  - the deferred-keys namespace was read off the hydration scratchpad with a member
    access, so an inherited array reconstructed promises the server never sent;
  - `context: null` reached `Object.hasOwn`, which throws on it — from a
    **post-commit** interceptor, so `hydrateRouter` rejected while the router
    stayed active over a half-populated context. A non-null object is now
    required, and everything else falls through to the loader, as a missing
    context already did;
  - a payload carrying the defer brand without a `deferred` bag was written to two
    claims BEFORE `Object.keys` threw on it. The shape is checked first now, and
    the error names the route and carries the plugin's prefix.

  `getSsrDataMode` also gained the `try/catch` its `rsc-server-plugin` twin has
  carried all along. Measured: a throwing getter on `state.context.ssrDataMode`
  propagated out of a function whose twin documents "NEVER throws", so the two
  readers were not substitutable. Both now collapse any read failure to `"full"`.

  ⚠ Two items in the issue no longer reproduced and were not "fixed" here:
  `config.namespace in hydrationState.context` was closed by [#1838](https://github.com/greydragon888/real-router/issues/1838), and `isDeferred`
  reading an uncaptured `Object.hasOwn` by [#1971](https://github.com/greydragon888/real-router/issues/1971). The issue's own table for the
  non-object context is also stale — after [#1838](https://github.com/greydragon888/real-router/issues/1838) only `null` threw; a string, a
  number, a boolean and an array already fell through.

## 0.5.3

### Patch Changes

- [#1995](https://github.com/greydragon888/real-router/pull/1995) [`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195) Thanks [@greydragon888](https://github.com/greydragon888)! - Deciding intrinsics in the shared sources are captured at module load ([#1971](https://github.com/greydragon888/real-router/issues/1971))

  This package bundles `shared/ssr`, whose reads of
  `Object.keys` / `hasOwn` / `entries` / `values` / `getPrototypeOf` went to the
  live global and can be re-pointed after boot. They are now read once at module
  load, the doctrine `guards.ts` states for core and the sweep in [#1971](https://github.com/greydragon888/real-router/issues/1971) extended
  to the shared half.

  The reads decide what is on an object the module did not build, so a re-pointed
  intrinsic changes a verdict rather than a value.

  ⚠ **What capture does NOT buy**, stated because the doctrine states it: it
  narrows the window from "any time after boot" to "before the module loads". A
  shim evaluated ahead of the module still wins ([#1798](https://github.com/greydragon888/real-router/issues/1798)).
  This is robustness against polyfills, RUM/APM instrumentation, browser extensions
  and test doubles — not a security boundary, since re-pointing `Object.keys`
  already requires script execution.

  No behaviour change in a healthy environment: an intrinsic nobody touched answers
  the same either way.

  ⚑ 1 further read in this package's own `src` was swept in the same pass.

## 0.5.2

### Patch Changes

- [#1919](https://github.com/greydragon888/real-router/pull/1919) [`6013bb0`](https://github.com/greydragon888/real-router/commit/6013bb0a4d99816af814a620a09a1f46aa724581) Thanks [@greydragon888](https://github.com/greydragon888)! - The lint gate now looks at `shared/ssr`, and the 49 findings behind it are resolved ([#1913](https://github.com/greydragon888/real-router/issues/1913))

  No behaviour change. `eslint`'s globs do not descend into a symlinked directory
  while walking a parent, so `eslint src/` linted this package's own files and none
  of the shared ones it ships. Measured: 8 files and 0 problems before, 9 files and
  49 problems (41 errors + 8 warnings) when the alias is passed explicitly. The
  script runs `--max-warnings 0`, so all 49 were gate failures.

  The substance was four `no-unnecessary-condition` — conditions TypeScript believes
  can never fire. All four turned out to be the second kind: deliberate runtime
  guards where the type does not bind the caller. `defer()` is a public export, so
  its parameter type constrains TypeScript callers and nobody else; the hydration
  guard stands in front of a value whose type comes from a cast ([#762](https://github.com/greydragon888/real-router/issues/762)). Each now
  carries the reason rather than being deleted or silenced blindly.

  Of the remaining 45, `--fix` resolved 24 and 17 errors plus 4 warnings needed a
  hand — eight short identifiers, a nullish-coalescing rewrite, a `Set` in place of
  three repeated comparisons, and one validator split into two functions to get its
  cognitive complexity from 27 under the limit of 15. Same checks, same order, same
  messages: verified against the previous implementation on a 16-case matrix,
  16/16 identical.

  ⚑ One finding is deliberately NOT taken: `Promise.withResolvers` would simplify
  the client-side defer registry, but it is ES2024 and that module ships to the
  browser — Chrome 119, Firefox 121, Safari 17.4, so it would drop every Safari
  below 17.4. Raising the supported-runtime floor is a product decision, not a lint
  fix, so the rule is disabled at that one site with the reason written down.

## 0.5.1

### Patch Changes

- [#1909](https://github.com/greydragon888/real-router/pull/1909) [`44f11bb`](https://github.com/greydragon888/real-router/commit/44f11bb63dfd278b44cf16880a6e11bce721ec34) Thanks [@greydragon888](https://github.com/greydragon888)! - Hydration asks whether the server really answered, not whether the name is on the prototype ([#1838](https://github.com/greydragon888/real-router/issues/1838))

  The SSR loader factory (`shared/ssr/createSsrLoaderPlugin.ts`, shared by both
  loader plugins) decided "did the server already fill my namespace?" with
  `config.namespace in hydrationState.context`. The context arrives from
  `JSON.parse` of the SSR payload, so its prototype is `Object.prototype`, and the
  namespace is a developer-chosen string that core accepts as long as it is a
  non-empty string.

  Measured on a parsed context:

  ```
  namespace     in      hasOwn   typeof context[ns]
  data         true     true     object      ← a real server answer
  missing      false    false    undefined
  toString     true     false    function    ← a false "the server answered"
  constructor  true     false    function
  ```

  So a plugin whose namespace collided with a prototype member skipped re-running
  its loader on the client and published the native method as the server's data.

  `Object.hasOwn` keeps the documented "presence wins" rule exactly — an own
  `undefined` left in the namespace still counts as the server's authoritative
  answer, which is what the in-memory hydration paths rely on — and removes only
  the inherited false positive.

  Part of [#1901](https://github.com/greydragon888/real-router/issues/1901).

## 0.5.0

### Minor Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Two-channel data loader target — `{ params, search }` ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  `DataLoaderFn` now receives `({ params, search }, context?)` instead of
  `(params, context?)` (RFC-4 M2). Closes a query-param gap: under the
  params/search split the query lives in `state.search`, so a loader reading a
  query param (`params.page` before) now reads `target.search.page` — a loader
  that kept reading `target.params` would silently see path-only. New
  `DataLoaderTarget` type (`{ params, search }`) is exported. Breaking loader
  signature (pre-1.0); migrate `(params) => …` to `({ params }) => …`.

### Patch Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Correct the `invalidate` JSDoc reload example to the four-slot signature ([#1586](https://github.com/greydragon888/real-router/issues/1586))

  The "explicit await — pair with a same-route reload" snippet taught
  `router.navigate(state.name, state.params, { reload: true })`. Slot 3 has been
  the query channel since RFC-4 M2 ([#1548](https://github.com/greydragon888/real-router/issues/1548)), so that form puts `{ reload: true }`
  in `search` — the reload never fires and the rebuilt URL loses the page's own
  query.

## 0.4.14

### Patch Changes

- [#1521](https://github.com/greydragon888/real-router/pull/1521) [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122) Thanks [@greydragon888](https://github.com/greydragon888)! - Source types from `@real-router/core` (was the now-folded `@real-router/types`) ([#1520](https://github.com/greydragon888/real-router/issues/1520))

  Type imports move `@real-router/types` → `@real-router/core`, and the `StateContext`
  module augmentation retargets `declare module "@real-router/types"` → `"@real-router/core/types"`
  (wave-2 fold). Internal repackaging — no public API or runtime-behaviour change.

## 0.4.13

### Patch Changes

- Updated dependencies [[`381c597`](https://github.com/greydragon888/real-router/commit/381c5974fd0899390f37bc0b793f2c728f494fa3)]:
  - @real-router/types@0.39.0

## 0.4.12

### Patch Changes

- [#1138](https://github.com/greydragon888/real-router/pull/1138) [`c48e5b9`](https://github.com/greydragon888/real-router/commit/c48e5b903ca245f6c0be4aa2fa7b44ed98c93f53) Thanks [@greydragon888](https://github.com/greydragon888)! - Handle a hydration source without a `context` field without crashing ([#762](https://github.com/greydragon888/real-router/issues/762))

  A partial hydration source object (`{ name, path }` with no `context`) is type-legal via `hydrateRouter`'s `{ path: string }` object-source cast, yet the `start()` interceptor's `config.namespace in hydrationState.context` check threw a bare `TypeError: Cannot use 'in' operator to search for 'data' in undefined`. The shared SSR loader factory now guards `hydrationState.context !== undefined` before the lookup — a missing context is treated as "no server value for this namespace", so the loader runs normally. Behavior for every valid hydration input is unchanged.

## 0.4.11

### Patch Changes

- [#1134](https://github.com/greydragon888/real-router/pull/1134) [`6be188f`](https://github.com/greydragon888/real-router/commit/6be188f097f6fe3c9db39520bd15814a96f22394) Thanks [@greydragon888](https://github.com/greydragon888)! - Keep the server-only defer wire-format out of the client `.` bundle ([#761](https://github.com/greydragon888/real-router/issues/761))

  `shared/ssr/deferRegistry.ts` is split into `deferRegistryClient.ts` (client hydration — `ensureRegistryPromise` + the registry global) and `deferWireFormat.ts` (server-only `escapeForScript` / `formatSettleScript` / `getDeferBootstrapScript`, plus their module-level `RegExp` / `Object.fromEntries` initialisers the bundler cannot prove pure). `createSsrLoaderPlugin` now imports only the client module, so the chunk behind `dist/esm/index.mjs` sheds the ~600–800 B of server-only wire-format that used to ride along. Public API and runtime behavior are unchanged — the wire-format still ships from `@real-router/ssr-data-plugin/server`.

## 0.4.10

### Patch Changes

- [`a12fbd9`](https://github.com/greydragon888/real-router/commit/a12fbd9c33daa401b48b0b10e8749c60c6ab6b40) Thanks [@greydragon888](https://github.com/greydragon888)! - Widen `@real-router/core` peer range to prevent unwanted major bumps (changesets/changesets#822)

  The peer dependency was `workspace:^`, published as `^0.62.0` — patch-only on 0.x,
  so any core minor bump went out of range and changesets escalated this package to a
  major bump. Changed to `workspace:>=0.1.0` (publishes as `>=0.1.0`), keeping core
  minor bumps in range. Backward-compatible range widening — no consumer breakage;
  works in tandem with the existing `onlyUpdatePeerDependentsWhenOutOfRange: true`.

## 0.4.9

### Patch Changes

- Updated dependencies [[`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5)]:
  - @real-router/core@0.62.0
  - @real-router/types@0.38.0

## 0.4.8

### Patch Changes

- Updated dependencies [[`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4), [`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4), [`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4)]:
  - @real-router/core@0.61.0
  - @real-router/types@0.37.0

## 0.4.7

### Patch Changes

- Updated dependencies [[`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6)]:
  - @real-router/core@0.60.0

## 0.4.6

### Patch Changes

- Updated dependencies [[`e3caf73`](https://github.com/greydragon888/real-router/commit/e3caf7398daf17a85fc652fd4209aa6c5acd6cc1)]:
  - @real-router/core@0.59.0

## 0.4.5

### Patch Changes

- Updated dependencies [[`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b)]:
  - @real-router/core@0.58.0

## 0.4.4

### Patch Changes

- Updated dependencies [[`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16)]:
  - @real-router/core@0.57.0

## 0.4.3

### Patch Changes

- Updated dependencies [[`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae)]:
  - @real-router/core@0.56.0
  - @real-router/types@0.36.0

## 0.4.2

### Patch Changes

- Updated dependencies [[`268dc3e`](https://github.com/greydragon888/real-router/commit/268dc3e7cb29e41f5f524f5644ad64be23eadde4)]:
  - @real-router/core@0.55.0

## 0.4.1

### Patch Changes

- Updated dependencies [[`5313156`](https://github.com/greydragon888/real-router/commit/531315635e0635f1fe98975e74d3bb0d1e14421f)]:
  - @real-router/core@0.54.0

## 0.4.0

### Minor Changes

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - `defer()` formal API for critical/deferred split ([#610](https://github.com/greydragon888/real-router/issues/610))

  Loaders may now return `defer({ critical, deferred })` to split per-route data
  into a critical bundle (resolved before the shell renders) and a record of
  deferred promises (streamed after as they resolve). This is the standard
  pattern shipped by SvelteKit `streamed`, Remix / RR7 `defer()`, and TanStack
  Start `defer()`.

  ```ts
  import { defer } from "@real-router/ssr-data-plugin";
  import { LoaderNotFound } from "@real-router/ssr-data-plugin/errors";

  export const loaders = {
    "products.detail": () => (params) => {
      const product = getProduct(params.id);
      if (!product) throw new LoaderNotFound(`product:${params.id}`);

      return defer({
        critical: { product },
        deferred: {
          reviews: fetchReviews(params.id),
          related: fetchRelated(params.id),
        },
      });
    },
  };
  ```

  Plugin output:
  - `state.context.data` — critical payload (existing contract).
  - `state.context.ssrDataDeferred` — `Record<string, Promise<unknown>>` of the
    deferred promises (server) or registry-backed promises reconstructed from
    the inline settle scripts (client post-hydration).
  - `state.context.ssrDataDeferredKeys` — `string[]` of declared keys, included
    in the SSR state so the client-side plugin can reconstruct the deferred map.

  New server-side subpath `@real-router/ssr-data-plugin/server` exports:
  - `injectDeferredScripts(reactStream, deferredMap, options?)` — wraps an HTML
    `ReadableStream` (e.g. from React 19's `renderToReadableStream`) with inline
    `<script>__rrDefer__("key", json)</script>` chunks emitted as each deferred
    promise resolves. Order is by resolution time.
  - `getDeferBootstrapScript()` — returns the inline JS (no `<script>` wrapper)
    that installs the global `__rrDeferRegistry__` + `__rrDefer__` /
    `__rrDeferError__` functions. Embed once in `<head>` so React's hydration
    walks the pristine `#root` subtree it expects.

  `devalue` / `superjson` integration: pass `{ serialize: devalue.stringify }`
  to `injectDeferredScripts` for non-JSON deferred payloads (Date / Map / Set /
  RegExp / BigInt). The wire-format remains a JSON string the client
  `JSON.parse`s — combine with `hydrateRouter(router, json, { deserialize })`
  from `@real-router/core/utils` for matching critical-data shapes.

  Non-breaking — loaders that return plain values continue to work unchanged
  and never touch the new namespaces. The plugin's `subscribeLeave` revalidation
  channel (`invalidate(router, "data")`, [#605](https://github.com/greydragon888/real-router/issues/605)) also handles deferred returns:
  `router.navigate({ reload: true })` after `invalidate(...)` re-runs the loader
  and overwrites both critical data and the deferred map.

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Skip loader call on hydration when `data` namespace is pre-resolved ([#596](https://github.com/greydragon888/real-router/issues/596))

  When `hydrateRouter()` is invoked, the plugin's `start` interceptor consults
  the one-shot hydration scratchpad and reuses the server-resolved value at
  `state.context.data` instead of running the loader a second time. Pure CSR
  `start()` calls and subsequent post-hydration starts continue to run loaders
  as today.

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `invalidate(router, "data")` helper for client-side revalidation ([#605](https://github.com/greydragon888/real-router/issues/605))

  Marks the `"data"` namespace as stale on the given router. The next
  navigation (including a same-route reload) re-runs the loader for the
  destination route and overwrites `state.context.data` (and the mode
  marker) via the plugin's `subscribeLeave` listener — fresh data lands
  on the state snapshot **before** `TRANSITION_SUCCESS` fires, so
  subscribers see the new payload.

  `void` (fire-and-forget) return — honest semantics. Compose with the
  existing core API for an explicit synchronous round-trip:

  ```ts
  import { invalidate } from "@real-router/ssr-data-plugin";

  // Fire-and-forget — stale until any next navigation
  invalidate(router, "data");

  // Explicit await — pair with a same-route reload
  invalidate(router, "data");
  await router.navigate(state.name, state.params, { reload: true });
  ```

  Closes the parity gap with Nuxt `useAsyncData(...).refresh()` and
  SolidStart `redirect("/path", { revalidate })`. Surgical alternative
  to `router.navigate({ reload: true })`: only `"data"` re-runs;
  companion plugins (e.g. `rsc-server-plugin`) keep their cached
  `state.context.<ns>` unless their own `invalidate()` was also called.

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Add per-route SSR mode ([#597](https://github.com/greydragon888/real-router/issues/597))

  `ssrDataPluginFactory` now accepts a per-route object form `{ ssr?, loader? }`
  where `ssr` is `"full" | "data-only" | "client-only" | boolean | (state) => SsrMode`.
  The resolved mode is published to `state.context.ssrDataMode`. New helper
  `getSsrDataMode(state)` returns the mode (fallback `"full"`).

  When mode is `"client-only"` the loader is **skipped on every `start()` call**
  (server and client). The application reads the mode marker and triggers its own
  client-side fetching strategy. Short-form (loader factory directly) remains valid.

  Breaking on the type level: `DataLoaderFactoryMap` now accepts a union of
  factory or `{ ssr?, loader? }` per entry. Existing consumers passing a factory
  directly continue to work; consumers iterating the map (`Object.entries`) need
  a narrow / cast (e.g. `(Object.entries(loaders) as [string, DataLoaderFnFactory][])`).

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `@real-router/ssr-data-plugin/errors` subpath with typed loader errors ([#594](https://github.com/greydragon888/real-router/issues/594))

  Exports `LoaderRedirect`, `LoaderNotFound`, `LoaderTimeout`, and `withTimeout` from a new `errors` subpath. Replaces the per-example `_loader-errors.ts` files that were duplicated across 12 examples (`react/vue/solid/svelte/angular` × `ssr/ssr-streaming/ssg/ssr-rsc`).

  Loaders bridge to HTTP semantics by throwing typed errors; handlers match by the structural `code` field (`"LOADER_NOT_FOUND"`, `"LOADER_REDIRECT"`, `"LOADER_TIMEOUT"`) without `instanceof`:

  ```ts
  import {
    LoaderNotFound,
    LoaderRedirect,
    withTimeout,
  } from "@real-router/ssr-data-plugin/errors";

  const loaders: DataLoaderFactoryMap = {
    "users.profile": () => (params) =>
      withTimeout("users.profile", 250, async () => {
        const user = await fetchUser(params.id);
        if (!user) throw new LoaderNotFound(`user:${params.id}`);
        return { user };
      }),
  };
  ```

  Errors live in `shared/ssr/errors.ts` and are mirror-exported by `@real-router/rsc-server-plugin/errors` — RSC apps can throw the same shapes without depending on `ssr-data-plugin`.

  Zero runtime impact on the main entry — `errors` is a separate dist file (`dist/{esm,cjs}/errors.{mjs,js}`), tree-shaken when unused.

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - withTimeout passes AbortSignal to loader for cooperative cancellation ([#598](https://github.com/greydragon888/real-router/issues/598))

  The `loader` argument signature changes from `() => Promise<T>` to
  `({ signal }) => Promise<T>`. The signal aborts synchronously when the
  deadline elapses (before the race rejects with `LoaderTimeout`), so loader
  I/O honoring the signal — e.g. `fetch(url, { signal })` — is actually
  cancelled at the network layer. Optional `options.upstreamSignal` composes
  via `AbortSignal.any`, so the loader's signal aborts on whichever happens
  first: the deadline OR an upstream client-disconnect.

  If `options.upstreamSignal` is already aborted at call time, the loader
  is _not_ invoked and the timer is _not_ started — `withTimeout` rejects
  immediately with the upstream's reason.

  Breaking on the type level — TS permits passing a parameter-less function
  to a callback expecting `{ signal }`, so existing call sites that ignore
  the new arg keep working. Cancellation is cooperative — loaders that
  don't pass `signal` into their I/O still run to completion (current
  behavior preserved).

  Requires Node 20.3+ for `AbortSignal.any`.

### Patch Changes

- Updated dependencies [[`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c)]:
  - @real-router/core@0.53.0

## 0.3.4

### Patch Changes

- [#572](https://github.com/greydragon888/real-router/pull/572) [`99a8c3f`](https://github.com/greydragon888/real-router/commit/99a8c3f4722c16d78d322eccb775fb29cc0fd783) Thanks [@greydragon888](https://github.com/greydragon888)! - Internal refactor: extract validate-compile-loop + start-interceptor + claim/teardown logic to `shared/ssr/createSsrLoaderPlugin` ([#566](https://github.com/greydragon888/real-router/issues/566))

  `factory.ts` is now a thin adapter that validates loaders and forwards to the generic `createSsrLoaderPlugin<unknown, Dependencies>`. `validation.ts` is now a thin alias `createLoadersValidator(ERROR_PREFIX)`. Both helpers live in the new `shared/ssr/` directory and are consumed via a git-tracked symlink at `src/shared-ssr` (same pattern as `shared/browser-env/` for browser/hash/navigation-plugin and `shared/dom-utils/` for framework adapters). The companion plugin `@real-router/rsc-server-plugin` consumes the same helpers with `T = ReactNode` and `namespace = "rsc"`.

  **Public API unchanged.** All existing tests pass without modification. No runtime behavior change. Bundle output is structurally identical (same logic, same dependencies, +0.02 KB ESM gzipped).

- Updated dependencies [[`99a8c3f`](https://github.com/greydragon888/real-router/commit/99a8c3f4722c16d78d322eccb775fb29cc0fd783)]:
  - @real-router/core@0.52.0

## 0.3.3

### Patch Changes

- Updated dependencies [[`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a), [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a), [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a)]:
  - @real-router/core@0.51.0
  - @real-router/types@0.35.0

## 0.3.2

### Patch Changes

- Updated dependencies [[`8e4551f`](https://github.com/greydragon888/real-router/commit/8e4551f36af69732c0889f92a08e593a723b76c6)]:
  - @real-router/core@0.50.0

## 0.3.1

### Patch Changes

- Updated dependencies [[`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23), [`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23)]:
  - @real-router/core@0.49.0

## 0.3.0

### Minor Changes

- [#456](https://github.com/greydragon888/real-router/pull/456) [`8989831`](https://github.com/greydragon888/real-router/commit/8989831062090cf6e94788a0acdc8a0cee54e0b5) Thanks [@greydragon888](https://github.com/greydragon888)! - Add DI access to data loaders via factory pattern ([#439](https://github.com/greydragon888/real-router/issues/439))

  **Breaking Change:** `DataLoaderMap` is replaced by `DataLoaderFactoryMap`. Loaders are now factory functions `(router, getDependency) => loaderFn` instead of plain functions `(params) => Promise<unknown>`.

  **Migration:**

  ```diff
  - const loaders: DataLoaderMap = {
  -   "users.profile": (params) => fetchUser(params.id),
  + const loaders: DataLoaderFactoryMap = {
  +   "users.profile": () => (params) => fetchUser(params.id),
    };
  ```

  With DI:

  ```typescript
  const loaders: DataLoaderFactoryMap = {
    "users.profile": (_router, getDep) => (params) => {
      return getDep("db").query("SELECT * FROM users WHERE id = ?", params.id);
    },
  };
  ```

## 0.2.1

### Patch Changes

- Updated dependencies [[`cd12f8a`](https://github.com/greydragon888/real-router/commit/cd12f8a5046e95dff8d162b9264076684a838b38), [`cd12f8a`](https://github.com/greydragon888/real-router/commit/cd12f8a5046e95dff8d162b9264076684a838b38)]:
  - @real-router/core@0.48.0
  - @real-router/types@0.34.0

## 0.2.0

### Minor Changes

- [#443](https://github.com/greydragon888/real-router/pull/443) [`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `@real-router/internal-source` export condition for monorepo-internal src resolution ([#431](https://github.com/greydragon888/real-router/issues/431))

  A new scoped export condition `@real-router/internal-source` is added to the package exports. Monorepo-internal TypeScript checking (via `tsconfig.json` `customConditions`) and Vitest (via the `workspaceSourceAliases` helper) now resolve `@real-router/*` imports to their `src/*.ts` files directly — no `dist/` artifacts required.

  External consumers (Vite, Webpack, Node.js) don't recognize this scoped condition name, so they continue to resolve via `import` / `require` → `dist/` exactly as before. The `@real-router/internal-source` entry is invisible to non-monorepo tools and doesn't change published package behavior.

  This structurally eliminates the race condition that caused flaky CI type-checks ([#431](https://github.com/greydragon888/real-router/issues/431)) and makes the monorepo resilient to incomplete `.d.ts` generation from tsdown + rolldown RC ([#425](https://github.com/greydragon888/real-router/issues/425)).

### Patch Changes

- Updated dependencies [[`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97)]:
  - @real-router/core@0.47.0

## 0.1.10

### Patch Changes

- Updated dependencies [[`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1), [`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1)]:
  - @real-router/core@0.46.0

## 0.1.9

### Patch Changes

- [#424](https://github.com/greydragon888/real-router/pull/424) [`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove `"development"` export condition that broke Vite consumers ([#421](https://github.com/greydragon888/real-router/issues/421))

- Updated dependencies [[`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33)]:
  - @real-router/core@0.45.2

## 0.1.8

### Patch Changes

- [#419](https://github.com/greydragon888/real-router/pull/419) [`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c) Thanks [@greydragon888](https://github.com/greydragon888)! - Exclude `src/` from npm tarball to prevent Vite resolving source files ([#418](https://github.com/greydragon888/real-router/issues/418))

- Updated dependencies [[`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c)]:
  - @real-router/core@0.45.1

## 0.1.7

### Patch Changes

- Updated dependencies [[`027fd5f`](https://github.com/greydragon888/real-router/commit/027fd5f300b6abdd365580f7f2d0c1229822f76f)]:
  - @real-router/core@0.45.0

## 0.1.6

### Patch Changes

- Updated dependencies [[`98d5e4f`](https://github.com/greydragon888/real-router/commit/98d5e4f7fdef86569e3c162101d0fecec58474bc)]:
  - @real-router/core@0.44.0

## 0.1.5

### Patch Changes

- Updated dependencies [[`b73ba6e`](https://github.com/greydragon888/real-router/commit/b73ba6e5bbdc4e7628491d0b382b7c2827fbd780)]:
  - @real-router/core@0.43.0

## 0.1.4

### Patch Changes

- Updated dependencies [[`7f92e19`](https://github.com/greydragon888/real-router/commit/7f92e190053646c02c7263001fffbcdcaaa550e8)]:
  - @real-router/core@0.42.0

## 0.1.3

### Patch Changes

- Updated dependencies [[`fce4316`](https://github.com/greydragon888/real-router/commit/fce43162adc4423bb4423eacd23c91f19e99b7f0)]:
  - @real-router/core@0.41.0

## 0.1.2

### Patch Changes

- Updated dependencies [[`fb7d2e1`](https://github.com/greydragon888/real-router/commit/fb7d2e1fe128b69249395bc691110a078cf5d440)]:
  - @real-router/core@0.40.0

## 0.1.1

### Patch Changes

- Updated dependencies [d1ebff8]
- Updated dependencies [d1ebff8]
- Updated dependencies [d1ebff8]
  - @real-router/core@0.39.0

## 0.1.0

> ⚠ **Never published** — there is no `0.1.0` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.1.1**.

### Minor Changes

- [#323](https://github.com/greydragon888/real-router/pull/323) [`0993a4f`](https://github.com/greydragon888/real-router/commit/0993a4f4dd6075e1ad979bd1230e7112bf9ee888) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `@real-router/ssr-data-plugin` — SSR per-route data loading ([#298](https://github.com/greydragon888/real-router/issues/298))

  New plugin that intercepts `start()` to load per-route data before server rendering. Data is stored in a `WeakMap<State, unknown>` and accessible via `router.getRouteData()`.

  ```typescript
  import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";

  router.usePlugin(
    ssrDataPluginFactory({
      "users.profile": async (params) => fetchUser(params.id),
    }),
  );

  const state = await router.start(url);
  const data = router.getRouteData();
  ```

  SSR-only by design — does not intercept `navigate()`.

### Patch Changes

- Updated dependencies [[`0993a4f`](https://github.com/greydragon888/real-router/commit/0993a4f4dd6075e1ad979bd1230e7112bf9ee888)]:
  - @real-router/core@0.38.0
