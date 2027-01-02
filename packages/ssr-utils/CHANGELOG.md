# @real-router/ssr-utils

## 0.11.1

### Patch Changes

- [#3535](https://github.com/greydragon888/real-router/pull/3535) [`f995a9a`](https://github.com/greydragon888/real-router/commit/f995a9a2708e8faa1e1a0af54d022294b8834ac3) Thanks [@greydragon888](https://github.com/greydragon888)! - Repeat the move of `completeHydration()` when a call for the page shown cancels it ([#3513](https://github.com/greydragon888/real-router/issues/3513))

  A page prerendered as `/products` and opened at `/products?page=2` shows page 1 first, and `completeHydration()` then moves the router to page 2. `@real-router/core` now cancels a navigation that leaves the page shown when the application asks for that page, and this move is such a navigation. With that core and the previous version of this package, a click on the link to `/products` while page 2 loads leaves page 1 under the address of page 2, so update the two together.

  `completeHydration()` now moves once more after such a call, as it does after a newer navigation supersedes its own. A second call during the second move ends it: the promise rejects with `CANCELLED`, and the router stays on the server's page.

- Updated dependencies [[`f995a9a`](https://github.com/greydragon888/real-router/commit/f995a9a2708e8faa1e1a0af54d022294b8834ac3), [`b42612f`](https://github.com/greydragon888/real-router/commit/b42612f11fe6d9ac6e872d6fdf98347a7406d744)]:
  - @real-router/core@0.200.0

## 0.11.0

### Minor Changes

- [#3362](https://github.com/greydragon888/real-router/pull/3362) [`b7515fe`](https://github.com/greydragon888/real-router/commit/b7515feb529ae0a7fb12f55c7382fb837a5bfde5) Thanks [@greydragon888](https://github.com/greydragon888)! - `hydrateRouter()` does not take another navigation's page for the server's ([#3294](https://github.com/greydragon888/real-router/issues/3294))

  A guard that lets the server in and redirects in the browser, by `router.navigate("login")`, made `hydrateRouter()` reject with `CANCELLED` over the login page. It now resolves with the login page, as `router.start()` does.

  **Breaking Change:** the wiki said that `completeHydration()` is there until it runs, the router stops, or `hydrateRouter()` rejects. After such a redirect `hydrateRouter()` resolves, and the router has no `completeHydration()`: there is nothing to complete. Call it as `router.completeHydration?.()`, and compare `state.path` if your code acts on the page the server rendered.

  When the browser's routes cannot show the server's path — its codec throws, or no route matches it under `allowNotFound: false` — a navigation the application makes on the next line, or in a microtask of `onTransitionError`, opens its page and writes its URL, and `completeHydration()` does not move the router off it. The navigation was refused with `NOT_STARTED`.

  Update `@real-router/core` along with this package: over earlier versions `hydrateRouter()` rejects as before.

### Patch Changes

- Updated dependencies [[`b7515fe`](https://github.com/greydragon888/real-router/commit/b7515feb529ae0a7fb12f55c7382fb837a5bfde5)]:
  - @real-router/core@0.191.0

## 0.10.0

### Minor Changes

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - `completeHydration()` logs that the router stays on the server's page only while it does ([#3017](https://github.com/greydragon888/real-router/issues/3017))

  A `completeHydration()` whose navigation is refused or cancelled logs `[ssr-utils] completeHydration: the router stays on the page the server rendered`. The line was also written when the application had left that page by then — an `onTransitionError` that calls `router.navigate("login")` from a microtask, for one — or had stopped the router. It is now written only if the router is still on the server's State.

  **Breaking Change:** the wiki gave each failure of the step one line of the router's logger. A refusal after which the application has already moved the router, or stopped it, now writes none. The promise rejects with it as before, and `onTransitionError` hears it: read the refusal there rather than from the log.

  - With `@real-router/validation-plugin`, stopping the router while the step waits for a navigation of the application, or while its own runs, resolves the promise, as it does without that plugin. The promise rejected with `TypeError: [router.areStatesEqual] Invalid state1: …`, which was logged as `Unexpected completeHydration error`.
  - A guard of the target that throws rejects the promise with the error it threw, and core logs that error ([#3088](https://github.com/greydragon888/real-router/issues/3088)). It rejected with `CANNOT_ACTIVATE` and logged the line above.

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - `completeHydration()` rejects for an address that cannot be read, also when the application has left the server's page ([#3017](https://github.com/greydragon888/real-router/issues/3017))

  An application can navigate before the step runs, by a redirect to sign in, for one. The step then moved nothing and resolved, so an address the route's `decodeParams` refuses went unnoticed. It now reads the address and rejects with the error the callback threw. `onTransitionError` hears it, and the router logs it once as `Unexpected navigation error`. The router stays where the application took it.

  **Breaking Change:**

  - A `completeHydration()` that resolved after such a navigation can now reject. The adapters call it without waiting, and nothing changes there. A call of your own that awaits it should catch the error.
  - An adapter's `RouterErrorBoundary` shows its fallback for this error over the page the application went to, until the next navigation or a reset. Throw `noMatch()` from `decodeParams` for a value that is not the route's: the address then matches no route, and the step resolves.

  When the address can be read, the step resolves as before. The callbacks of its route run one more time than they did.

### Patch Changes

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - `onTransitionError` hears a `completeHydration()` whose address shows no page ([#3017](https://github.com/greydragon888/real-router/issues/3017))

  `completeHydration()` rejects, and the router stays on the page the server rendered, when a callback of the address's route throws — `decodeParams` for one — or when no route matches the address under `allowNotFound: false`. Only the caller and the log knew. `onTransitionError` now hears both, as it hears a failed `router.navigate()`.

  - What a callback throws is logged by the router, `[router] Unexpected navigation error`, in place of `[ssr-utils] Unexpected completeHydration error`.
  - The message of `ROUTE_NOT_FOUND` is the code, as `router.start()` gives it. It was `completeHydration: no route matches "/…"`; the address is in `error.path`.

  Update `@real-router/core` along with this package: it calls `PluginApi.readPath()`, which earlier versions do not have.

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - `hydrateRouter()` logs a payload whose state its route cannot print ([#2853](https://github.com/greydragon888/real-router/issues/2853))

  `hydrateRouter()` fills in from the payload what the URL does not carry. It does so only when the payload's `params` and `search` print the URL the server rendered, and when the route's `encodeParams` threw on them it took nothing and said nothing. It now writes one `warn` with the error: `[ssr-utils] The server's state of route "day" cannot be printed, so its params and search are read from the URL alone.` The page starts as before.

  A route whose codec holds a `Date` writes this line in every visitor's console: `JSON.parse` gives the encoder a string. Keep the type through the payload with a pair of functions, `serializeRouterState(state, { serialize })` on the server and `hydrateRouter(router, source, { deserialize })` in the browser.

- Updated dependencies [[`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2)]:
  - @real-router/core@0.190.0

## 0.9.0

### Minor Changes

- [#3287](https://github.com/greydragon888/real-router/pull/3287) [`cd541cd`](https://github.com/greydragon888/real-router/commit/cd541cd63809f996c0aff1bd23ac51fbddb91718) Thanks [@greydragon888](https://github.com/greydragon888)! - `createRequestScope` hands `deps` to the router's door as it is, so it refuses the bags `createRouter` refuses ([#2891](https://github.com/greydragon888/real-router/issues/2891))

  - A `deps` that is not a plain object — `null`, a `Map`, an array, a class instance — throws the router's `TypeError` "dependencies must be a plain object", and one with an own getter throws "dependencies cannot contain getters", before a clone is built or a listener is added. With `validation-plugin` on the base router, the `TypeError` is the plugin's: "Invalid dependencies: expected plain object or undefined" and "Getters not allowed in dependencies".
  - Before, the bag was spread into a fresh object first: `null` counted as no bag, a `Map` lost every dependency, an array or a class instance arrived as its own enumerable fields, and a getter was read.

  **Breaking Change:** `createRequestScope(request, base, deps)` throws for a `deps` that is not a plain object or that has an own getter.

  **Migration:** pass a plain object of values, or `undefined` for none.

  ```diff
  - createRequestScope(req, baseRouter, maybeDeps); // null when there are none
  + createRequestScope(req, baseRouter, maybeDeps ?? undefined);

  - createRequestScope(req, baseRouter, depsMap);
  + createRequestScope(req, baseRouter, Object.fromEntries(depsMap));

  - createRequestScope(req, baseRouter, new RequestDeps(req));
  + createRequestScope(req, baseRouter, { ...new RequestDeps(req) });

  - createRequestScope(req, baseRouter, { get currentUser() { return readUser(req); } });
  + createRequestScope(req, baseRouter, { currentUser: readUser(req) });
  ```

### Patch Changes

- Updated dependencies [[`cd541cd`](https://github.com/greydragon888/real-router/commit/cd541cd63809f996c0aff1bd23ac51fbddb91718)]:
  - @real-router/core@0.188.0

## 0.8.1

### Patch Changes

- [#3268](https://github.com/greydragon888/real-router/pull/3268) [`a03e5b6`](https://github.com/greydragon888/real-router/commit/a03e5b6bd4c75a6566dcb126bd9a20eae3792e84) Thanks [@greydragon888](https://github.com/greydragon888)! - `router.completeHydration()` no longer leaves a failure of its own unlogged ([#3267](https://github.com/greydragon888/real-router/issues/3267))

  A check a plugin registers with `addCheck` that throws as the step compares states or starts its navigation, and a URL plugin whose `getLocation()` throws, rejected the step's promise without a line of the router's logger: a dropped call left no trace. The step now writes `Unexpected completeHydration error`, an error under the `ssr-utils` context, for such a failure, and the promise still rejects with the error.

  - An error the router does not expect as the step matches the address, such as a dynamic `forwardTo` that throws, is that error line too, where it was the step's warning. A refusal or a cancel the router expects keeps the warning.
  - An error of the step's navigation whose `code` is `errorCodes.TRANSITION_CANCELLED` but which is not a `RouterError` gets the router's own `Unexpected navigation error` alone; the step no longer adds its warning beside it.

## 0.8.0

### Minor Changes

- [#3259](https://github.com/greydragon888/real-router/pull/3259) [`b413bef`](https://github.com/greydragon888/real-router/commit/b413bef8299ac4e633ace13298537f62785bf937) Thanks [@greydragon888](https://github.com/greydragon888)! - `hydrateRouter` commits the state the server rendered, and `router.completeHydration()` moves the router to the state the address shows ([#3234](https://github.com/greydragon888/real-router/issues/3234))

  The first render matches the server's HTML, and the page then shows what the browser opened: an SSG page opened as `/products?page=2` hydrates the server's `/products`, shows page 2 after the first render, and keeps `?page=2` in the address bar.

  - **The start commits the server's state.** `hydrateRouter` starts at the payload's `path` and completes the state that path matches from the payload, when the payload's route is the one its path matches and both print the same path: a key a route's `encodeParams` keeps off the URL, a value that prints no key (`[]`) and a key `decodeParams` answers `undefined` for are taken from the payload. A guard or a plugin that resolves that route and path while the start runs gets the completed state too.
  - **With a URL plugin, the address decides.** The router starts at an address that shows the server's state, as `start()` does. An address that shows another state is held: the start writes no URL, and the router gains `router.completeHydration()`.
  - **`router.completeHydration()`** moves the router to the state the address shows. Every call returns one promise, and the step runs once, a microtask after the first call. It waits for a navigation that runs, and moves only while the router is still on the server's state and the browser still shows the address it opened, so an application that redirects on mount keeps its redirect; an address a script rewrote in place to the server's path ends the step without a move. The step replaces the current entry — under `browser-plugin` and `hash-plugin` also one the application pushed at the same address before it — and runs the target's `canActivate`; when a newer navigation supersedes it and leaves the router on the server's state, it moves once more. The adapters call it after their first render.
  - **Its promise resolves once the router shows what the address shows, or has stopped**, and rejects with what kept the router on the server's state: a guard's refusal or a cancel nothing took over, an error of its navigation such as a loader's, an address no route matches under `allowNotFound: false`, a newer navigation that supersedes its second move, a navigation of the browser's own the router refused — a Back, a Forward, or under `navigation-plugin` a link — when the step runs before the browser shows the address it opened again, an address rewritten in place to another path, or the failure of the start a call waited for. Each failure of the step is one line of the router's logger — an `ssr-utils` warning, or the router's own error for a rejection it does not expect; the start's failure rejects `hydrateRouter` too, and the step adds no line for it. A dropped promise raises no unhandled rejection; a promise chained from it without a rejection handler does, as one chained from `navigate()` does.
  - **The step's commit is marked.** While its listeners run, it carries `state.context.hydration`, a `HydrationMark` (new type export): `{ completes: true, keepsPage }`, where `keepsPage` says whether the commit stays on the server's page — the same route and params. The adapters' announcer and view transitions treat a commit that keeps the page as the page load, and the SSR loader plugins answer the step from the payload when it describes the target.
  - **`getHydrationState(router)`** answers during the step's navigation too.

  **BREAKING CHANGE:**

  - With a URL plugin and an address that shows another state, the router stays on the server's state until `router.completeHydration()` runs. An integration without one of the adapters calls `router.completeHydration?.()` once the page is on screen. Upgrade `@real-router/ssr-utils` together with the URL plugin, the adapter and the SSR loader plugins.
  - In that case `hydrateRouter` rejects before `start()` when the router already has a `completeHydration` member (`PLUGIN_CONFLICT`), or when `limits.maxListeners` leaves no room for its listeners.
  - `getHydrationState` returns a copy of the payload's `name`, `params`, `search`, `path` and `context`, not the payload object itself; another top-level field is not carried.
  - The package augments `StateContext` with `hydration?: HydrationMark`: a program that declares its own `StateContext.hydration` no longer compiles beside it.

## 0.7.2

### Patch Changes

- [#3230](https://github.com/greydragon888/real-router/pull/3230) [`2c36e6b`](https://github.com/greydragon888/real-router/commit/2c36e6bc5c1c4f5345596f462c30c07f8c228591) Thanks [@greydragon888](https://github.com/greydragon888)! - An unawaited `hydrateRouter()` no longer leaves an unhandled rejection ([#3198](https://github.com/greydragon888/real-router/issues/3198))

  The promise `hydrateRouter()` returns keeps `router.start()`'s policy for a call nobody awaits: a guard's refusal, a cancel, an already started router and a path no route matches under `allowNotFound: false` leave nothing behind, and an unexpected error is logged by the router's logger instead of leaving an unhandled rejection.

  - The line reads `Unexpected hydrateRouter error` under `ssr-utils` — an unawaited `router.start()` writes `Unexpected start error` under `router.start` — for an unexpected error of the start, for a refusal `start()` throws synchronously, such as a disposed router's, and for a failure of the call's own, such as a deserializer that throws, rejects or answers `null`, or a payload that is not JSON. Each still rejects the promise, and one handled before the calling code yields is not reported. A platform handler of unhandled rejections, such as Sentry's global one, no longer sees them: route the router's logger to it.
  - A value that is not a router of this copy of core — a `Proxy` over one (Vue `reactive()`), a router of another copy of `@real-router/core`, an object that is not a router — is refused with core's `TypeError` thrown synchronously, before the deserializer runs, rather than as a rejection after it: a `.catch()` on the call no longer receives it, and `await` inside `try` still does.

## 0.7.1

### Patch Changes

- [#3151](https://github.com/greydragon888/real-router/pull/3151) [`b105e26`](https://github.com/greydragon888/real-router/commit/b105e269be89828e3444f4ee5263b839ee45879b) Thanks [@greydragon888](https://github.com/greydragon888)! - Await a `deserialize` that answers a promise, and reject with its reason ([#3117](https://github.com/greydragon888/real-router/issues/3117))

  `hydrateRouter` took what `deserialize` returned for the parsed state, so an
  `async` deserializer — a parser loaded on demand, say, which the
  `(json: string) => unknown` type admits — handed it a promise. With a URL
  plugin the router started from the URL and the hydration scratchpad held the
  promise, so the SSR loader plugins ran their loaders again on first paint;
  without one, the call rejected with
  `TypeError: [router.start] path must be a string, got undefined`. A rejection
  of the deserializer was unhandled either way.

  The answer is now adopted by core's `adoptThenable` and awaited before the
  router is read or started: the router hydrates with the payload it parsed, and
  a rejection rejects `hydrateRouter` with the deserializer's own reason, as its
  throw does. A synchronous answer is not awaited, so `router.start()` still runs
  within the call's synchronous part.

## 0.7.0

### Minor Changes

- [#3043](https://github.com/greydragon888/real-router/pull/3043) [`c42b364`](https://github.com/greydragon888/real-router/commit/c42b364b25e08edcfb12ee9b8b667e3978686425) Thanks [@greydragon888](https://github.com/greydragon888)! - `getStaticPaths` treats every `search` value the query format prints as no key as absence, not only an empty array ([#3037](https://github.com/greydragon888/real-router/issues/3037))

  - An entry such as `{ search: { tags: null } }` under `nullFormat: "hidden"` builds the page without `tags`, as `{ search: { tags: [] } }` does since [#3035](https://github.com/greydragon888/real-router/issues/3035). So do an array of only nulls under `nullFormat: "hidden"` and `[null]` under `arrayFormat: "comma"`. The check asks core's `printsNoQueryKey` under the router's own `queryParams`, the rule the URL is printed by. The 0.6.0 notes list `null` under `nullFormat: "hidden"` as still refused; it is accepted now.
  - The value asked about is the entry's own, before the route's `encodeParams`: a value that prints, but that the encoder leaves out of the URL and that neither `decodeParams` nor `defaultSearch` gives back, is still refused. The refusal names that cause and no longer lists a value that prints as no key among its causes.
  - In `params` nothing changes: `{ params: { tags: [] } }` is still refused.

  **Breaking Change:** an entry holding such a value in `search` builds the page instead of throwing, under a key the route declares nowhere with `queryParamsMode: "default"` or `"strict"` too. The README and the wiki said `null` under `nullFormat: "hidden"` throws.

  **Migration:** none, unless a build relied on that throw. A value that prints still throws under a key the URL does not carry.

### Patch Changes

- Updated dependencies [[`c42b364`](https://github.com/greydragon888/real-router/commit/c42b364b25e08edcfb12ee9b8b667e3978686425)]:
  - @real-router/core@0.172.0

## 0.6.0

### Minor Changes

- [#3038](https://github.com/greydragon888/real-router/pull/3038) [`af793d0`](https://github.com/greydragon888/real-router/commit/af793d00c2186938f44963662677519c7b68c1c5) Thanks [@greydragon888](https://github.com/greydragon888)! - `getStaticPaths` treats an empty array in `search` as absence, and a refusal names more of its causes ([#3035](https://github.com/greydragon888/real-router/issues/3035))

  - An entry such as `{ search: { tags: [] } }` builds the page without `tags`, as `{ search: { tags: undefined } }` does. Core's query build prints no key for an empty array in any `arrayFormat`, so the lost-key check refused such an entry and blamed the wrong channel or a missing declaration. A route whose `encodeParams` leaves an empty list out builds its page the same way. The `@real-router/core` 0.171.1 notes list an empty tag list as still refused; it is accepted now.
  - In `params` an empty array is a value like any other: `{ params: { tags: [] } }` is still refused.
  - Any other value whose key does not come back from matching the URL is still refused: `null` under `nullFormat: "hidden"`, say, or a value the route's `encodeParams` leaves out that neither its `decodeParams` nor its `defaultSearch` gives back. The message names that cause; leave the key out of that page's entry. A key supplied in both bags is judged by its `search` value.
  - A key the route's `decodeParams` drops, or one the URL loses to another route — a static `/about` takes the URL `/:slug` builds for `about` — is refused as before, and the message now names that cause beside the channel and the declaration.

  **Breaking Change:** a key the route declares nowhere, holding an empty array in `search` under `queryParamsMode: "default"` or `"strict"`, builds the page instead of throwing. The README and the wiki said such a key throws.

  **Migration:** none, unless a build relied on that throw. A non-empty value under such a key still throws.

## 0.5.0

### Minor Changes

- [#3013](https://github.com/greydragon888/real-router/pull/3013) [`5a41522`](https://github.com/greydragon888/real-router/commit/5a41522698f7e08132efe5f932f1dcd9591e39ae) Thanks [@greydragon888](https://github.com/greydragon888)! - `createRequestScope` stops its router when the request's `signal` aborts ([#2976](https://github.com/greydragon888/real-router/issues/2976))

  A request is closed when its `signal` aborts, and only then. The scope then
  stops `scope.router`: the signal of a guard still running and the signals
  `lifecycle-plugin` hands its hooks abort, and a `start()` still running rejects
  with `CANCELLED` — before the commit, and after it while a start interceptor
  such as an SSR loader still works. A `start()` of a request closed before it —
  before the scope was built or after — rejects the same way once its interceptor
  chain reaches the scope's own start interceptor: one added after the scope runs
  first, and if it settles before it calls `next()`, its outcome stands. The
  router's logger writes nothing for a `CANCELLED` start. A closed request no
  longer leaves its router running until `dispose()`, and `scope.dispose()`
  removes the scope's `abort` listener from the request's signal.

  **Breaking Change:** `createRequestScope(request, base, deps?)` takes a
  `RequestLike` — a Web `Request`, or a Node request through its `req.signal` —
  and reads nothing else of it. `IncomingMessageLike` and `RequestScopeSource` are
  removed, and so is the Node branch that aborted a signal of its own on the
  request's `"close"` event: that event says the request message ended — for a
  POST, once its body has been read, while the client still waits for its
  response. A request whose `signal` is not an `AbortSignal` — one without a
  boolean `aborted`, or without `addEventListener` or `removeEventListener` —
  throws a `TypeError` that names what to pass, before any clone of `base` is
  built.

  **Migration:**

  - Pass the request itself — a Node request with its `req.signal`, or a Web
    `Request` — not an object whose signal comes from `req.on("close")`.
  - A server entry answers a closed request with neither a page nor an error, and
    recognises it by the aborted `signal`, not by the code of a rejection: a React
    render started after the close throws on `useRoute`, since the stopped router
    has no active route.
  - A Node request's `req.signal` aborts only when the client goes away from Node
    24.20.0 on the 24 line and 26.7.0 on the 26 line. On 24.16–24.19 and
    26.1–26.6 it also aborts once the request message completes normally, so the
    scope stops the router while the client may still wait for its response. On
    26.0, before 24.16 and on Node 22 a request has no `signal`, and
    `createRequestScope(req)` throws. On all of these, pass an object whose
    `signal` aborts only when the client goes away.

### Patch Changes

- Updated dependencies [[`5a41522`](https://github.com/greydragon888/real-router/commit/5a41522698f7e08132efe5f932f1dcd9591e39ae)]:
  - @real-router/core@0.171.0

## 0.4.0

### Minor Changes

- [#2998](https://github.com/greydragon888/real-router/pull/2998) [`457cfcf`](https://github.com/greydragon888/real-router/commit/457cfcfa5936bb7a37001e5e908be4089d3b0aee) Thanks [@greydragon888](https://github.com/greydragon888)! - Export `withTimeout` and the loader errors `LoaderNotFound`, `LoaderRedirect` and `LoaderTimeout` ([#2977](https://github.com/greydragon888/real-router/issues/2977))

  A loader throws `LoaderNotFound` or `LoaderRedirect`, and `withTimeout` rejects with `LoaderTimeout` once its deadline passes; the server's handler maps each to a 404, a 30x or a 504. `@real-router/ssr-data-plugin/errors` and `@real-router/rsc-server-plugin/errors` re-export these four names.

  - `instanceof` holds for an error made by another copy of `@real-router/ssr-utils` — the one a plugin keeps when the application's own `ssr-utils` leaves the plugin's range — and by its other build, ESM or CJS: each instance carries a mark under `Symbol.for("@real-router/ssr-utils/loader-error")`, and `instanceof` against one of these classes admits a value that carries its mark, besides what the prototype chain admits.
  - An application's subclass reads its own prototype chain alone, so `instanceof ProductNotFound` admits no plain `LoaderNotFound`, and TypeScript narrows to the subclass.
  - The `code` field (`"LOADER_NOT_FOUND"`, `"LOADER_REDIRECT"`, `"LOADER_TIMEOUT"`) tells the errors apart as well, without importing the classes.

## 0.3.0

### Minor Changes

- [#2408](https://github.com/greydragon888/real-router/pull/2408) [`c4c47b6`](https://github.com/greydragon888/real-router/commit/c4c47b66aec487ad637d921bd17b25d1d28debad) Thanks [@greydragon888](https://github.com/greydragon888)! - The hydration scratchpad lives in this package, read through `getHydrationState(router)` ([#2361](https://github.com/greydragon888/real-router/issues/2361))

  `hydrateRouter` deposits the parsed server state before `router.start()` and
  restores the previous value when that call settles, exactly as before — but
  into a scratchpad this package owns rather than a slot on core's internals.
  `getHydrationState(router)` returns what the in-flight `hydrateRouter` call
  deposited, or `null` outside one. There is no exported way to write it, so an
  application cannot pre-populate it to skip a loader outside hydration.

  `hydrateRouter` still refuses a value that is not a router, a `Proxy` over one
  and a router built by another copy of `@real-router/core`, with core's message:
  the scratchpad is keyed by router identity, and a plugin reads it with the
  router it was installed on.

### Patch Changes

- Updated dependencies [[`c4c47b6`](https://github.com/greydragon888/real-router/commit/c4c47b66aec487ad637d921bd17b25d1d28debad)]:
  - @real-router/core@0.141.0

## 0.2.5

### Patch Changes

- [#2346](https://github.com/greydragon888/real-router/pull/2346) [`70c8f18`](https://github.com/greydragon888/real-router/commit/70c8f18fad5c6663d0de118c18376d40c0c8a939) Thanks [@greydragon888](https://github.com/greydragon888)! - An enumerated leaf that forwards must land on a URL the manifest produced ([#2256](https://github.com/greydragon888/real-router/issues/2256))

  Since [#2250](https://github.com/greydragon888/real-router/issues/2250) an href RESOLVES the `forwardTo` chain, so `<Link routeName="old">` renders the TARGET's URL. `getStaticPaths` prints the LITERAL form — the one that answers about the route it was NAMED (INVARIANTS [#8](https://github.com/greydragon888/real-router/issues/8)) — so an entry supplied for a forwarding source wrote a file at the SOURCE's URL while the href that reaches users named one the manifest never produced. On a static host that is a silent 404, and nothing in the build failed.

  ```
  entries: old → [{ params: { id: "1" } }],  fresh → [{ params: { id: "2" } }]

  manifest        /home | /old/1 | /fresh/2?tab=a | /bare
  navigate(old,1) /fresh/1?tab=a                              ← no file
  ```

  `getStaticPaths` now fails the build, naming both URLs — the same posture `findLostKeys` already takes, for the reason recorded beside it: SSG is a build step, so failing it is cheap and it is the only signal the author gets.

  **The trigger is `forwardTo` on an enumerated leaf, not "the target takes params".** The issue framed the risk as a target that takes params with differing entry sets; measured, a parameterless source forwarding to a route with CHILDREN lands on `/parent`, which a leaf-only enumerator never emits. Both shapes are covered because the predicate asks where the link lands, not what the target declares.

  **The check asks `forwardState` — the door `buildHref` asks.** Not `buildNavigationState`, which the issue proposed: both resolve the whole chain and the URL is identical, but the committing door opts into `reportUndeclaredParamKey`, and enumerating a manifest commits nothing. Asking a different door than the href asks is how a check and the thing it checks drift apart.

  ⚠ **It reports; it never emits.** Leaf-only enumeration is an explicit contract ([#608](https://github.com/greydragon888/real-router/issues/608), closed NOT_PLANNED — explicit over magic), so inferring a page the author did not enumerate is exactly what that decision refuses. The message names the source, the URL every link renders, and the two ways out: enumerate the target, or drop the source from `entries` and let the link resolve at runtime.

  Nothing changes for a manifest that already covers its targets, for a leaf with no entry, or for a leaf that does not forward — each has a control cell. `packages/ssr-utils/CLAUDE.md` records the rule and the six `ssg/` example READMEs carry the one-line requirement.

## 0.2.4

### Patch Changes

- [#2147](https://github.com/greydragon888/real-router/pull/2147) [`e30f07e`](https://github.com/greydragon888/real-router/commit/e30f07e1859aa2d39efd1613b531c42b5eea51f7) Thanks [@greydragon888](https://github.com/greydragon888)! - Stop `createRequestScope` from installing `dispose` under the string `"undefined"` on Node 22 ([#2117](https://github.com/greydragon888/real-router/issues/2117))

  The returned scope was built with `[Symbol.asyncDispose]: dispose` as a computed key in an object literal. `Symbol.asyncDispose` reaches Node in 24.0.0, so on Node 22 LTS that key evaluated to `undefined` and was coerced to the **string** `"undefined"` — a junk member on a handle callers enumerate, log and snapshot:

  ```js
  Object.getOwnPropertyNames(createRequestScope(req, base));
  // Node 22, before: ["router", "signal", "dispose", "undefined"]
  // Node 22, now:    ["router", "signal", "dispose"]
  ```

  The key is now resolved the way a transpiler's `await using` helper resolves it — the well-known symbol where the host has one, `Symbol.for("Symbol.asyncDispose")` where it does not — so it is a symbol on every host and no host value can become a property name. The read happens per call rather than once per module, so a polyfill loaded after this module still reaches the scopes built afterwards.

  **`await using` now works on Node 22** under an esbuild-lowered build (Vite and vitest transpile that way), because the registry key is exactly the one esbuild's helper looks for. It still fails under `tsc` at a downlevel target: that helper throws `TypeError: Symbol.asyncDispose is not defined.` before it looks at the object, so nothing on the scope can rescue it. The documented `try/finally` + `await scope.dispose()` form is unchanged and works everywhere.

  Nothing changes on a runtime that ships the symbol: the member is present exactly as before, pinned by an assertion on its full property descriptor.

## 0.2.3

### Patch Changes

- [#2104](https://github.com/greydragon888/real-router/pull/2104) [`6d8762e`](https://github.com/greydragon888/real-router/commit/6d8762eacfc459a42cb9489a09f03617e443e5e2) Thanks [@greydragon888](https://github.com/greydragon888)! - `serializeRouterState` reads the caller's `state.context` once ([#2085](https://github.com/greydragon888/real-router/issues/2085))

  The door takes a `State`, so the slot may be an application's own accessor and
  every read of it is a call into that code. It was read twice on the
  `excludeContext` path — and the first answer was discarded a line later, so the
  extra call bought nothing.

## 0.2.2

### Patch Changes

- [#2076](https://github.com/greydragon888/real-router/pull/2076) [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2) Thanks [@greydragon888](https://github.com/greydragon888)! - `serializeRouterState` builds its filtered record through a captured `Object.create` ([#2072](https://github.com/greydragon888/real-router/issues/2072))

  The prototype-less record that stops a filtered context key from being dropped by
  the prototype chain was built through the live intrinsic.

  ⚠ Capture narrows the window from "any time after boot" to "before this module
  loads"; a shim evaluated ahead of the router still wins ([#1798](https://github.com/greydragon888/real-router/issues/1798)). It is robustness
  against polyfills, instrumentation, extensions and test doubles, not a security
  boundary.

## 0.2.1

### Patch Changes

- [#1995](https://github.com/greydragon888/real-router/pull/1995) [`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195) Thanks [@greydragon888](https://github.com/greydragon888)! - Deciding intrinsics are read from a module-load capture ([#1971](https://github.com/greydragon888/real-router/issues/1971))

  4 reads of `Object.keys` / `hasOwn` / `entries` / `values` /
  `getPrototypeOf` in this package went to the live global, where an application
  can re-point them after boot. They are now read once at module load — the
  doctrine `@real-router/core`'s `guards.ts` states, extended across the repository
  by the sweep in [#1971](https://github.com/greydragon888/real-router/issues/1971).

  Two different consequences, one per file. In `serializeRouterState` the read
  builds the hydration payload, so an empty answer ships a payload missing fields
  the client expects. In `getStaticPaths` the reads are the LOST-KEY detector — it
  round-trips each entry through `matchPath` and reports a supplied key that did
  not survive — so a re-pointed `entries` or `keys` does not drop a path: it makes
  the detector go silent, and a manifest quietly missing pages ships without the
  warning that exists to catch it. That is this issue's own failure mode, in a
  guard.

  ⚠ **What capture does NOT buy**, stated because the doctrine states it: it
  narrows the window from "any time after boot" to "before the module loads". A
  shim evaluated ahead of the module still wins ([#1798](https://github.com/greydragon888/real-router/issues/1798)).
  This is robustness against polyfills, RUM/APM instrumentation, browser extensions
  and test doubles — not a security boundary, since re-pointing `Object.keys`
  already requires script execution.

  No behaviour change in a healthy environment: an intrinsic nobody touched answers
  the same either way.

## 0.2.0

### Minor Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Give `getStaticPaths` entries two channels, and refuse a key that cannot reach the URL ([#1580](https://github.com/greydragon888/real-router/issues/1580))

  `StaticPathEntries` was single-bag by construction, and every bag went to the
  PATH channel. Since `buildPath` stopped printing a query string out of the params
  bag (nav-pipeline Phase 2, [#1548](https://github.com/greydragon888/real-router/issues/1548)), any entry set that varied a QUERY param
  produced the same URL for every variant — the SSG manifest silently lost pages:

  ```ts
  // Route: /list?sort&page
  entries = { list: async () => [{ sort: "asc" }, { sort: "desc" }] };
  await getStaticPaths(router, entries);
  // before this fix: ["/list", "/list"]   ← two entries, one page
  ```

  **An entry now names its channels** — `{ params?, search? }`, both optional:

  ```ts
  entries = {
    list: async () => [
      { search: { sort: "asc", page: "1" } },
      { search: { sort: "desc", page: "1" } },
    ],
    doc: async () => [{ params: { id: "a" }, search: { rev: "1" } }],
  };
  ```

  Breaking for anyone on the flat form: wrap it in `params`
  (`{ id: "1" }` → `{ params: { id: "1" } }`). There is deliberately no
  single-bag alternative — which channel a key belongs to is the caller's contract
  everywhere else in the router (`navigate` throws on a declared query name handed
  in the path bag), a flat bag cannot express it, and keeping it would have kept
  the shape that caused the bug.

  **And a key that does not reach the URL now fails the build** rather than
  collapsing pages, because the type cannot catch every case — the wrong channel
  (`{ params: { sort } }` for a `?sort`) and a key the route declares nowhere (the
  mode gate drops it under `default` / `strict`) both still type-check:

  ```
  [getStaticPaths] Route "list" built "/list", which does not carry `sort`.
  Every entry differing only in that key generates the same page, so the manifest
  silently loses the rest. …
  ```

  The check asks the URL, not the route's declarations, and that is load-bearing:
  the registry deciding a key's channel is the one that PRINTS ([#1556](https://github.com/greydragon888/real-router/issues/1556)), so
  re-deriving it here would drift from it. Reading `paramMeta.queryParams` off the
  leaf node was measured wrong three ways — it reports the `/items/:id?id`
  collision as a query name (core excludes it, [#843](https://github.com/greydragon888/real-router/issues/843)/[#1549](https://github.com/greydragon888/real-router/issues/1549)) and it sees neither an
  ancestor's `?q` nor a `setRootPath("?lang")` declaration. Matching the built URL
  back sees all three and adapts to `queryParamsMode` for free. It compares
  PRESENCE, not values, so a route's `encodeParams` may still rewrite a value on
  the way out. Cost is ~0.5 µs per entry — 5 ms per 10 000 pages, on a build step —
  and entries that supply nothing skip it entirely.

### Patch Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - `serializeRouterState` now includes `state.search` ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  Under RFC-4 M2 the query channel lives in `state.search`, separate from
  `state.params`. `serializeRouterState`'s payload still only carried
  `{ name, params, path, context }` — the `search` field was silently dropped
  from the SSR → client transport, even though `SerializedRouterState`
  (`Omit<State, "transition">`) already typed it as present. A consumer reading
  `window.__SSR_STATE__.search` on the client got `undefined` for every query
  value. The payload now includes `search`, matching the type it was already
  declared to have.

## 0.1.0

### Minor Changes

- [#1544](https://github.com/greydragon888/real-router/pull/1544) [`22e7d44`](https://github.com/greydragon888/real-router/commit/22e7d4441fbf5f70c55f50a8ab08615991a4d427) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `@real-router/ssr-utils` package — SSR/SSG/hydration helpers extracted from core ([#1543](https://github.com/greydragon888/real-router/issues/1543))

  New standalone package hosting the router-level SSR primitives previously
  exposed via the `@real-router/core/utils` subpath: `serializeState`,
  `serializeRouterState`, `hydrateRouter`, `getStaticPaths`, and
  `createRequestScope`. Isomorphic (server + client), depends on
  `@real-router/core` as a peer.

  **Migration:**

  ```diff
  - import { hydrateRouter, serializeRouterState } from "@real-router/core/utils";
  + import { hydrateRouter, serializeRouterState } from "@real-router/ssr-utils";
  ```

  `SerializedRouterState` is now defined in `@real-router/core/types` (core owns
  the shape of its own hydration scratchpad) and re-exported from
  `@real-router/ssr-utils` for backward-compatible imports.
