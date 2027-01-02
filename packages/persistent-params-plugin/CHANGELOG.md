# @real-router/persistent-params-plugin

## 0.12.0

### Minor Changes

- [#3519](https://github.com/greydragon888/real-router/pull/3519) [`ac0671b`](https://github.com/greydragon888/real-router/commit/ac0671b471a3a432df66f540d1289972fc2d2cc2) Thanks [@greydragon888](https://github.com/greydragon888)! - Declare the tracked params on every root path ([#3165](https://github.com/greydragon888/real-router/issues/3165))

  The plugin wrote its params into the root path once, when it was registered. In three orders the router lost the declaration of a tracked param:

  - on a clone of a router that tracks one param. `createRequestScope` of `@real-router/ssr-utils` and `startServerRouter` of `@real-router/angular` make such a clone for each request;
  - when the root path declares a name of its own before the plugin comes, such as `?debug`. The router lost `debug` as well;
  - when a `setRootPath("/app")` follows the plugin.

  There `queryParamsMode: "default"` dropped the param from the state and from every URL, `"strict"` opened no page for a URL with the param, and `"loose"` printed it after the params of the route. Each root path takes the params now, in any order and on a running router too.

  Two more things work now:

  - Removing the plugin leaves the root path that you set last. It put back the one from before the plugin.
  - A root path that binds the param as a slot, such as `/:lang` set before the plugin, opens its pages. The router refused them.

  **Breaking Change:**

  - With the plugin, `getRootPath()` answers your root path alone: `""`, where it answered `?lang`. So `setRootPath(getRootPath() + "&debug")` puts `/&debug` in front of every URL. Write `setRootPath("?debug")`: the plugin adds its params to it.
  - In the three orders above the router refuses what it refuses on any other router with the plugin:
    - a tracked param in `params` or in `defaultParams`. Pass it in `search`, and give its default in `defaultSearch`;
    - a redirect from a path that binds the param, such as `/:lang/home`, to a route without it. Move the value to `search` in the `decodeParams` of the redirect.

    So under a root path like `?debug`, `usePlugin` throws `Failed to initialize` when a route of the table has such a `defaultParams` or is such a redirect.

  - Update `@real-router/core` together with the plugin. Over an older core `usePlugin` throws `Invalid method: "setRootPath"`.

### Patch Changes

- Updated dependencies [[`ac0671b`](https://github.com/greydragon888/real-router/commit/ac0671b471a3a432df66f540d1289972fc2d2cc2)]:
  - @real-router/core@0.197.0

## 0.11.2

### Patch Changes

- [#3514](https://github.com/greydragon888/real-router/pull/3514) [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017) Thanks [@greydragon888](https://github.com/greydragon888)! - Work with a core that has no `getUrlParams` ([#2578](https://github.com/greydragon888/real-router/issues/2578))

  Update this plugin together with `@real-router/core`. The plugin asked core for the path params of a route to tell what `{ lang: undefined }` in `params` means: remove the stored value, or reset the route's own `:lang` to its default. It asks whether the route has such a default now.

  On a route below a splat named like the param, such as `/edit` under `/docs/*lang`, the `undefined` removes the stored value now. It removed nothing, although the URL of that route does not hold the splat.

- Updated dependencies [[`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017)]:
  - @real-router/core@0.196.0

## 0.11.1

### Patch Changes

- [#3508](https://github.com/greydragon888/real-router/pull/3508) [`bf42104`](https://github.com/greydragon888/real-router/commit/bf421045ca12660b7f6e9c76d4ee5a8c3975c566) Thanks [@greydragon888](https://github.com/greydragon888)! - Leave the root path to core when the installation fails ([#2572](https://github.com/greydragon888/real-router/issues/2572))

  `usePlugin` throws `[@real-router/persistent-params-plugin] Failed to initialize: …` when a route holds a tracked key in its `defaultParams` and does not bind it in its path. Core refuses the new root path before it changes anything, so the plugin no longer puts the old one back. The router keeps its root path and its routes, as before.

  With the core of this release it also throws when a static `forwardTo` takes a tracked key to a route that does not have it in its path: with `lang` tracked, a route `/:lang/home` that forwards to `/`. Opening that route failed before. Return the value in `search` from its `decodeParams`.

- Updated dependencies [[`bf42104`](https://github.com/greydragon888/real-router/commit/bf421045ca12660b7f6e9c76d4ee5a8c3975c566)]:
  - @real-router/core@0.194.0

## 0.11.0

### Minor Changes

- [#3174](https://github.com/greydragon888/real-router/pull/3174) [`93c3286`](https://github.com/greydragon888/real-router/commit/93c328660efb45aa76310bf49707b35358bdde9f) Thanks [@greydragon888](https://github.com/greydragon888)! - Store what a URL query carries for a tracked param, a bare key and a repeated key included, and refuse no value at navigation time ([#3159](https://github.com/greydragon888/real-router/issues/3159))

  A URL that holds a tracked param bare (`/list?lang`) or twice (`/list?lang=a&lang=b`) made `start()` reject with the plugin's `TypeError`, where the router without the plugin starts, and the same URL typed under `hash-plugin` failed with `Critical error in onPopState`. The same check refused a `null` or an array passed in code — `navigate()` rejected and `buildPath()` threw — and under `browser-plugin`, `hash-plugin` and `memory-plugin` a Back onto an entry recorded with one logged a listener error and published no `state.context.persistentParams`.

  - No value is refused at navigation time: a tracked param's value commits exactly as it does without the plugin. A value the router itself refuses, such as a `Symbol`, fails as it fails there, and the stored value stays.
  - What a query string carries is stored, and the following navigations carry it: a string, a finite number, a boolean, `null` (a bare key) and an array of them (a repeated key). An array is stored as a frozen copy, and each state the plugin injects it into gets an unfrozen copy of its own.
  - A value no query string carries — a `Date`, an object, a function, a `bigint`, `NaN`, `±Infinity`, or an array holding `NaN` or `±Infinity` — commits, is not stored, and clears the stored value, as a commit without the param does. Such a value reaches `state.search` from code, from a route's codec or from a `search-schema-plugin` schema that coerces it.
  - This reverses the rule, in force up to 0.10.0, that a tracked param's value is refused with a `TypeError` unless it is a string, a finite number or a boolean, after a removal as before one. The factory config is unchanged: a default is still a string, a finite number or a boolean.

  **Breaking Change:** a `null`, an array, a `Date` or an object for a tracked param no longer makes `navigate()` reject or `buildPath()` throw the plugin's `TypeError`; an array the router itself refuses, such as one holding a `Date`, still fails with the router's own. `null` is stored and carried into every later navigation, printed as a bare key under the default `nullFormat`; `undefined` still removes. A `Date`, an object, `NaN` or `±Infinity` commits and clears the stored value. Every later `state.search[key]` and `state.context.persistentParams[key]` may hold `null` or an array.

  **Migration:** handle `null` and arrays wherever a tracked param is read — `state.search`, `state.context.persistentParams`, route codecs and guards. To keep them out of the state, validate the query with `search-schema-plugin` registered after this plugin. To persist a date, keep it as text: a route codec that decodes a tracked param into a `Date` clears the stored value when its URL is entered, and a `search-schema-plugin` schema registered after this plugin that coerces it into a `Date` clears it on every commit, a default included.

## 0.10.0

### Minor Changes

- [#3163](https://github.com/greydragon888/real-router/pull/3163) [`5e1c802`](https://github.com/greydragon888/real-router/commit/5e1c802d93f6bbb5dcffc82402e611fc7ddc85fb) Thanks [@greydragon888](https://github.com/greydragon888)! - A removal clears the stored value and the param stays tracked, so a Back no longer ends persistence ([#3158](https://github.com/greydragon888/real-router/issues/3158))

  Under `browser-plugin`, `hash-plugin` and `memory-plugin`, a Back or Forward commits the state the router recorded for the entry. A step onto an entry recorded before the param was stored read as a removal, and the param stopped persisting until a reload. Any committed state without a tracked param now clears its stored value and keeps the param tracked:

  - The next navigation that passes the param stores it again.
  - A Back or Forward onto an entry recorded without the param clears its stored value; onto an entry that carries it, it stores that value.
  - `navigation-plugin` matches the entry's URL on a traversal, so the stored value is added to an entry recorded without it, as before.
  - A removal rejected by a guard or superseded by a concurrent navigate still keeps the stored value, and a committed 404 still clears nothing.

  **Breaking Change:** a removal is no longer permanent. After `navigate(name, params, { key: undefined })` commits, any later commit that carries the key stores it again — a navigation that passes it, a route's `defaultSearch` or a `search-schema-plugin` schema that fills it in, a Back or Forward onto an entry that carries it. The values the plugin refuses for a tracked param — `null`, an array, an object, `NaN`, `Infinity`, `-Infinity` — throw a `TypeError` after a removal as well, as they do before one.

  **Migration:** to stop persisting a param for good, unsubscribe the plugin and register it again without the param. The new registration starts from its own config, so pass the values to keep as its defaults.

## 0.9.0

### Minor Changes

- [#3156](https://github.com/greydragon888/real-router/pull/3156) [`1b590c1`](https://github.com/greydragon888/real-router/commit/1b590c1b0bc8f0a526ae3e247e5704166ad934cf) Thanks [@greydragon888](https://github.com/greydragon888)! - Check and store only the tracked keys, and read their values from the query channel alone ([#2939](https://github.com/greydragon888/real-router/issues/2939))

  The plugin checked every key of the path bag as a URL primitive, and read a tracked key from `state.params` when `state.search` lacked it. With the plugin installed, a route whose params hold a `Date`, an object, an array, `null`, `NaN` or `±Infinity` — such as a path slot its codec decodes, or app data under a key the route declares nowhere — made `start`, `navigate` and `navigateToDefault` reject, `buildPath` and the plugin API's `buildNavigationState`, `matchPath` and `forwardState` throw, and `canNavigateTo` answer `false`. A path slot named like a tracked key (`/orgs/:org` with `["org"]` tracked) was stored as the query value and printed on every later URL.

  - Path-bag keys the plugin does not track are no longer checked: every door accepts them as it does without the plugin, and the plugin still injects the stored values into `search`. A tracked key's value in the query channel is still refused unless it is a string, a finite number or a boolean; `undefined` removes it.
  - On a route with no path slot under a tracked name, `buildPath` ignores a value under that name in the path bag and prints the stored value, as it did for a string; it threw for `null`, an object, an array, a `Date`, `NaN` or `±Infinity`. An `undefined` there still removes the key.
  - A path slot named like a tracked key is the route's own value: it is neither checked nor stored, and a removal spelled in `search` on its route removes the key.

  **Breaking Change:**

  - A tracked key's committed value is read from `state.search` only. A state handed to `navigateToState` carries the persisted values in `search`: a value in `params` is not adopted, and a `search` without a stored key retires it, as on every other matched route.
  - On a route whose path slot under a tracked name has a default, `{ name: undefined }` in the path bag resets that slot to its default and no longer drops the tracked key from that navigation's `search` and URL.

  **Migration:** spell a removal in the query channel — `router.navigate(route, params, { lang: undefined })`.

## 0.8.0

### Minor Changes

- [#3011](https://github.com/greydragon888/real-router/pull/3011) [`5b57cbf`](https://github.com/greydragon888/real-router/commit/5b57cbfbbc81080f367affc1204df41313e09232) Thanks [@greydragon888](https://github.com/greydragon888)! - Refuse a second registration on a router that already carries the plugin ([#2974](https://github.com/greydragon888/real-router/issues/2974))

  `router.usePlugin(persistentParamsPluginFactory(config))` on a router that
  already carries the plugin, under any config and the empty one included, throws
  an `Error` with no `code` before it claims anything:

  ```text
  [@real-router/persistent-params-plugin] is already registered on this router — a clone already carries the plugins of its base router
  ```

  A clone counts: `cloneRouter`, and `createRequestScope` through it, re-run the
  base router's plugin factories, so a request router already carries the plugin.
  The first instance keeps working, and after its `unsubscribe()` the router takes
  the plugin again. A plugin that holds the `persistentParams` namespace still
  meets core's `RouterError(CONTEXT_NAMESPACE_ALREADY_CLAIMED)`.

  **Breaking Change:** with an empty config (`[]` or `{}`) the repeat was accepted;
  with params, core refused it with `RouterError(CONTEXT_NAMESPACE_ALREADY_CLAIMED)`
  when the second instance claimed `persistentParams`, and a handler that matched
  that code for the repeat no longer sees one. Remove the second registration, or
  `unsubscribe()` the first one before registering again.

### Patch Changes

- Updated dependencies [[`5b57cbf`](https://github.com/greydragon888/real-router/commit/5b57cbfbbc81080f367affc1204df41313e09232)]:
  - @real-router/core@0.170.1

## 0.7.1

### Patch Changes

- [#2942](https://github.com/greydragon888/real-router/pull/2942) [`bf8f55c`](https://github.com/greydragon888/real-router/commit/bf8f55ca3c320fb7c31eeaf96aae2e41e9375897) Thanks [@greydragon888](https://github.com/greydragon888)! - Drop the casts `@real-router/core`'s state types make redundant ([#2834](https://github.com/greydragon888/real-router/issues/2834))

  No runtime change in this package.

- Updated dependencies [[`bf8f55c`](https://github.com/greydragon888/real-router/commit/bf8f55ca3c320fb7c31eeaf96aae2e41e9375897)]:
  - @real-router/core@0.159.0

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

- [#2213](https://github.com/greydragon888/real-router/pull/2213) [`2058098`](https://github.com/greydragon888/real-router/commit/20580989741bd876a0dfdc916f3010192ef467f6) Thanks [@greydragon888](https://github.com/greydragon888)! - A config bag made with `Object.create(null)` is accepted

  `isValidParamsConfig` asked `getPrototypeOf(config) !== Object.prototype` to refuse a `Date`, `Map` or class instance. Written without the `=== null` arm, it refused a null-prototype bag too — so `persistentParamsPluginFactory(Object.create(null))` threw where the same content on an object literal was accepted.

  ```js
  const config = Object.create(null);
  config.lang = "en";

  persistentParamsPluginFactory(config); // threw: Invalid params configuration
  persistentParamsPluginFactory({ lang: "en" }); // accepted
  ```

  Three spellings of the shape were affected: a populated `Object.create(null)` bag, an empty one, and an ordinary literal whose prototype was demoted with `Object.setPrototypeOf`.

  The predicate now tests both plain prototypes, which is the pair every other site already tests. Counted over `packages` + `shared` with tests and markdown excluded, and listed rather than counted blind: **seven other sites** ask this question through the prototype identity pair, and every one of them carries the arm — `core/engine/validation/route-batch.ts`, `core/helpers.ts`, `validation-plugin`'s `guards/params.ts` (twice) and `validators/navigation.ts`, and `shared/browser-env/state-guard.ts` (twice). Two further sites ask it through `proto.constructor` instead, which is a deliberately different, cross-realm-tolerant question. This file was the only drift.

  **The refusal of non-plain objects is unchanged.** A `Date`, `Map`, class instance, `null` or primitive is still refused at the factory, and a non-primitive VALUE is still refused whatever the bag's prototype — before this change the prototype gate rejected such a bag before any value was read, now `isPrimitiveValue` does. Param-name rules are untouched: an invalid charset and the `__proto__` name ([#1810](https://github.com/greydragon888/real-router/issues/1810)) are still refused inside a null-prototype bag.

  The canon is what decides the direction: `packages/core/CLAUDE.md` states the input contract as **"own enumerable properties only"**, and a null-prototype bag is the most conformant shape that rule admits — it carries no chain to walk at all.

  Closes [#2207](https://github.com/greydragon888/real-router/issues/2207).

## 0.6.4

### Patch Changes

- Updated dependencies [[`8266141`](https://github.com/greydragon888/real-router/commit/8266141e61597bf4cd83ba7d6c38a0f11db31c1c)]:
  - @real-router/core@0.129.0

## 0.6.3

### Patch Changes

- Updated dependencies [[`5ea7504`](https://github.com/greydragon888/real-router/commit/5ea75040d87450269f7990dd1f5bcfcff26b59ff)]:
  - @real-router/core@0.128.0

## 0.6.2

### Patch Changes

- Updated dependencies [[`2cf4754`](https://github.com/greydragon888/real-router/commit/2cf4754458284abf5b89be09f88ecf55b5c31ae9)]:
  - @real-router/core@0.127.0

## 0.6.1

### Patch Changes

- [`044d879`](https://github.com/greydragon888/real-router/commit/044d8791abe009155fe7346a9d3fc5757bf92edf) Thanks [@greydragon888](https://github.com/greydragon888)! - State the boot-time guard's rule rather than its history ([#2091](https://github.com/greydragon888/real-router/issues/2091))

  The comment over the array branch's `putField` explained the guard through the
  failure that motivated it, in the past tense, which `packages/core/CLAUDE.md`
  forbids in source docblocks. It also pointed at an `Object.assign` "below" that
  the file does not contain — the else branch calls `copyFields`.

  It now states the standing rule and names the code that is actually there.

- Updated dependencies [[`044d879`](https://github.com/greydragon888/real-router/commit/044d8791abe009155fe7346a9d3fc5757bf92edf), [`044d879`](https://github.com/greydragon888/real-router/commit/044d8791abe009155fe7346a9d3fc5757bf92edf)]:
  - @real-router/core@0.126.3

## 0.6.0

### Minor Changes

- [#2101](https://github.com/greydragon888/real-router/pull/2101) [`48ac003`](https://github.com/greydragon888/real-router/commit/48ac0035f14e7ba8ddf073b96d6df9c2acfe90fd) Thanks [@greydragon888](https://github.com/greydragon888)! - The stored value now rides one seam, so a route schema governs the href ([#1938](https://github.com/greydragon888/real-router/issues/1938))

  The plugin registered on **two** of core's interception points: `forwardState`,
  which builds the state's query channel, and `buildPath`, the executor that prints
  the URL. Since core [#2087](https://github.com/greydragon888/real-router/issues/2087) `router.buildPath` runs the `forwardState` chain too,
  which made the second registration redundant on every door — and left it sitting
  BELOW the route-default merge, after any validating plugin had already answered.

  Measured on a router with `search-schema-plugin` in the recommended order and a
  tracked value the route's schema rejects:

  ```
  before   router.buildPath("list", {}, { q: "x" })  →  /list?page=-99&q=x
           state.path                                →  /list?q=x
           state.search                              →  { q: "x" }

  after    router.buildPath("list", {}, { q: "x" })  →  /list?q=x
  ```

  An href no navigation produces, and the `[#802](https://github.com/greydragon888/real-router/issues/802)` class — an injection channel below
  the validation seam — with two first-party plugins. The `buildPath` registration
  is gone, and with it the per-navigation `#pendingRemovals` bookkeeping that
  existed only to carry a removal request from one seam to the other.

  Every documented behaviour is unchanged, measured form by form: a caller's query
  value still wins over the stored one, a declared query name spelled in the path
  bag is still ignored on `buildPath` and still refused by `navigate`, and a
  removal marker (`{ key: undefined }`) is still honoured in **either** channel —
  now by the one seam, since `mergeParams` applies it in the query bag and the
  tracked-key loop applies it in the path bag.

  `minor` rather than `patch`: a third-party plugin whose own `buildPath`
  interceptor drops the search argument no longer has this plugin re-injecting
  underneath it.

### Patch Changes

- Updated dependencies [[`48ac003`](https://github.com/greydragon888/real-router/commit/48ac0035f14e7ba8ddf073b96d6df9c2acfe90fd)]:
  - @real-router/core@0.126.0

## 0.5.26

### Patch Changes

- Updated dependencies [[`b34ff6c`](https://github.com/greydragon888/real-router/commit/b34ff6cb71fea684105f69839c653e369a0aa6a0)]:
  - @real-router/core@0.125.0

## 0.5.25

### Patch Changes

- Updated dependencies [[`a859a82`](https://github.com/greydragon888/real-router/commit/a859a82b900124f6ade96e32056a7b9f5828b848)]:
  - @real-router/core@0.124.0

## 0.5.24

### Patch Changes

- Updated dependencies [[`0fd94e5`](https://github.com/greydragon888/real-router/commit/0fd94e56611b763280b277063171f57c93b4fc73)]:
  - @real-router/core@0.123.0

## 0.5.23

### Patch Changes

- Updated dependencies [[`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2), [`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2)]:
  - @real-router/core@0.122.0

## 0.5.22

### Patch Changes

- Updated dependencies [[`1cff33c`](https://github.com/greydragon888/real-router/commit/1cff33cee5656c264a02ded60a895909d837166f)]:
  - @real-router/core@0.121.0

## 0.5.21

### Patch Changes

- [#2076](https://github.com/greydragon888/real-router/pull/2076) [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2) Thanks [@greydragon888](https://github.com/greydragon888)! - The plugin's frozen surfaces read a captured `Object.freeze` ([#2073](https://github.com/greydragon888/real-router/issues/2073))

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

## 0.5.20

### Patch Changes

- Updated dependencies [[`b35222d`](https://github.com/greydragon888/real-router/commit/b35222d062fad5b17c1939f64c685ac7ace27931)]:
  - @real-router/core@0.120.0

## 0.5.19

### Patch Changes

- Updated dependencies [[`9553b9f`](https://github.com/greydragon888/real-router/commit/9553b9f879e4a7d6535b2243bc8e9fbbbc41a9b1)]:
  - @real-router/core@0.119.0

## 0.5.18

> ⚠ **Never published** — there is no `0.5.18` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.5.19**.

### Patch Changes

- Updated dependencies [[`c6aff93`](https://github.com/greydragon888/real-router/commit/c6aff93137d7833df2adec104790187ff2d19399)]:
  - @real-router/core@0.118.0

## 0.5.17

### Patch Changes

- Updated dependencies [[`505ec29`](https://github.com/greydragon888/real-router/commit/505ec29c62b5bb80492378e3d12cd89556a6226f)]:
  - @real-router/core@0.117.0

## 0.5.16

### Patch Changes

- Updated dependencies [[`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e)]:
  - @real-router/core@0.116.0

## 0.5.15

### Patch Changes

- Updated dependencies [[`9134481`](https://github.com/greydragon888/real-router/commit/913448155c181b6f712a9e9d0da4b949d80703a4)]:
  - @real-router/core@0.115.0

## 0.5.14

### Patch Changes

- Updated dependencies [[`fda4b60`](https://github.com/greydragon888/real-router/commit/fda4b60c0fe87b03d45d9058af150ae55d250a4c)]:
  - @real-router/core@0.114.0

## 0.5.13

### Patch Changes

- Updated dependencies [[`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493)]:
  - @real-router/core@0.113.0

## 0.5.12

### Patch Changes

- Updated dependencies [[`96d0400`](https://github.com/greydragon888/real-router/commit/96d0400d823c3aed9d9afc0044ebee663b8669bb)]:
  - @real-router/core@0.112.0

## 0.5.11

### Patch Changes

- Updated dependencies [[`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6)]:
  - @real-router/core@0.111.0

## 0.5.10

### Patch Changes

- Updated dependencies [[`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc)]:
  - @real-router/core@0.110.0

## 0.5.9

### Patch Changes

- [#1995](https://github.com/greydragon888/real-router/pull/1995) [`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195) Thanks [@greydragon888](https://github.com/greydragon888)! - Deciding intrinsics are read from a module-load capture ([#1971](https://github.com/greydragon888/real-router/issues/1971))

  14 reads of `Object.keys` / `hasOwn` / `entries` / `values` /
  `getPrototypeOf` in this package went to the live global, where an application
  can re-point them after boot. They are now read once at module load — the
  doctrine `@real-router/core`'s `guards.ts` states, extended across the repository
  by the sweep in [#1971](https://github.com/greydragon888/real-router/issues/1971).

  The 14 fall into three groups, with three different consequences.

  `factory.ts` (1) derives the persisted set from the config —
  `Array.isArray(params) ? params : objectKeys(params)` — so a re-pointed `keys`
  empties it and the plugin silently persists nothing. ⚠ Only for the OBJECT form
  of the config; the array form (`persistentParamsPlugin(["lang"])`) never reaches
  that read.

  `param-utils.ts` and `plugin.ts` (10) are the per-navigation merge, all `entries`
  and `hasOwn`, where an empty answer drops the carried params instead of losing
  the set that defines them.

  `validation.ts` (3) splits again. `getPrototypeOf` is the plain-object test
  (`!== Object.prototype`, rejecting a `Date` or a `Map`) and `entries` feeds the
  `.every()` that checks each key and value — and `.every()` on an empty array is
  `true`, so a re-pointed `entries` makes the plugin ACCEPT any config it exists to
  refuse. The third, `keys`, is in a different function: it derives the names to
  test for `UNPUBLISHABLE_PARAM_KEY`, so re-pointing it skips that warning rather
  than admitting anything.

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

## 0.5.8

### Patch Changes

- Updated dependencies [[`1ff2fc2`](https://github.com/greydragon888/real-router/commit/1ff2fc24ec85219c894e3886a85808180211ce49)]:
  - @real-router/core@0.109.0

## 0.5.7

### Patch Changes

- Updated dependencies [[`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7)]:
  - @real-router/core@0.108.0

## 0.5.6

### Patch Changes

- Updated dependencies [[`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60), [`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60)]:
  - @real-router/core@0.107.0

## 0.5.5

> ⚠ **Never published** — there is no `0.5.5` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.5.6**.

### Patch Changes

- Updated dependencies [[`7136e7f`](https://github.com/greydragon888/real-router/commit/7136e7f999560f8a617a7d6c2d1aa6c49c3f89fc)]:
  - @real-router/core@0.106.0

## 0.5.4

### Patch Changes

- Updated dependencies [[`5e7d2d8`](https://github.com/greydragon888/real-router/commit/5e7d2d8e4f2042af8d51797cac9b230437bae39e)]:
  - @real-router/core@0.105.0

## 0.5.3

### Patch Changes

- Updated dependencies [[`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4), [`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4)]:
  - @real-router/core@0.104.0

## 0.5.2

### Patch Changes

- Updated dependencies [[`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6), [`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6)]:
  - @real-router/core@0.103.0

## 0.5.1

### Patch Changes

- Updated dependencies [[`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038), [`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038)]:
  - @real-router/core@0.102.0

## 0.5.0

### Minor Changes

- [#1939](https://github.com/greydragon888/real-router/pull/1939) [`7f24406`](https://github.com/greydragon888/real-router/commit/7f24406ac163810e616bf6fa0960478af2fea10b) Thanks [@greydragon888](https://github.com/greydragon888)! - Stop reading the caller's params bag as a query source ([#1847](https://github.com/greydragon888/real-router/issues/1847))

  The `buildPath` interceptor used to fall back to the caller's **params** bag when
  no `search` was given, on the reasoning that "the matcher then reads the query out
  of `params` (`search ?? params`), so that bag is the query source here". Core
  retired that fallback — the query string is printed from the canonical query
  channel alone — and the compensation outlived its cause.

  It was not neutral. It made `buildPath` print an href that `navigate` refuses.
  Measured, with `?lang` declared on the root path and `?mode` on the route:

  ```
  buildPath("a", { lang: "fr" })    → /a?lang=fr             navigate → throws TypeError
  buildPath("c", { mode: "dark" })  → /c?lang=en&mode=dark   navigate → throws TypeError
  buildPath("a", {}, { lang: "de" }) → /a?lang=de            navigate → /a?lang=de   (control)
  ```

  A `<Link>` rendered a URL whose click throws — the divergence class core closed
  twice ([#1552](https://github.com/greydragon888/real-router/issues/1552) / [#1578](https://github.com/greydragon888/real-router/issues/1578)), manufactured here.

  **Migration.** Pass a tracked value in the `search` argument, which is what this
  package's own docs have prescribed since [#1572](https://github.com/greydragon888/real-router/issues/1572): `router.buildPath("page", {},
{ lang: "fr" })`, not `router.buildPath("page", { lang: "fr" })`. The retired
  spelling is now ignored by `buildPath` exactly as core ignores it, and the stored
  value prints instead.

  Nothing changes for the supported spelling, for a path parameter, or for the
  persistence itself.

### Patch Changes

- Updated dependencies [[`7f24406`](https://github.com/greydragon888/real-router/commit/7f24406ac163810e616bf6fa0960478af2fea10b)]:
  - @real-router/core@0.101.0

## 0.4.0

### Minor Changes

- [#1907](https://github.com/greydragon888/real-router/pull/1907) [`439f673`](https://github.com/greydragon888/real-router/commit/439f673b34cace61730b7c1fad8ce193e1c8db31) Thanks [@greydragon888](https://github.com/greydragon888)! - A persistent-param name the router can never publish is refused at the factory ([#1810](https://github.com/greydragon888/real-router/issues/1810))

  `validateParamKey` only ever checked a charset (`= & ? # % / \` and whitespace),
  so `"__proto__"` was accepted as a param name. It can never work: the router
  withholds that one key from `state.params` / `state.search` at the channel copy,
  so the value has no way to reach a URL. Measured before this change:

  ```
  persistentParamsPluginFactory(["__proto__", "mode"])   ACCEPTED
  navigate("page", {}, { __proto__: "V", mode: "dev" })
    href                              /page?mode=dev
    state.context.persistentParams    { __proto__: undefined, mode: "dev" }
  ```

  So the plugin published a key that was both unusable and `undefined`-valued,
  beside the params that do work. It now throws a `TypeError` at factory time, and
  the message says why rather than reporting the name as malformed — `"__proto__"`
  IS a non-empty string, so the generic "Expected array of non-empty strings"
  reads as a contradiction to whoever wrote it.

  ⚠ **The refusal is NARROW, and that is measured.** Across all twelve own members
  of `Object.prototype`, each tracked and navigated with a value, eleven print
  `/page?<name>=V` and land in `state.search` — including the four `__define*__` /
  `__lookup*__` accessors. Only `__proto__` never arrives. Refusing the others
  would retire a working capability.

  ⚠ A SOURCE LITERAL `{ __proto__: "x" }` is unaffected and always was: it sets the
  object's prototype and creates no own key, so there is no param by that name to
  refuse. The own-key spellings (`Object.fromEntries`, `JSON.parse`, a computed
  key) are the ones this reaches.

  **Documentation, and the other half of the issue.** `extractOwnParams` was named,
  documented and commented as the plugin's prototype-pollution boundary while its
  example built the wrong shape — `Object.create({ __proto__: … })` creates no own
  key, so it demonstrated inherited-key filtering and never the concern it named —
  and promised an output "(no `__proto__`)" that the function does not produce. Both
  docblocks now state what the helpers actually guarantee: own keys only, every own
  key kept as ordinary data whatever it is called, and the write safe against an
  ambient accessor since `putField`. Stripping the key there would be redundant
  rather than safer — an untracked name is filtered downstream (measured: it
  reaches neither the URL, nor `state.search`, nor the published context), and a
  tracked one can no longer be `"__proto__"`.

  Part of [#1901](https://github.com/greydragon888/real-router/issues/1901).

## 0.3.19

### Patch Changes

- [#1905](https://github.com/greydragon888/real-router/pull/1905) [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855) Thanks [@greydragon888](https://github.com/greydragon888)! - A persistent param no longer vanishes when the application named something the same ([#1852](https://github.com/greydragon888/real-router/issues/1852))

  Every record this plugin builds was written with `dst[key] = value`, which is
  `[[Set]]` and therefore consults the destination's prototype chain first. The
  keys are the plugin's own configured param names and the caller's bag — exactly
  the names an application routes under — so an accessor on `Object.prototype`
  under one of them hijacked the write. Measured, three shapes:

  - the factory itself threw at boot: `persistentParamsPluginFactory(["lang"])` →
    `TypeError: Cannot set property lang of #<Object> which has only a getter`;
  - `extractOwnParams`, the guard that exists to sanitise a bag, dropped the
    caller's key from the URL — the sanitiser as the leak;
  - with a getter+setter pair nothing threw at all: `buildPath("page")` printed
    `/page` instead of `/page?lang=fr`, and `state.context.persistentParams` went
    `undefined`.

  All six sites in the package — five writes plus the factory's `Object.assign`,
  which `copyFields` replaces — now go through the new `@real-router/core/utils`
  subpath. ⚠ One of the six, in `onTransitionSuccess`, is measured INERT: its target
  is a spread of the snapshot and already owns every tracked key, so the guard
  takes the same branch a plain store would. It is written that way for
  consistency, and the site says so. Verified against all
  three hazard shapes: identical to the control in every one.

  Part of [#1901](https://github.com/greydragon888/real-router/issues/1901).

- Updated dependencies [[`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855)]:
  - @real-router/core@0.100.0

## 0.3.18

### Patch Changes

- Updated dependencies [[`e093c82`](https://github.com/greydragon888/real-router/commit/e093c82931ab92ae0651b482e52d12e797265966)]:
  - @real-router/core@0.99.0

## 0.3.17

### Patch Changes

- Updated dependencies [[`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2)]:
  - @real-router/core@0.98.0

## 0.3.16

### Patch Changes

- Updated dependencies [[`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759), [`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759)]:
  - @real-router/core@0.97.0

## 0.3.15

### Patch Changes

- Updated dependencies [[`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c)]:
  - @real-router/core@0.96.0

## 0.3.14

### Patch Changes

- Updated dependencies [[`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93)]:
  - @real-router/core@0.95.0

## 0.3.13

### Patch Changes

- Updated dependencies [[`38d4059`](https://github.com/greydragon888/real-router/commit/38d40595953c5bb09e4158f28ca3e821ed93e3f8)]:
  - @real-router/core@0.94.0

## 0.3.12

### Patch Changes

- Updated dependencies [[`52c8108`](https://github.com/greydragon888/real-router/commit/52c81087cb09adcca8951ca6d06e2aa18336b1c2)]:
  - @real-router/core@0.93.0

## 0.3.11

### Patch Changes

- Updated dependencies [[`11f22b1`](https://github.com/greydragon888/real-router/commit/11f22b1d161b8d3c1bc8a676f0e01cbdeb2febc7)]:
  - @real-router/core@0.92.0

## 0.3.10

### Patch Changes

- Updated dependencies [[`69beff3`](https://github.com/greydragon888/real-router/commit/69beff3f6b2c0f4348a71366be113ea2a05c5936)]:
  - @real-router/core@0.91.0

## 0.3.9

### Patch Changes

- Updated dependencies [[`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a)]:
  - @real-router/core@0.90.0

## 0.3.8

### Patch Changes

- Updated dependencies [[`76a4dfb`](https://github.com/greydragon888/real-router/commit/76a4dfb4337bfc46a24ac0aac45819484d171992)]:
  - @real-router/core@0.89.0

## 0.3.7

### Patch Changes

- [#1677](https://github.com/greydragon888/real-router/pull/1677) [`ba010a3`](https://github.com/greydragon888/real-router/commit/ba010a327e0fdbd901b91fe0132d029e38d1724e) Thanks [@greydragon888](https://github.com/greydragon888)! - A committed `UNKNOWN_ROUTE` state is no longer read as a param removal ([#1676](https://github.com/greydragon888/real-router/issues/1676))

  `onTransitionSuccess` treats a tracked key that is absent from the committed state as an irreversible removal ([#803](https://github.com/greydragon888/real-router/issues/803)). Core's 404 state is hand-built with both channels empty — it matched no route, so there is no route to declare where its keys belong — which the plugin read as `navigate(…, { key: undefined })` and used to retire the key for the rest of the router's life.

  Every core channel that commits a 404 hit this: `start()` on an unmatched path (the plugin was dead before the app's first navigation), a popstate onto a dead link, and `replace()` dropping the active route. The last one broke the persistent-params e2e of all six `combined` examples ([#1674](https://github.com/greydragon888/real-router/issues/1674)).

  The snapshot now passes through such a commit untouched, and is still published to `state.context.persistentParams` so a 404 page reads it like any other route. Explicit removal via `navigate(…, { key: undefined })` and the defensive removal on a hand-built `navigateToState` are unchanged.

## 0.3.6

### Patch Changes

- Updated dependencies [[`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161)]:
  - @real-router/core@0.88.0

## 0.3.5

### Patch Changes

- Updated dependencies [[`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084)]:
  - @real-router/core@0.87.0

## 0.3.4

### Patch Changes

- Updated dependencies [[`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a)]:
  - @real-router/core@0.86.0

## 0.3.3

### Patch Changes

- Updated dependencies [[`9df8c95`](https://github.com/greydragon888/real-router/commit/9df8c95d243a56c548be367390513400585e2e6b)]:
  - @real-router/core@0.85.0

## 0.3.2

### Patch Changes

- Updated dependencies [[`f8ae8a6`](https://github.com/greydragon888/real-router/commit/f8ae8a6b34e587180dcdcfb0a21c5387309325f5)]:
  - @real-router/core@0.84.0

## 0.3.1

### Patch Changes

- Updated dependencies [[`585f435`](https://github.com/greydragon888/real-router/commit/585f4358d1beec9dccae8688d3878f5d589fad89)]:
  - @real-router/core@0.83.0

## 0.3.0

### Minor Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Search-aware forwardState and buildPath interceptors ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  Both interceptors now take the third `search` argument (RFC-4 M2). The
  `forwardState` interceptor forwards it down the chain, so a downstream
  `search-schema-plugin` interceptor still observes the matched query on the
  URL→State path. The `buildPath` interceptor is search-aware: when the caller
  supplies an explicit `search` channel, persistent (query) params are injected
  there — the channel the built URL takes its query from. ([#1563](https://github.com/greydragon888/real-router/issues/1563) completes the
  move: the single-bag call shape injects into `search` as well.)

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Inject persistent values into the search channel, not the params bag ([#1563](https://github.com/greydragon888/real-router/issues/1563))

  The plugin declares its keys as query params (`setRootPath("?a&b")`) but wrote
  their values into the path bag, leaving core to route them back. Both
  interceptors now write the query channel only, so the plugin is channel-correct
  by construction (RFC-4 M2 / [#1548](https://github.com/greydragon888/real-router/issues/1548)) and the path bag it is handed passes through
  untouched.

  - `forwardState` injects into `result.search`; a removal marker
    (`{ key: undefined }`) is now honored in **either** channel — previously
    `navigate(name, {}, { key: undefined })` left the key on the built URL.
  - `buildPath` injects into `search` on both call shapes. With no explicit
    `search` the caller's params bag is the query source core would read
    (`search ?? params`), so its content is routed through `search` — which also
    fixes a route declaring `defaultSearch` swallowing the injection entirely
    (`buildPath` disagreed with what `navigate` commits).
  - A caller value still wins over the stored one in either channel, and a tracked
    key passed in the path bag alone keeps the caller's value.
  - **Breaking edge:** a persistent key that also names a **path slot** on the
    target route (`/x/:lang` with a persisted `lang`) no longer fills that slot —
    the value belongs to the query channel, so `buildPath`/`navigate` now throw
    `Missing required param` unless the caller supplies it.

### Patch Changes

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

## 0.2.35

### Patch Changes

- Updated dependencies [[`4ded052`](https://github.com/greydragon888/real-router/commit/4ded052cea81388ea1085653a26631a83da119ca)]:
  - @real-router/core@0.81.0

## 0.2.34

### Patch Changes

- Updated dependencies [[`22e7d44`](https://github.com/greydragon888/real-router/commit/22e7d4441fbf5f70c55f50a8ab08615991a4d427)]:
  - @real-router/core@0.80.0

## 0.2.33

### Patch Changes

- Updated dependencies [[`9b7e541`](https://github.com/greydragon888/real-router/commit/9b7e541f12a2a65148a777eb57ed0212821ab1e0)]:
  - @real-router/core@0.79.0

## 0.2.32

### Patch Changes

- [#1521](https://github.com/greydragon888/real-router/pull/1521) [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122) Thanks [@greydragon888](https://github.com/greydragon888)! - Source types from `@real-router/core` (was the now-folded `@real-router/types`) ([#1520](https://github.com/greydragon888/real-router/issues/1520))

  Type imports move `@real-router/types` → `@real-router/core`, and the `StateContext`
  module augmentation retargets `declare module "@real-router/types"` → `"@real-router/core/types"`
  (wave-2 fold). Internal repackaging — no public API or runtime-behaviour change.

- [#1521](https://github.com/greydragon888/real-router/pull/1521) [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122) Thanks [@greydragon888](https://github.com/greydragon888)! - Inline `isPrimitiveValue` locally ([#1520](https://github.com/greydragon888/real-router/issues/1520))

  The `isPrimitiveValue` helper now lives in `src/is-primitive-value.ts` instead of the dissolved `type-guards` package. Internal refactor — no public API or validation-behaviour change.

- Updated dependencies [[`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122)]:
  - @real-router/core@0.78.0

## 0.2.31

### Patch Changes

- Updated dependencies [[`9d1b1b7`](https://github.com/greydragon888/real-router/commit/9d1b1b77a85442cdb46a5ec9dea798a09f6c8243)]:
  - @real-router/core@0.77.0

## 0.2.30

### Patch Changes

- Updated dependencies [[`943fa4e`](https://github.com/greydragon888/real-router/commit/943fa4efc26a68ad7b5d75d6a4a91ac485cdd10d)]:
  - @real-router/core@0.76.0

## 0.2.29

### Patch Changes

- Updated dependencies [[`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc), [`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc)]:
  - @real-router/core@0.75.0

## 0.2.28

### Patch Changes

- Updated dependencies [[`2e5bb3d`](https://github.com/greydragon888/real-router/commit/2e5bb3d6e26524745fd1539b56b64ed708a23910)]:
  - @real-router/core@0.74.0

## 0.2.27

### Patch Changes

- Updated dependencies [[`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab), [`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab)]:
  - @real-router/core@0.73.0

## 0.2.26

### Patch Changes

- Updated dependencies [[`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33)]:
  - @real-router/core@0.72.0

## 0.2.25

### Patch Changes

- Updated dependencies [[`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2), [`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2)]:
  - @real-router/core@0.71.0

## 0.2.24

### Patch Changes

- Updated dependencies [[`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da), [`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da)]:
  - @real-router/core@0.70.0

## 0.2.23

### Patch Changes

- Updated dependencies [[`381c597`](https://github.com/greydragon888/real-router/commit/381c5974fd0899390f37bc0b793f2c728f494fa3), [`381c597`](https://github.com/greydragon888/real-router/commit/381c5974fd0899390f37bc0b793f2c728f494fa3)]:
  - @real-router/core@0.69.0
  - @real-router/types@0.39.0

## 0.2.22

### Patch Changes

- Updated dependencies [[`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730)]:
  - @real-router/core@0.68.0

## 0.2.21

### Patch Changes

- Updated dependencies [[`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3)]:
  - @real-router/core@0.67.0

## 0.2.20

### Patch Changes

- Updated dependencies [[`e07838f`](https://github.com/greydragon888/real-router/commit/e07838f7ad20e5bb3352735bb11f260f686d7c22)]:
  - @real-router/core@0.66.0

## 0.2.19

### Patch Changes

- Updated dependencies [[`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47)]:
  - @real-router/core@0.65.0

## 0.2.18

### Patch Changes

- Updated dependencies [[`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8), [`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8)]:
  - @real-router/core@0.64.0

## 0.2.17

### Patch Changes

- Updated dependencies [[`25d6fd8`](https://github.com/greydragon888/real-router/commit/25d6fd856c68d8d75cecd14815972415480a7677)]:
  - @real-router/core@0.63.0

## 0.2.16

### Patch Changes

- [#1113](https://github.com/greydragon888/real-router/pull/1113) [`28ea6e9`](https://github.com/greydragon888/real-router/commit/28ea6e991a3a526ca08c7f873ba45618e7e1be79) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix persistent param removal committing before guards on a rejected/cancelled navigation ([#803](https://github.com/greydragon888/real-router/issues/803))

  Removing a persistent param via `navigate(name, { key: undefined })` no longer drops the param permanently when the navigation is rejected by a guard or superseded by a concurrent navigate. The removal is now committed in `onTransitionSuccess`, against the state that actually committed, so a transition that never commits leaves the param intact.

  - `forwardState` records removals transiently instead of mutating the tracked set/snapshot before guards run; the paired `buildPath` consumes the record so the built URL still drops the removed param for the current transition.
  - Permanent removal (from both the snapshot and the tracked param set) happens in `onTransitionSuccess`, keyed on the committed state — a successful removal stays permanent (unchanged), while a rejected/cancelled one rolls back.

## 0.2.15

### Patch Changes

- Updated dependencies [[`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5)]:
  - @real-router/core@0.62.0
  - @real-router/types@0.38.0

## 0.2.14

### Patch Changes

- Updated dependencies [[`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4), [`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4), [`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4)]:
  - @real-router/core@0.61.0
  - @real-router/types@0.37.0

## 0.2.13

### Patch Changes

- Updated dependencies [[`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6)]:
  - @real-router/core@0.60.0

## 0.2.12

### Patch Changes

- Updated dependencies [[`e3caf73`](https://github.com/greydragon888/real-router/commit/e3caf7398daf17a85fc652fd4209aa6c5acd6cc1)]:
  - @real-router/core@0.59.0

## 0.2.11

### Patch Changes

- Updated dependencies [[`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b)]:
  - @real-router/core@0.58.0

## 0.2.10

### Patch Changes

- Updated dependencies [[`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16)]:
  - @real-router/core@0.57.0

## 0.2.9

### Patch Changes

- Updated dependencies [[`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae)]:
  - @real-router/core@0.56.0
  - @real-router/types@0.36.0

## 0.2.8

### Patch Changes

- Updated dependencies [[`268dc3e`](https://github.com/greydragon888/real-router/commit/268dc3e7cb29e41f5f524f5644ad64be23eadde4)]:
  - @real-router/core@0.55.0

## 0.2.7

### Patch Changes

- Updated dependencies [[`5313156`](https://github.com/greydragon888/real-router/commit/531315635e0635f1fe98975e74d3bb0d1e14421f)]:
  - @real-router/core@0.54.0

## 0.2.6

### Patch Changes

- Updated dependencies [[`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c)]:
  - @real-router/core@0.53.0

## 0.2.5

### Patch Changes

- Updated dependencies [[`99a8c3f`](https://github.com/greydragon888/real-router/commit/99a8c3f4722c16d78d322eccb775fb29cc0fd783)]:
  - @real-router/core@0.52.0

## 0.2.4

### Patch Changes

- Updated dependencies [[`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a), [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a), [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a)]:
  - @real-router/core@0.51.0
  - @real-router/types@0.35.0

## 0.2.3

### Patch Changes

- Updated dependencies [[`8e4551f`](https://github.com/greydragon888/real-router/commit/8e4551f36af69732c0889f92a08e593a723b76c6)]:
  - @real-router/core@0.50.0

## 0.2.2

### Patch Changes

- Updated dependencies [[`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23), [`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23)]:
  - @real-router/core@0.49.0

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

## 0.1.52

### Patch Changes

- Updated dependencies [[`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1), [`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1)]:
  - @real-router/core@0.46.0

## 0.1.51

### Patch Changes

- [#424](https://github.com/greydragon888/real-router/pull/424) [`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove `"development"` export condition that broke Vite consumers ([#421](https://github.com/greydragon888/real-router/issues/421))

- Updated dependencies [[`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33)]:
  - @real-router/core@0.45.2

## 0.1.50

### Patch Changes

- [#419](https://github.com/greydragon888/real-router/pull/419) [`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c) Thanks [@greydragon888](https://github.com/greydragon888)! - Exclude `src/` from npm tarball to prevent Vite resolving source files ([#418](https://github.com/greydragon888/real-router/issues/418))

- Updated dependencies [[`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c)]:
  - @real-router/core@0.45.1

## 0.1.49

### Patch Changes

- Updated dependencies [[`027fd5f`](https://github.com/greydragon888/real-router/commit/027fd5f300b6abdd365580f7f2d0c1229822f76f)]:
  - @real-router/core@0.45.0

## 0.1.48

### Patch Changes

- Updated dependencies [[`98d5e4f`](https://github.com/greydragon888/real-router/commit/98d5e4f7fdef86569e3c162101d0fecec58474bc)]:
  - @real-router/core@0.44.0

## 0.1.47

### Patch Changes

- Updated dependencies [[`b73ba6e`](https://github.com/greydragon888/real-router/commit/b73ba6e5bbdc4e7628491d0b382b7c2827fbd780)]:
  - @real-router/core@0.43.0

## 0.1.46

### Patch Changes

- Updated dependencies [[`7f92e19`](https://github.com/greydragon888/real-router/commit/7f92e190053646c02c7263001fffbcdcaaa550e8)]:
  - @real-router/core@0.42.0

## 0.1.45

### Patch Changes

- Updated dependencies [[`fce4316`](https://github.com/greydragon888/real-router/commit/fce43162adc4423bb4423eacd23c91f19e99b7f0)]:
  - @real-router/core@0.41.0

## 0.1.44

### Patch Changes

- Updated dependencies [[`fb7d2e1`](https://github.com/greydragon888/real-router/commit/fb7d2e1fe128b69249395bc691110a078cf5d440)]:
  - @real-router/core@0.40.0

## 0.1.43

### Patch Changes

- Updated dependencies [d1ebff8]
- Updated dependencies [d1ebff8]
- Updated dependencies [d1ebff8]
  - @real-router/core@0.39.0

## 0.1.42

### Patch Changes

- Updated dependencies [[`0993a4f`](https://github.com/greydragon888/real-router/commit/0993a4f4dd6075e1ad979bd1230e7112bf9ee888)]:
  - @real-router/core@0.38.0

## 0.1.41

### Patch Changes

- [#321](https://github.com/greydragon888/real-router/pull/321) [`6d17481`](https://github.com/greydragon888/real-router/commit/6d17481a3240e041e4c5d5d12c2922744fd447d2) Thanks [@greydragon888](https://github.com/greydragon888)! - Rewrite README ([#320](https://github.com/greydragon888/real-router/issues/320))

  Added badges, problem/solution example as hero, compact behavior section, UTM tracking and multilingual use cases.

- Updated dependencies [[`6d17481`](https://github.com/greydragon888/real-router/commit/6d17481a3240e041e4c5d5d12c2922744fd447d2), [`6d17481`](https://github.com/greydragon888/real-router/commit/6d17481a3240e041e4c5d5d12c2922744fd447d2)]:
  - @real-router/core@0.37.0

## 0.1.40

### Patch Changes

- Updated dependencies [[`966bed6`](https://github.com/greydragon888/real-router/commit/966bed67e5f7fcc9c419a2d8e30e9c097fe8061c)]:
  - @real-router/core@0.36.0

## 0.1.39

### Patch Changes

- [#248](https://github.com/greydragon888/real-router/pull/248) [`fec1640`](https://github.com/greydragon888/real-router/commit/fec16407675ed5d9062c507e4ec2c05d1f9bf353) Thanks [@greydragon888](https://github.com/greydragon888)! - Refactor internals to align with browser-plugin architecture ([#247](https://github.com/greydragon888/real-router/issues/247))
  - Extract `LOGGER_CONTEXT` and `ERROR_PREFIX` into `constants.ts`
  - Move initialization (param parsing, Set/freeze) from closure to factory level
  - Move side effects (`setRootPath`, `addInterceptor`) from `getPlugin()` to constructor with rollback on partial failure
  - Simplify teardown: remove global try/catch, wrap only `setRootPath` (throws during `router.dispose()`)
  - Remove duplicate `extractOwnParams` call from `mergeParams`
  - Add typed noop pattern (`EMPTY_PLUGIN`) for empty config
  - Fix `export { PersistentParamsConfig }` → `export type { PersistentParamsConfig }`
  - Add unit tests for `extractOwnParams` and `mergeParams`

## 0.1.38

### Patch Changes

- Updated dependencies [[`039b6f9`](https://github.com/greydragon888/real-router/commit/039b6f99b75207a59182bf7d1f8a65b8497a539f), [`039b6f9`](https://github.com/greydragon888/real-router/commit/039b6f99b75207a59182bf7d1f8a65b8497a539f)]:
  - @real-router/core@0.35.0

## 0.1.37

### Patch Changes

- Updated dependencies [[`5613edb`](https://github.com/greydragon888/real-router/commit/5613edbce99253005ac921050f01e8d9ebec076b)]:
  - @real-router/core@0.34.0

## 0.1.36

### Patch Changes

- [#229](https://github.com/greydragon888/real-router/pull/229) [`95f681d`](https://github.com/greydragon888/real-router/commit/95f681d53b6948d18889e6082f39eb5d1f81fd4d) Thanks [@greydragon888](https://github.com/greydragon888)! - Refactor into class-based architecture (#226)

  Internal refactoring: replaced monolithic factory closure with `PersistentParamsPlugin` class, migrated from legacy per-method interceptors to `addInterceptor` API, removed dead code and monkey-patching relics.

- Updated dependencies [[`95f681d`](https://github.com/greydragon888/real-router/commit/95f681d53b6948d18889e6082f39eb5d1f81fd4d), [`95f681d`](https://github.com/greydragon888/real-router/commit/95f681d53b6948d18889e6082f39eb5d1f81fd4d)]:
  - @real-router/core@0.33.0

## 0.1.35

### Patch Changes

- [#221](https://github.com/greydragon888/real-router/pull/221) [`ed81e5d`](https://github.com/greydragon888/real-router/commit/ed81e5d552b5ac8a76c7562b2479652636e5ef10) Thanks [@greydragon888](https://github.com/greydragon888)! - Replace `buildPath` monkey patching with `addBuildPathInterceptor` (#220)

  Migrated from direct `router.buildPath = ...` override to `api.addBuildPathInterceptor()`. No public API changes — internal implementation only.

- Updated dependencies [[`ed81e5d`](https://github.com/greydragon888/real-router/commit/ed81e5d552b5ac8a76c7562b2479652636e5ef10)]:
  - @real-router/core@0.32.0

## 0.1.34

### Patch Changes

- Updated dependencies [[`3edf0a4`](https://github.com/greydragon888/real-router/commit/3edf0a45bed5baec8838989739d98668ce26c00f), [`3edf0a4`](https://github.com/greydragon888/real-router/commit/3edf0a45bed5baec8838989739d98668ce26c00f)]:
  - @real-router/core@0.31.0

## 0.1.33

### Patch Changes

- Updated dependencies [[`94938c4`](https://github.com/greydragon888/real-router/commit/94938c4db1d617659e6f434859651ab8aaaf0cf3)]:
  - @real-router/core@0.30.0

## 0.1.32

### Patch Changes

- Updated dependencies [[`eb29a60`](https://github.com/greydragon888/real-router/commit/eb29a60637f6835152be85550e0fad368900a4ae)]:
  - @real-router/core@0.29.0

## 0.1.31

### Patch Changes

- Updated dependencies [[`1141890`](https://github.com/greydragon888/real-router/commit/114189008eb3d42c3841b5d4b56aa10b26d19c1b)]:
  - @real-router/core@0.28.0

## 0.1.30

### Patch Changes

- Updated dependencies [[`63647eb`](https://github.com/greydragon888/real-router/commit/63647eb81d13b5a9d54b7294685ce93c81bfc097)]:
  - @real-router/core@0.27.0

## 0.1.29

### Patch Changes

- [#187](https://github.com/greydragon888/real-router/pull/187) [`d31e86b`](https://github.com/greydragon888/real-router/commit/d31e86ba5400d369fcaa48fd4d6e4433e4e063eb) Thanks [@greydragon888](https://github.com/greydragon888)! - Migrate internal PluginApi usage to `getPluginApi()` (#170, #171)

  Replaced direct `router.forwardState` monkey-patching with `api.getForwardState()` / `api.setForwardState()` via `getPluginApi(router)` for decoupled plugin architecture. No public API changes.

- Updated dependencies [[`d31e86b`](https://github.com/greydragon888/real-router/commit/d31e86ba5400d369fcaa48fd4d6e4433e4e063eb), [`d31e86b`](https://github.com/greydragon888/real-router/commit/d31e86ba5400d369fcaa48fd4d6e4433e4e063eb), [`d31e86b`](https://github.com/greydragon888/real-router/commit/d31e86ba5400d369fcaa48fd4d6e4433e4e063eb), [`d31e86b`](https://github.com/greydragon888/real-router/commit/d31e86ba5400d369fcaa48fd4d6e4433e4e063eb), [`d31e86b`](https://github.com/greydragon888/real-router/commit/d31e86ba5400d369fcaa48fd4d6e4433e4e063eb), [`d31e86b`](https://github.com/greydragon888/real-router/commit/d31e86ba5400d369fcaa48fd4d6e4433e4e063eb), [`d31e86b`](https://github.com/greydragon888/real-router/commit/d31e86ba5400d369fcaa48fd4d6e4433e4e063eb), [`d31e86b`](https://github.com/greydragon888/real-router/commit/d31e86ba5400d369fcaa48fd4d6e4433e4e063eb), [`d31e86b`](https://github.com/greydragon888/real-router/commit/d31e86ba5400d369fcaa48fd4d6e4433e4e063eb), [`d31e86b`](https://github.com/greydragon888/real-router/commit/d31e86ba5400d369fcaa48fd4d6e4433e4e063eb), [`d31e86b`](https://github.com/greydragon888/real-router/commit/d31e86ba5400d369fcaa48fd4d6e4433e4e063eb)]:
  - @real-router/core@0.26.0

## 0.1.28

### Patch Changes

- Updated dependencies [[`08c39e9`](https://github.com/greydragon888/real-router/commit/08c39e9042b5bd4ae87696da9957bdde83dc94f2)]:
  - @real-router/core@0.25.0

## 0.1.27

### Patch Changes

- Updated dependencies [[`089d863`](https://github.com/greydragon888/real-router/commit/089d863936e610335a2dad0d653a9be5e0f0b4bc), [`089d863`](https://github.com/greydragon888/real-router/commit/089d863936e610335a2dad0d653a9be5e0f0b4bc)]:
  - @real-router/core@0.24.0

## 0.1.26

### Patch Changes

- Updated dependencies [[`9a500cc`](https://github.com/greydragon888/real-router/commit/9a500cc1d4f8f707c9cd0e6cd0836949ad77a7fb)]:
  - @real-router/core@0.23.0

## 0.1.25

### Patch Changes

- Updated dependencies [[`be94ab2`](https://github.com/greydragon888/real-router/commit/be94ab231647999db580b41c5be5e032bc622b19), [`be94ab2`](https://github.com/greydragon888/real-router/commit/be94ab231647999db580b41c5be5e032bc622b19), [`be94ab2`](https://github.com/greydragon888/real-router/commit/be94ab231647999db580b41c5be5e032bc622b19), [`be94ab2`](https://github.com/greydragon888/real-router/commit/be94ab231647999db580b41c5be5e032bc622b19), [`be94ab2`](https://github.com/greydragon888/real-router/commit/be94ab231647999db580b41c5be5e032bc622b19), [`be94ab2`](https://github.com/greydragon888/real-router/commit/be94ab231647999db580b41c5be5e032bc622b19), [`be94ab2`](https://github.com/greydragon888/real-router/commit/be94ab231647999db580b41c5be5e032bc622b19), [`be94ab2`](https://github.com/greydragon888/real-router/commit/be94ab231647999db580b41c5be5e032bc622b19), [`be94ab2`](https://github.com/greydragon888/real-router/commit/be94ab231647999db580b41c5be5e032bc622b19)]:
  - @real-router/core@0.22.0

## 0.1.24

### Patch Changes

- Updated dependencies [[`8b445e4`](https://github.com/greydragon888/real-router/commit/8b445e4b3695122e3597a450e5f23744a3381a3f)]:
  - @real-router/core@0.21.0

## 0.1.23

### Patch Changes

- Updated dependencies [[`c538d0d`](https://github.com/greydragon888/real-router/commit/c538d0d93be09bc438f8dde989b4770963b29e57)]:
  - @real-router/core@0.20.0

## 0.1.22

### Patch Changes

- Updated dependencies [[`9b46db5`](https://github.com/greydragon888/real-router/commit/9b46db5158648460891cd0db2933fe7f1f2049d0)]:
  - @real-router/core@0.19.0

## 0.1.21

### Patch Changes

- Updated dependencies [[`2331396`](https://github.com/greydragon888/real-router/commit/233139695878503b2ddec01dab8fafa5ea150ba7), [`2331396`](https://github.com/greydragon888/real-router/commit/233139695878503b2ddec01dab8fafa5ea150ba7)]:
  - @real-router/core@0.18.0

## 0.1.20

### Patch Changes

- Updated dependencies [[`401397a`](https://github.com/greydragon888/real-router/commit/401397ad958c933e865d52791a6a7628ef7705a5)]:
  - @real-router/core@0.17.0

## 0.1.19

### Patch Changes

- Updated dependencies [[`178dba2`](https://github.com/greydragon888/real-router/commit/178dba2714ecf657dd384b96aa5c8558df8e0dde)]:
  - @real-router/core@0.16.0

## 0.1.18

### Patch Changes

- Updated dependencies [[`fa5e6b7`](https://github.com/greydragon888/real-router/commit/fa5e6b7e46bf6c9c6ce9b78503808df807de5c59)]:
  - @real-router/core@0.15.0

## 0.1.17

### Patch Changes

- Updated dependencies [[`f8eabef`](https://github.com/greydragon888/real-router/commit/f8eabef39ba72d1d5e3bab0b05ffb9c0241dc36d)]:
  - @real-router/core@0.14.0

## 0.1.16

### Patch Changes

- Updated dependencies [[`f57f780`](https://github.com/greydragon888/real-router/commit/f57f78019afde605d693acdfea287eac4aee224a)]:
  - @real-router/core@0.13.0

## 0.1.15

### Patch Changes

- Updated dependencies [[`c1ef6aa`](https://github.com/greydragon888/real-router/commit/c1ef6aac004b67b51b534f071992583393379d95)]:
  - @real-router/core@0.12.0

## 0.1.14

### Patch Changes

- Updated dependencies [[`bf33e8e`](https://github.com/greydragon888/real-router/commit/bf33e8ed110628c4657a9f2521d1f323b96f42a5)]:
  - @real-router/core@0.11.0

## 0.1.13

### Patch Changes

- Updated dependencies [[`1aa5975`](https://github.com/greydragon888/real-router/commit/1aa597590d175ddc70f00424f9484fa4f025f823), [`1aa5975`](https://github.com/greydragon888/real-router/commit/1aa597590d175ddc70f00424f9484fa4f025f823), [`1aa5975`](https://github.com/greydragon888/real-router/commit/1aa597590d175ddc70f00424f9484fa4f025f823)]:
  - @real-router/core@0.10.0

## 0.1.12

### Patch Changes

- Updated dependencies [[`7361cb0`](https://github.com/greydragon888/real-router/commit/7361cb03b5f00b078eb1e54fa43d29f1ea381998)]:
  - @real-router/core@0.9.0

## 0.1.11

### Patch Changes

- Updated dependencies [[`72bd00a`](https://github.com/greydragon888/real-router/commit/72bd00a9a7057daab0cd0ccfea1166f37668f48e)]:
  - @real-router/core@0.8.0

## 0.1.10

### Patch Changes

- Updated dependencies [[`8856681`](https://github.com/greydragon888/real-router/commit/8856681e7a2300acf7aa4db2ff77f50567eddb2c)]:
  - @real-router/core@0.7.0

## 0.1.9

### Patch Changes

- Updated dependencies [[`f5a0cab`](https://github.com/greydragon888/real-router/commit/f5a0cabdc3d749d45e741d155bea3fc67df46e08)]:
  - @real-router/core@0.6.0

## 0.1.8

### Patch Changes

- Updated dependencies [[`101656f`](https://github.com/greydragon888/real-router/commit/101656fadc5f73d246b3772fc457ff4a570687fb), [`101656f`](https://github.com/greydragon888/real-router/commit/101656fadc5f73d246b3772fc457ff4a570687fb), [`101656f`](https://github.com/greydragon888/real-router/commit/101656fadc5f73d246b3772fc457ff4a570687fb)]:
  - @real-router/core@0.5.0

## 0.1.7

### Patch Changes

- [`402c61c`](https://github.com/greydragon888/real-router/commit/402c61c68e62e50cf69af15bd7ff0e4ed5563777) Thanks [@greydragon888](https://github.com/greydragon888)! - Updated to use Plugin Development API

- Updated dependencies [[`338d6ed`](https://github.com/greydragon888/real-router/commit/338d6ed2a2f8aba246cfc81fd30d996f18096572)]:
  - @real-router/core@0.4.0

## 0.1.6

### Patch Changes

- Updated dependencies [[`f6449e2`](https://github.com/greydragon888/real-router/commit/f6449e27ae65deb4cd99afb4b98dcce1deb0ddcd), [`3cd1024`](https://github.com/greydragon888/real-router/commit/3cd10240f69747b0bf489e55a5fdd40eab95bb8f)]:
  - @real-router/core@0.3.0

## 0.1.5

### Patch Changes

- [#28](https://github.com/greydragon888/real-router/pull/28) [`bfd2e5a`](https://github.com/greydragon888/real-router/commit/bfd2e5a560fa7ab701d9f59b4ea09c3779830c83) Thanks [@greydragon888](https://github.com/greydragon888)! - fix: use @real-router/types for shared type definitions

  All packages now import types from @real-router/types instead of bundling
  their own copies. This fixes TypeScript type compatibility issues when
  using multiple @real-router packages together.

- Updated dependencies [[`bfd2e5a`](https://github.com/greydragon888/real-router/commit/bfd2e5a560fa7ab701d9f59b4ea09c3779830c83)]:
  - @real-router/core@0.2.4

## 0.1.4

### Patch Changes

- [`1319fb1`](https://github.com/greydragon888/real-router/commit/1319fb11de379534f213da091b6c190a7b6be46b) Thanks [@greydragon888](https://github.com/greydragon888)! - fix: resolve workspace:^ dependencies to actual versions

  Previous release published packages with unresolved workspace:^ protocol
  in dependencies, causing npm install to fail. This release fixes the
  issue by using pnpm publish which correctly converts workspace references.

- Updated dependencies [[`1319fb1`](https://github.com/greydragon888/real-router/commit/1319fb11de379534f213da091b6c190a7b6be46b)]:
  - @real-router/core@0.2.3

## 0.1.3

### Patch Changes

- fix: bundle internal dependencies, publish logger package
  - Make logger public as @real-router/logger
  - Bundle type-guards, route-tree, search-params into consuming packages
  - Use dts-bundle-generator for TypeScript declarations (inlines all types)
  - Update release workflow to publish logger first

  This fixes installation failures where npm couldn't resolve workspace-only packages.

- Updated dependencies []:
  - @real-router/core@0.2.2

## 0.1.2

### Patch Changes

- [`5f59ef3`](https://github.com/greydragon888/real-router/commit/5f59ef3f72ad3f26346c0e3e821822cc4fde120c) Thanks [@greydragon888](https://github.com/greydragon888)! - fix: resolve workspace:^ dependencies correctly in published packages

  Previously, workspace:^ dependencies were published to npm as-is, causing
  installation failures. Now workspace protocols are replaced with actual
  version numbers before publishing.

- Updated dependencies [[`5f59ef3`](https://github.com/greydragon888/real-router/commit/5f59ef3f72ad3f26346c0e3e821822cc4fde120c)]:
  - @real-router/core@0.2.1

## 0.1.1

### Patch Changes

- Updated dependencies [[`ae9e067`](https://github.com/greydragon888/real-router/commit/ae9e06717ed5771e4ff2d67976ad221cb57dfcc6)]:
  - @real-router/core@0.2.0

## 0.1.0

### Minor Changes

- Initial public release with full routing functionality

### Patch Changes

- Updated dependencies []:
  - type-guards@0.1.0
  - @real-router/core@0.1.0
