# @real-router/validation-plugin

## 0.52.0

### Minor Changes

- [#3533](https://github.com/greydragon888/real-router/pull/3533) [`0d57ec2`](https://github.com/greydragon888/real-router/commit/0d57ec215ebf475a28fa2c6b8df4d701c3877e59) Thanks [@greydragon888](https://github.com/greydragon888)! - Leave the refusal of a missing `{ parent }` to core ([#3517](https://github.com/greydragon888/real-router/issues/3517))

  `@real-router/core` refuses `getRoutesApi(router).add(routes, { parent })` when the route table holds no such parent. The plugin asked the same question first, and threw the same message in another error class.

  **Breaking Change:** such a call throws an `Error` where it threw a `ReferenceError`. The message is unchanged: `[router.addRoute] Parent route "users" does not exist`.

  **Migration:** code that recognises the refusal by `instanceof ReferenceError` checks the message instead.

  Two more errors read differently:

  - When the plugin refuses a route of the batch as well, the error is always about that route. For an empty name, say, it was about the parent.
  - `add` and `replace` refuse a route whose `children` is `null`, `false` or `0` with `[router.addRoute] Route "users" children must be an array, got null` (`got boolean`, `got number`). It was an error of the JavaScript engine, that a value is not iterable.

### Patch Changes

- Updated dependencies [[`0d57ec2`](https://github.com/greydragon888/real-router/commit/0d57ec215ebf475a28fa2c6b8df4d701c3877e59)]:
  - @real-router/core@0.199.1

## 0.51.0

### Minor Changes

- [#3529](https://github.com/greydragon888/real-router/pull/3529) [`e364f8f`](https://github.com/greydragon888/real-router/commit/e364f8f016115b12d8d8aa454a3205be8c83c23a) Thanks [@greydragon888](https://github.com/greydragon888)! - Leave the check of a string `defaultRoute` to core ([#3516](https://github.com/greydragon888/real-router/issues/3516))

  `createRouter` of `@real-router/core` now refuses a string `defaultRoute` that names no route, with this plugin and without it, so `usePlugin(validationPlugin())` no longer looks the name up.

  **Breaking Change:**

  - A name that none of the routes passed to `createRouter` has is refused there, with `[router] defaultRoute "hmoe" does not exist — declare the route, or pass a callback if it is added later`. `usePlugin` refused it, with `[validation-plugin] defaultRoute resolved to non-existent route: "hmoe"`, unless the route had been added before the plugin.
  - A router whose default route has left the table since, by `remove`, `replace` or `clear`, takes the plugin, and `cloneRouter` copies such a router with the plugin on it. Both calls threw that error. `navigateToDefault()` rejects there with `ROUTE_NOT_FOUND`, as it does without the plugin.

  The name a `defaultRoute` callback answers is checked as before, at `navigateToDefault()`.

  **Migration:** move a `try` around `usePlugin` that caught this error to `createRouter`. Write a default whose route is added later as a callback: `defaultRoute: () => "home"`. Until that route is there, `navigateToDefault()` rejects with an `Error` that has no `code`.

### Patch Changes

- Updated dependencies [[`e364f8f`](https://github.com/greydragon888/real-router/commit/e364f8f016115b12d8d8aa454a3205be8c83c23a)]:
  - @real-router/core@0.199.0

## 0.50.0

### Minor Changes

- [#3514](https://github.com/greydragon888/real-router/pull/3514) [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017) Thanks [@greydragon888](https://github.com/greydragon888)! - Leave to core what a route meets in its batch and in the table ([#2577](https://github.com/greydragon888/real-router/issues/2577))

  `@real-router/core` refuses a name or a URL taken twice and a `forwardTo` that leads nowhere, with this plugin and without it. This plugin judged them first, on a model of its own, and the two could part. It judges each route by itself now: the name, the path, the codecs and the types of the properties.

  `update(name, { forwardTo: "" })` is accepted now, as `add` accepts it. Core takes an empty string for no `forwardTo` given, so the one that the route has stays. To remove it, pass `null`.

  **Breaking Change:** the messages for these are the ones of core:

  - A `forwardTo` that names no route: `[router] forwardTo target "x" does not exist for route "y"`. It began with `[router.addRoute]` or `[router.updateRoute]`.
  - A path that the table has, or that the batch has twice: `[router] Duplicate route path: routes "list" and "people" resolve to the same URL, and only one of them would open. Give them distinct paths.` It was `[router.addRoute] Path "/users" is already defined`.
  - A circle that `update` closes: the same message, begun at another route of the circle, `b → a → b` for `a → b → a`.

  Where a batch has two defects, the error may name the other one.

  Update core together with this plugin. Over an older core `add` under a `{ parent }` throws a `TypeError`.

- [#3514](https://github.com/greydragon888/real-router/pull/3514) [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017) Thanks [@greydragon888](https://github.com/greydragon888)! - Count for `maxDependencies` only what `setAll` stores ([#3279](https://github.com/greydragon888/real-router/issues/3279))

  Core stores no key whose value is `undefined`. This plugin counted it, and refused a bag that fits:

  ```ts
  const router = createRouter(routes, { limits: { maxDependencies: 1 } });

  router.usePlugin(validationPlugin());
  getDependenciesApi(router).setAll({ api, cache: undefined });
  // was: [router.setDependencies] Dependency limit exceeded (1). Current: 0, this batch adds 2.
  ```

  Now core asks about each new key before it stores the first one, and this plugin refuses the key that does not fit. A refused call stores nothing, as before. Update core together with this plugin: an older core asks one key at a time, and keeps the keys before the refused one.

  **Breaking Change:** the message says `this batch adds at least 3` where it said `this batch adds 4`. The number counts the new keys up to the one that does not fit.

### Patch Changes

- Updated dependencies [[`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017), [`ce17c91`](https://github.com/greydragon888/real-router/commit/ce17c91c2f390bed27fb61ef43e8b3596cf4c017)]:
  - @real-router/core@0.196.0

## 0.49.0

### Minor Changes

- [#3508](https://github.com/greydragon888/real-router/pull/3508) [`bf42104`](https://github.com/greydragon888/real-router/commit/bf421045ca12660b7f6e9c76d4ee5a8c3975c566) Thanks [@greydragon888](https://github.com/greydragon888)! - Leave the params of a static `forwardTo` to core ([#2572](https://github.com/greydragon888/real-router/issues/2572))

  `@real-router/core` refuses a forward whose last route cannot get its path params, with this plugin and without it. This plugin no longer judges them. Its check compared the URLs of one route and the next, and refused forwards that work. They are accepted now:

  - `defaultParams` give the param, on the route that forwards, on the last one or on one between them: `/profile` to `/users/:id` with `defaultParams: { id: "me" }`.
  - Only a route on the way has the param: `/f` to `/a/:id`, which forwards to `/b`.
  - The next route forwards by a callback.
  - A codec gives the param: `decodeParams` of the route that forwards or `encodeParams` of the last one.
  - The root path binds the param, and `setRootPath("/:lang")` comes after the plugin: `/signin` to `~/login/:lang`.

  **Breaking Change:**

  - `usePlugin(validationPlugin())` no longer throws `[validation-plugin] validateForwardToConsistency: …`. `createRouter` throws earlier, with `[router.addRoute] forwardTo target "user" requires params [id] that are not available in source route "profile"`, so a `try` around `usePlugin` does not catch it.
  - The message of `add`, `replace` and `update` goes on with what to do. For a chain it may name the route that the chain begins at, where it named the last one that forwards.
  - A codec that leaves the param out is no longer reported at registration. The navigation throws `[router.buildPath] Missing required param 'id'`.

### Patch Changes

- Updated dependencies [[`bf42104`](https://github.com/greydragon888/real-router/commit/bf421045ca12660b7f6e9c76d4ee5a8c3975c566)]:
  - @real-router/core@0.194.0

## 0.48.1

### Patch Changes

- [#3367](https://github.com/greydragon888/real-router/pull/3367) [`9538e96`](https://github.com/greydragon888/real-router/commit/9538e964c1c7e634865895ebea578fbc7ff2e70e) Thanks [@greydragon888](https://github.com/greydragon888)! - Accept an absolute path that repeats the param of the root path ([#2570](https://github.com/greydragon888/real-router/issues/2570))

  Under a root path with a param, such as `setRootPath("/:lang")`, `add` and `replace` refused every absolute (`~`) path, `~/login/:lang` included. That route works, and it is accepted now.

  A `~` path that leaves `:lang` out is still refused, by `@real-router/core` and with its words: an `Error` that begins with `[router] Path "~/login" of route "login" drops ':lang'`, where this plugin threw a `TypeError`.

- [#3367](https://github.com/greydragon888/real-router/pull/3367) [`9538e96`](https://github.com/greydragon888/real-router/commit/9538e964c1c7e634865895ebea578fbc7ff2e70e) Thanks [@greydragon888](https://github.com/greydragon888)! - Check a static `forwardTo` by the params its two URLs carry ([#2570](https://github.com/greydragon888/real-router/issues/2570))

  The check at `usePlugin`, `add`, `replace` and `update` compared the params declared on the way to each route, without the root path's. A URL carries others: the root path's params are in it, and the `*splat` of a route above is not.

  - A forward that works is no longer refused: `/signin` to `~/login/:lang` under `setRootPath("/:lang")`, or `/go` to the page `/edit` below `/files/*path`.
  - A forward that cannot open by its URL is refused now, with the same message: the page `/edit` below `/files/*path` to `/wiki/*path`, because `/files/edit` holds no `path`. Without the plugin opening it fails with `[router.buildPath] Missing required param 'path'`. Forward such a page to a route that needs no `path`.

- Updated dependencies [[`9538e96`](https://github.com/greydragon888/real-router/commit/9538e964c1c7e634865895ebea578fbc7ff2e70e), [`9538e96`](https://github.com/greydragon888/real-router/commit/9538e964c1c7e634865895ebea578fbc7ff2e70e), [`9538e96`](https://github.com/greydragon888/real-router/commit/9538e964c1c7e634865895ebea578fbc7ff2e70e)]:
  - @real-router/core@0.192.0

## 0.48.0

### Minor Changes

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - Warn about a link whose URL its own route declines with `noMatch()` ([#3017](https://github.com/greydragon888/real-router/issues/3017))

  `router.navigate("user", { id: "abc" })` opens the page even when the `decodeParams` of `user` answers `noMatch()` for `/users/abc`: a navigation by name runs no decoder. A reload of that page is a 404. The plugin now says so, once per route:

  ```text
  [router] Route "user": its decodeParams answers noMatch() for "/users/abc", the URL a link builds, so a reload of that URL matches no route. Navigate with params whose URL decodeParams takes, or have it take every URL a link to the route builds.
  ```

  With a catch-all route the warning names the route the reload opens. A URL that another route takes, as `/users/new` beside `/users/:id`, is not reported, as before.

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - The warning about a reload that throws names `encodeParams` too ([#3017](https://github.com/greydragon888/real-router/issues/3017))

  `@real-router/core` now refuses a URL whose state does not print, so a reload runs `encodeParams` and can throw there. The warning names the half of the codec the route has:

  ```text
  [router] Route "day": a reload of the URL a link builds throws. The reload runs decodeParams and the forwardState interceptors over that URL, then prints the state they make through encodeParams; the error follows.
  ```

  **Breaking Change:** a codec whose reload throws now gets this warning, with the error, where it got one about a key. A decoder that leaves out a parent's path param read `its codec drops "shopId" from state.params`, and an encoder with no decoder `its codec changes "day" in state.params`. A test or a log filter that matches those texts, or the earlier text of this one, needs the new text.

### Patch Changes

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - The warning about a query param given in `params` names the calls it is about ([#2853](https://github.com/greydragon888/real-router/issues/2853))

  `buildPath()` and `isActiveRoute()` do not refuse a query param of the route in the `params` argument, so the plugin warns about it. The warning said that a ⌘-click, a copied link and server-rendered markup follow the wrong URL. A link of the adapters has no `href` in that case now, and logs why. The warning says instead what holds for the call itself: `router.buildPath` prints the URL without the param, `router.isActiveRoute` does not compare it with the page's query, and `router.navigate` throws on the same arguments.

  A log filter or a test that matches the old text needs the new one.

- Updated dependencies [[`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2)]:
  - @real-router/core@0.190.0

## 0.47.0

### Minor Changes

- [#3331](https://github.com/greydragon888/real-router/pull/3331) [`23acdb7`](https://github.com/greydragon888/real-router/commit/23acdb7c93bac4ec317d2536fa0557bc129ff5dc) Thanks [@greydragon888](https://github.com/greydragon888)! - Refuse a missing `forwardTo` target with core's error class and words ([#3063](https://github.com/greydragon888/real-router/issues/3063))

  `@real-router/core` now refuses a static `forwardTo` whose target the route table does not hold. This plugin's checks at `add`, `replace` and `update` still run first, and their refusals match core's.

  **Breaking Change:**

  - `add` and `replace` throw an `Error` where they threw a `ReferenceError`. The message is unchanged: `[router.addRoute] forwardTo target "dashbord" does not exist for route "old-dashboard"`.
  - The message of `update` names the route as well: `[router.updateRoute] forwardTo target "dashbord" does not exist for route "old-dashboard"`. It ended at `does not exist`.
  - `usePlugin(validationPlugin())` no longer reports such a forward among the routes registered before it: core refuses it when the route is registered, so a table given to `createRouter` fails there.

  **Migration:** code that recognises the refusal by `instanceof ReferenceError` checks the message instead, and a `try` around `usePlugin` that caught it moves to the call that registers the route.

### Patch Changes

- Updated dependencies [[`23acdb7`](https://github.com/greydragon888/real-router/commit/23acdb7c93bac4ec317d2536fa0557bc129ff5dc)]:
  - @real-router/core@0.189.0

## 0.46.1

### Patch Changes

- [#3316](https://github.com/greydragon888/real-router/pull/3316) [`89bb50e`](https://github.com/greydragon888/real-router/commit/89bb50ed99ee80ddc440125e40de18572388c0a4) Thanks [@greydragon888](https://github.com/greydragon888)! - Refuse a `queryParams` key that only `Object.prototype` answers to, and remove checks no input through the plugin reaches ([#3290](https://github.com/greydragon888/real-router/issues/3290))

  - The retrospective pass at `usePlugin` refuses a `queryParams` key such as `toString` or `constructor` as an unknown option, as it refuses any other key `QueryParamsOptions` does not declare: `Invalid "queryParams.toString": unknown option`. It accepted such a key before, because the check asked the prototype chain as well as the bag's own keys.

  The removed checks each sat behind a refusal that runs first, so the plugin refuses the same inputs with the same messages as before:

  - The retrospective pass no longer checks route names and paths, `forwardTo` cycles and chain depth, or a `forwardTo` target a second time. Core refuses each of these at every door that populates the route table.
  - The options checks no longer judge the options bag itself, or the prototype of a `limits`, `defaultParams` or `defaultSearch` bag: core stores its own plain copy of each. A limit that is a non-integer number is refused, as before, by the check of the resolved limits that runs earlier in the same pass.
  - The batch checks of `add` and `replace` no longer repeat the route-object, parent and guard-function checks that refuse before them.

## 0.46.0

### Minor Changes

- [#3242](https://github.com/greydragon888/real-router/pull/3242) [`a18ec47`](https://github.com/greydragon888/real-router/commit/a18ec477747a1d2f0325ed2f1cfc0eff9b4201d5) Thanks [@greydragon888](https://github.com/greydragon888)! - Name the key of a params value the checks refuse ([#3240](https://github.com/greydragon888/real-router/issues/3240))

  A params bag that is a plain object but holds a value the plugin refuses — `NaN`, `Infinity`, a function, a class instance, a cycle — was refused as if the bag were not a plain object: `[router.navigate] params must be a plain object, got object`. The refusal now names the key and what its value is.

  - `navigate()`, `canNavigateTo()`, `buildPath()` and `buildPathResolved()`: `[router.navigate] param "id" is NaN — use a string, a boolean, a finite number, null, a Date, or an array or plain object of those.`, headed by the method called.
  - `navigateToState()`: `Invalid state.params: param "id" is NaN. Expected a string, a boolean, a finite number, null, a Date, or an array or plain object of those.`; `makeState()`: `Invalid params: …`; `forwardState()`, `buildNavigationState()`, `matchPath()` (the params `decodeParams` returned) and `navigateToDefault()` (the default params): `Invalid routeParams: …`.
  - `areStatesEqual()`: a state refused only for a `params` value reports `Invalid state1.params: param "id" is NaN. …` (`state2.params` for the second state) where it reported `Invalid state1: object. Expected State object.` Update a test or a log filter that matches the old text for such a state.
  - A bag that is not a plain object, and one whose read throws, keeps its message. The refusal is the same `TypeError` on the same channel.

### Patch Changes

- [#3242](https://github.com/greydragon888/real-router/pull/3242) [`a18ec47`](https://github.com/greydragon888/real-router/commit/a18ec477747a1d2f0325ed2f1cfc0eff9b4201d5) Thanks [@greydragon888](https://github.com/greydragon888)! - Refuse an argument the checks cannot read with the plugin's own `TypeError` ([#3240](https://github.com/greydragon888/real-router/issues/3240))

  A check that reads an object you passed runs your code — a getter, a `Proxy` trap — and a revoked proxy throws on any read. A throw there left the check as the read's own error. It is now refused like any invalid argument: synchronously, as a `TypeError` naming the operation and the argument, with the read's error as its `cause` — `[router.navigate] options cannot be read`.

  - The arguments: the options of `navigate()`, `navigateToState()` and `navigateToDefault()`; the `name`, `params` and `path` of the `State` passed to `navigateToState()`; the shape of a `params` bag at `navigate()`, `canNavigateTo()`, `isActiveRoute()` and `buildPath()`, and of a `search` bag at those four and at `buildPathResolved()`, `forwardState()`, `makeState()` and `buildNavigationState()`; the states `areStatesEqual()` compares; the dependencies passed to `getDependenciesApi(router).setAll()` and `cloneRouter()`; the patch of `getRoutesApi(router).update()`; and the object a plugin factory returns to `usePlugin()`.
  - A readable argument gets the same verdict as before, and the refusal of a readable invalid one carries no `cause`.
  - The check of `navigateToState()` reads each field of the `State` once, so its refusal describes the value it judged.

- Updated dependencies [[`a18ec47`](https://github.com/greydragon888/real-router/commit/a18ec477747a1d2f0325ed2f1cfc0eff9b4201d5)]:
  - @real-router/core@0.185.1

## 0.45.1

### Patch Changes

- [#3212](https://github.com/greydragon888/real-router/pull/3212) [`bef327f`](https://github.com/greydragon888/real-router/commit/bef327ffd08571e1fd623259764ce218be9a5a18) Thanks [@greydragon888](https://github.com/greydragon888)! - The async checks call core's `isAsyncFunction` ([#2398](https://github.com/greydragon888/real-router/issues/2398))

  - The checks that refuse an async `decodeParams`, `encodeParams` or `forwardTo` at `add` and `replace`, the checks of `update`, which judge `canActivate` and `canDeactivate` as well, and the codec check of the pass at `usePlugin` call `isAsyncFunction`, which `@real-router/core/validation` now exports and core's own `forwardTo` check calls. The plugin keeps no copy of the rule.
  - Which callbacks are refused, and with which message, does not change.

- Updated dependencies [[`bef327f`](https://github.com/greydragon888/real-router/commit/bef327ffd08571e1fd623259764ce218be9a5a18)]:
  - @real-router/core@0.183.0

## 0.45.0

### Minor Changes

- [#3210](https://github.com/greydragon888/real-router/pull/3210) [`4c96d07`](https://github.com/greydragon888/real-router/commit/4c96d0715dd99c819b5ba100b18b81571fab30fe) Thanks [@greydragon888](https://github.com/greydragon888)! - The retrospective pass refuses an async `decodeParams` / `encodeParams` registered before `usePlugin` ([#2348](https://github.com/greydragon888/real-router/issues/2348))

  - A codec registered before the plugin is installed — at `createRouter`, or by `add`, `replace`, `update` or `cloneRouter` — is judged by its own source: an async one throws `[validation-plugin] Route "<name>" decoder cannot be async` (or `encoder`) at `usePlugin`, as `add`, `replace` and `update` refuse it once the plugin is installed.
  - The pass no longer checks that a codec or a `forwardTo` callback is a function, or that a `forwardTo` callback is synchronous: core refuses both at every registration door ([#2394](https://github.com/greydragon888/real-router/issues/2394), [#2397](https://github.com/greydragon888/real-router/issues/2397), [#3111](https://github.com/greydragon888/real-router/issues/3111)). A `forwardTo` callback made to look async after registration is no longer refused at `usePlugin`.

  **BREAKING CHANGE:** a synchronous codec whose own source names `__awaiter` — TypeScript output below ES2017 with an `async` function inside the codec — is now refused at `usePlugin` too, as `add` with the plugin installed refused it already. Compile such a codec for ES2017 or later, or move the async work out of it.

### Patch Changes

- Updated dependencies [[`4c96d07`](https://github.com/greydragon888/real-router/commit/4c96d0715dd99c819b5ba100b18b81571fab30fe)]:
  - @real-router/core@0.182.0

## 0.44.2

### Patch Changes

- [#3140](https://github.com/greydragon888/real-router/pull/3140) [`011e0f8`](https://github.com/greydragon888/real-router/commit/011e0f8c8ec0979a83cc48658020f0e62a7d24e7) Thanks [@greydragon888](https://github.com/greydragon888)! - Read a callback's source through the intrinsic `Function.prototype.toString` in the async checks ([#3113](https://github.com/greydragon888/real-router/issues/3113))

  The checks that refuse an async `decodeParams`, `encodeParams` or `forwardTo` —
  at `add`, `replace`, `update` and in the retrospective pass at `usePlugin` —
  and an async `canActivate` or `canDeactivate` factory at `update` read a
  function's source through `Function.prototype.toString` captured when
  the plugin loads, as core's `forwardTo` check does, instead of calling the
  function's own `toString`, which is application code. A wrapper whose own
  `toString` reports another function's source, such as a mimic-fn style
  memoizer around a transpiled `async` function, is judged by its own source and
  accepted; core refuses the async function inside it at its first call.

## 0.44.1

### Patch Changes

- [#3086](https://github.com/greydragon888/real-router/pull/3086) [`c065dfb`](https://github.com/greydragon888/real-router/commit/c065dfb64f22c16f61303abd4607aceb306ca9e6) Thanks [@greydragon888](https://github.com/greydragon888)! - Build the list of top-level routes with `Array.from` for `eslint-plugin-unicorn` 80; behavior is unchanged ([#3085](https://github.com/greydragon888/real-router/issues/3085))

  The list the retrospective pass reads is mapped from the tree's top-level names in one `Array.from` call instead of a push loop.

- Updated dependencies [[`c065dfb`](https://github.com/greydragon888/real-router/commit/c065dfb64f22c16f61303abd4607aceb306ca9e6)]:
  - @real-router/core@0.173.1

## 0.44.0

### Minor Changes

- [#3061](https://github.com/greydragon888/real-router/pull/3061) [`69652ea`](https://github.com/greydragon888/real-router/commit/69652ea2b22ff07af8346a4f402887730b3f3fd4) Thanks [@greydragon888](https://github.com/greydragon888)! - Reload through `PluginApi.matchPath` in the codec round-trip diagnostic, and report a reload that throws ([#2386](https://github.com/greydragon888/real-router/issues/2386))

  **Breaking Change:** two documented behaviours change.

  - The codec round-trip diagnostic reloads a state's URL through
    `PluginApi.matchPath`, under the router's own options. The path is rebuilt
    as on a page load, so a route's `encodeParams` runs once more for each
    reload the diagnostic makes; under `rewritePathOnMatch: false` it does not.
  - The retrospective pass at `usePlugin` no longer walks core's dependency
    record for getters, and the refusal
    `validateDependenciesStructure: dependency "<name>" must not use a getter`
    is gone: core refuses a getter at every dependency door. The pass still
    refuses a resolved limit that is not an integer.

  A reload that throws is now reported, once per route and router, under the
  route of the link and with the thrown value as the warning's argument; the
  diagnostic swallowed it before. The navigation commits either way:

  ```text
  [router] Route "<name>": a reload of the URL a link builds throws. The reload runs decodeParams and the forwardState interceptors over that URL; the error follows.
  ```

  The plugin no longer imports `getInternals`, which `@real-router/core/validation`
  no longer exports.

  **Migration:** none is required. An encoder with side effects sees the extra
  call.

### Patch Changes

- Updated dependencies [[`69652ea`](https://github.com/greydragon888/real-router/commit/69652ea2b22ff07af8346a4f402887730b3f3fd4)]:
  - @real-router/core@0.173.0

## 0.43.0

### Minor Changes

- [#3043](https://github.com/greydragon888/real-router/pull/3043) [`c42b364`](https://github.com/greydragon888/real-router/commit/c42b364b25e08edcfb12ee9b8b667e3978686425) Thanks [@greydragon888](https://github.com/greydragon888)! - The codec round-trip warning blames the query format, not the codec, for a value the format prints as no key ([#3037](https://github.com/greydragon888/real-router/issues/3037))

  A `search` value the query format prints as no key — an empty array in every `arrayFormat`, `null` under `nullFormat: "hidden"` — leaves no key in the URL a link builds, whichever codec the route has, so a reload gives it back only when the route's `decodeParams` or `defaultSearch` does. The warning blamed the codec for it (`its codec drops "tags" from state.search`, or `changes` when the decoder fills the missing key with another value) with a remedy for the codec. It now names the format and the remedies, each of which silences it:

  > Route "list": the query format prints no key for the value of "tags", so a reload of the URL a link builds does not give back its value in state.search. Have decodeParams or defaultSearch give that value back when the URL has no "tags" key, or have encodeParams print it as text that decodeParams turns back.

  The plugin asks core's `printsNoQueryKey` under the router's own `queryParams`, the rule the URL is printed by.

  - A path slot is printed by the path, not by the query format: an empty array in `state.params` is still reported as its codec's.
  - A value with no comparison key, such as a `Set`, keeps its own warning.
  - A list holding `null` beside a value comes back without the `null` under `nullFormat: "hidden"` or `arrayFormat: "comma"`, and that is still reported as the codec's.

  **Breaking Change:** such a key gets the format's warning instead of `its codec drops` or `its codec changes`. The wiki said it is reported as dropped whichever codec the route has.

  **Migration:** a log filter or a test that matches the old warning for such a key matches the new text instead.

### Patch Changes

- Updated dependencies [[`c42b364`](https://github.com/greydragon888/real-router/commit/c42b364b25e08edcfb12ee9b8b667e3978686425)]:
  - @real-router/core@0.172.0

## 0.42.0

### Minor Changes

- [#3011](https://github.com/greydragon888/real-router/pull/3011) [`5b57cbf`](https://github.com/greydragon888/real-router/commit/5b57cbfbbc81080f367affc1204df41313e09232) Thanks [@greydragon888](https://github.com/greydragon888)! - Stop refusing a plugin factory an earlier `usePlugin` call registered ([#2974](https://github.com/greydragon888/real-router/issues/2974))

  The check behind `[router.usePlugin] Plugin factory already registered…` is
  removed, so this plugin no longer stops a second `usePlugin` of the same factory
  object. Every `@real-router/*` plugin refuses its own repeat registration itself,
  with this plugin or without it. A repeat of another plugin is accepted unless
  that plugin refuses it or core refuses what its first instance already holds: a
  `state.context` namespace, a router property, a hook function both instances
  share, a route name.

  The warning about a factory repeated inside one `usePlugin(f, f)` call stays,
  and so does this plugin's refusal of its own second installation
  (`VALIDATION_PLUGIN_ALREADY_INSTALLED`).

  **Breaking Change:** a plugin of your own that must not run twice on one router
  refuses the repeat itself: keep a module-level `WeakSet` of the routers it is
  registered on, check it in the factory before anything is registered, add the
  router after the last call that may throw, and delete it in `teardown`.

### Patch Changes

- Updated dependencies [[`5b57cbf`](https://github.com/greydragon888/real-router/commit/5b57cbfbbc81080f367affc1204df41313e09232)]:
  - @real-router/core@0.170.1

## 0.41.0

### Minor Changes

- [#2996](https://github.com/greydragon888/real-router/pull/2996) [`749176a`](https://github.com/greydragon888/real-router/commit/749176a702f284e48ff4351a44a4e41d48fd4f2b) Thanks [@greydragon888](https://github.com/greydragon888)! - The query-key warnings respect the router's `logger` option ([#2975](https://github.com/greydragon888/real-router/issues/2975))

  The warnings about a query key the `queryParamsMode` drops, a param the route
  declares nowhere, and a declared query param given in the `params` bag were
  written to `console.warn` directly, past the router's `logger` option. They go
  to the router's `logger.warn` under the context `router`, as the codec
  round-trip warning does, so `level` and `callback` apply to them. With the
  default logger the console shows the same lines as before.

  **Breaking Change:** the warnings no longer reach `console` under
  `level: "error-only"` or `"none"`. To keep them under such a level, read them in
  the router's `logger.callback` with `callbackIgnoresLevel: true`: it receives
  each under the context `router`, without the `[router]` head the console
  prints.

## 0.40.0

### Minor Changes

- [#2994](https://github.com/greydragon888/real-router/pull/2994) [`c78519e`](https://github.com/greydragon888/real-router/commit/c78519ebb20dfb831f016ed9c9dc25d39f7493a9) Thanks [@greydragon888](https://github.com/greydragon888)! - The `RouterValidator` re-export is removed, and the refusal of a second installation reads the plugin's own mark ([#2388](https://github.com/greydragon888/real-router/issues/2388))

  **Breaking Change:** the package no longer re-exports the `RouterValidator`
  type, which `@real-router/core` no longer publishes. It has declared no member
  since 0.39.0; drop the import.

  A second installation on a router the plugin is already installed on is still
  refused with `VALIDATION_PLUGIN_ALREADY_INSTALLED`, and the router accepts an
  installation again after `teardown` and after a retrospective pass that throws.
  The mark is a module-level `WeakSet` of routers, so `getInternals(router)`
  holds nothing for the plugin.

  ⚠ **Two copies of the package on one router are no longer refused.** Each copy
  holds a mark of its own, so a bundle that carries the package twice and
  installs both copies on one router runs every check twice and prints every
  warning twice. That setup is unsupported: install one copy of the package.

### Patch Changes

- Updated dependencies [[`c78519e`](https://github.com/greydragon888/real-router/commit/c78519ebb20dfb831f016ed9c9dc25d39f7493a9)]:
  - @real-router/core@0.170.0

## 0.39.0

### Minor Changes

- [#2992](https://github.com/greydragon888/real-router/pull/2992) [`59311a0`](https://github.com/greydragon888/real-router/commit/59311a056550c1ab0de10fd9d1118cf047e05d59) Thanks [@greydragon888](https://github.com/greydragon888)! - The route resolver's three warnings move onto diagnostics ([#2388](https://github.com/greydragon888/real-router/issues/2388))

  The mode gate's dropped-query-key warning, the undeclared-params-key warning
  and the codec round-trip warning are subscriptions to `DROPPED_QUERY_KEY`,
  `UNDECLARED_PARAM_KEY` and `CODEC_ROUND_TRIP`, removed on `teardown`. Each
  keeps its message and its de-dup per router.

  The re-exported `RouterValidator` type declares no member; code typed against
  its `state` namespace subscribes to the kinds instead, as `@real-router/core`
  describes. While the plugin is installed, `getInternals(router).validator`
  holds an object with no member: it marks the installation, so a second one on
  the same router is still refused.

  ⚠ **A `console.warn` that throws on one of these warnings no longer escapes
  the door.** The router logs the throw through `logger.error`, and the door
  answers as it does without the warning. On a dropped query key that is
  `buildPath`, `buildPathResolved`, `makeState`, `buildNavigationState`,
  `matchPath`, `isActiveRoute` on the active route, `canNavigateTo`, `navigate`,
  `navigateToDefault`, `start` and the revalidation of `RoutesApi.replace()`; on
  an undeclared params key or a codec warning, `navigate`, `navigateToDefault`
  and `buildNavigationState`. Previously the printers, the builders and
  `matchPath` threw, the two predicates answered `false`, the navigations
  rejected, and `replace()` threw and left the state on its old path. A setup
  whose `console.error` throws as well still gets those answers, with the error
  `console.error` threw when the router logged the warning's throw.

### Patch Changes

- Updated dependencies [[`59311a0`](https://github.com/greydragon888/real-router/commit/59311a056550c1ab0de10fd9d1118cf047e05d59)]:
  - @real-router/core@0.169.0

## 0.38.0

### Minor Changes

- [#2989](https://github.com/greydragon888/real-router/pull/2989) [`c7c7bfc`](https://github.com/greydragon888/real-router/commit/c7c7bfc56ee724b7de0128dca4dac67e97a1fccf) Thanks [@greydragon888](https://github.com/greydragon888)! - The validation of the render-path doors and the state builders moves onto checks and diagnostics ([#2388](https://github.com/greydragon888/real-router/issues/2388))

  The argument refusals of `buildPath`, `buildPathResolved`, `isActiveRoute`,
  `areStatesEqual`, `shouldUpdateNode` and `matchPath` are checks at their
  `:entry` positions; what a route's `decodeParams` returns is refused at
  `matchPath:decoded`, the arguments of `makeState` at `makeState:state`, and
  what the navigation pipeline builds a state from at `navigate:state`. The
  warning about a declared query name handed in the `params` bag is a
  subscription to `BUILD_PATH` and `IS_ACTIVE_ROUTE`. All are removed on
  `teardown`, and each refusal and report keeps its message.

  The re-exported `RouterValidator` type loses its `routes` and `navigation`
  namespaces and `state.validateMakeStateArgs` / `state.validateAreStatesEqualArgs`;
  code typed against it registers checks and diagnostics instead, as
  `@real-router/core` describes.

  ⚑ **The warning follows the entry refusals.** A `buildPath` or `isActiveRoute`
  call the plugin refuses at its entry logs no warning about a declared query
  name in `params`, and the warning comes on the first call that passes.
  Previously a `buildPath` call with `params` or `search` of the wrong shape,
  and an `isActiveRoute` call with a `search` of the wrong shape, logged it
  before the throw. `buildPath` refuses a path value — a `Symbol`, say — after the warning,
  as before.

  ⚠ **A throw from the warning no longer escapes the door.** A `console.warn`
  that throws is logged through the router's `logger.error`, and `buildPath`
  returns its path, `isActiveRoute` its answer.

### Patch Changes

- Updated dependencies [[`c7c7bfc`](https://github.com/greydragon888/real-router/commit/c7c7bfc56ee724b7de0128dca4dac67e97a1fccf)]:
  - @real-router/core@0.168.0

## 0.37.0

### Minor Changes

- [#2983](https://github.com/greydragon888/real-router/pull/2983) [`1a85574`](https://github.com/greydragon888/real-router/commit/1a85574fa572d751f2e8342ed6d0c9d3b44f8b45) Thanks [@greydragon888](https://github.com/greydragon888)! - The validation of `navigateToState`, `setRootPath`, `navigateToDefault` and `start` moves onto checks and a diagnostic ([#2388](https://github.com/greydragon888/real-router/issues/2388))

  The argument refusals of the four doors are checks at their `:entry`
  positions, the refusal of an unknown route name a `defaultRoute` callback
  returns is a check at `navigateToDefault:route`, and the warning about a
  `defaultParams` / `defaultSearch` bag mutated after `createRouter()` is a
  subscription to `NAVIGATE_TO_DEFAULT`, all removed on `teardown`. Each refusal
  and report keeps its message and logger channel.

  The re-exported `RouterValidator` type loses its `options` namespace,
  `routes.validateSetRootPathArgs` and four `navigation` members; code typed
  against it registers checks and diagnostics instead, as `@real-router/core`
  describes.

  ⚑ **The warning follows the entry refusals.** A `navigateToDefault` call whose
  options carry a field the plugin refuses — `{ replace: "yes" }`, say — no
  longer logs the warning about a mutated defaults bag before it throws; the
  warning comes on the first call that passes. A name a `defaultRoute` callback returns is refused
  after the warning, as before.

### Patch Changes

- Updated dependencies [[`1a85574`](https://github.com/greydragon888/real-router/commit/1a85574fa572d751f2e8342ed6d0c9d3b44f8b45)]:
  - @real-router/core@0.166.0

## 0.36.0

### Minor Changes

- [#2980](https://github.com/greydragon888/real-router/pull/2980) [`fc3f359`](https://github.com/greydragon888/real-router/commit/fc3f3594de209d01223a4c0bf1b7bf39b15aa383) Thanks [@greydragon888](https://github.com/greydragon888)! - The guard and listener-count validation moves onto checks and diagnostics ([#2388](https://github.com/greydragon888/real-router/issues/2388))

  The handler limit refuses at `canActivate:count` / `canDeactivate:count`, and
  the count thresholds, the overwrite warning, the two reports of the synchronous
  ask, the transition's non-boolean report and the listener-count thresholds are
  subscriptions to their diagnostic kinds, all removed on `teardown`. Each refusal
  and report keeps its message and logger channel.

  The re-exported `RouterValidator` type loses its `lifecycle` and `eventBus`
  namespaces; code typed against it registers checks and diagnostics instead, as
  `@real-router/core` describes.

  The plugin no longer checks the arguments of `addEventListener`: core refuses an
  unknown event name and a non-function callback on every router, with the same
  messages, before the plugin's copy could run.

  ⚑ **One count, two halves.** The limit refuses at the count positions, and the
  `warn` / `error` thresholds are logged from `CAN_ACTIVATE_COUNT` /
  `CAN_DEACTIVATE_COUNT`. Core asks the position first, so a guard refused at the
  limit logs nothing.

### Patch Changes

- Updated dependencies [[`fc3f359`](https://github.com/greydragon888/real-router/commit/fc3f3594de209d01223a4c0bf1b7bf39b15aa383)]:
  - @real-router/core@0.165.0

## 0.35.0

### Minor Changes

- [#2978](https://github.com/greydragon888/real-router/pull/2978) [`4c15047`](https://github.com/greydragon888/real-router/commit/4c1504791eaab1ce5dc81acc6755cbfcc261bf30) Thanks [@greydragon888](https://github.com/greydragon888)! - The `usePlugin` validation is registered as checks and diagnostics ([#2388](https://github.com/greydragon888/real-router/issues/2388))

  The limit, the duplicate-factory and the plugin-key refusals are checks at
  `usePlugin:count`, `usePlugin:entry` and `usePlugin:plugin`, and the threshold,
  batch-duplicate and hook-type reports are subscriptions to their diagnostic
  kinds, all removed on `teardown`. Each refusal and report keeps its message
  and logger channel.

  The re-exported `RouterValidator` type loses its `plugins` namespace; code
  typed against it registers checks and diagnostics instead, as
  `@real-router/core` describes.

  ⚑ **One count, two halves.** The limit refuses at
  `usePlugin:count`, and the `warn` / `error` thresholds are logged from
  `USE_PLUGIN_COUNT`. Core asks the position first, so a call refused at the
  limit logs nothing.

### Patch Changes

- Updated dependencies [[`4c15047`](https://github.com/greydragon888/real-router/commit/4c1504791eaab1ce5dc81acc6755cbfcc261bf30)]:
  - @real-router/core@0.164.0

## 0.34.0

### Minor Changes

- [#2971](https://github.com/greydragon888/real-router/pull/2971) [`96a8bb0`](https://github.com/greydragon888/real-router/commit/96a8bb03392d5ecff9865400b2ac7711a0f0e4f7) Thanks [@greydragon888](https://github.com/greydragon888)! - The dependency and `cloneRouter` validation is registered as checks and diagnostics ([#2388](https://github.com/greydragon888/real-router/issues/2388))

  Each refusal of `getDependenciesApi` and `cloneRouter` is a check at its door's
  position, and each warning a subscription to its diagnostic kind, all removed on
  `teardown`. Each refusal and warning keeps its message and logger channel, and
  the refusals keep their order.

  The re-exported `RouterValidator` type loses its `dependencies` namespace; code
  typed against it registers checks and diagnostics instead, as
  `@real-router/core` describes.

  ⚑ **The dependency count is split in two.** The limit refuses at
  `setDependency:count` / `setDependencies:count`, and the `warn` / `error`
  thresholds are logged from `SET_DEPENDENCY_COUNT` / `SET_DEPENDENCIES_COUNT`.
  Core asks the position first, so a write refused at the limit logs nothing.

### Patch Changes

- Updated dependencies [[`96a8bb0`](https://github.com/greydragon888/real-router/commit/96a8bb03392d5ecff9865400b2ac7711a0f0e4f7)]:
  - @real-router/core@0.163.0

## 0.33.2

### Patch Changes

- [#2950](https://github.com/greydragon888/real-router/pull/2950) [`a13eaed`](https://github.com/greydragon888/real-router/commit/a13eaede88e5ddf9ce304bcaa65216c266a89f9d) Thanks [@greydragon888](https://github.com/greydragon888)! - Refuse a `usePlugin` batch that would pass `maxPlugins` ([#2413](https://github.com/greydragon888/real-router/issues/2413))

  The limit counted every call as one plugin, so `usePlugin(a, b, c, d)` on a router
  at `maxPlugins: 3` registered all four. A call is now counted by the distinct
  factories it carries — a factory repeated in it counts once — and a batch past the
  limit throws the same `RangeError` a single registration does, naming what the
  batch would add (`Current: 1, Attempting to add: 4.`), before any of its factories
  runs. `maxPlugins: 0` still means no limit.

  The count comes from `@real-router/core`'s new `validatePluginLimit` signature, so
  this release needs the core release that ships with it.

- Updated dependencies [[`a13eaed`](https://github.com/greydragon888/real-router/commit/a13eaede88e5ddf9ce304bcaa65216c266a89f9d)]:
  - @real-router/core@0.161.0

## 0.33.1

### Patch Changes

- [#2942](https://github.com/greydragon888/real-router/pull/2942) [`bf8f55c`](https://github.com/greydragon888/real-router/commit/bf8f55ca3c320fb7c31eeaf96aae2e41e9375897) Thanks [@greydragon888](https://github.com/greydragon888)! - Accept a `Date` in `params` ([#2834](https://github.com/greydragon888/real-router/issues/2834))

  A `Date` is a state value in `@real-router/core`'s types, and the plugin no
  longer refuses one anywhere in `params`, a subclass's instance and an Invalid
  Date included: `navigate`, `buildPath`, `makeState`, and `start()` through a
  decoder that returns a `Date`, accept it as bare core does. The plugin still
  refuses a `Date` made in another realm — an iframe's, a `vm` context's — an
  object that only looks like a `Date` (one built on `Date.prototype`, or a
  `Proxy` over a `Date`) and every other class instance; an instance of an
  `Array` subclass is walked as an array, as before.

  - On a route without a codec, a `Date` in a path slot now commits without a
    warning: it prints as its JSON text (`/day/%222024-03-15T00:00:00.000Z%22`, an
    Invalid Date as `/day/null`), and a reload reads back a string. Give such a
    route a `decodeParams` / `encodeParams` pair.
  - The codec round-trip warning now reaches a `Date` in `params`: a codec that
    prints less than the value holds, such as a day codec on a `Date` with a time,
    is reported as changing the key.

- Updated dependencies [[`bf8f55c`](https://github.com/greydragon888/real-router/commit/bf8f55ca3c320fb7c31eeaf96aae2e41e9375897)]:
  - @real-router/core@0.159.0

## 0.33.0

### Minor Changes

- [#2917](https://github.com/greydragon888/real-router/pull/2917) [`8289e32`](https://github.com/greydragon888/real-router/commit/8289e32cbc67359a49dfa6a1bff358ea856c0265) Thanks [@greydragon888](https://github.com/greydragon888)! - The codec round-trip diagnostic judges a real reload of the state's URL ([#2905](https://github.com/greydragon888/real-router/issues/2905))

  The diagnostic ran `encodeParams` and `decodeParams` over a reload it built by hand. It now reloads the state's path through the router's own `matchPath`, without the path rebuild: the router's query formats parse the URL, `decodeParams` and the `forwardState` interceptors run, and the route's defaults and the mode gate apply, as on a real reload. A value comes back when `areParamValuesEqual` says so, and an object only when `encodeParams` also prints it as it printed the given value. Needs the `@real-router/core` release that compares object values by key.

  **Breaking Change:** which keys are reported follows the real reload.

  - Fixed: a default `encodeParams` leaves out of the URL is no longer reported as dropped (`its codec drops "page" from state.search`): a reload merges it back.
  - A key the decoder fills when the URL leaves it out is reported as added, now also where the encoder writes it as `undefined` and the decoder spreads its input over a default (`{ page: 1, ...search }`).
  - A value finer than the piece its encoder prints, such as a `Date` with a time under a day codec, is reported: `… encodeParams prints both as one piece of the URL, so a link must pass the value decodeParams returns for that piece.`
  - A value two reloads of one URL decode unequal, such as a class instance with no key, is reported: `… Two reloads of one URL decode values that never compare equal: give the value a key — a Date, or a plain object JSON.stringify prints in full.`
  - What the URL format loses itself, such as an empty array, is reported as the codec's.
  - A path that matches no route or another route, and a reload that throws, are not judged.
  - While the diagnostic runs, the `forwardState` interceptors run again — on the reload, once more when it adds keys, and once more when a reloaded object prints alike without comparing equal — and so do their side effects, search-schema-plugin's `onError` among them.

  **Known limit:** the diagnostic judges a state before its navigation commits. On the navigation that removes a sticky param — persistent-params-plugin's included — the interceptors still carry its previous value: a key the codec adds with that same value goes unreported, and where the URL leaves a default out, a key can be reported though a reload after the commit matches the state.

  **Migration:** nothing to change in code. A new warning names a key a link and a reload commit differently, and says what to change.

### Patch Changes

- Updated dependencies [[`8289e32`](https://github.com/greydragon888/real-router/commit/8289e32cbc67359a49dfa6a1bff358ea856c0265)]:
  - @real-router/core@0.158.0

## 0.32.0

### Minor Changes

- [#2907](https://github.com/greydragon888/real-router/pull/2907) [`ebd8648`](https://github.com/greydragon888/real-router/commit/ebd86486548891098bc5121c91563f4818e01cec) Thanks [@greydragon888](https://github.com/greydragon888)! - Warn about a route codec that does not round-trip a navigation's state ([#2905](https://github.com/greydragon888/real-router/issues/2905))

  `navigate` never runs `decodeParams`; a reload of the URL it builds does. The plugin now runs a route's `encodeParams` and `decodeParams` over each state `navigate` and `buildNavigationState` build, and warns through the router's logger about each key a reload would not give back:

  - a key the codec adds — derive it in a `forwardState` interceptor instead;
  - a value the codec changes, compared by printed form, and an object by the piece `encodeParams` prints for it;
  - a path slot, the root's included, or a query key the codec drops.

  One warning per route, channel and key, per router. A codec that throws during the check is left to `buildPath` and `matchPath`, and the navigation is unaffected. Needs the `@real-router/core` release that adds `RouterValidator["state"]["reportCodecRoundTrip"]`.

### Patch Changes

- Updated dependencies [[`ebd8648`](https://github.com/greydragon888/real-router/commit/ebd86486548891098bc5121c91563f4818e01cec)]:
  - @real-router/core@0.157.0

## 0.31.1

### Patch Changes

- [#2901](https://github.com/greydragon888/real-router/pull/2901) [`8dac14b`](https://github.com/greydragon888/real-router/commit/8dac14b81d4521cf5f1a02be4e6e58ede896f5cd) Thanks [@greydragon888](https://github.com/greydragon888)! - Refuse a malformed `state.search` in `areStatesEqual(…, false)` ([#2897](https://github.com/greydragon888/real-router/issues/2897))

  With `ignoreQueryParams: false`, `router.areStatesEqual` compares the `search` of both states, and the plugin checked neither. A state whose `search` was missing or `null` reached core and threw a bare `TypeError: Cannot convert undefined or null to object`. A string or array `search` answered `false`.

  - The plugin now throws `[router.areStatesEqual] Invalid state1.search: {type}. Expected a plain object.` for a `search` that is not an object, is `null` or is an array. The second state reports `state2.search`.
  - The default call (`ignoreQueryParams` omitted or `true`) reads no `search` and is unchanged.

- Updated dependencies [[`a9c9156`](https://github.com/greydragon888/real-router/commit/a9c9156cf580a55894e1508e0e9bf750704814f1)]:
  - @real-router/core@0.155.1

## 0.31.0

### Minor Changes

- [#2832](https://github.com/greydragon888/real-router/pull/2832) [`2ab5a5e`](https://github.com/greydragon888/real-router/commit/2ab5a5e08700099c561b0e6619bda5e8c71ae9ea) Thanks [@greydragon888](https://github.com/greydragon888)! - A guard's non-boolean answer is reported as such ([#2823](https://github.com/greydragon888/real-router/issues/2823))

  Core refuses a guard answer that is neither `true` nor `false` — returned, or the value a thenable settles on — on every reader. The plugin names the guard and the type of that answer:

  ```
  Guard for "admin" must answer true or false, got string — read as a refusal.
  ```

  - During a transition, under `router`. A transition reported nothing before.
  - On the synchronous ask — `canNavigateTo`, the leave check of `navigateToNotFound`, the revalidation of `replace()` — under the channel its async-guard report takes. The ask cannot wait for a thenable, so a thenable keeps its own report, `Guard for "…" returned a Promise. Sync check cannot resolve async guards — returning false.` Before, every non-boolean answer of the synchronous ask was reported with it.

  The two reports go through `RouterValidator.lifecycle.warnNonBooleanGuard` and `warnNonBooleanGuardSync`, which `@real-router/core` gains in the same release: update the two packages together.

  The description a message gives of a value is a string for every value and never throws. An object whose constructor's `name` is not a string is described as `object`: a Symbol or a number `name` was printed — `got Symbol(n)`, `got 42` — and a null-prototype one replaced the refusal with a bare `TypeError: Cannot convert object to primitive value`. A revoked proxy, or an array proxy whose `length` read throws, replaced the refusal with the error its read threw; it is described by its type, `object` or, for a function proxy, `function`.

### Patch Changes

- Updated dependencies [[`2ab5a5e`](https://github.com/greydragon888/real-router/commit/2ab5a5e08700099c561b0e6619bda5e8c71ae9ea)]:
  - @real-router/core@0.154.0

## 0.30.0

### Minor Changes

- [#2573](https://github.com/greydragon888/real-router/pull/2573) [`343b6f0`](https://github.com/greydragon888/real-router/commit/343b6f029960b38fd371019dc0a8375dda10e97d) Thanks [@greydragon888](https://github.com/greydragon888)! - A forward's param check reads a batch route's params as core does ([#2569](https://github.com/greydragon888/real-router/issues/2569))

  The check refuses a forward whose target needs a path param its source does
  not hold. It read a route of the table through core, and a route of the batch
  through a pattern of its own that reads a name as a letter or `_` followed by
  word characters, anywhere in the path. So the two ends of a forward were read
  by two grammars wherever a path held a param name that is not a word
  (`:user-id`, `:ид`, `:1d`, `*rest-of`) or a marker in its query (`?:x`). A
  batch route is now read with core's own reading, as the `update` door and the
  check the plugin runs at `usePlugin` already read both ends. Measured with the
  plugin installed:

  | Batch                                                                                            | 0.29.0                                             | now                                                |
  | ------------------------------------------------------------------------------------------------ | -------------------------------------------------- | -------------------------------------------------- |
  | `c /c/:user-id → "q"`, with `q /q/:user-id` in the table                                         | `forwardTo target "q" requires params [user-id] …` | accepted                                           |
  | the same with `:ид`, `:1d` or `*rest-of`                                                         | refused the same way                               | accepted                                           |
  | `p /p/:user-id` with a child `c /c → "q"`, and `q /q/:user-id` in the table                      | refused the same way                               | accepted                                           |
  | under `{ parent: "users" }`, `legacy /legacy/:user-id → "users.profile"`, a child at `/:user-id` | refused the same way                               | accepted                                           |
  | `c /c → "d"`, `d /d?:x`                                                                          | `… requires params [x] …`                          | accepted                                           |
  | `c /c/:user → "d"`, `d /d/:user-id`                                                              | accepted                                           | `forwardTo target "d" requires params [user-id] …` |
  | `c /c/:user-name → "d"`, `d /d/:user-id`                                                         | accepted                                           | `… requires params [user-id] …`                    |
  | `c /c/:user-id → "q"`, with `q /q/:user` in the table                                            | accepted                                           | `… requires params [user] …`                       |
  | `c /c → "d"`, `d /d/:ид`                                                                         | accepted                                           | `… requires params [ид] …`                         |
  | `c /c/:rest → "d"`, `d /d/*rest-of`                                                              | accepted                                           | `… requires params [rest-of] …`                    |
  | `c /c?:x → "d"` or `c /c?q&:r → "d"`, with `d` needing `:x` or `:r`                              | accepted                                           | `… requires params [x] …`, or `[r]`                |

  Bare core accepts every row: it checks no params.

  The new refusals are forwards whose target needs a path param the source's
  path does not declare, which the pattern missed: it read a name the two ends
  share only in part as one they share, could not read a name that does not
  start with a letter or `_`, and read a marker in a query as a path param. A
  `replace` batch refuses them too, under the `addRoute` head both batch doors
  print. A refusal names params as core reads them: `[user-id]` where it said
  `[user]`.

  ⚠ The check leaves a route's `defaultParams` out, on every door. A forward to
  `d /d/:ид` whose `defaultParams` fill `ид` is now refused by `add` and
  `replace` as well; the `update` door and the check at `usePlugin` refused it
  in 0.29.0 already.

  The plugin reads the batch side with `buildParamMeta`, which
  `@real-router/core/validation` now exports.

### Patch Changes

- [#2573](https://github.com/greydragon888/real-router/pull/2573) [`343b6f0`](https://github.com/greydragon888/real-router/commit/343b6f029960b38fd371019dc0a8375dda10e97d) Thanks [@greydragon888](https://github.com/greydragon888)! - `add(batch, { parent })` judges the batch in the table's name space ([#2566](https://github.com/greydragon888/real-router/issues/2566))

  Under `{ parent: "p" }`, a batch route `c` is the table's `p.c`, and a
  `forwardTo` names routes by that full name. The plugin checked a forward
  target's existence by full name, but walked the batch for its params and keyed
  its forwards by the short name. Measured with the plugin installed:

  | `add(batch, { parent: "p" })`                                                           | 0.29.0                                                                                         | now                                                         |
  | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
  | forwards to a batch sibling, a route nested in the batch, or through one into the table | `Internal error (please report): collectPathsToRoute: route "…" not found`, naming the target  | accepted                                                    |
  | forwards in a cycle inside the batch                                                    | the same internal error                                                                        | `[router] Circular forwardTo: p.c → p.d → p.c`              |
  | forwards to a batch sibling that needs a param the source lacks                         | the same internal error                                                                        | `forwardTo target "p.d" requires params [id] … route "p.c"` |
  | holds a short name a top-level route holds, when that route closes a forward chain      | `[router] Circular forwardTo: d → c → d`, a cycle the table does not have                      | accepted                                                    |
  | holds a short name a top-level route holds, when that route ends a long forward chain   | `[router] forwardTo chain exceeds maximum depth (100): …`, for a chain the table does not have | accepted                                                    |

  Bare core accepts every row except the cycle, which is its own refusal.

  Refusals of a batch route under `{ parent }` now name it `"p.c"` where they
  named `"c"`: a `forwardTo` target that does not exist, or that needs a param
  the route lacks; a forward chain past the depth limit that starts at the
  route; a `defaultParams` or `defaultSearch` that is not an object; a
  `forwardTo` that is neither a string nor a function; and an async
  `decodeParams`, `encodeParams` or `forwardTo` callback.

  In any `add` or `replace` batch, an async callback on a nested route now names
  it in full (`"parent.child"` where it named `"child"`), as the plugin's
  `defaultParams`, `defaultSearch` and `forwardTo` refusals of that route already
  did.

  A nested route whose `name` is a `Symbol`, or an object with no way to become
  a string, got a raw `TypeError` from the plugin (`Cannot convert a Symbol value
to a string`, `Cannot convert object to primitive value`), in `add` with or
  without `{ parent }` and in `replace`. It now gets core's `[router.addRoute]
Route name must be a string, got …`. A name that is not a string is no longer
  joined into a route's name at all: a refusal that printed `"a.5"` now prints
  `"5"`.

- Updated dependencies [[`343b6f0`](https://github.com/greydragon888/real-router/commit/343b6f029960b38fd371019dc0a8375dda10e97d)]:
  - @real-router/core@0.148.0

## 0.29.0

### Minor Changes

- [#2567](https://github.com/greydragon888/real-router/pull/2567) [`9070564`](https://github.com/greydragon888/real-router/commit/9070564437c144bc26cff8a735f77ba467669004) Thanks [@greydragon888](https://github.com/greydragon888)! - `replace()` judges its batch as the whole new table, not against the table it replaces ([#2562](https://github.com/greydragon888/real-router/issues/2562))

  With the plugin installed, `getRoutesApi(router).replace(routes)` compared the
  batch with the routes it was about to discard. A batch that re-declares a
  current route, which is what an HMR swap does, was refused, although bare core
  accepts it:

  ```ts
  const routes = [
    { name: "home", path: "/" },
    { name: "users", path: "/users" },
  ];
  const router = createRouter(routes);

  router.usePlugin(validationPlugin());

  getRoutesApi(router).replace(routes);
  // 0.28.3: [router.addRoute] Route "home" already exists
  // now:    accepted
  ```

  The plugin's route checks now judge a `replace` batch as they judge the same
  batch added to an empty router under the same root, down to the message; a
  reserved `@@` name is still refused as `[router.replaceRoutes]`, the door the
  caller called. Measured with the plugin installed:

  | The batch…                                                   | 0.28.3                          | now                                                      |
  | ------------------------------------------------------------ | ------------------------------- | -------------------------------------------------------- |
  | re-declares a current route                                  | `Route "home" already exists`   | accepted                                                 |
  | gives a current path to a new name                           | `Path "/" is already defined`   | accepted                                                 |
  | reverses a forward the current table holds                   | `Route "a" already exists`      | accepted                                                 |
  | keeps a forward target and drops the param it had            | `Route "target" already exists` | accepted                                                 |
  | keeps a forward target and gives it a param the source lacks | `Route "target" already exists` | `forwardTo target "target" requires params [id] …`       |
  | forwards to a route it drops                                 | accepted                        | `forwardTo target "target" does not exist for route "x"` |

  **Breaking:** the last row is a new refusal. The plugin already refused a
  forward to a route no table holds; it accepted one to a route the batch drops
  only because the table being replaced still held it. After the swap that
  forward points at nothing. Keep the target in the batch or remove the forward.

  Unchanged: a batch that duplicates a name or a path inside itself is refused
  as before, an absolute (`~`) path under a parameterised root path is still
  refused (the root survives `replace`), and `add` is judged against the
  registered table as before.

## 0.28.3

### Patch Changes

- [#2564](https://github.com/greydragon888/real-router/pull/2564) [`fa32d0b`](https://github.com/greydragon888/real-router/commit/fa32d0b38dd39473f3ec2ad4484356fcef7c11f1) Thanks [@greydragon888](https://github.com/greydragon888)! - The async check no longer throws on a codec that is not a function ([#2397](https://github.com/greydragon888/real-router/issues/2397))

  `add` and `replace` asked whether `decodeParams` / `encodeParams` was async
  before asking whether it was a function, and read its `constructor` to find out.
  A codec with no `constructor` — `Object.create(null)` — made that read throw
  `TypeError: Cannot read properties of undefined (reading 'name')`, naming neither
  the route nor the field. The async check now reads only a function, so such a
  codec reaches the plugin's own refusal: `[router.addRoute] Route "<name>"
decodeParams must be a function`.

- Updated dependencies [[`fa32d0b`](https://github.com/greydragon888/real-router/commit/fa32d0b38dd39473f3ec2ad4484356fcef7c11f1)]:
  - @real-router/core@0.147.9

## 0.28.2

### Patch Changes

- [#2533](https://github.com/greydragon888/real-router/pull/2533) [`039ca87`](https://github.com/greydragon888/real-router/commit/039ca877a545b73ed676bec0445306fdb614c27e) Thanks [@greydragon888](https://github.com/greydragon888)! - Every refusal builds through the raiser ([#2487](https://github.com/greydragon888/real-router/issues/2487))

  Step 7, the largest family: 108 sites in 12 files write their message head once as a
  binding instead of spelling it at each construction. No text moves in the 105 that
  already had a head — measured against `origin/master`, body by body with the head
  stripped, not assumed.

  Three observable changes, all of them a head this package already owed:

  - `collectPathsToRoute`'s not-found throw said `[internal]`. No caller input reaches
    it, which is the shape O-1 gives a marker, so it now reads
    `Internal error (please report): …`. The `UNREACHABLE_BY_CONSTRUCTION` register
    held that one entry and retires with it.
  - refusing an install after `start()` and refusing a second install both carried NO
    head, and both opened by naming the plugin in prose. The name moves into the head
    where every other message in this package carries it:
    `[validation-plugin] must be registered before router.start()` and
    `[validation-plugin] is already installed on this router — …`.

## 0.28.1

### Patch Changes

- [`cbb6387`](https://github.com/greydragon888/real-router/commit/cbb6387ea155609acf0baa51793124cc7fe42bd0) Thanks [@greydragon888](https://github.com/greydragon888)! - The resolved-`defaultRoute` refusal names the door when a call reached it ([#1845](https://github.com/greydragon888/real-router/issues/1845))

  One validator served two arrival paths, and a single prefix could only be right for
  one of them. Its own docblock named both: the retrospective sweep, with
  `options.defaultRoute` configured as a **string**, and the runtime pass on every
  `navigateToDefault()`, with a **callback**'s return value. The two are mutually
  exclusive on the option's type.

  So it is two functions now, each owning a literal head — no prefix travels as data:

  ```diff
    // the retrospective sweep: no call reaches it, the package name is the address
    [validation-plugin] defaultRoute resolved to non-existent route: "ghost"

    // reached from navigateToDefault() alone, and it arrives as a REJECTION
  - [validation-plugin] defaultRoute resolved to non-existent route: "ghost"
  + [router.navigateToDefault] defaultRoute callback resolved to non-existent route: "ghost"
  ```

  ⚑ The runtime path's reachability was already pinned — an integration cell drives
  `navigateToDefault()` and awaits a rejection — so the door was demonstrable before
  it was named. That cell now asserts the door as well as the body, and the unit
  tests cover both functions rather than one.

  ⚠ An assertion matching the old message on the callback path needs the new text;
  the string path is unchanged.

- Updated dependencies [[`51e13c0`](https://github.com/greydragon888/real-router/commit/51e13c00aa432a006fccd502242a462f36ff0263), [`d46eaa9`](https://github.com/greydragon888/real-router/commit/d46eaa99615c989159471a39bcd9b0e4115dc267), [`b18c192`](https://github.com/greydragon888/real-router/commit/b18c192e26d7f36fa30b61832cbb0f2380495b7a)]:
  - @real-router/core@0.146.5

## 0.28.0

### Minor Changes

- [#2467](https://github.com/greydragon888/real-router/pull/2467) [`00deef6`](https://github.com/greydragon888/real-router/commit/00deef6278cdeea8d0b71f6191f715623e264858) Thanks [@greydragon888](https://github.com/greydragon888)! - The first diagnostic is delivered by subscription, not by a validator method ([#2388](https://github.com/greydragon888/real-router/issues/2388))

  The plugin subscribes to `PLUGIN_AFTER_START` at install and unsubscribes on
  `teardown`. The warning itself is unchanged — same function, same wording, same
  trigger — and `plugin-api.validation.test.ts` proves it: deleting the
  subscription reddens a cell written long before this conversion.

  `RouterValidator` loses `plugins.warnPluginAfterStart`; core has no consultation
  left for it.

### Patch Changes

- Updated dependencies [[`00deef6`](https://github.com/greydragon888/real-router/commit/00deef6278cdeea8d0b71f6191f715623e264858)]:
  - @real-router/core@0.146.0

## 0.27.2

### Patch Changes

- [#2462](https://github.com/greydragon888/real-router/pull/2462) [`9ea3bcd`](https://github.com/greydragon888/real-router/commit/9ea3bcd770fb8ad4d284d06b77ace0192eec93bf) Thanks [@greydragon888](https://github.com/greydragon888)! - The retrospective pass names one subsystem, not two ([#2456](https://github.com/greydragon888/real-router/issues/2456))

  `resolveForwardChainWithPrefix` prepends `[validation-plugin]` to whatever core
  raised. Core's forward-chain refusals now open with `[router] ` themselves ([#2456](https://github.com/greydragon888/real-router/issues/2456)),
  which would have stacked two prefixes on one message:

  ```diff
  -[validation-plugin] [router] Circular forwardTo: a → b → a
  +[validation-plugin] Circular forwardTo: a → b → a
  ```

  The head is replaced rather than kept: the retrospective walk is not a `router.*`
  call — it runs over a table that is already registered — so `[validation-plugin]`
  is the name a reader can act on, and `packages/validation-plugin/README.md`
  documents it for this pass. Core's own wording, prefix included, stays reachable on
  `error.cause`.

  ⚠ The plugin's **prospective** checks are not wrapped and were not changed:
  `validateForwardToCycle` and `validateForwardToTargets` call core's
  `resolveForwardChain` directly, so a cycle caught while registering reports
  `[router]`. Both spellings are now pinned, so neither can drift.

- Updated dependencies [[`9ea3bcd`](https://github.com/greydragon888/real-router/commit/9ea3bcd770fb8ad4d284d06b77ace0192eec93bf)]:
  - @real-router/core@0.145.1

## 0.27.1

### Patch Changes

- [#2448](https://github.com/greydragon888/real-router/pull/2448) [`fb9164b`](https://github.com/greydragon888/real-router/commit/fb9164b1aa5340b276704427d84a2ecda85f69fa) Thanks [@greydragon888](https://github.com/greydragon888)! - `update()` refuses an unavailable-params `forwardTo` under its own door name ([#2399](https://github.com/greydragon888/real-router/issues/2399))

  `getRoutesApi(router).update("r", { forwardTo: "u" })`, where `u` needs a path
  param `r` does not carry, threw
  `[router.addRoute] forwardTo target "u" requires params [id] …`. The prefix names
  the call a reader can grep in their own code, and this one named a door the
  caller never used — the neighbouring refusal from the same door,
  `forwardTo target "…" does not exist`, already said `[router.updateRoute]`.

  The message now reads `[router.updateRoute]`; nothing else about it changes, and
  the error stays an `Error`.

  The batch doors are untouched: `add` and `replace` still print
  `[router.addRoute]` for the same defect, which is core's recorded decision that
  every batch door reports that one name. A cell per door of the `RoutesApi`
  surface now pins which door a refusal names, and what it says.

## 0.27.0

### Minor Changes

- [#2423](https://github.com/greydragon888/real-router/pull/2423) [`37b6639`](https://github.com/greydragon888/real-router/commit/37b663906134e9302a695035d03d93b57d251233) Thanks [@greydragon888](https://github.com/greydragon888)! - The lifecycle and state-builder refusals are registered as checks ([#2388](https://github.com/greydragon888/real-router/issues/2388))

  Six more registrations at install, all removed on `teardown`.
  `RouterValidator` loses `lifecycle.validateHandler`; core has no consultation
  left for it.

  ⚠ `lifecycle.validateCountThresholds` stays on the validator and could not move
  with them: measured, it never throws — it is one of the diagnostics the emitter
  half of [#2388](https://github.com/greydragon888/real-router/issues/2388) takes, and the check channel is refusal-only.

  ⚠ The new cells use a WHITESPACE route name. A number is refused by core's own
  `assertRouteNameIsString` before the check runs, and an empty name is valid — it
  is the root node — so neither reaches the registration.

### Patch Changes

- Updated dependencies [[`37b6639`](https://github.com/greydragon888/real-router/commit/37b663906134e9302a695035d03d93b57d251233)]:
  - @real-router/core@0.145.0

## 0.26.0

### Minor Changes

- [#2421](https://github.com/greydragon888/real-router/pull/2421) [`6fb23f2`](https://github.com/greydragon888/real-router/commit/6fb23f219a0817eec1acd7732c43b0d32ef171c6) Thanks [@greydragon888](https://github.com/greydragon888)! - Route-CRUD refusals are registered as checks, and the per-route walk moves here ([#2388](https://github.com/greydragon888/real-router/issues/2388))

  Six more registrations at install, all removed on `teardown`. Each runs the
  door's calls in the order core consulted them, so the first refusal a caller
  hears about is the same one.

  ⚑ **The per-route callback walk is this package's now.** Core deleted the
  `guardRouteCallbacks` helper that existed only to thread the validator into it,
  so the plugin recurses into `children` itself and `guardRouteCallbacks` /
  `guardNoAsyncCallbacks` leave `RouterValidator` with the nine other route
  members.

  ⚠ The walk is pinned by a cell that refuses an async `decodeParams` on a CHILD —
  the one input nothing else catches. A `canActivate` was tried first and could not
  discriminate: core's own factory-shape guard refuses that whether the walk runs
  or not.

### Patch Changes

- Updated dependencies [[`6fb23f2`](https://github.com/greydragon888/real-router/commit/6fb23f219a0817eec1acd7732c43b0d32ef171c6)]:
  - @real-router/core@0.144.0

## 0.25.0

### Minor Changes

- [#2419](https://github.com/greydragon888/real-router/pull/2419) [`1565076`](https://github.com/greydragon888/real-router/commit/15650769f811719f0801c906d78b984451d40c77) Thanks [@greydragon888](https://github.com/greydragon888)! - The `navigate` family's refusals are registered as checks ([#2388](https://github.com/greydragon888/real-router/issues/2388))

  Four more registrations at install, all removed on `teardown`:
  `canNavigateTo:entry`, `canNavigateTo:params`, `navigate:entry` and
  `navigate:params`. Each entry check runs the door's calls in the order core
  consulted them, so the first refusal a caller hears about is the same one.

  `RouterValidator` loses `navigation.validateParams` and
  `navigation.validateNavigateArgs` — core has no consultation left for either.
  The underlying validator functions are unchanged and now run from the checks.

### Patch Changes

- Updated dependencies [[`1565076`](https://github.com/greydragon888/real-router/commit/15650769f811719f0801c906d78b984451d40c77)]:
  - @real-router/core@0.143.0

## 0.24.0

### Minor Changes

- [#2417](https://github.com/greydragon888/real-router/pull/2417) [`f339875`](https://github.com/greydragon888/real-router/commit/f33987596c0c53104146ab553e76581228c6b7f4) Thanks [@greydragon888](https://github.com/greydragon888)! - Both printers' param-value walks are registered as checks, not consulted as validator methods ([#2388](https://github.com/greydragon888/real-router/issues/2388))

  The plugin registers `addCheck("buildPath:params", …)` and
  `addCheck("buildPathResolved:params", …)` at installation and removes both on
  `teardown`. The refusals themselves are unchanged — same function, same
  messages, same inputs — so no application behaviour moves.

  ⚠ The SHAPE half stays on `RouterValidator`. `validateNavigateParamsShape` must
  judge the caller's bag before core copies, because a copy launders every shape it
  exists to refuse; only the VALUE half has an object worth moving, and that object
  is core's own copy ([#2134](https://github.com/greydragon888/real-router/issues/2134)).

  ⚠ `teardown` must remove the registration, and now does. Nulling `ctx.validator`
  silences every other door and does nothing to a channel registration, so a leak
  would leave a torn-down plugin still refusing.

### Patch Changes

- Updated dependencies [[`f339875`](https://github.com/greydragon888/real-router/commit/f33987596c0c53104146ab553e76581228c6b7f4)]:
  - @real-router/core@0.142.0

## 0.23.1

### Patch Changes

- [#2389](https://github.com/greydragon888/real-router/pull/2389) [`45ee75f`](https://github.com/greydragon888/real-router/commit/45ee75f33840c239c5079b7d985275d42674b4e2) Thanks [@greydragon888](https://github.com/greydragon888)! - Follow core's validators onto facts ([#2382](https://github.com/greydragon888/real-router/issues/2382))

  The two wrappers take the numbers and the value core already holds, so the plugin
  unpacks no store for them. `validateDependencyCount` judges the count and the
  limit it is given; the resolved limit comes from `createLimits`, so the plugin
  carries no default of its own on this path — `limits.test.ts` › _"should enforce
  default maxDependencies limit (100)"_ owns that number through the public door.

  `validateParentOption` and `validateResolvedDefaultRoute` read the tree from
  `PluginApi.getTree()`. The retrospective default-route check reads it there too,
  so it no longer demands a whole routes store — `definitions`, `config` and
  `tree` — to consult one of them.

  `validateRoutes` and `validateUpdateRoute` ask their questions about existing
  routes through a `RouteLookup`: existence walks `PluginApi.getTree()`, and path
  slots come from `PluginApi.getUrlParams`. The forward map they check for cycles is
  `PluginApi.getForwardMap()`. The route matcher is not handed to these validators,
  and the path-slot walk they need lives in core.

  The retrospective pass at `usePlugin()` takes facts as well. Routes come from
  `getRoutesApi(router).get`, and the forward map, resolved limits, dependency names
  and external guard names from `PluginApi`; the batch limit on `setDependencies`
  reads the dependency names and the resolved limit there too. The one core record
  the plugin reads is the dependency record, for the getter check. Its local
  mirrors of core's route-config and limit types are gone, and with them their rows
  in `core-union-mirror-authority-2091`.

  Behaviour is identical — same refusals, same messages, same thresholds — with one
  ordering detail: when several routes carry a bad default bag, the route named
  first follows the route tree's order.

- Updated dependencies [[`45ee75f`](https://github.com/greydragon888/real-router/commit/45ee75f33840c239c5079b7d985275d42674b4e2)]:
  - @real-router/core@0.140.0

## 0.23.0

### Minor Changes

- [`c2b3ab7`](https://github.com/greydragon888/real-router/commit/c2b3ab76f43a17b9b14706fd834c27f4a4bdd09a) Thanks [@greydragon888](https://github.com/greydragon888)! - Teardown no longer nulls a validator slot it no longer holds ([#2339](https://github.com/greydragon888/real-router/issues/2339) §4 1b)

  `RouterInternals.validator` has no owner: it is plain data on a surface pinned
  `accessorNames === []`, so a second writer cannot be refused at the slot. What
  it can be is not silently destroyed. The plugin now remembers the object it
  wrote and releases the slot only while it is still the holder — the release half
  of the shape `claimContextNamespace` uses on both write and release
  ([#2059](https://github.com/greydragon888/real-router/issues/2059) / [#1929](https://github.com/greydragon888/real-router/issues/1929)).

  Measured before the change, with a control: with a second writer in place,
  `teardown()` set the slot to `null` and destroyed the foreign validator; with no
  second writer it correctly nulled its own. [#2349](https://github.com/greydragon888/real-router/issues/2349) closed the neighbouring half —
  a second `validationPlugin()` install is refused — but that guard reads the
  slot, so a direct write still lands.

  The write half stays open deliberately: refusing a second write needs an
  accessor on `RouterInternals`, and `accessorNames === []` is pinned on all six
  handed-out surfaces. It is answered where the slot goes away, not here.

## 0.22.0

### Minor Changes

- [#2371](https://github.com/greydragon888/real-router/pull/2371) [`dacb834`](https://github.com/greydragon888/real-router/commit/dacb834ba80b32a89e2b989746df502c3746ddbb) Thanks [@greydragon888](https://github.com/greydragon888)! - Read `logger`, `getOptions` and the declared query names from `PluginApi` instead of the internals door ([#2339](https://github.com/greydragon888/real-router/issues/2339))

  Twenty reads move: eighteen inside `buildValidatorObject`, two in the factory body.
  Same values — `PluginApi.getOptions` was measured identical to its internals twin
  (the same frozen object, stable across calls, nested `limits` included), and the
  other two are the frozen logger view and the renamed call the core changeset describes.

  `buildValidatorObject` now takes the plugin API beside the internals bag, and the
  bag it still needs shrinks from four members to one: `dependenciesGetStore`, whose
  type no subpath publishes and which a later slice dissolves into narrower members.
  Across the whole plugin the internals reach drops from six members to three.

  ⚠ Two test spies still reach `getInternals(router).logger` directly
  (`validator-boundary-authority-2322`). That is deliberate scope: the shipped
  consumer moved, the test seam did not, and the door census counts tests as
  consumers on purpose.

### Patch Changes

- Updated dependencies [[`dacb834`](https://github.com/greydragon888/real-router/commit/dacb834ba80b32a89e2b989746df502c3746ddbb)]:
  - @real-router/core@0.139.0

## 0.21.0

### Minor Changes

- [#2365](https://github.com/greydragon888/real-router/pull/2365) [`8d39dd8`](https://github.com/greydragon888/real-router/commit/8d39dd879c92bc25b9a097707a7a1feb61d134fa) Thanks [@greydragon888](https://github.com/greydragon888)! - One router, one validator — a second registration is now refused ([#2349](https://github.com/greydragon888/real-router/issues/2349))

  `RouterInternals.validator` is a single slot and `teardown` clears it, so a
  router carrying two registrations of this plugin has a teardown that switches
  validation off while a plugin is still registered. Measured on three arms — two
  registrations and remove the first, remove the second, remove the middle of
  three — every one ends with the router registered and unvalidated, against a
  single-registration control that still validates.

  A registration that finds the slot occupied now throws
  `RouterError("VALIDATION_PLUGIN_ALREADY_INSTALLED")` instead of overwriting the
  first validator.

  **Breaking, and the one shape to check is the clone.** `cloneRouter` re-runs the
  base's plugin factories, so a clone — the per-request scope an SSR setup builds
  — already carries its own validator. Code that registered the plugin on the
  clone as well now throws; delete that registration. The clone was already
  validated before this change, so nothing is lost.

  Re-registering after `teardown()` still works: the refusal reads the slot, not a
  tally of registrations, so an emptied slot accepts a new validator.

## 0.20.0

### Minor Changes

- [#2353](https://github.com/greydragon888/real-router/pull/2353) [`a85b4be`](https://github.com/greydragon888/real-router/commit/a85b4be7f1c47aabd7aeb7f397a72e13e8df7936) Thanks [@greydragon888](https://github.com/greydragon888)! - Read the adopted-origins record from `PluginApi` instead of the internals door ([#2339](https://github.com/greydragon888/real-router/issues/2339))

  `defaultsWatch.watch(...)` now takes `getPluginApi(router).getAdoptedOrigins()`.
  Same record, same timing — the call still runs before the validator goes live, so
  the first `navigateToDefault` after installation still has a baseline. What changes
  is which published surface the plugin depends on.

### Patch Changes

- Updated dependencies [[`a85b4be`](https://github.com/greydragon888/real-router/commit/a85b4be7f1c47aabd7aeb7f397a72e13e8df7936), [`a85b4be`](https://github.com/greydragon888/real-router/commit/a85b4be7f1c47aabd7aeb7f397a72e13e8df7936)]:
  - @real-router/core@0.137.0

## 0.19.2

### Patch Changes

- [#2327](https://github.com/greydragon888/real-router/pull/2327) [`c9e141b`](https://github.com/greydragon888/real-router/commit/c9e141bf07026834ad5a36a49306a2bd15a3fd4f) Thanks [@greydragon888](https://github.com/greydragon888)! - Check `revalidate` like every other boolean navigation option, and bind every name table to core

  `isNavigationOptions` walks a hand-written list of five fields while its own docblock promised "all optional boolean fields". Core's `NavigationOptions` has six: `revalidate` arrived with [#1201](https://github.com/greydragon888/real-router/issues/1201) and nothing here said so, so the guard admitted ANY value for it — a string, an object — while rejecting a non-boolean on each of its five siblings. The neighbouring pin enumerated the same five the list did, which is why it could not notice.

  `revalidate` is in the list now, and what holds the list complete is an AST walk over core's own declaration rather than a type. ⚠ `NavigationOptions` is an OPEN interface — `browser-plugin`, `hash-plugin` and `navigation-plugin` all augment it — so `keyof` answers differently depending on which plugins the compilation unit can see, and an exhaustive `Record` keyed by it compiles inside this package while failing in every consumer that installs a URL plugin. A file walk sees core's declaration and nothing else, which is exactly the question worth asking; `satisfies` covers the other direction, so a name that is not a navigation option at all still fails to compile. A plugin's own augmented booleans stay unchecked, deliberately: this package cannot enumerate them.

  The router option names ARE keyed by core's type, because `Options` is augmented by nobody.

  That table was a `Set<string>` of twelve literals bound to nothing. It matched core, and the copy of them in this package's property-test helpers did not: it was missing `caseSensitive` and `defaultSearch`, so the generator behind "unknown option keys always throw" could draw a legitimate option and assert a throw that never comes. That helper now imports the table instead of repeating it.

  Three more of its lists — the `trailingSlash`, `queryParamsMode` and `urlParamsEncoding` values — are keyed by core's types for the same reason. They feed both halves of one property: the generator of valid options, and the filter that decides which random strings count as INVALID. A member missing from the second lets the generator draw a value core accepts and assert a throw that never comes, which is the defect the option names carried, one axis over.

  The five remaining lists there — the four `queryParams` formats and the logger level — are bound too, for a narrower reason: each feeds only a generator of VALID options, so drift costs coverage rather than correctness. A mode core adds is simply never drawn, no assertion turns false, and nothing reds. They reach their owners through the container type (`QueryParamsOptions["arrayFormat"]`, `LoggerConfig["level"]`) because the four format aliases are not on core's public types index.

## 0.19.1

### Patch Changes

- [#2319](https://github.com/greydragon888/real-router/pull/2319) [`5767f5b`](https://github.com/greydragon888/real-router/commit/5767f5b479d46164b8e539ed3ef0d287b434752f) Thanks [@greydragon888](https://github.com/greydragon888)! - Stop re-judging `queryParams` formats core already refuses, and bind the sub-option names it does own

  `validateOptions` carried its own list of valid values for `queryParams.arrayFormat`, `booleanFormat`, `nullFormat` and `numberFormat`. Those lists could never fire: core refuses an unknown format by name at `createRouter` — before this plugin is installed — and prints the same message, with the same prefix and the same field path. There is no second door, because `setOption` was removed in [#63](https://github.com/greydragon888/real-router/issues/63). Nothing changes for anyone using the plugin: the same input produced core's error before this change and produces it after.

  What replaces them is the half this plugin really does decide, and the half nothing was watching: which `queryParams` sub-options exist. That registry is now keyed by core's own `QueryParamsOptions`, so a sub-option core adds and this plugin does not know about fails to compile here instead of being rejected at runtime as an unknown option.

## 0.19.0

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

## 0.18.4

### Patch Changes

- Updated dependencies [[`f9d41fc`](https://github.com/greydragon888/real-router/commit/f9d41fc60760436f6a1fd5d98744e368f6a78142)]:
  - @real-router/core@0.134.0

## 0.18.3

### Patch Changes

- Updated dependencies [[`907fa45`](https://github.com/greydragon888/real-router/commit/907fa45276873c40e802ba4d5f0f66d4ba1142e0)]:
  - @real-router/core@0.133.0

## 0.18.2

### Patch Changes

- [#2284](https://github.com/greydragon888/real-router/pull/2284) [`6b37551`](https://github.com/greydragon888/real-router/commit/6b375514154565a638623990717d4a512ae0f2c9) Thanks [@greydragon888](https://github.com/greydragon888)! - The shape mirrors refuse what a lying `Proxy` used to walk past ([#2282](https://github.com/greydragon888/real-router/issues/2282))

  Two predicates here decide object shape by reading the prototype, which a
  `Proxy` traps: the `isPlainBag` mirror of core's dependency guard, and
  `validateNavigateParamsShape`. An array behind a single `getPrototypeOf` lie was
  accepted by both, where the same array bare is refused.

  Both now ask `Array.isArray` alongside the prototype, matching core.

  What each one buys was measured rather than assumed, because core refuses the
  value one layer down and a bare "it throws" assertion stays green without either
  term:

  - the dependency mirror keeps the refusal arriving from THIS door, named
    (`[router.setDependencies] …`) instead of core's bare message — and keeps the
    mirror a mirror, which its own docblock requires;
  - the params-shape guard owns `isActiveRoute`, where the copy that laundered the
    value does not run: without the term that predicate silently ANSWERED `false`
    for the lie while throwing for the bare array.

- Updated dependencies [[`6b37551`](https://github.com/greydragon888/real-router/commit/6b375514154565a638623990717d4a512ae0f2c9)]:
  - @real-router/core@0.132.8

## 0.18.1

### Patch Changes

- [#2280](https://github.com/greydragon888/real-router/pull/2280) [`f282c35`](https://github.com/greydragon888/real-router/commit/f282c355fd100db3fa2b6b8286d72cd8cd9d602a) Thanks [@greydragon888](https://github.com/greydragon888)! - A refused `setDependencies` leaves the store untouched ([#2253](https://github.com/greydragon888/real-router/issues/2253))

  The dependency limit was checked from inside core's ingest loop, once per NEW
  key, against the store as it stood. So the key that tripped it arrived after its
  predecessors were already written: `setAll({a,b,c,d,e})` under
  `maxDependencies: 3` threw a `RangeError` and left `a`, `b` and `c` behind, in
  the iteration order of the caller's own object. A caller who catches that error
  reads it as "nothing happened" and is wrong — and a retried, corrected batch then
  meets `warnOverwrite` for the three that silently landed.

  The batch is now judged before the ingest pass, from the pre-flight position core
  already calls on the whole bag, so the refusal is atomic.

  Only keys the store does not already hold count, matching the loop's own rule: a
  batch of pure overwrites stays legal at the limit. `maxDependencies: 0` still
  means no limit, and the single-key `setDependency` keeps its own refusal, which
  has no batch to be atomic about.

  ⚠ The limit remains opt-in and plugin-side — bare core enforces none of the five
  declared limits, which `packages/validation-plugin/CLAUDE.md` records. Core is
  unchanged by this fix.

## 0.18.0

### Minor Changes

- [#2240](https://github.com/greydragon888/real-router/pull/2240) [`64fef0e`](https://github.com/greydragon888/real-router/commit/64fef0ef6156dc38cb7bef68edbd0530474bef26) Thanks [@greydragon888](https://github.com/greydragon888)! - Report the retired single-bag spelling at the two doors that stay silent about it ([#2238](https://github.com/greydragon888/real-router/issues/2238))

  A declared QUERY name carrying a value in the `params` bag is the v1 spelling the
  channel split retired. The committing doors already answer — `navigate` throws
  `WRONG_CHANNEL`, `canNavigateTo` returns `false` — but `buildPath` prints an href
  without the key and `isActiveRoute` judges the location that href describes.

  ⚠ **The silence only reaches paths that never click.** Measured: a plain
  left-click throws a synchronous `TypeError` that escapes `<Link>`'s own
  `.catch(() => {})`. What follows the wrong href instead is ⌘/ctrl/shift/middle-click
  (`shouldNavigate` returns `false` for each), `target="_blank"`, a copied link, and
  server-rendered markup.

  ⚠ **The defaulted case loses BOTH values.** On `{ path: "/d?page", defaultSearch: { page: "1" } }`,
  `buildPath("d", { page: "2" })` prints `/d` — `withholdFilledSlots` declines the
  default and the path channel never prints the caller's. With
  `persistent-params` a value is SUBSTITUTED instead: the persisted one prints where
  the caller's was expected.

  A warning, not a throw: neither door has an error channel, and [#2124](https://github.com/greydragon888/real-router/issues/2124) measured that
  wiring core's guard here changes an ANSWER rather than revealing a silence.
  De-duplicated per route + key on a cache owned by the validator object ([#1583](https://github.com/greydragon888/real-router/issues/1583)).
  The predicate comes from core rather than a copy — a mirrored rule already drifted
  once in this package ([#1224](https://github.com/greydragon888/real-router/issues/1224) / [#1225](https://github.com/greydragon888/real-router/issues/1225)).

### Patch Changes

- Updated dependencies [[`64fef0e`](https://github.com/greydragon888/real-router/commit/64fef0ef6156dc38cb7bef68edbd0530474bef26)]:
  - @real-router/core@0.132.0

## 0.17.12

### Patch Changes

- [#2236](https://github.com/greydragon888/real-router/pull/2236) [`1652be9`](https://github.com/greydragon888/real-router/commit/1652be93101a61d6c568226b7bbc9706a9ab1683) Thanks [@greydragon888](https://github.com/greydragon888)! - a guard registered under a name the tree does not carry is reported at start() ([#2049](https://github.com/greydragon888/real-router/issues/2049))

  `addActivateGuard("admn", denyGuard)` — a typo'd route name — registered cleanly
  and the guard never ran. Neither layer said anything: bare core stored it, and
  this plugin checked the name's FORMAT and the handler's TYPE but never asked
  whether the route exists.

  ⚠ **The door cannot answer this.** Registering a guard BEFORE its route exists is
  a declared, working capability — register for `"later"`, add the route, navigate,
  and the guard fires. At the door a typo and a not-yet-added route are therefore
  indistinguishable, and a reject there would retire the capability. `start()` is
  the first moment they come apart, because the tree is built by then.

  ⚠ **A warning, not a throw**, unlike `validateResolvedDefaultRoute` one door
  over. A `defaultRoute` naming nothing is unusable; a guard for a route added
  after `start()` is unusual but legitimate, so this reports and steps aside. A
  cell pins that the capability still works.

  Only EXTERNAL guards are reported — a definition guard arrives attached to a
  route in the config, so its name cannot be a typo by construction.

## 0.17.11

### Patch Changes

- Updated dependencies [[`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec)]:
  - @real-router/core@0.131.0

## 0.17.10

### Patch Changes

- Updated dependencies [[`be181b8`](https://github.com/greydragon888/real-router/commit/be181b876a28627aaac4d14f2ba3b4332f1623c8)]:
  - @real-router/core@0.130.0

## 0.17.9

### Patch Changes

- [#2220](https://github.com/greydragon888/real-router/pull/2220) [`33e5ace`](https://github.com/greydragon888/real-router/commit/33e5ace362f3c719b33a0ce8c522f763abcfa567) Thanks [@greydragon888](https://github.com/greydragon888)! - the option validators judge a bag by its prototype ([#2217](https://github.com/greydragon888/real-router/issues/2217))

  `validateLimits` and `validateDefaultBag` asked `value.constructor !== Object`.
  That walks the VALUE's own chain, so `Object.create(null)` answers `undefined`
  and was refused — along with a literal demoted through
  `Object.setPrototypeOf(x, null)` — while every other site in the tree accepts
  both. A bag with no prototype at all is the most conformant shape
  `packages/core/CLAUDE.md` › Supported Input Shapes admits.

  Both now test the prototype pair, through an intrinsic captured at module load
  beside the three this file already captured ([#1971](https://github.com/greydragon888/real-router/issues/1971)). The previous form resolved
  `constructor` through the writable `Object.prototype.constructor` and compared
  against the live global.

  ⚠ **No behaviour change reaches an application, and that is measured rather than
  claimed.** `validateOptions` has one non-test caller — the plugin's own
  retrospective pass over `ctx.getOptions()`, which is core's COPY of the options;
  core itself never calls it. A router constructed with a null-prototype
  `defaultParams` and `limits` installs the plugin without a throw both before and
  after. The shapes that start passing were unreachable through the only door.
  What changes is that the predicate stops being wrong for the day a door hands it
  a bag the caller still owns.

  `option-bag-prototype-2217` pins the pair on the functions rather than the door,
  for the same reason, and `prototype-term-authority-2197`'s third-spelling
  backlog empties.

## 0.17.8

### Patch Changes

- Updated dependencies [[`8266141`](https://github.com/greydragon888/real-router/commit/8266141e61597bf4cd83ba7d6c38a0f11db31c1c)]:
  - @real-router/core@0.129.0

## 0.17.7

### Patch Changes

- Updated dependencies [[`5ea7504`](https://github.com/greydragon888/real-router/commit/5ea75040d87450269f7990dd1f5bcfcff26b59ff)]:
  - @real-router/core@0.128.0

## 0.17.6

### Patch Changes

- Updated dependencies [[`2cf4754`](https://github.com/greydragon888/real-router/commit/2cf4754458284abf5b89be09f88ecf55b5c31ae9)]:
  - @real-router/core@0.127.0

## 0.17.5

### Patch Changes

- [#2177](https://github.com/greydragon888/real-router/pull/2177) [`9bd880f`](https://github.com/greydragon888/real-router/commit/9bd880f14bdbfd15573f1f5ffd769303fe91eea9) Thanks [@greydragon888](https://github.com/greydragon888)! - `isActiveRoute` judges the path bag by shape, and stops walking its values ([#2134](https://github.com/greydragon888/real-router/issues/2134))

  This door returns a boolean and ships nothing out of the bag, so there is no
  shipped value for a judged one to disagree with. What the value walk bought here
  was a call into the application's accessors on a door where bare core makes
  none: an inactive link — most links on a page — reads the bag zero times without
  this plugin and once with it, on every render.

  Measured across fourteen inputs on both arms of the predicate, the plugin now
  answers exactly what bare core answers, with exactly as many reads: 0 on an
  inactive link, 1 on an active one, 1 on a forwarding route.

  ⚠ A bag this plugin used to REFUSE at this door now gets an answer instead: a
  `Symbol`, a function, a `BigInt` or a cyclic value in the bag. The answer is
  bare core's own and is not weakened by the change — a declared param whose value
  the active state cannot hold still answers `false`, and an undeclared key is
  ignored whatever its value, exactly as a plain `{ junk: "x" }` always has been.

  ⚠ The diagnostic is not lost, it moves to the door that READS the bag. The same
  object still throws from `canNavigateTo` and `buildPath`, which an adapter's
  `<Link>` calls on the same render as this predicate.

  ⚠ The sibling predicate `canNavigateTo` keeps its value walk, and the two are
  not required to agree. They already did not: a control character in a param
  makes `canNavigateTo` throw while this door answers `false`, and a throwing
  accessor does the reverse. What each door does with the bag is the difference —
  one builds a path out of it, the other compares it.

- [#2177](https://github.com/greydragon888/real-router/pull/2177) [`9bd880f`](https://github.com/greydragon888/real-router/commit/9bd880f14bdbfd15573f1f5ffd769303fe91eea9) Thanks [@greydragon888](https://github.com/greydragon888)! - Params validation splits into a shape half and a value half ([#2134](https://github.com/greydragon888/real-router/issues/2134))

  `validateParams` used to walk the caller's bag twice — once for the value
  messages and once inside the `isParams` type guard — ahead of core's own read.
  Every one of those walks is a call into application code, and the values they
  judged were not the values core shipped.

  The two halves now run on two different objects, because they belong to two
  different objects. `validateParamsShape` judges the SHAPE on the caller's own
  value, before core copies: a copy of anything is a plain object, so `"abc"`
  would arrive as `{0:"a",1:"b",2:"c"}` and a class instance without its
  prototype — judged after the copy, every shape this refuses would be laundered
  into an acceptable one. `validateParams` then judges the VALUES on core's copy,
  which is the object the URL is built from.

  Measured across the four façade doors that take a path bag: `buildPath` 3 reads
  of the caller's bag → 1, `navigate` 4 → 1, `canNavigateTo` 3 → 1. The remaining
  read is core's own, and it is the one that ships.

  ⚠ `isActiveRoute` is unchanged and still reads once more than bare core, which
  reads nothing at all when the link is inactive. Closing that row is a separate
  decision: the door ships no value, so the fix is not a copy.

- Updated dependencies [[`9bd880f`](https://github.com/greydragon888/real-router/commit/9bd880f14bdbfd15573f1f5ffd769303fe91eea9), [`9bd880f`](https://github.com/greydragon888/real-router/commit/9bd880f14bdbfd15573f1f5ffd769303fe91eea9)]:
  - @real-router/core@0.126.9

## 0.17.4

### Patch Changes

- [#2175](https://github.com/greydragon888/real-router/pull/2175) [`9d0db0a`](https://github.com/greydragon888/real-router/commit/9d0db0a37b32ab8d06da5bbe5874d14b9fccb77d) Thanks [@greydragon888](https://github.com/greydragon888)! - Reports a defaults bag mutated after `createRouter()`, which core cannot ([#2148](https://github.com/greydragon888/real-router/issues/2148))

  Core copies `defaultParams` and `defaultSearch` at construction ([#2171](https://github.com/greydragon888/real-router/issues/2171)), so an
  application that mutates one afterwards keeps running and simply stops having any
  effect — no throw, no warning, no type error. Core stays silent by decision: it
  is the layer that degrades, and this is the layer that reports
  (`packages/core/CLAUDE.md` › Supported Input Shapes).

  Reported once per slot, on the first `navigateToDefault()` after the mutation:

  > mutating `defaultParams` after createRouter() no longer affects routing — the
  > router copied it at construction. Use the callback form
  > (`defaultParams: () => ({ … })`), which is resolved at the point of use.

  The replacement it names is not a workaround: both slots already accept a
  callback, resolved at the point of use, so an application that wants a live value
  has a supported mechanism.

  ⚠ The comparison baseline is the bag AS THE APPLICATION HANDED IT, snapshotted at
  install — never core's adopted copy. That copy is normalised, with an own
  `__proto__` dropped on the way in ([#1957](https://github.com/greydragon888/real-router/issues/1957)), so comparing against it reports a bag
  nobody touched: a `JSON.parse`-shaped config would be told it mutated before the
  application did anything.

  The check runs on the one door that reads these slots, so an application that
  never calls `navigateToDefault()` is never charged for it, and a bag the
  application has since dropped reports nothing — there is no mutation left to
  make.

- Updated dependencies [[`9d0db0a`](https://github.com/greydragon888/real-router/commit/9d0db0a37b32ab8d06da5bbe5874d14b9fccb77d)]:
  - @real-router/core@0.126.8

## 0.17.3

### Patch Changes

- Updated dependencies [[`48ac003`](https://github.com/greydragon888/real-router/commit/48ac0035f14e7ba8ddf073b96d6df9c2acfe90fd)]:
  - @real-router/core@0.126.0

## 0.17.2

### Patch Changes

- Updated dependencies [[`b34ff6c`](https://github.com/greydragon888/real-router/commit/b34ff6cb71fea684105f69839c653e369a0aa6a0)]:
  - @real-router/core@0.125.0

## 0.17.1

### Patch Changes

- Updated dependencies [[`a859a82`](https://github.com/greydragon888/real-router/commit/a859a82b900124f6ade96e32056a7b9f5828b848)]:
  - @real-router/core@0.124.0

## 0.17.0

### Minor Changes

- [#2093](https://github.com/greydragon888/real-router/pull/2093) [`0fd94e5`](https://github.com/greydragon888/real-router/commit/0fd94e56611b763280b277063171f57c93b4fc73) Thanks [@greydragon888](https://github.com/greydragon888)! - Drop the hand-written mirror of core's interceptable set ([#2088](https://github.com/greydragon888/real-router/issues/2088))

  `validateAddInterceptorArgs` kept its own `["start", "buildPath", "forwardState"]`
  list, correct but anchored to nothing — core had no runtime authority for the set,
  only a type the plugin cannot consult. Core now refuses an unknown method and a
  non-function interceptor itself, from the object its wrappers are named from, so
  the mirror is dead code and goes, along with the member it implemented on
  `RouterValidator`.

  The message a plugin author sees is unchanged for a string method name; core
  publishes it now.

### Patch Changes

- Updated dependencies [[`0fd94e5`](https://github.com/greydragon888/real-router/commit/0fd94e56611b763280b277063171f57c93b4fc73)]:
  - @real-router/core@0.123.0

## 0.16.4

### Patch Changes

- Updated dependencies [[`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2), [`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2)]:
  - @real-router/core@0.122.0

## 0.16.3

### Patch Changes

- Updated dependencies [[`1cff33c`](https://github.com/greydragon888/real-router/commit/1cff33cee5656c264a02ded60a895909d837166f)]:
  - @real-router/core@0.121.0

## 0.16.2

### Patch Changes

- Updated dependencies [[`b35222d`](https://github.com/greydragon888/real-router/commit/b35222d062fad5b17c1939f64c685ac7ace27931)]:
  - @real-router/core@0.120.0

## 0.16.1

### Patch Changes

- [#2056](https://github.com/greydragon888/real-router/pull/2056) [`e4ab941`](https://github.com/greydragon888/real-router/commit/e4ab9411344b86996f069e2186a8c9a10303f54a) Thanks [@greydragon888](https://github.com/greydragon888)! - Core's limit defaults are mirrored once, and the mirror is pinned ([#1879](https://github.com/greydragon888/real-router/issues/1879))

  The plugin re-derived core's `DEFAULT_LIMITS` as eight literals across five
  files. The values agreed, so nothing was broken — but measured on the pre-fix
  tree, mutating one of the plugin's eight literals reddened **nothing** at four of
  them, and mutating one of core's five defaults reddened nothing for
  `warnListeners` and `maxLifecycleHandlers`.

  All eight now read `CORE_LIMIT_DEFAULTS` from `helpers.ts`, and
  `limit-defaults-authority-1879.test.ts` pins it against what core **enforces** —
  the resolved bag on a router built with no `limits` — rather than against core's
  source text. Every drift direction reds it: each of core's five values, the
  plugin's table, a member added or dropped from it, and a literal re-inlined at
  any of the eight call sites.

  Types now come from core wherever core publishes them: `LimitsConfig` keys the
  range table in `validators/options.ts`, `ForwardToCallback` is imported by
  `validators/routes.ts`, and `EventName` / `EventMethodMap` are re-exported from
  `validators/eventBus.ts` so the rest of the plugin keeps naming them there. All
  three were local copies carrying the comment _"@real-router/types is not a direct
  dependency of this package"_ — `@real-router/core` is one, and publishes all
  three. `RouteConfigLike` stays hand-written: `forwardMap` appears nowhere in
  `@real-router/core/types`.

  ⚑ Keying the range table by core's own interface is not tidiness. A limit core
  adds and that table does not was not an unvalidated limit — `validateLimits`
  rejected it as `unknown limit`, refusing a legitimate option. That is the
  `plugin ⊇ core` false-reject of [#1224](https://github.com/greydragon888/real-router/issues/1224) / [#1225](https://github.com/greydragon888/real-router/issues/1225), and it is now a TS2741 at the
  table instead.

  No behaviour change: the values are the same, `src/index.ts` is untouched, and
  core keeps `DEFAULT_LIMITS` internal.

## 0.16.0

### Minor Changes

- [#2052](https://github.com/greydragon888/real-router/pull/2052) [`9553b9f`](https://github.com/greydragon888/real-router/commit/9553b9f879e4a7d6535b2243bc8e9fbbbc41a9b1) Thanks [@greydragon888](https://github.com/greydragon888)! - The query channel gets a shape validator ([#1972](https://github.com/greydragon888/real-router/issues/1972))

  `validateSearch` is the twin `validateParams` never had. Measured with the plugin
  installed, before:

  ```
  buildPath("h", { id: "1" }, "str")   ->  /h/1?0=s&1=t&2=r
  navigate("h", { id: "2" }, "str")    ->  resolves, state.search = {"0":"s","1":"t","2":"r"}
  makeState("h", { id: "1" }, "str")   ->  hands a plugin the same corrupted state
  isActiveRoute("h", { id: "1" }, "str") -> answers, silently

  CONTROL, the same junk one channel over:
  navigate("h", "str")                 ->  throws "params must be a plain object"
  ```

  ⚑ Shape only, and deliberately not the value inspection its path twin runs. A
  query value is printed with `String()` and round-trips through the URL, so the
  Symbol / BigInt / control-character rules that make a PATH segment
  unrepresentable do not transfer. What was missing is that nothing asked whether
  the bag was a bag.

- [#2052](https://github.com/greydragon888/real-router/pull/2052) [`9553b9f`](https://github.com/greydragon888/real-router/commit/9553b9f879e4a7d6535b2243bc8e9fbbbc41a9b1) Thanks [@greydragon888](https://github.com/greydragon888)! - Structural-field type checks cover every field at every registration door ([#1787](https://github.com/greydragon888/real-router/issues/1787))

  `defaultSearch` was unknown to this package entirely — no check on any of the
  four doors — and `forwardTo` was type-checked at `update` but not at `add` /
  `replace`, where a number fell through the async branch's `typeof` test and out
  the other side. A string `defaultSearch` therefore spread character by character
  into the query channel on every navigation and every `buildPath`, with the
  plugin installed.

  Closed: the `defaultSearch` row at all four doors, `forwardTo`'s type at
  `add` / `replace`, and `canActivate` / `canDeactivate` at `update` — the last
  because `RouteConfigUpdate` declares them as `GuardFnFactory | null`, with no
  boolean, unlike `addActivateGuard` whose handler may be one.

  ⚠ **The acceptance criterion is a CLASSIFICATION, not "zero accepts", and the
  new test derives it.** Over 7 fields × 4 doors × 6 junk values, measured twice
  per cell (bare core as the control, then with the plugin), 168 cells fall into
  four outcomes: refused by core, refused by this plugin, type-VALID, or
  structurally unreachable. Only a fifth would be a defect — admitted by both
  while the caller's own value sits in the store, inspectable — and there are none.

  Two mechanisms put a cell out of reach, and the test measures both rather than
  listing them: core drops a falsy structural field before anything is stored, and
  wraps a codec in a closure so the slot holds a function whatever was passed. In
  both cases the value this package would judge no longer exists by the time it
  installs, because it installs through `usePlugin` — after construction.

  ⚑ `forwardTo: ""` is classified **valid**, not fixed. It is a `string`, so
  refusing it is a semantic rule rather than a type one, and core already drops it
  at registration ([#1797](https://github.com/greydragon888/real-router/issues/1797)).

  Also here, because it is why the gap existed: `LocalRouteConfig` — this package's
  hand-written mirror of core's `RouteConfig` — was short by the same slot, so
  `defaultSearch` was invisible to the retrospective pass at the type level too.
  Adding a slot in core still reds nothing here; the coverage test is what notices.

  `validateUpdateRoutePropertyTypes` now takes a record instead of seven
  positional `unknown`s, where a transposition compiled fine.

### Patch Changes

- Updated dependencies [[`9553b9f`](https://github.com/greydragon888/real-router/commit/9553b9f879e4a7d6535b2243bc8e9fbbbc41a9b1)]:
  - @real-router/core@0.119.0

## 0.15.2

> ⚠ **Never published** — there is no `0.15.2` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.16.0**.

### Patch Changes

- Updated dependencies [[`c6aff93`](https://github.com/greydragon888/real-router/commit/c6aff93137d7833df2adec104790187ff2d19399)]:
  - @real-router/core@0.118.0

## 0.15.1

### Patch Changes

- [#2048](https://github.com/greydragon888/real-router/pull/2048) [`505ec29`](https://github.com/greydragon888/real-router/commit/505ec29c62b5bb80492378e3d12cd89556a6226f) Thanks [@greydragon888](https://github.com/greydragon888)! - The event-name set is derived from core's `events`, not hand-written ([#1888](https://github.com/greydragon888/real-router/issues/1888))

  `validateEventName` held its own array of the seven names with a comment calling
  it the sole owner, because core neither declared a set nor enforced membership.
  Core does both now, so the copy is exactly the shape that drifts from the
  emitter it describes. It is built from `Object.values(events)` — captured at
  module load, per this package's own intrinsic discipline.

  Only the MESSAGE is still written twice, and `bare-core-message-parity` gained a
  cell that compares the two wordings byte for byte.

- Updated dependencies [[`505ec29`](https://github.com/greydragon888/real-router/commit/505ec29c62b5bb80492378e3d12cd89556a6226f)]:
  - @real-router/core@0.117.0

## 0.15.0

### Minor Changes

- [#2044](https://github.com/greydragon888/real-router/pull/2044) [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e) Thanks [@greydragon888](https://github.com/greydragon888)! - A `RouterError` this package throws is frozen ([#1964](https://github.com/greydragon888/real-router/issues/1964))

  Aligns with core, where every thrown `RouterError` has been frozen since [#1960](https://github.com/greydragon888/real-router/issues/1960).
  Measured on the `onTransitionError` channel: ONE instance is handed to every
  plugin hook of a dispatch, so an in-place write by one rewrites what the next one
  reads — and a consumer catching an error could not tell which package produced
  the shape it got.

  **Behaviour change:** annotating a caught `RouterError` from this package (`err.appCode = 1`)
  now throws, as it already does for core’s. Swept across the repository before shipping —
  no test or source annotates one.

### Patch Changes

- Updated dependencies [[`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e)]:
  - @real-router/core@0.116.0

## 0.14.3

### Patch Changes

- Updated dependencies [[`9134481`](https://github.com/greydragon888/real-router/commit/913448155c181b6f712a9e9d0da4b949d80703a4)]:
  - @real-router/core@0.115.0

## 0.14.2

### Patch Changes

- Updated dependencies [[`fda4b60`](https://github.com/greydragon888/real-router/commit/fda4b60c0fe87b03d45d9058af150ae55d250a4c)]:
  - @real-router/core@0.114.0

## 0.14.1

### Patch Changes

- Updated dependencies [[`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493)]:
  - @real-router/core@0.113.0

## 0.14.0

### Minor Changes

- [#2036](https://github.com/greydragon888/real-router/pull/2036) [`96d0400`](https://github.com/greydragon888/real-router/commit/96d0400d823c3aed9d9afc0044ebee663b8669bb) Thanks [@greydragon888](https://github.com/greydragon888)! - Drop the `spatParams` reads from route validation ([#1997](https://github.com/greydragon888/real-router/issues/1997))

  `ParamMeta.spatParams` is gone from core. The retrospective and `forwardTo`
  validators each collected a route's required params into a `Set` from
  `urlParams` and then from `spatParams`; a splat's name is already in
  `urlParams`, so the second loop added nothing. No validation outcome changes.

### Patch Changes

- Updated dependencies [[`96d0400`](https://github.com/greydragon888/real-router/commit/96d0400d823c3aed9d9afc0044ebee663b8669bb)]:
  - @real-router/core@0.112.0

## 0.13.32

### Patch Changes

- Updated dependencies [[`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6)]:
  - @real-router/core@0.111.0

## 0.13.31

### Patch Changes

- Updated dependencies [[`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc)]:
  - @real-router/core@0.110.0

## 0.13.30

### Patch Changes

- [#1995](https://github.com/greydragon888/real-router/pull/1995) [`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195) Thanks [@greydragon888](https://github.com/greydragon888)! - The state-guard twin captures its deciding intrinsics ([#1971](https://github.com/greydragon888/real-router/issues/1971))

  `type-guards/guards/params.ts` is one half of a byte-identical pair with
  `shared/browser-env/state-guard.ts` (`scripts/twin-lockstep.test.mjs` compares
  `isPlainContainer`, `pushChildren` and `isParamsUnsafe` among others). The
  shared half was capturing its intrinsics as part of [#1971](https://github.com/greydragon888/real-router/issues/1971), and a capture on
  one side only would leave one twin reading the live global while the other reads
  its saved copy — so the same transformation was applied to both from one source.

  The three captures are compared by the lockstep registry rather than exempted
  from it, which is what makes "identical bodies" mean "identical behaviour".

  ⚠ **What capture does NOT buy**, stated because the doctrine states it: it
  narrows the window from "any time after boot" to "before the module loads". A
  shim evaluated ahead of the module still wins ([#1798](https://github.com/greydragon888/real-router/issues/1798)).
  This is robustness against polyfills, RUM/APM instrumentation, browser extensions
  and test doubles — not a security boundary, since re-pointing `Object.keys`
  already requires script execution.

  No behaviour change in a healthy environment: an intrinsic nobody touched answers
  the same either way.

  ⚑ Its own validators were swept in the same pass — **18** further reads across
  six files, including `retrospective.ts`, where `Object.keys` and
  `Object.getOwnPropertyDescriptor` form the walk-and-check pair core documents as
  having to answer about the same property set: with `keys` re-pointed the loop is
  empty and the getter check approves a dependency bag it exists to refuse. And
  `dependencies.ts` was reading `Object.keys(...).length` for the dependency-limit
  count while already capturing `keys` three lines above — re-point it and the
  limit stops limiting.

- Updated dependencies [[`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195)]:
  - @real-router/core@0.109.2

## 0.13.29

### Patch Changes

- Updated dependencies [[`1ff2fc2`](https://github.com/greydragon888/real-router/commit/1ff2fc24ec85219c894e3886a85808180211ce49)]:
  - @real-router/core@0.109.0

## 0.13.28

### Patch Changes

- Updated dependencies [[`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7)]:
  - @real-router/core@0.108.0

## 0.13.27

### Patch Changes

- Updated dependencies [[`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60), [`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60)]:
  - @real-router/core@0.107.0

## 0.13.26

> ⚠ **Never published** — there is no `0.13.26` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.13.27**.

### Patch Changes

- Updated dependencies [[`7136e7f`](https://github.com/greydragon888/real-router/commit/7136e7f999560f8a617a7d6c2d1aa6c49c3f89fc)]:
  - @real-router/core@0.106.0

## 0.13.25

### Patch Changes

- Updated dependencies [[`5e7d2d8`](https://github.com/greydragon888/real-router/commit/5e7d2d8e4f2042af8d51797cac9b230437bae39e)]:
  - @real-router/core@0.105.0

## 0.13.24

### Patch Changes

- Updated dependencies [[`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4), [`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4)]:
  - @real-router/core@0.104.0

## 0.13.23

### Patch Changes

- Updated dependencies [[`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6), [`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6)]:
  - @real-router/core@0.103.0

## 0.13.22

### Patch Changes

- Updated dependencies [[`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038), [`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038)]:
  - @real-router/core@0.102.0

## 0.13.21

### Patch Changes

- Updated dependencies [[`7f24406`](https://github.com/greydragon888/real-router/commit/7f24406ac163810e616bf6fa0960478af2fea10b)]:
  - @real-router/core@0.101.0

## 0.13.20

### Patch Changes

- [#1905](https://github.com/greydragon888/real-router/pull/1905) [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855) Thanks [@greydragon888](https://github.com/greydragon888)! - Registering routes no longer throws because of a route name the application also defined ([#1852](https://github.com/greydragon888/real-router/issues/1852))

  `validateForwardTo` builds a combined forward map keyed by ROUTE NAME with
  `dst[from] = to`, into a plain `{ ...existing }`. That is `[[Set]]`, so an
  accessor on `Object.prototype` under a route's own name took the write and threw
  out of the validator — measured, `getRoutesApi(router).add([...])` threw and the
  routes were never registered at all. The validator becoming the failure it exists
  to report.

  The write goes through `putField` from `@real-router/core/utils`.

  Part of [#1901](https://github.com/greydragon888/real-router/issues/1901).

- Updated dependencies [[`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855)]:
  - @real-router/core@0.100.0

## 0.13.19

### Patch Changes

- Updated dependencies [[`e093c82`](https://github.com/greydragon888/real-router/commit/e093c82931ab92ae0651b482e52d12e797265966)]:
  - @real-router/core@0.99.0

## 0.13.18

### Patch Changes

- [#1887](https://github.com/greydragon888/real-router/pull/1887) [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2) Thanks [@greydragon888](https://github.com/greydragon888)! - docs: `validateResolvedDefaultRoute` runs on `navigateToDefault()` only ([#1876](https://github.com/greydragon888/real-router/issues/1876))

  The JSDoc on `validateResolvedDefaultRoute` said the resolver runs "on every
  `navigateToDefault()` / `start()` fallback". There is no such fallback:
  measured, `start()` consults `defaultRoute` **zero** times — for an empty path,
  an unmatched path and `/` alike, in both `allowNotFound` modes. An unmatched
  start raises `ROUTE_NOT_FOUND`, or commits `UNKNOWN_ROUTE` under
  `allowNotFound: true`.

  No behaviour change; the symbol is internal to the plugin. A `patch` changeset
  because `.changeset/README.md` requires one for any change to a public
  package's source, comment-only edits included.

- Updated dependencies [[`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2)]:
  - @real-router/core@0.98.0

## 0.13.17

### Patch Changes

- [#1885](https://github.com/greydragon888/real-router/pull/1885) [`6c1781a`](https://github.com/greydragon888/real-router/commit/6c1781a03d13f279038a04b56f56a16eee812f0d) Thanks [@greydragon888](https://github.com/greydragon888)! - fix: catch a `NaN` limit in `validateDependenciesStructure` ([#1875](https://github.com/greydragon888/real-router/issues/1875))

  `validateDependenciesStructure` tested each limit with `typeof !== "number"`.
  That predicate was written when the router handed the plugin the caller's raw
  value, so a limit spelled `undefined`, `"abc"` or `{}` was caught by it.

  Core now coerces `limits` once at construction, which means every value in that
  store is `typeof "number"` before the plugin ever sees it — and `Number(x)` for
  each of those inputs is `NaN`, which is a number. The check therefore stopped
  diagnosing the exact population it existed for: measured, a router built with
  `{ limits: { maxListeners: undefined } }` was refused at install before the
  coercion moved upstream and installed clean after it.

  The check is now `Number.isInteger`, which lands both mirrors on one predicate —
  `validateLimitValue` already used it on the neighbouring path. The thrown
  message reads `must be an integer, got NaN` where it previously read
  `must be a number, got undefined`.

  ⚠ `Number.isInteger` is strictly stronger than `typeof === "number"`: it also
  rejects `±Infinity` and any float. **No install outcome changes for those** —
  `validateLimitValue` already refused them a few lines later, so `Infinity` as a
  spelling of "no cap" was never installable with this plugin. What changes is
  which of the two mirrors speaks first, and therefore the message: for a
  non-integer numeric limit you now get
  `[validation-plugin] validateDependenciesStructure: deps.limits.<name> …`
  instead of `[router.constructor (retrospective)] limit "<name>" …`. For roughly
  a dozen other shapes the flip runs the other way and the message improves. If
  you match on these strings, they moved.

  **Who is affected:** anyone whose config can produce a non-integer limit — a bag
  from `JSON.parse`, an environment variable, or a value assembled at runtime.
  What returns is the plugin's refusal at install for the `NaN` half.

  ⚠ The router's own behaviour is unchanged for `NaN` specifically (`NaN` and
  `undefined` both compare false, so neither caps). It is **not** unchanged for
  the whole population named above: `null`, `""`, `false` and `[]` used to make
  every `subscribe()` throw on bare core and now mean "no cap" — that half is the
  core change, described in its own changeset.

- Updated dependencies [[`6c1781a`](https://github.com/greydragon888/real-router/commit/6c1781a03d13f279038a04b56f56a16eee812f0d)]:
  - @real-router/core@0.97.3

## 0.13.16

### Patch Changes

- [#1864](https://github.com/greydragon888/real-router/pull/1864) [`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(validation-plugin): the dependency validators refused two shapes core accepts ([#1858](https://github.com/greydragon888/real-router/issues/1858), [#1799](https://github.com/greydragon888/real-router/issues/1799))

  `validateDependenciesObject` and `validateCloneArgs` judged "is this a plain
  object?" by reading `deps.constructor` — the spelling core replaced in [#1858](https://github.com/greydragon888/real-router/issues/1858)
  because it reads a key the caller owns. While these two copies lagged, an
  application running this plugin got a **false reject** on exactly the shapes core
  had just widened: `setDependencies` and `cloneRouter`'s override bag both threw
  on a bag carrying a `constructor` key, which is the [#1858](https://github.com/greydragon888/real-router/issues/1858) defect itself, on a
  different door. A null-prototype bag was refused here and accepted by core.

  This plugin's contract is `plugin ⊇ core` — diagnose more, never refuse what core
  accepts — so a stale mirror is a defect even when the newer half is the one that
  moved. Both now ask the prototype, through a shared `isPlainBag`.

  Their key walks move from `for…in` + `getOwnPropertyDescriptor` to `Object.keys`
  for the same reason core's did ([#1799](https://github.com/greydragon888/real-router/issues/1799)): the two answer about different property
  sets, so the loop iterated exactly the names it could not judge, and on a Proxy
  they disagree about ownership outright.

  The four intrinsics these validators depend on are captured at module load,
  matching `core/src/guards.ts`.

- Updated dependencies [[`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759), [`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759)]:
  - @real-router/core@0.97.0

## 0.13.15

### Patch Changes

- Updated dependencies [[`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c)]:
  - @real-router/core@0.96.0

## 0.13.14

### Patch Changes

- Updated dependencies [[`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93)]:
  - @real-router/core@0.95.0

## 0.13.13

### Patch Changes

- Updated dependencies [[`38d4059`](https://github.com/greydragon888/real-router/commit/38d40595953c5bb09e4158f28ca3e821ed93e3f8)]:
  - @real-router/core@0.94.0

## 0.13.12

### Patch Changes

- Updated dependencies [[`52c8108`](https://github.com/greydragon888/real-router/commit/52c81087cb09adcca8951ca6d06e2aa18336b1c2)]:
  - @real-router/core@0.93.0

## 0.13.11

### Patch Changes

- Updated dependencies [[`11f22b1`](https://github.com/greydragon888/real-router/commit/11f22b1d161b8d3c1bc8a676f0e01cbdeb2febc7)]:
  - @real-router/core@0.92.0

## 0.13.10

### Patch Changes

- [#1765](https://github.com/greydragon888/real-router/pull/1765) [`69beff3`](https://github.com/greydragon888/real-router/commit/69beff3f6b2c0f4348a71366be113ea2a05c5936) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(validation-plugin): retire the retrospective dotted-name check — bare core owns the rule now ([#1763](https://github.com/greydragon888/real-router/issues/1763))

  `validateExistingRoutes` rejected a flat dotted route name on the constructor's initial routes. [#1194](https://github.com/greydragon888/real-router/issues/1194) added it for a real hole: `add()` and `replace()` rejected the spelling while the constructor did not, so `createRouter([{ name: "a.c" }])` plus this plugin slipped one past validation into a name-vs-URL split-brain.

  [#1763](https://github.com/greydragon888/real-router/issues/1763) moved that rule to where it belongs — bare core refuses the spelling at registration, with this exact message — so `createRouter` throws before a plugin exists and nothing dotted can reach the retrospective pass. The check was measurably **unreachable**, not defence in depth: `store.definitions` is derived from the tree, whose nested children carry bare names by construction, and its line was the only one in the package without coverage once core began refusing.

  No behaviour change for any caller: the same input still throws, with the same message, one step earlier.

- Updated dependencies [[`69beff3`](https://github.com/greydragon888/real-router/commit/69beff3f6b2c0f4348a71366be113ea2a05c5936)]:
  - @real-router/core@0.91.0

## 0.13.9

### Patch Changes

- Updated dependencies [[`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a)]:
  - @real-router/core@0.90.0

## 0.13.8

### Patch Changes

- Updated dependencies [[`76a4dfb`](https://github.com/greydragon888/real-router/commit/76a4dfb4337bfc46a24ac0aac45819484d171992)]:
  - @real-router/core@0.89.0

## 0.13.7

### Patch Changes

- Updated dependencies [[`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161)]:
  - @real-router/core@0.88.0

## 0.13.6

### Patch Changes

- Updated dependencies [[`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084)]:
  - @real-router/core@0.87.0

## 0.13.5

### Patch Changes

- Updated dependencies [[`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a)]:
  - @real-router/core@0.86.0

## 0.13.4

### Patch Changes

- Updated dependencies [[`9df8c95`](https://github.com/greydragon888/real-router/commit/9df8c95d243a56c548be367390513400585e2e6b)]:
  - @real-router/core@0.85.0

## 0.13.3

### Patch Changes

- [#1622](https://github.com/greydragon888/real-router/pull/1622) [`2f3432c`](https://github.com/greydragon888/real-router/commit/2f3432cc1792208ebe85b80e75aa50b0db51ee3e) Thanks [@greydragon888](https://github.com/greydragon888)! - Make `validationPlugin()` generic over the router's dependency map ([#1621](https://github.com/greydragon888/real-router/issues/1621))

  The factory returned `PluginFactory` with the `DefaultDependencies` (= `object`)
  default. `keyof object` is `never`, so `getDependency` was typed
  `(key: never) => never`, and TypeScript 7 — which performs a variance check
  TypeScript 6 skipped — refuses to assign that where `PluginFactory<D>` is
  expected for any `D` with an index signature. Consumers on `typescript@7` (now
  `latest`) typing their dependencies as `Record<string, T>` could not register the
  plugin at all: `router.usePlugin(validationPlugin())` failed with TS2345.

  `validationPlugin<D>()` now carries the caller's map, inferred from the router in
  the usual case. No runtime change, and no source change is required — the type
  parameter defaults exactly as before.

## 0.13.2

### Patch Changes

- Updated dependencies [[`f8ae8a6`](https://github.com/greydragon888/real-router/commit/f8ae8a6b34e587180dcdcfb0a21c5387309325f5)]:
  - @real-router/core@0.84.0

## 0.13.1

### Patch Changes

- Updated dependencies [[`585f435`](https://github.com/greydragon888/real-router/commit/585f4358d1beec9dccae8688d3878f5d589fad89)]:
  - @real-router/core@0.83.0

## 0.13.0

### Minor Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Report a query key the active `queryParamsMode` drops ([#1575](https://github.com/greydragon888/real-router/issues/1575))

  Core's mode gate is always-on and SILENT: a query key the active
  `queryParamsMode` will not print never enters `state.search`, so the two
  channels of one state can no longer disagree. The drop is correct, and
  invisible — which is exactly the always-on-fixes / opt-in-diagnoses split the
  channel guard already follows.

  New `state.reportDroppedQueryKey` hook, called by core from the drop itself (so
  the report can never disagree with what was actually dropped) and de-duplicated
  per route+key — the gate runs on every navigation and every `matchPath`, so an
  un-deduped warning would flood a dev console the moment a route is revisited.

  One message covers both ways to hit it, because core cannot tell them apart at
  the drop and a guess would be worse than the plain fact:

  - a caller passing a key the route never declared with `?name`;
  - a `defaultSearch` entry for such a key — **dead config** under `default` /
    `strict`, since the default is dropped along with the key. This is the side
    edge worth naming out loud: nothing the caller wrote is wrong, the route
    config simply cannot take effect.

  Warn, never throw: `queryParamsMode` is a serialization option, not an error
  policy — promoting it to one would give three behaviours for a single rule.

### Patch Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Accept and validate the new `defaultSearch` router option ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  Without this the plugin rejects the option core just gained —
  `Unknown option: "defaultSearch"` — so the two must ship together.

  `validateDefaultParams` is generalised into `validateDefaultBag`, parameterised
  by the option name and called once per channel, rather than copied: one rule for
  both, so the two option channels cannot drift into accepting different shapes
  for the same kind of value. The thrown message still names the option that was
  actually wrong, which is pinned by a test.

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Key the diagnostic de-dup caches per router, not per process ([#1583](https://github.com/greydragon888/real-router/issues/1583))

  Both diagnostics (`reportDroppedQueryKey` [#1575](https://github.com/greydragon888/real-router/issues/1575), `reportUndeclaredParamKey`
  [#1579](https://github.com/greydragon888/real-router/issues/1579)) de-duplicated their warnings in a module-level `Set` — one per PROCESS,
  shared by every router in it. Every consequence pointed the wrong way for a
  dev-time signal:

  - a second router never warned for a `route + key` the first had reported,
    including a `cloneRouter` per-request clone: under SSR/SSG the diagnostic
    fired for request [#1](https://github.com/greydragon888/real-router/issues/1) and stayed silent for the life of the process;
  - `teardown()` did not clear it, so re-registering the plugin bought silence;
  - nothing evicted, so it grew without bound.

  The caches now live on the validator object, which `buildValidatorObject` builds
  once per registration — per-router lifetime, per-router isolation, collected with
  the router, and dropped by `teardown()` along with the validator. No new module
  state: a closure, not a `WeakMap`.

  The two `resetDroppedQueryKeyReports` / `resetUndeclaredParamKeyReports` exports
  are removed. They were internal (never re-exported from the package barrel) and
  existed only so the tests could work around the module scope — a test seam
  compensating for the design rather than the design being per-router.

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Warn when a param key is declared nowhere on the route ([#1579](https://github.com/greydragon888/real-router/issues/1579))

  `state.reportUndeclaredParamKey` implements core's new opt-in sink: a key the
  route names neither as a path slot nor with `?` stays in `state.params` but never
  reaches the URL, so the state cannot be rebuilt from its own `state.path`.

  De-duplicated per route + key, like the mode gate's diagnostic — this runs on
  every navigation, and an un-deduped warning would flood the console on a revisit.
  The message names the key and the route, states what happened, and offers the
  three ways out: declare it on the path, pass it through the `search` channel, or
  keep it deliberately as app-level data.

- Updated dependencies [[`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507)]:
  - @real-router/core@0.82.0

## 0.12.6

### Patch Changes

- Updated dependencies [[`4ded052`](https://github.com/greydragon888/real-router/commit/4ded052cea81388ea1085653a26631a83da119ca)]:
  - @real-router/core@0.81.0

## 0.12.5

### Patch Changes

- Updated dependencies [[`22e7d44`](https://github.com/greydragon888/real-router/commit/22e7d4441fbf5f70c55f50a8ab08615991a4d427)]:
  - @real-router/core@0.80.0

## 0.12.4

### Patch Changes

- Updated dependencies [[`9b7e541`](https://github.com/greydragon888/real-router/commit/9b7e541f12a2a65148a777eb57ed0212821ab1e0)]:
  - @real-router/core@0.79.0

## 0.12.3

### Patch Changes

- [#1521](https://github.com/greydragon888/real-router/pull/1521) [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122) Thanks [@greydragon888](https://github.com/greydragon888)! - Drop the `@real-router/logger` dependency ([#1520](https://github.com/greydragon888/real-router/issues/1520))

  The standalone `@real-router/logger` package was dissolved into `@real-router/core`. The
  plugin's threshold/overwrite validators now emit through the router's per-instance logger
  (injected via `ctx.logger` in `buildValidatorObject`) instead of the former process-global
  singleton, and `@real-router/logger` is removed from the plugin's dependencies. No public
  API or behavior change — the `RouterValidator` surface core calls into is unchanged.

- [#1521](https://github.com/greydragon888/real-router/pull/1521) [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122) Thanks [@greydragon888](https://github.com/greydragon888)! - Absorb the dissolved `type-guards` package into `src/type-guards/` ([#1520](https://github.com/greydragon888/real-router/issues/1520))

  The former private `type-guards` package was dissolved into its consumers. validation-plugin now owns the guards it used (`getTypeDescription`, `isString`, `isBoolean`, `isObjKey`, `isParams`, `isState`, `isNavigationOptions`, `validateRouteName`) as a local `src/type-guards/` subtree behind a barrel. Internal refactor — no public API or behaviour change.

- [#1521](https://github.com/greydragon888/real-router/pull/1521) [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122) Thanks [@greydragon888](https://github.com/greydragon888)! - Source types from `@real-router/core` (was the now-folded `@real-router/types`) ([#1520](https://github.com/greydragon888/real-router/issues/1520))

  Type imports move `@real-router/types` → `@real-router/core`, and the `StateContext`
  module augmentation retargets `declare module "@real-router/types"` → `"@real-router/core/types"`
  (wave-2 fold). Internal repackaging — no public API or runtime-behaviour change.

- Updated dependencies [[`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122)]:
  - @real-router/core@0.78.0

## 0.12.2

### Patch Changes

- Updated dependencies [[`9d1b1b7`](https://github.com/greydragon888/real-router/commit/9d1b1b77a85442cdb46a5ec9dea798a09f6c8243)]:
  - @real-router/core@0.77.0

## 0.12.1

### Patch Changes

- [#1473](https://github.com/greydragon888/real-router/pull/1473) [`814b202`](https://github.com/greydragon888/real-router/commit/814b20240e01b2b5e5ca707f9368f41bfc96159d) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix retrospective dependency-count off-by-one that broke cloneRouter at the limit ([#1225](https://github.com/greydragon888/real-router/issues/1225))

  The retrospective limits pass used `depCount >= maxDependencies`, but the live limiter (`validateDependencyCount`) counts **before** the insert — so a store may legally REACH exactly `maxDependencies`. Because the retrospective re-runs on `usePlugin` and on every `cloneRouter()`, it rejected a state it had itself allowed to be reached, making every SSR per-request clone of an at-limit base throw `RangeError`. Changed `>=` to `>` so an at-limit store passes and only a store that _strictly exceeds_ the limit throws; the message now reads "exceeds" instead of "reaches or exceeds".

## 0.12.0

### Minor Changes

- [#1471](https://github.com/greydragon888/real-router/pull/1471) [`943fa4e`](https://github.com/greydragon888/real-router/commit/943fa4efc26a68ad7b5d75d6a4a91ac485cdd10d) Thanks [@greydragon888](https://github.com/greydragon888)! - Add proactive listener-count threshold for `subscribe` / `addEventListener` ([#1188](https://github.com/greydragon888/real-router/issues/1188))

  Listeners were the only resource counter without an early-warning threshold: plugins, lifecycle handlers and dependencies each get a `warn@20% / error@50%` signal (`computeThresholds`), but the listener counter silently accumulated up to the core hard cap (`maxListeners`, default 10 000) before throwing a bare `Error`. The plugin now emits an actionable `[router.subscribe]` / `[router.addEventListener]` warn/error well before that cap, catching a listener leak (e.g. a missing `unsubscribe`, [#766](https://github.com/greydragon888/real-router/issues/766)) early. Core keeps its bare-`Error` hard cap as the structural backstop — this only adds the opt-in DX signal, restoring symmetry across all four resource counters.

### Patch Changes

- Updated dependencies [[`943fa4e`](https://github.com/greydragon888/real-router/commit/943fa4efc26a68ad7b5d75d6a4a91ac485cdd10d)]:
  - @real-router/core@0.76.0

## 0.11.0

### Minor Changes

- [#1443](https://github.com/greydragon888/real-router/pull/1443) [`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(validation-plugin): stop false-rejecting `add({ parent }) + forwardTo` to a param-carrying sibling ([#1224](https://github.com/greydragon888/real-router/issues/1224))

  `validateForwardToTargets` validated a parented batch "from the root": the forward
  source's available params omitted the parent's path params, so a forward to a
  target needing them (e.g. the parent's `:userId`) was rejected — while bare core
  accepts the same add and runs the forward. The validator now threads `parentName`
  (via the new `RouterValidator.routes.validateRoutes` argument), unions the
  parent's inherited params into the source's available params, and prefixes batch
  names with the parent for the batch-sibling exists-check. No tightening — only
  removal of a false rejection.

- [#1443](https://github.com/greydragon888/real-router/pull/1443) [`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc) Thanks [@greydragon888](https://github.com/greydragon888)! - refactor(validation-plugin): remove dead surface — `maxRoutes` phantom, `validateDependencyLimit` stub, orphaned `RouterValidator` wrappers ([#1226](https://github.com/greydragon888/real-router/issues/1226))

  Cleans up mirror-drift found in the wave-2 audit (item 4, the dup-name branch,
  already landed in [#1351](https://github.com/greydragon888/real-router/issues/1351)):

  - **`maxRoutes` phantom** — `checkRouteCountLimit` was unreachable (`LimitsConfig`
    has no `maxRoutes` key and `validateOptions` rejects it); removed the function
    and its white-box tests.
  - **`validateDependencyLimit` dead stub** — the empty wrapper and its orphaned impl
    are removed; the dependency-count limit is enforced by `validateDependencyCount`
    per new key.
  - **Orphaned `RouterValidator` wrappers** (post-[#960](https://github.com/greydragon888/real-router/issues/960)) — the six interface methods
    core never called are dropped from the validator object; every underlying
    file-scope impl stays (each is still called by the retrospective pass or another
    live validator). No behavior change — all removed surface was dead.

### Patch Changes

- Updated dependencies [[`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc), [`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc)]:
  - @real-router/core@0.75.0

## 0.10.7

### Patch Changes

- [#1359](https://github.com/greydragon888/real-router/pull/1359) [`88008ce`](https://github.com/greydragon888/real-router/commit/88008ce6118faee4e3b1c446e5fbdb9035633c1e) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove the unreachable retrospective duplicate-name check ([#1226](https://github.com/greydragon888/real-router/issues/1226))

  `validateExistingRoutes` (the retrospective pass run at `usePlugin()` time) carried a duplicate-name detection branch that became dead once bare core rejected duplicate names on every route-population entry point — `createRouter([...])` initial routes ([#1351](https://github.com/greydragon888/real-router/issues/1351)), `add()` (within-batch [#953](https://github.com/greydragon888/real-router/issues/953) plus the "already exists" guard for cross-batch collisions), and `replace()` ([#968](https://github.com/greydragon888/real-router/issues/968)). A built route store can no longer carry a duplicate for the retrospective pass to catch, so the branch was reachable only from white-box unit tests. Removed the branch and its two (identical) tests; core is now the sole authority for the name-uniqueness invariant. No observable behavior change.

- Updated dependencies [[`88008ce`](https://github.com/greydragon888/real-router/commit/88008ce6118faee4e3b1c446e5fbdb9035633c1e)]:
  - @real-router/core@0.74.2

## 0.10.6

### Patch Changes

- Updated dependencies [[`2e5bb3d`](https://github.com/greydragon888/real-router/commit/2e5bb3d6e26524745fd1539b56b64ed708a23910)]:
  - @real-router/core@0.74.0

## 0.10.5

### Patch Changes

- [#1344](https://github.com/greydragon888/real-router/pull/1344) [`55057b2`](https://github.com/greydragon888/real-router/commit/55057b26980674205bccf44d0bb59c8d492461e0) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(validation-plugin): reject flat dotted route names on the constructor's initial routes ([#1194](https://github.com/greydragon888/real-router/issues/1194))

  `add()`/`replace()` already reject a dotted route name (e.g. `{ name: "users.view" }`), but the plugin's retrospective pass (`validateExistingRoutes`, run on `usePlugin(validationPlugin())`) validated only name-is-string / path / duplicates — not the dot rule. So a validation-enabled app that declared a dotted name in `createRouter([...])` still slipped it past validation into a name-vs-URL split-brain (buildPath/matchPath disagree; the route mounts at the wrong URL). The retrospective pass now rejects a dotted `name` on the initial routes too, symmetric with `add()`/`replace()` — use a nested `children` array or the `{ parent }` option instead.

- Updated dependencies [[`55057b2`](https://github.com/greydragon888/real-router/commit/55057b26980674205bccf44d0bb59c8d492461e0)]:
  - @real-router/core@0.73.1

## 0.10.4

### Patch Changes

- Updated dependencies [[`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab), [`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab)]:
  - @real-router/core@0.73.0

## 0.10.3

### Patch Changes

- Updated dependencies [[`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33)]:
  - @real-router/core@0.72.0

## 0.10.2

### Patch Changes

- Updated dependencies [[`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2), [`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2)]:
  - @real-router/core@0.71.0

## 0.10.1

### Patch Changes

- Updated dependencies [[`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da), [`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da)]:
  - @real-router/core@0.70.0

## 0.10.0

### Minor Changes

- [#1308](https://github.com/greydragon888/real-router/pull/1308) [`381c597`](https://github.com/greydragon888/real-router/commit/381c5974fd0899390f37bc0b793f2c728f494fa3) Thanks [@greydragon888](https://github.com/greydragon888)! - Validate the new `caseSensitive` router option ([#1303](https://github.com/greydragon888/real-router/issues/1303)): accept it as a known option and reject a non-boolean value.

### Patch Changes

- Updated dependencies [[`381c597`](https://github.com/greydragon888/real-router/commit/381c5974fd0899390f37bc0b793f2c728f494fa3)]:
  - @real-router/core@0.69.0

## 0.9.9

### Patch Changes

- [#1304](https://github.com/greydragon888/real-router/pull/1304) [`2b63604`](https://github.com/greydragon888/real-router/commit/2b636041aa136f4e4e36bda88cb1c7ad8bc33cee) Thanks [@greydragon888](https://github.com/greydragon888)! - Reach the routing engine only through `@real-router/core`, not `route-tree` ([#1301](https://github.com/greydragon888/real-router/issues/1301))

  The plugin no longer imports the foundation package `route-tree`: `validateRoute` now comes from the `@real-router/core/validation` subpath, and forwardTo segment lookup + existence use the matcher's own `getSegmentsByName` / `hasRoute` (the `RouteTree` / `Matcher` types come from core). `route-tree` is dropped from the plugin's devDependencies. Core is now the sole consumer of the routing engine; validation behaviour is unchanged. A package-level guard test prevents re-coupling.

- Updated dependencies [[`2b63604`](https://github.com/greydragon888/real-router/commit/2b636041aa136f4e4e36bda88cb1c7ad8bc33cee)]:
  - @real-router/core@0.68.1

## 0.9.8

### Patch Changes

- Updated dependencies [[`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730)]:
  - @real-router/core@0.68.0

## 0.9.7

### Patch Changes

- Updated dependencies [[`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3)]:
  - @real-router/core@0.67.0

## 0.9.6

### Patch Changes

- Updated dependencies [[`e07838f`](https://github.com/greydragon888/real-router/commit/e07838f7ad20e5bb3352735bb11f260f686d7c22)]:
  - @real-router/core@0.66.0

## 0.9.5

### Patch Changes

- Updated dependencies [[`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47)]:
  - @real-router/core@0.65.0

## 0.9.4

### Patch Changes

- Updated dependencies [[`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8), [`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8)]:
  - @real-router/core@0.64.0

## 0.9.3

### Patch Changes

- Updated dependencies [[`25d6fd8`](https://github.com/greydragon888/real-router/commit/25d6fd856c68d8d75cecd14815972415480a7677)]:
  - @real-router/core@0.63.0

## 0.9.2

### Patch Changes

- [`a12fbd9`](https://github.com/greydragon888/real-router/commit/a12fbd9c33daa401b48b0b10e8749c60c6ab6b40) Thanks [@greydragon888](https://github.com/greydragon888)! - Widen `@real-router/core` peer range to prevent unwanted major bumps (changesets/changesets#822)

  The peer dependency was `workspace:^`, published as `^0.62.2` — patch-only on 0.x,
  so any core minor bump went out of range and changesets escalated this package to a
  major bump. Changed to `workspace:>=0.1.0` (publishes as `>=0.1.0`), keeping core
  minor bumps in range. Backward-compatible range widening — no consumer breakage;
  works in tandem with the existing `onlyUpdatePeerDependentsWhenOutOfRange: true`.

## 0.9.1

### Patch Changes

- [#1059](https://github.com/greydragon888/real-router/pull/1059) [`f651de1`](https://github.com/greydragon888/real-router/commit/f651de15eb97c671ad1520fa90bd3619ce96eadd) Thanks [@greydragon888](https://github.com/greydragon888)! - Never-crash on an adversarial throwing accessor in route/param validation ([#1052](https://github.com/greydragon888/real-router/issues/1052))

  `getTypeDescription` and `isParams`/`isParamsStrict` read `constructor`/`.name`/property values without a `try/catch`, so an adversarial **throwing accessor** — a `constructor`/`.name` getter that throws, or a `Proxy` that throws on `[[Get]]` — made them throw the caller's exception instead of returning their documented fallback, breaking the [#787](https://github.com/greydragon888/real-router/issues/787)/[#903](https://github.com/greydragon888/real-router/issues/903)/[#786](https://github.com/greydragon888/real-router/issues/786) never-crash contract. These paths are reachable only through `@real-router/validation-plugin` (route-tree's `validateRoute` and the type-guards guards run in the plugin's always-on validators). The reads are now wrapped in `try/catch` (returning `"object"` / `false` — the same fallback as the non-function-value branch) in both `getTypeDescription` copies (type-guards + route-tree's twin) and the `isParams`/`isParamsStrict` walks, so the plugin surfaces a clean `[router.addRoute] … must be …` `TypeError` instead of leaking the getter's exception. Not reachable from untrusted input (URL params are strings; `history.state` is structured-clone and cannot carry getters/Proxies).

## 0.9.0

### Minor Changes

- [#1035](https://github.com/greydragon888/real-router/pull/1035) [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5) Thanks [@greydragon888](https://github.com/greydragon888)! - Drop `maxEventDepth` from limits validation ([#1033](https://github.com/greydragon888/real-router/issues/1033))

  `maxEventDepth` was removed from `LimitsConfig` (the event emitter now coalesces re-entrant emits instead of bounding recursion depth). The validation plugin no longer recognizes or range-checks it.

### Patch Changes

- Updated dependencies [[`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5)]:
  - @real-router/core@0.62.0

## 0.8.4

### Patch Changes

- [#997](https://github.com/greydragon888/real-router/pull/997) [`37fca02`](https://github.com/greydragon888/real-router/commit/37fca0233907e659b36d3bbc423883bc917756ee) Thanks [@greydragon888](https://github.com/greydragon888)! - Reject NUL / control characters in param values and start paths ([#942](https://github.com/greydragon888/real-router/issues/942))

  A NUL byte or C0/DEL control character in a param value or a `start()` path is silently percent-encoded into `state.path` (`%00`, `%01`) by bare core, admitting unreadable paths into committed state. The opt-in validator now rejects them: `validateParams` flags a control character inside a string param value, and `validateStartArgs` flags one in the start path — both with an actionable `TypeError`.

- [#997](https://github.com/greydragon888/real-router/pull/997) [`37fca02`](https://github.com/greydragon888/real-router/commit/37fca0233907e659b36d3bbc423883bc917756ee) Thanks [@greydragon888](https://github.com/greydragon888)! - Reject Symbol / BigInt param values with an actionable error ([#934](https://github.com/greydragon888/real-router/issues/934))

  A `Symbol` (or `BigInt`) used as a navigation param value cannot round-trip through a URL path — a Symbol path-param keeps its raw identity in `state.params` (the path stringifies to `/items/Symbol(x)` and never matches back), and bare core accepts it silently. `validateParams` now inspects each param value and rejects a `symbol` / `bigint` with a precise, key-named message (`param "id" cannot be a symbol …`) instead of the generic "params must be a plain object" shape error. Value inspection is own-property only, mirroring `isParams`.

- Updated dependencies [[`37fca02`](https://github.com/greydragon888/real-router/commit/37fca0233907e659b36d3bbc423883bc917756ee), [`37fca02`](https://github.com/greydragon888/real-router/commit/37fca0233907e659b36d3bbc423883bc917756ee), [`37fca02`](https://github.com/greydragon888/real-router/commit/37fca0233907e659b36d3bbc423883bc917756ee)]:
  - @real-router/core@0.61.10

## 0.8.3

### Patch Changes

- [#974](https://github.com/greydragon888/real-router/pull/974) [`442138e`](https://github.com/greydragon888/real-router/commit/442138ed0a0deba4cb65787a062e345243230606) Thanks [@greydragon888](https://github.com/greydragon888)! - Enforce the lifecycle-handler limit on route-config guards ([#961](https://github.com/greydragon888/real-router/issues/961))

  - `validateHandlerLimit` now reads `maxLifecycleHandlers` from the router options — the same source as the approaching-limit warning — instead of a caller-supplied value. Combined with the core change, the hard throw now fires for guards registered via route config, not just the programmatic API.

- Updated dependencies [[`442138e`](https://github.com/greydragon888/real-router/commit/442138ed0a0deba4cb65787a062e345243230606), [`442138e`](https://github.com/greydragon888/real-router/commit/442138ed0a0deba4cb65787a062e345243230606), [`442138e`](https://github.com/greydragon888/real-router/commit/442138ed0a0deba4cb65787a062e345243230606), [`442138e`](https://github.com/greydragon888/real-router/commit/442138ed0a0deba4cb65787a062e345243230606)]:
  - @real-router/core@0.61.2

## 0.8.2

### Patch Changes

- Updated dependencies [[`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4), [`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4)]:
  - @real-router/core@0.61.0

## 0.8.1

### Patch Changes

- [#913](https://github.com/greydragon888/real-router/pull/913) [`80fdfcd`](https://github.com/greydragon888/real-router/commit/80fdfcd8b5c33269fab4e1314ff1b8092774d215) Thanks [@greydragon888](https://github.com/greydragon888)! - Implement duplicate-plugin detection ([#726](https://github.com/greydragon888/real-router/issues/726))

  `validateNoDuplicatePlugins` was an inert no-op, so re-registering the same plugin factory under the validation plugin (`usePlugin(f); usePlugin(f)` without `unsubscribe()` in between) was silently accepted — registering double interceptors. It now throws `[router.usePlugin] Plugin factory already registered.`.

  Plugins that claim a context namespace (e.g. `persistent-params`) already failed on double-init via core's `claimContextNamespace` collision guard; this closes the gap for plugins that **don't** claim a namespace, where core had no backstop. The check only runs when `@real-router/validation-plugin` is registered; distinct factories are unaffected.

## 0.8.0

### Minor Changes

- [#907](https://github.com/greydragon888/real-router/pull/907) [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove dead `validateNotRegistering` validator ([#906](https://github.com/greydragon888/real-router/issues/906))

  Drops the `validateNotRegistering` implementation (`validators/lifecycle.ts`) and its wiring in `validationPlugin.ts` — it implemented a `RouterValidator` member that core never invoked (dead on both ends). No change to `validationPlugin()` behavior.

### Patch Changes

- Updated dependencies [[`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6)]:
  - @real-router/core@0.60.0

## 0.7.12

### Patch Changes

- [#904](https://github.com/greydragon888/real-router/pull/904) [`cf9f335`](https://github.com/greydragon888/real-router/commit/cf9f335bdcaa906fd684528277ce0528890c306f) Thanks [@greydragon888](https://github.com/greydragon888)! - Validate deeply-nested params without overflowing the call stack ([#901](https://github.com/greydragon888/real-router/issues/901))

  `isParams` / `isState` (bundled `type-guards`) validated user-supplied params with a recursive walk that threw `RangeError: Maximum call stack size exceeded` on objects nested past ~2.4k levels — reachable from deeply-nested params passed to `navigate` / `makeState`. The walk is now iterative, so validation returns a boolean (and the plugin's contextual `TypeError`) at any nesting depth instead of crashing with an unrelated `RangeError`.

- [#904](https://github.com/greydragon888/real-router/pull/904) [`cf9f335`](https://github.com/greydragon888/real-router/commit/cf9f335bdcaa906fd684528277ce0528890c306f) Thanks [@greydragon888](https://github.com/greydragon888)! - Keep `[method]` context in route-validation messages for adversarial input ([#903](https://github.com/greydragon888/real-router/issues/903))

  `validateRoute` (from `route-tree`, used by the plugin's route validators) built its `TypeError` messages through a `getTypeDescription` helper that crashed on a value with an adversarial own `constructor` — e.g. `addRoute({ name: { constructor: null }, path: "/x" })` threw `Cannot read properties of null (reading 'name')` instead of `[router.addRoute] Route name must be a string`. The helper now reads `constructor` defensively, so the contextual validation error is preserved. (Sibling of [#787](https://github.com/greydragon888/real-router/issues/787), which fixed the same defect in `type-guards`.)

- [#904](https://github.com/greydragon888/real-router/pull/904) [`cf9f335`](https://github.com/greydragon888/real-router/commit/cf9f335bdcaa906fd684528277ce0528890c306f) Thanks [@greydragon888](https://github.com/greydragon888)! - Accept shared references / diamonds in params validation ([#786](https://github.com/greydragon888/real-router/issues/786))

  `isParams` no longer rejects fully serializable params that reuse the same object or array under multiple keys (a diamond / DAG, not a cycle). Navigating or building a state with a shared default object — e.g. `navigate("route", { a: shared, b: shared })` — no longer fails validation with a false `Invalid params`. Genuine circular references are still rejected.

- [#904](https://github.com/greydragon888/real-router/pull/904) [`cf9f335`](https://github.com/greydragon888/real-router/commit/cf9f335bdcaa906fd684528277ce0528890c306f) Thanks [@greydragon888](https://github.com/greydragon888)! - Keep `[method]` context in validation messages for adversarial input ([#787](https://github.com/greydragon888/real-router/issues/787))

  `getTypeDescription` (used to build the plugin's `TypeError` messages) crashed on a value with an adversarial own `constructor` — `{ constructor: null }` threw `Cannot read properties of null (reading 'name')` — and returned a non-string for `{ constructor: "evil" }`. Validating such input now yields the proper `[method] Invalid … structure` message instead of a bare, context-less `TypeError`.

## 0.7.11

### Patch Changes

- [#889](https://github.com/greydragon888/real-router/pull/889) [`c6560a1`](https://github.com/greydragon888/real-router/commit/c6560a1c7326df939edda51f86fd0c1952d7a5dd) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove dead `validateLoggerOption` ([#789](https://github.com/greydragon888/real-router/issues/789))

  The Router constructor consumes `options.logger` and strips the key before options are stored, so the retrospective pass always saw `logger: undefined` and `validateLoggerOption` never ran on the live path. Logger config is validated solely by core's `isLoggerConfig` guard at construction — the only place the input exists. Removes the unreachable validator, its `VALID_LOGGER_LEVELS` constant, and the now-unreachable `callbackIgnoresLevel`-without-`callback` diagnostic. Behavior-neutral on any reachable path.

- Updated dependencies [[`c6560a1`](https://github.com/greydragon888/real-router/commit/c6560a1c7326df939edda51f86fd0c1952d7a5dd)]:
  - @real-router/core@0.59.4

## 0.7.10

### Patch Changes

- Updated dependencies [[`e3caf73`](https://github.com/greydragon888/real-router/commit/e3caf7398daf17a85fc652fd4209aa6c5acd6cc1)]:
  - @real-router/core@0.59.0

## 0.7.9

### Patch Changes

- [#864](https://github.com/greydragon888/real-router/pull/864) [`bc01f46`](https://github.com/greydragon888/real-router/commit/bc01f4695ac70b4ce5dd06e2368952909d27b7af) Thanks [@greydragon888](https://github.com/greydragon888)! - Reject name-less parameter markers (`:`/`*` with no name) at route validation ([#863](https://github.com/greydragon888/real-router/issues/863))

  `validateRoute` now rejects paths whose `:`/`*` marker has no name — `/x/:`, `/x/*`, `/x/:?`, `/x/:<\d+>` — instead of letting them pass and fail later at the matcher (`registerTree`, [#858](https://github.com/greydragon888/real-router/issues/858)) with a non-route-contextual error. Validation now fails fast with `[router.<method>] Invalid path for route "<name>": parameter marker (':' or '*') without a name`. The check derives from path-matcher's single `PARAM_NAME_PATTERN` grammar (so the validation gate cannot drift from the matcher) and scans only the URL-path portion, so a `:`/`*` inside a query declaration (`/x?:`) is not flagged. A bare `/*` is not a catch-all — use the named `/*rest`.

## 0.7.8

### Patch Changes

- Updated dependencies [[`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b)]:
  - @real-router/core@0.58.0

## 0.7.7

### Patch Changes

- [#853](https://github.com/greydragon888/real-router/pull/853) [`30da63d`](https://github.com/greydragon888/real-router/commit/30da63d6c467b537174aa628cb99f43293e44fc6) Thanks [@greydragon888](https://github.com/greydragon888)! - Reject unbalanced constraint delimiters in route paths ([#749](https://github.com/greydragon888/real-router/issues/749))

  `validateRoute` now rejects route paths with an unbalanced `<` or `>` constraint
  delimiter (e.g. `/u/:id<\d+` with no closing `>`, or a dangling `/u/:id<`).
  Previously these passed validation but crashed later in `buildPath` with
  `Missing required param` — the param name was truncated at the stray `<` while
  the unclosed constraint survived as a literal in the trie node path.

  Balanced constraints and hyphenated param names (`/a/:id<\d?>`, `/h/:my-param`)
  continue to pass — those were fixed by [#738](https://github.com/greydragon888/real-router/issues/738) and are valid configs.

- Updated dependencies [[`30da63d`](https://github.com/greydragon888/real-router/commit/30da63d6c467b537174aa628cb99f43293e44fc6), [`30da63d`](https://github.com/greydragon888/real-router/commit/30da63d6c467b537174aa628cb99f43293e44fc6)]:
  - @real-router/core@0.57.2

## 0.7.6

### Patch Changes

- Updated dependencies [[`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16)]:
  - @real-router/core@0.57.0

## 0.7.5

### Patch Changes

- Updated dependencies [[`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae)]:
  - @real-router/core@0.56.0

## 0.7.4

### Patch Changes

- Updated dependencies [[`268dc3e`](https://github.com/greydragon888/real-router/commit/268dc3e7cb29e41f5f524f5644ad64be23eadde4)]:
  - @real-router/core@0.55.0

## 0.7.3

### Patch Changes

- Updated dependencies [[`5313156`](https://github.com/greydragon888/real-router/commit/531315635e0635f1fe98975e74d3bb0d1e14421f)]:
  - @real-router/core@0.54.0

## 0.7.2

### Patch Changes

- Updated dependencies [[`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c)]:
  - @real-router/core@0.53.0

## 0.7.1

### Patch Changes

- Updated dependencies [[`99a8c3f`](https://github.com/greydragon888/real-router/commit/99a8c3f4722c16d78d322eccb775fb29cc0fd783)]:
  - @real-router/core@0.52.0

## 0.7.0

### Minor Changes

- [#564](https://github.com/greydragon888/real-router/pull/564) [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `validateNavigateToStateArgs` validator for `api.navigateToState` ([#525](https://github.com/greydragon888/real-router/issues/525))

  New validator function and `RouterValidator` namespace entry covering the
  new `getPluginApi(router).navigateToState(state, opts)` primitive:
  - Rejects `state` that is not an object or is `null` with `TypeError`.
  - Rejects `state` missing required structural fields (`name`, `params`,
    `path`) or with wrong types per `isString` / `isParams`.

  Wired through `validationPlugin` so `ctx.validator?.navigation.validateNavigateToStateArgs(state)` is called from the core's `getPluginApi.navigateToState` boundary when the plugin is registered.

  No public API surface change for validation-plugin consumers — the
  validator is invoked indirectly by core when validation-plugin is active.

### Patch Changes

- Updated dependencies [[`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a), [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a)]:
  - @real-router/core@0.51.0

## 0.6.1

### Patch Changes

- Updated dependencies [[`8e4551f`](https://github.com/greydragon888/real-router/commit/8e4551f36af69732c0889f92a08e593a723b76c6)]:
  - @real-router/core@0.50.0

## 0.6.0

### Minor Changes

- [#484](https://github.com/greydragon888/real-router/pull/484) [`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23) Thanks [@greydragon888](https://github.com/greydragon888)! - Log error when `logger.callbackIgnoresLevel` is set without `logger.callback` ([#471](https://github.com/greydragon888/real-router/issues/471))

  `callbackIgnoresLevel` only has meaning when a `callback` is provided; setting it alone was a silent no-op. `validateOptions` now emits `logger.error` in that case — the option is non-load-bearing, so throwing would be overreach, but a silent ignore left users debugging phantom log-filter behavior.

  The check fires whenever `validateOptions` runs (router construction via retrospective pass, direct calls via `RouterValidator.options.validateOptions`).

- [#484](https://github.com/greydragon888/real-router/pull/484) [`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23) Thanks [@greydragon888](https://github.com/greydragon888)! - Validate `defaultRoute` resolves to an existing route ([#471](https://github.com/greydragon888/real-router/issues/471))

  `validationPlugin` now verifies that `options.defaultRoute` points to a route that actually exists in the route tree:
  - **Static string `defaultRoute`** — checked at `router.usePlugin(validationPlugin())` time. A non-existent name throws immediately with `[validation-plugin] defaultRoute resolved to non-existent route: "<name>"`.
  - **`DefaultRouteCallback`** — checked at runtime inside `resolveDefault()` on every `navigateToDefault()` / `start()` invocation. A callback that returns a non-existent route name surfaces as `Promise.reject` from `navigateToDefault()` with the same error message instead of the previous opaque `ROUTE_NOT_FOUND`.

  Callbacks are **not** probed at registration time — their return value depends on dependencies that may not be registered yet. The runtime check guarantees that a bad return value is diagnosed on first navigation with a pointer to the callback as the source, rather than the generic `ROUTE_NOT_FOUND` at an unrelated call site.

- [#484](https://github.com/greydragon888/real-router/pull/484) [`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23) Thanks [@greydragon888](https://github.com/greydragon888)! - Reject `warnListeners > maxListeners` cross-field combination ([#471](https://github.com/greydragon888/real-router/issues/471))

  `validateLimits` now throws `RangeError` when `limits.warnListeners` exceeds `limits.maxListeners` (and `maxListeners > 0`). Previously both bounds were checked only in isolation, so `{ warnListeners: 5000, maxListeners: 100 }` passed validation yet the warning channel was dead code — the hard cap would always fire first.

  The check fires both on router construction (when validation-plugin is installed) and through any direct `validateOptions` / `validateLimits` call. `maxListeners: 0` (unlimited) disables the cross-check, matching the existing "0 means unlimited" convention.

### Patch Changes

- Updated dependencies [[`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23), [`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23)]:
  - @real-router/core@0.49.0

## 0.5.1

### Patch Changes

- Updated dependencies [[`cd12f8a`](https://github.com/greydragon888/real-router/commit/cd12f8a5046e95dff8d162b9264076684a838b38)]:
  - @real-router/core@0.48.0

## 0.5.0

### Minor Changes

- [#443](https://github.com/greydragon888/real-router/pull/443) [`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `@real-router/internal-source` export condition for monorepo-internal src resolution ([#431](https://github.com/greydragon888/real-router/issues/431))

  A new scoped export condition `@real-router/internal-source` is added to the package exports. Monorepo-internal TypeScript checking (via `tsconfig.json` `customConditions`) and Vitest (via the `workspaceSourceAliases` helper) now resolve `@real-router/*` imports to their `src/*.ts` files directly — no `dist/` artifacts required.

  External consumers (Vite, Webpack, Node.js) don't recognize this scoped condition name, so they continue to resolve via `import` / `require` → `dist/` exactly as before. The `@real-router/internal-source` entry is invisible to non-monorepo tools and doesn't change published package behavior.

  This structurally eliminates the race condition that caused flaky CI type-checks ([#431](https://github.com/greydragon888/real-router/issues/431)) and makes the monorepo resilient to incomplete `.d.ts` generation from tsdown + rolldown RC ([#425](https://github.com/greydragon888/real-router/issues/425)).

### Patch Changes

- Updated dependencies [[`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97), [`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97)]:
  - @real-router/core@0.47.0
  - @real-router/logger@0.3.0

## 0.4.4

### Patch Changes

- Updated dependencies [[`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1), [`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1)]:
  - @real-router/core@0.46.0

## 0.4.3

### Patch Changes

- [#424](https://github.com/greydragon888/real-router/pull/424) [`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove `"development"` export condition that broke Vite consumers ([#421](https://github.com/greydragon888/real-router/issues/421))

- Updated dependencies [[`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33), [`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33)]:
  - @real-router/core@0.45.2
  - @real-router/logger@0.2.3

## 0.4.2

### Patch Changes

- [#419](https://github.com/greydragon888/real-router/pull/419) [`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c) Thanks [@greydragon888](https://github.com/greydragon888)! - Exclude `src/` from npm tarball to prevent Vite resolving source files ([#418](https://github.com/greydragon888/real-router/issues/418))

- Updated dependencies [[`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c), [`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c)]:
  - @real-router/core@0.45.1
  - @real-router/logger@0.2.2

## 0.4.1

### Patch Changes

- Updated dependencies [[`027fd5f`](https://github.com/greydragon888/real-router/commit/027fd5f300b6abdd365580f7f2d0c1229822f76f)]:
  - @real-router/core@0.45.0

## 0.4.0

### Minor Changes

- [#392](https://github.com/greydragon888/real-router/pull/392) [`98d5e4f`](https://github.com/greydragon888/real-router/commit/98d5e4f7fdef86569e3c162101d0fecec58474bc) Thanks [@greydragon888](https://github.com/greydragon888)! - Support `TRANSITION_LEAVE_APPROVE` event validation ([#391](https://github.com/greydragon888/real-router/issues/391))

  Added `onTransitionLeaveApprove` to valid plugin methods and `$$leaveApprove` to valid event names.

### Patch Changes

- Updated dependencies [[`98d5e4f`](https://github.com/greydragon888/real-router/commit/98d5e4f7fdef86569e3c162101d0fecec58474bc)]:
  - @real-router/core@0.44.0

## 0.3.1

### Patch Changes

- [#389](https://github.com/greydragon888/real-router/pull/389) [`b73ba6e`](https://github.com/greydragon888/real-router/commit/b73ba6e5bbdc4e7628491d0b382b7c2827fbd780) Thanks [@greydragon888](https://github.com/greydragon888)! - Update valid `booleanFormat` values: `"string"` renamed to `"auto"` ([#387](https://github.com/greydragon888/real-router/issues/387))

- Updated dependencies [[`b73ba6e`](https://github.com/greydragon888/real-router/commit/b73ba6e5bbdc4e7628491d0b382b7c2827fbd780)]:
  - @real-router/core@0.43.0

## 0.3.0

### Minor Changes

- [#384](https://github.com/greydragon888/real-router/pull/384) [`7f92e19`](https://github.com/greydragon888/real-router/commit/7f92e190053646c02c7263001fffbcdcaaa550e8) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `numberFormat` validation support ([#383](https://github.com/greydragon888/real-router/issues/383))

  Validate `queryParams.numberFormat` option — accepts `"none"` or `"auto"`, throws `TypeError` for invalid values.

### Patch Changes

- Updated dependencies [[`7f92e19`](https://github.com/greydragon888/real-router/commit/7f92e190053646c02c7263001fffbcdcaaa550e8)]:
  - @real-router/core@0.42.0

## 0.2.0

### Minor Changes

- [#376](https://github.com/greydragon888/real-router/pull/376) [`fce4316`](https://github.com/greydragon888/real-router/commit/fce43162adc4423bb4423eacd23c91f19e99b7f0) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove `forceId` validation from `validateMakeStateArgs` ([#202](https://github.com/greydragon888/real-router/issues/202))

  **Breaking Change:** `validateMakeStateArgs` no longer accepts or validates `forceId` parameter (4th argument removed).

### Patch Changes

- Updated dependencies [[`fce4316`](https://github.com/greydragon888/real-router/commit/fce43162adc4423bb4423eacd23c91f19e99b7f0)]:
  - @real-router/core@0.41.0

## 0.1.1

### Patch Changes

- Updated dependencies [[`fb7d2e1`](https://github.com/greydragon888/real-router/commit/fb7d2e1fe128b69249395bc691110a078cf5d440)]:
  - @real-router/core@0.40.0

## 0.1.0

### Minor Changes

- d1ebff8: Implement Phase 2 validator slots: options, dependencies, plugins, lifecycle, routes (#334)

  17 new validator implementations: `validateOptions` (retrospective), `validateDependencyCount`, `validateCloneArgs`, `validatePluginKeys`, threshold warnings, overwrite warnings, async guard detection. Property-based tests verify invariants across ~58k generated inputs.

- d1ebff8: New package: extract DX validation from core into opt-in plugin (#334)

  `@real-router/validation-plugin` provides the full validation layer previously built into `@real-router/core`. Register before `router.start()` to enable descriptive type errors and argument checks across all router operations.

  ```typescript
  import { validationPlugin } from "@real-router/validation-plugin";

  const router = createRouter(routes);
  router.usePlugin(validationPlugin()); // opt in to DX validation
  await router.start();
  ```

  The plugin runs retrospective validation at registration time, catching route tree errors that occurred before `usePlugin()` was called.

### Patch Changes

- Updated dependencies [d1ebff8]
- Updated dependencies [d1ebff8]
- Updated dependencies [d1ebff8]
  - @real-router/core@0.39.0
