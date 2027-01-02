# @real-router/sources

## 0.23.0

### Minor Changes

- [#3540](https://github.com/greydragon888/real-router/pull/3540) [`43ddeeb`](https://github.com/greydragon888/real-router/commit/43ddeebc762e4fd9143e319f65e90f1077e6b0ce) Thanks [@greydragon888](https://github.com/greydragon888)! - Export the type `NormalizedActiveOptions` ([#3454](https://github.com/greydragon888/real-router/issues/3454))

  It is the type of `DEFAULT_ACTIVE_OPTIONS` and of what `normalizeActiveOptions()` returns: `{ strict, ignoreQueryParams, hash }`. An adapter that emits declarations can put either under a name of its own. TypeScript refused `export const defaults = DEFAULT_ACTIVE_OPTIONS` with TS4023, because the type had no name to import.

### Patch Changes

- Updated dependencies [[`43ddeeb`](https://github.com/greydragon888/real-router/commit/43ddeebc762e4fd9143e319f65e90f1077e6b0ce)]:
  - @real-router/core@0.201.0

## 0.22.0

### Minor Changes

- [#3491](https://github.com/greydragon888/real-router/pull/3491) [`eab54b4`](https://github.com/greydragon888/real-router/commit/eab54b43c8c4e58e80baf17f7e9a9675b7890f92) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `createRouteExitGate`: `guardLeaveListener` for an adapter that shows a route after the router has announced it ([#3484](https://github.com/greydragon888/real-router/issues/3484))

  A navigation may leave a route that the framework has not shown yet, while the page before is still on the screen. That page has had its exit, and `guardLeaveListener` asks it again.

  - `createRouteExitGate(handler, { shown, keeps }, options?)` asks the adapter which route the framework has shown last, and whether the views around the component would keep its page for a route.
  - It returns `onLeave`, the listener for `router.subscribeLeave()`, and `release()`, which the adapter calls as the component goes.
  - A page that has had its exit hears the exit from a route that is not on the screen only if that route is its own, or if the router comes back to one of its own. For the exit from such a route the router waits for a handler until `release()` at the latest.
  - Where `shown()` is `undefined`, the gate does what `guardLeaveListener` does.

  The types are `ExitPage` and `RouteExitGate`. `guardLeaveListener` stays as it is.

## 0.21.0

### Minor Changes

- [#3436](https://github.com/greydragon888/real-router/pull/3436) [`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf) Thanks [@greydragon888](https://github.com/greydragon888)! - `createRouteSource` and `createRouteNodeSource` show a navigation to the URL already shown ([#2946](https://github.com/greydragon888/real-router/issues/2946))

  **Breaking Change:** a connected source no longer compares the `path` and the hash of two states. When a navigation that was no `reload` kept both, the source kept the old `route` object, so a page that found no record and called `navigateToNotFound()` stayed on the screen while the router was at the 404. Now `createRouteSource` takes every state that the router announces, and `createRouteNodeSource` every one that touches its node. Each brings a new snapshot and tells the listeners: after `navigateToNotFound()`, after `force: true` onto the page shown, and after `replace()` of the route table.

  - One exception: the not-found page committed again at the URL it is shown at, by another `navigateToNotFound()` or by a `replace()`. The snapshot stays, no listener is told, and `previousRoute` is still the page the visitor left.
  - A `replace()` that drops the route of the page shown puts the not-found page on the screen until the next navigation lands, and an async guard or a leave animation can hold that one. The router already committed the not-found page there. To keep the page, leave its route in the new table.
  - After `force: true` onto the page shown, `route.context` is that of the new navigation. What a loader published there is gone until the loader runs again, as after a `reload`: call `invalidate(router, "data")` ahead of the navigation.
  - `createRouteEnterGate` answers once per `route.transition`, where it answered once per `route` object. A page that stays through `replace()` is a new state with the same `transition`, and its enter handler does not run for it.

  **Migration:** what depends on `route` runs for each of these navigations. An effect that itself navigates to the page shown with `force`, or calls `replace()`, no longer stops, as one with `reload` never did. Let it depend on `route.path`.

- [#3436](https://github.com/greydragon888/real-router/pull/3436) [`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `createLiveRouteNodeSource()` and `createLiveRouteSource()`, for an adapter that creates components while the router announces a navigation ([#2946](https://github.com/greydragon888/real-router/issues/2946))

  Router listeners run in the order they subscribed, so a component that an earlier listener creates reads its route before the source has heard of the navigation. `getSnapshot()` of a live source gives such a read the snapshot that the source is about to tell, and its listeners are told in their turn. `createRouteNodeSource()` and `createRouteSource()` answer with what they told last, as before.

  `createLiveRouteNodeSource(router, nodeName)` is cached per router and node, and `createLiveRouteSource(router)` makes a source per call, as their counterparts do.

### Patch Changes

- Updated dependencies [[`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf)]:
  - @real-router/core@0.193.1

## 0.20.0

### Minor Changes

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - The error snapshots hold the error as it was thrown, typed `RouterError | Error | null` ([#3088](https://github.com/greydragon888/real-router/issues/3088))

  **Breaking Change:** `RouterErrorSnapshot.error` and `DismissableErrorSnapshot.error` were typed `RouterError | null`. `@real-router/core` now hands on what was thrown, so the `AuthError` of a `canActivate` guard is in the snapshot itself, where a `RouterError` coded `CANNOT_ACTIVATE` stood for it. Code that reads `snapshot.error?.code`, or passes `snapshot.error` on as a `RouterError`, stops compiling.

  - `createErrorSource`, `getErrorSource` and `createDismissableError` also show a navigation that fails before its transition starts. When a `forwardTo` callback throws, or `navigateToDefault()` has no default route, `toRoute` is `null`.

  **Migration:** ask for the class before the code.

  ```diff
  + import { RouterError } from "@real-router/core";

    const { error } = getErrorSource(router).getSnapshot();
  - const label = error?.code;
  + const label = error instanceof RouterError ? error.code : error?.name;
  ```

### Patch Changes

- Updated dependencies [[`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2)]:
  - @real-router/core@0.190.0

## 0.19.1

### Patch Changes

- [#3291](https://github.com/greydragon888/real-router/pull/3291) [`e3fdd3c`](https://github.com/greydragon888/real-router/commit/e3fdd3ccfe8b0d62c13d09c2a39f35f80d8a4a57) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove the unreachable same-paths dedup guard from `createTransitionSource` ([#2893](https://github.com/greydragon888/real-router/issues/2893))

  Nothing changes for a consumer. Every `TRANSITION_START` and `TRANSITION_LEAVE_APPROVE` already produced a new snapshot: core cancels a transition before it starts the one that supersedes it, and a leave approval carries the `toState` and `fromState` objects its start carried. The snapshot's `toRoute` and `fromRoute` are the event's own states, as in the released version.

## 0.19.0

### Minor Changes

- [#3214](https://github.com/greydragon888/real-router/pull/3214) [`de90d87`](https://github.com/greydragon888/real-router/commit/de90d87cba9dbe3a82403eeedca51eeabf2e8ddf) Thanks [@greydragon888](https://github.com/greydragon888)! - Answer a link's active state with `router.isActiveRoute`, so a link to a route that declares `forwardTo` is lit on the page the forward lands on ([#2947](https://github.com/greydragon888/real-router/issues/2947))

  **Breaking Change:** the active state of a default-options `<Link>` is no longer a comparison of route names, and `createActiveRouteSource` no longer skips navigations between routes its name is not related to.

  - `createActiveNameSelector`, behind the default-options `<Link>` of React, Preact, Vue, Svelte and Angular, asks `router.isActiveRoute(name)` once per subscribed name on every navigation and notifies a name only when its answer changes. A link to a forwarding route (a target, a callback, a forward out of the route's own subtree) is lit on the page the forward lands on and dark once the user leaves it.
  - Core compares params as well: a link with no params to a route with `defaultParams` is lit only where the current params equal those defaults, and a link with no params to a route whose path declares a param with no default (`users.view` at `/users/:id`) is dark on `/users/123`. Both were lit by name.
  - `createActiveRouteSource` asks core on every navigation, so its answer follows a forward too.
  - `isActive(name)` answers a subscribed name from the answer it holds and asks core for any other name. While the router has no state the selector does not ask core, so a dynamic `forwardTo` does not run for it before `start()` or after `stop()`.
  - With `@real-router/validation-plugin`, a name its `isActiveRoute` check refuses (a malformed or non-string name) throws from `createActiveNameSelector().subscribe` while the router has a state, before the name is registered, as `createActiveRouteSource` and `router.isActiveRoute` already did in every state. A name subscribed before `start()` is registered without asking core, and each navigation re-throws the refusal asynchronously.
  - A `createActiveNameSelector().subscribe` the router refuses at its listener limit (`limits.maxListeners`) throws and leaves nothing behind: the refused listener is never called, and the selector disconnects once its last consumer leaves. The selector registered the name before it connected, so a refused listener was called once the selector connected for another name, and the selector stayed connected after every later consumer left.
  - Every navigation costs at most one `router.isActiveRoute` call per subscribed name and per connected `createActiveRouteSource`. For a route whose `forwardTo` is a callback, a call runs the callback whenever the route is not active without the forward.
  - `@real-router/route-utils` is no longer a dependency.

  **Migration:** a link with no params to a param route is lit only where core says. To keep a menu item lit on every page of such a route, point its active check at the parent route, which is lit on every page under it when it declares no params of its own; a link with params is lit on the page it points at.

## 0.18.0

### Minor Changes

- [#3179](https://github.com/greydragon888/real-router/pull/3179) [`2d543b7`](https://github.com/greydragon888/real-router/commit/2d543b7094e4f3bfba61251a84249bc174ee557c) Thanks [@greydragon888](https://github.com/greydragon888)! - Type the listener of `RouterSource.subscribe` and `ActiveNameSelector.subscribe` as returning `unknown` ([#3172](https://github.com/greydragon888/real-router/issues/3172))

  When a listener returns a promise or another thenable, a source or an active-name selector adopts it and re-throws its rejection in a microtask, as it re-throws the listener's throw. Both slots still declared the listener `() => void`, so typed lint reported an `async` listener as a misused promise (`@typescript-eslint/no-misused-promises`). They now declare `() => unknown`, and so does the `subscribe` of every source and selector the factories return. Every listener these slots accepted still fits, `subscribe` still fits the `(onStoreChange: () => void) => () => void` shape of React's `useSyncExternalStore`, and nothing changes at runtime.

  **Breaking Change:** an implementation of either interface now receives a listener typed `() => unknown`, and `Parameters<RouterSource<T>["subscribe"]>[0]` is that type too. Code that uses the listener's call as `void` stops compiling: TS2322 for `(): void => listener()`, a function declared `: void` or `: Promise<void>` that returns the call, or a `void` variable the call initialises, and TS2345 for the call passed to a `void` parameter. The listener no longer fits a callback type that returns a union with `void`, such as `guardLeaveListener`'s handler, which returns `void | Promise<void>` (TS2345). Under `strictFunctionTypes`, which `strict` turns on, an implementation whose listener parameter is declared `() => void | Promise<void>` no longer fits either interface (TS2328, or TS2416 for a class). A statement call `listener();`, and an arrow whose `void` type comes from its context (`queueMicrotask(() => listener())`), compile as before, and so does an implementation that declares its listener `() => void`.

  **Migration:**

  - Call the listener as a statement, or drop the `: void` annotation.
  - In an implementation, declare the listener `() => unknown`; an object literal can also leave it unannotated.
  - An `eslint-disable` that silenced a report the old type caused now suppresses nothing: `no-misused-promises` on an `async` listener, or `no-confusing-void-expression` above an implementation's `listener()` call whose value it uses. ESLint reports it as unused, which fails a run with `--max-warnings 0`: remove it. A cast that read the listener's answer (`listener() as unknown`) now draws `no-unnecessary-type-assertion`: drop it.
  - A listener that dropped its promise to quiet the old report (`() => void save()`) still hands the source nothing, and the rejection stays unhandled. Return the promise instead: its rejection is then re-thrown in a microtask, where the host's error handlers see it.

  Also:

  - With the non-default `ignoreVoidReturningFunctions: true` of `@typescript-eslint/no-confusing-void-expression`, a listener arrow whose body is a void call (`() => log()`) is now flagged; a block body clears it.
  - A `RouterSource` written by hand that calls its listeners and drops what they return gets no report for an `async` listener any longer: `no-misused-promises` flagged it where it was passed, and `no-floating-promises` does not see a promise in `unknown`. Its rejection stays unhandled. The package's own sources adopt what a listener returns, so a wrapper over one can return the listener's answer from the listener it registers. The same goes for a listener kept under `Parameters<RouterSource<T>["subscribe"]>[0]` and called by hand.

## 0.17.1

### Patch Changes

- [#3151](https://github.com/greydragon888/real-router/pull/3151) [`b105e26`](https://github.com/greydragon888/real-router/commit/b105e269be89828e3444f4ee5263b839ee45879b) Thanks [@greydragon888](https://github.com/greydragon888)! - Re-throw the rejection of a promise a listener returns, as its throw is re-thrown ([#3117](https://github.com/greydragon888/real-router/issues/3117))

  A source calls its listeners one by one, and so does an active-name selector:
  a listener's throw is re-thrown in a microtask, so the remaining listeners
  still run and the host's error handlers see it. A listener that returned a
  rejected promise — an `async` subscriber, which the `() => void` listener type
  admits — left that rejection unhandled. It now takes the throw's path: what a
  listener returns is adopted by core's `adoptThenable`, and a rejection is
  re-thrown in a microtask. The host sees an uncaught error where it saw an
  unhandled rejection; a promise that resolves changes nothing. A thenable that
  is not a native promise has its `then` read once and called.

## 0.17.0

### Minor Changes

- [#2948](https://github.com/greydragon888/real-router/pull/2948) [`1e507e0`](https://github.com/greydragon888/real-router/commit/1e507e035dd898e4b22fc574277cd563446427ae) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix `getSnapshot()` of a lazy source with no listener returning a stale snapshot ([#2909](https://github.com/greydragon888/real-router/issues/2909))

  `createRouteSource`, `createRouteNodeSource`, `createActiveRouteSource` (and `createActiveSource` off its default-options path) and `createDismissableError` hold no subscription while they have no listener. A read in that window — before the first subscribe, or between the last unsubscribe and the next subscribe — returned the snapshot stored at the last disconnect or at creation. React's `useSyncExternalStore` and the Preact polyfill read during render, before they subscribe, so a remounted `RouteView` rendered the previous route first and ran its effects, a remounted `RouterErrorBoundary` rendered its children instead of the fallback, a `RouterProvider` shown again under `<Activity>` rendered the previous route, and a page boundary reset by a navigation rendered the page that threw again and stayed on its fallback. Svelte's `.current` read outside a reactive context stayed stale.

  - A read with no listener shows the router: route and node sources its current state (a node source while the node is active), an active source its flag recomputed, `createDismissableError` the error source's error. A subscribe right after such a read notifies nobody; one without a read before it still catches up and notifies once when the snapshot changed.
  - After a navigation the source did not take, route and node sources show `previousRoute: undefined`, and any route they show is the router's own state object, a same-path navigation included.
  - A node source re-subscribed with no navigation since the last one it took keeps its snapshot, `previousRoute` included, and notifies nobody.
  - `createDismissableError` also shows an error re-reported while it was disconnected (the same error object with a new version).
  - The first subscribe catches up after it connects. A first subscribe that throws — the router refuses the subscription (a listener cap, a disposed router), or the catch-up throws — is undone: the listener is removed, reads keep following the router, and the next subscribe tries to connect again. On a disposed router every subscribe throws.
  - An active source created and then subscribed computes its flag once instead of twice.

  **Breaking Change:** the same-path deduplication covers the navigations a connected source takes, not one it missed while it had no listener. The README promised that same-path non-reload transitions preserve the snapshot reference and skip listener notifications, and 0.16.0's `createRouteSource` kept its snapshot object across such a navigation missed with no listener and notified nobody at the next subscribe. After a missed navigation, route and node sources now show `previousRoute: undefined` and the router's own state object as `route` (a node source while its node is active) — a new snapshot even when the path did not change — and a subscribe without a read before it is notified once.

  **Migration:** nothing changes for a source that stays connected. Code that compares snapshots by reference across an unmount compares the route's `path` and hash instead, as `stabilizeState` does; code that reads `previousRoute` after a remount treats `undefined` as unknown.

## 0.16.0

### Minor Changes

- [#2917](https://github.com/greydragon888/real-router/pull/2917) [`8289e32`](https://github.com/greydragon888/real-router/commit/8289e32cbc67359a49dfa6a1bff358ea856c0265) Thanks [@greydragon888](https://github.com/greydragon888)! - `canonicalJson` keys a `Date`, a nested object and a non-JSON value as `@real-router/core` compares them ([#2905](https://github.com/greydragon888/real-router/issues/2905))

  `createActiveRouteSource` keys its cache by `canonicalJson(params)` and `canonicalJson(search)`. Two links whose values core tells apart could share one key — a `Date` and its ISO string, `NaN` and `null` — and the second link then showed the first one's active state.

  - A `Date` that is a bag value, or an element of an array value, is spelled by its time, apart from every string. Inside a plain object it stays its ISO string, as `JSON.stringify` spells it for core.
  - A plain object below the bag keeps its own key order: core compares it by `JSON.stringify`. The bag's own keys are still sorted.

  **Breaking Change:** `canonicalJson` throws a `TypeError` where it returned a string, on:

  - a function, a symbol, `NaN` or `±Infinity`, at any depth;
  - `undefined` or a hole in an array that is a bag value or an element of such an array;
  - an object that is not a plain object, an array or a `Date` — a class instance, a `Temporal` value, a `URL`, an object from another realm.

  `Map`, `Set`, `WeakMap`, `WeakSet`, `RegExp`, `BigInt` and cycles throw as before. `createActiveRouteSource`, and `createActiveSource` through it, catch the throw and return a fresh non-cached source whose `destroy()` works, as for `BigInt` params.

  **Migration:** a direct caller of `canonicalJson` catches the `TypeError` for such values. One that parses the returned text finds `{"\u0000Date":<time>}` for a `Date` value, and a nested object's keys in their own order.

### Patch Changes

- Updated dependencies [[`8289e32`](https://github.com/greydragon888/real-router/commit/8289e32cbc67359a49dfa6a1bff358ea856c0265)]:
  - @real-router/core@0.158.0

## 0.15.1

### Patch Changes

- [#2783](https://github.com/greydragon888/real-router/pull/2783) [`9213241`](https://github.com/greydragon888/real-router/commit/9213241980e2a73002420032ab4a1760d85e6db1) Thanks [@greydragon888](https://github.com/greydragon888)! - `createTransitionSource` keeps the transition in flight through a refusal that starts no transition ([#2779](https://github.com/greydragon888/real-router/issues/2779))

  Core reports a navigation it refuses before starting one (`SAME_STATES` or an unknown route name, for instance) and a plugin's `emitTransitionError` on `TRANSITION_ERROR`, and may do so while another transition is in flight. The source read any `TRANSITION_ERROR` as the end of the transition in flight, so a click on a link to the route the router still showed, while a guard held a navigation, reset the snapshot to idle — `isTransitioning`, `isLeaveApproved`, `toRoute` and `fromRoute` — while that navigation was still pending. It now ends the transition only on its own error, the one whose `toState` carries that transition's `context`. Every adapter reads this source: `useRouterTransition` (`injectRouterTransition` in Angular), and the scroll spy, which skips its emits while a transition is in flight.

  When a listener registered before the source ends a transition inside `TRANSITION_START` — by aborting its signal or stopping the router — the source hears the end before the start and shows the transition in flight, as before. An unrelated refusal no longer happens to clear that; the next navigation does.

## 0.15.0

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

## 0.14.41

### Patch Changes

- Updated dependencies [[`f9d41fc`](https://github.com/greydragon888/real-router/commit/f9d41fc60760436f6a1fd5d98744e368f6a78142)]:
  - @real-router/core@0.134.0

## 0.14.40

### Patch Changes

- Updated dependencies [[`907fa45`](https://github.com/greydragon888/real-router/commit/907fa45276873c40e802ba4d5f0f66d4ba1142e0)]:
  - @real-router/core@0.133.0

## 0.14.39

### Patch Changes

- Updated dependencies [[`64fef0e`](https://github.com/greydragon888/real-router/commit/64fef0ef6156dc38cb7bef68edbd0530474bef26)]:
  - @real-router/core@0.132.0

## 0.14.38

### Patch Changes

- Updated dependencies [[`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec)]:
  - @real-router/core@0.131.0

## 0.14.37

### Patch Changes

- Updated dependencies [[`abc5c11`](https://github.com/greydragon888/real-router/commit/abc5c11ca24cc9e445039593bbbfcc00c8f8a61b)]:
  - @real-router/route-utils@0.4.0

## 0.14.36

### Patch Changes

- Updated dependencies [[`be181b8`](https://github.com/greydragon888/real-router/commit/be181b876a28627aaac4d14f2ba3b4332f1623c8)]:
  - @real-router/core@0.130.0

## 0.14.35

### Patch Changes

- Updated dependencies [[`8266141`](https://github.com/greydragon888/real-router/commit/8266141e61597bf4cd83ba7d6c38a0f11db31c1c)]:
  - @real-router/core@0.129.0

## 0.14.34

### Patch Changes

- Updated dependencies [[`5ea7504`](https://github.com/greydragon888/real-router/commit/5ea75040d87450269f7990dd1f5bcfcff26b59ff)]:
  - @real-router/core@0.128.0

## 0.14.33

### Patch Changes

- Updated dependencies [[`2cf4754`](https://github.com/greydragon888/real-router/commit/2cf4754458284abf5b89be09f88ecf55b5c31ae9)]:
  - @real-router/core@0.127.0

## 0.14.32

### Patch Changes

- [#2127](https://github.com/greydragon888/real-router/pull/2127) [`094bfbe`](https://github.com/greydragon888/real-router/commit/094bfbe0899c61e7310d56e6609d4ebed1450d91) Thanks [@greydragon888](https://github.com/greydragon888)! - `createActiveSource` claimed every adapter Link routes through it — Solid does not ([#2126](https://github.com/greydragon888/real-router/issues/2126))

  Five adapters resolve active state through this builder. `solid/src/components/Link.tsx` carries its own fast/slow decision instead — the `routeName !== ""` guard duplicated, the fast path going to a `createSelector` built in its `RouterProvider` rather than to `createActiveNameSelector`. The subscription shapes differ with it: one source per router here, one per link there. That is the [#1416](https://github.com/greydragon888/real-router/issues/1416) axis, still open in the one adapter the docblock claimed was covered.

- Updated dependencies [[`094bfbe`](https://github.com/greydragon888/real-router/commit/094bfbe0899c61e7310d56e6609d4ebed1450d91)]:
  - @real-router/core@0.126.4

## 0.14.31

### Patch Changes

- [`7211cee`](https://github.com/greydragon888/real-router/commit/7211cee36845374ea05f2a7414965635cf129345) Thanks [@greydragon888](https://github.com/greydragon888)! - Two comments named `@real-router/types`, a package that does not exist ([#2111](https://github.com/greydragon888/real-router/issues/2111))

  `guardLeaveListener.ts` said `LeaveState` / `LeaveFn` "live in
  `@real-router/types`" and named a dependency on it as the thing the house rule
  avoids. That package was folded into core by [#1520](https://github.com/greydragon888/real-router/issues/1520); the surface is the
  `@real-router/core/types` subpath, which is what the file actually resolves
  against.

## 0.14.30

### Patch Changes

- Updated dependencies [[`48ac003`](https://github.com/greydragon888/real-router/commit/48ac0035f14e7ba8ddf073b96d6df9c2acfe90fd)]:
  - @real-router/core@0.126.0

## 0.14.29

### Patch Changes

- Updated dependencies [[`b34ff6c`](https://github.com/greydragon888/real-router/commit/b34ff6cb71fea684105f69839c653e369a0aa6a0)]:
  - @real-router/core@0.125.0

## 0.14.28

### Patch Changes

- Updated dependencies [[`a859a82`](https://github.com/greydragon888/real-router/commit/a859a82b900124f6ade96e32056a7b9f5828b848)]:
  - @real-router/core@0.124.0

## 0.14.27

### Patch Changes

- Updated dependencies [[`0fd94e5`](https://github.com/greydragon888/real-router/commit/0fd94e56611b763280b277063171f57c93b4fc73)]:
  - @real-router/core@0.123.0

## 0.14.26

### Patch Changes

- Updated dependencies [[`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2), [`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2)]:
  - @real-router/core@0.122.0

## 0.14.25

### Patch Changes

- Updated dependencies [[`1cff33c`](https://github.com/greydragon888/real-router/commit/1cff33cee5656c264a02ded60a895909d837166f)]:
  - @real-router/core@0.121.0

## 0.14.24

### Patch Changes

- [#2076](https://github.com/greydragon888/real-router/pull/2076) [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2) Thanks [@greydragon888](https://github.com/greydragon888)! - `canonicalJson` builds its sorted record through a captured `Object.create` ([#2072](https://github.com/greydragon888/real-router/issues/2072))

  The prototype-less accumulator that keeps a key named after an
  `Object.prototype` member from colliding with an input that omits it was built
  through the live intrinsic.

  ⚠ Capture narrows the window from "any time after boot" to "before this module
  loads"; a shim evaluated ahead of the router still wins ([#1798](https://github.com/greydragon888/real-router/issues/1798)). It is robustness
  against polyfills, instrumentation, extensions and test doubles, not a security
  boundary.

- Updated dependencies [[`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2), [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2), [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2)]:
  - @real-router/core@0.120.1
  - @real-router/route-utils@0.3.1

## 0.14.23

### Patch Changes

- Updated dependencies [[`b35222d`](https://github.com/greydragon888/real-router/commit/b35222d062fad5b17c1939f64c685ac7ace27931)]:
  - @real-router/core@0.120.0

## 0.14.22

### Patch Changes

- Updated dependencies [[`9553b9f`](https://github.com/greydragon888/real-router/commit/9553b9f879e4a7d6535b2243bc8e9fbbbc41a9b1)]:
  - @real-router/core@0.119.0

## 0.14.21

> ⚠ **Never published** — there is no `0.14.21` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.14.22**.

### Patch Changes

- Updated dependencies [[`c6aff93`](https://github.com/greydragon888/real-router/commit/c6aff93137d7833df2adec104790187ff2d19399)]:
  - @real-router/core@0.118.0

## 0.14.20

### Patch Changes

- Updated dependencies [[`505ec29`](https://github.com/greydragon888/real-router/commit/505ec29c62b5bb80492378e3d12cd89556a6226f)]:
  - @real-router/core@0.117.0

## 0.14.19

### Patch Changes

- Updated dependencies [[`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e)]:
  - @real-router/core@0.116.0

## 0.14.18

### Patch Changes

- Updated dependencies [[`9134481`](https://github.com/greydragon888/real-router/commit/913448155c181b6f712a9e9d0da4b949d80703a4)]:
  - @real-router/core@0.115.0

## 0.14.17

### Patch Changes

- Updated dependencies [[`fda4b60`](https://github.com/greydragon888/real-router/commit/fda4b60c0fe87b03d45d9058af150ae55d250a4c)]:
  - @real-router/core@0.114.0

## 0.14.16

### Patch Changes

- Updated dependencies [[`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493)]:
  - @real-router/core@0.113.0

## 0.14.15

### Patch Changes

- Updated dependencies [[`96d0400`](https://github.com/greydragon888/real-router/commit/96d0400d823c3aed9d9afc0044ebee663b8669bb)]:
  - @real-router/core@0.112.0

## 0.14.14

### Patch Changes

- [#2013](https://github.com/greydragon888/real-router/pull/2013) [`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6) Thanks [@greydragon888](https://github.com/greydragon888)! - `createRouteEnterGate` survives a committed state with no `transition` ([#1976](https://github.com/greydragon888/real-router/issues/1976))

  Core's commit door commits a foreign State's **absent** `transition` rather than
  fabricating one ([#1792](https://github.com/greydragon888/real-router/issues/1792)), so `router.subscribe` can hand this gate a committed
  state without the field. The flat `route.transition.from` read threw there.

  Absent now answers the same as an absent `from`: no origin known, skip.

- Updated dependencies [[`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6)]:
  - @real-router/core@0.111.0

## 0.14.13

### Patch Changes

- Updated dependencies [[`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc)]:
  - @real-router/core@0.110.0

## 0.14.12

### Patch Changes

- [#1995](https://github.com/greydragon888/real-router/pull/1995) [`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195) Thanks [@greydragon888](https://github.com/greydragon888)! - Deciding intrinsics are read from a module-load capture ([#1971](https://github.com/greydragon888/real-router/issues/1971))

  1 read of `Object.keys` / `hasOwn` / `entries` / `values` /
  `getPrototypeOf` in this package went to the live global, where an application
  can re-point them after boot. They are now read once at module load — the
  doctrine `@real-router/core`'s `guards.ts` states, extended across the repository
  by the sweep in [#1971](https://github.com/greydragon888/real-router/issues/1971).

  `canonicalJson` sorts a bag's keys to produce the cache key every subscription
  compares on. A re-pointed `keys` collapses distinct states to one key.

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

## 0.14.11

### Patch Changes

- Updated dependencies [[`1ff2fc2`](https://github.com/greydragon888/real-router/commit/1ff2fc24ec85219c894e3886a85808180211ce49)]:
  - @real-router/core@0.109.0

## 0.14.10

### Patch Changes

- Updated dependencies [[`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7)]:
  - @real-router/core@0.108.0

## 0.14.9

### Patch Changes

- Updated dependencies [[`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60), [`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60)]:
  - @real-router/core@0.107.0

## 0.14.8

> ⚠ **Never published** — there is no `0.14.8` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.14.9**.

### Patch Changes

- Updated dependencies [[`7136e7f`](https://github.com/greydragon888/real-router/commit/7136e7f999560f8a617a7d6c2d1aa6c49c3f89fc)]:
  - @real-router/core@0.106.0

## 0.14.7

### Patch Changes

- Updated dependencies [[`5e7d2d8`](https://github.com/greydragon888/real-router/commit/5e7d2d8e4f2042af8d51797cac9b230437bae39e)]:
  - @real-router/core@0.105.0

## 0.14.6

### Patch Changes

- Updated dependencies [[`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4), [`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4)]:
  - @real-router/core@0.104.0

## 0.14.5

### Patch Changes

- Updated dependencies [[`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6), [`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6)]:
  - @real-router/core@0.103.0

## 0.14.4

### Patch Changes

- Updated dependencies [[`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038), [`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038)]:
  - @real-router/core@0.102.0

## 0.14.3

### Patch Changes

- Updated dependencies [[`7f24406`](https://github.com/greydragon888/real-router/commit/7f24406ac163810e616bf6fa0960478af2fea10b)]:
  - @real-router/core@0.101.0

## 0.14.2

### Patch Changes

- Updated dependencies [[`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855)]:
  - @real-router/core@0.100.0

## 0.14.1

### Patch Changes

- [#1897](https://github.com/greydragon888/real-router/pull/1897) [`e093c82`](https://github.com/greydragon888/real-router/commit/e093c82931ab92ae0651b482e52d12e797265966) Thanks [@greydragon888](https://github.com/greydragon888)! - Correct the active-source docs for a non-string route name ([#1881](https://github.com/greydragon888/real-router/issues/1881))

  `createActiveSource`'s JSDoc claimed the Link fast path diverges from
  `createActiveRouteSource` for a non-string name. It does not: core no longer
  gates the name (see `packages/core/ARCHITECTURE.md`, "Route-Name Type Gates"),
  so the selector, the fast path, the slow path and `router.isActiveRoute` all
  coerce it and all answer the same thing. Measured, and `[#1891](https://github.com/greydragon888/real-router/issues/1891)` closes with it.

  No behaviour change. `createActiveRouteSource` keeps its cache bypass for a
  non-string name, whose reason is unchanged and independent of any gate: the
  cache key is a template literal that coerces, while `isActiveRoute` compares the
  active name by IDENTITY first — so a bag naming `"users"` answers `false` where
  the string `"users"` answers `true`, and sharing one slot lets the bad call
  decide for a correct `<Link to="users">`.

- Updated dependencies [[`e093c82`](https://github.com/greydragon888/real-router/commit/e093c82931ab92ae0651b482e52d12e797265966)]:
  - @real-router/core@0.99.0

## 0.14.0

### Minor Changes

- [#1887](https://github.com/greydragon888/real-router/pull/1887) [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2) Thanks [@greydragon888](https://github.com/greydragon888)! - fix: a non-string route name no longer shares a cache slot with a well-typed one ([#1881](https://github.com/greydragon888/real-router/issues/1881))

  `createActiveRouteSource` builds its cache key with a template literal, which
  COERCES the route name. A bag whose `toString` returns `"users"` and the string
  `"users"` therefore produce the identical key and share one cached source —
  and whichever call is made FIRST decides the answer for both.

  Measured on the previous release, with the router on `/users`:

  | first call             | `createActiveRouteSource(router, "users", …)` |
  | ---------------------- | --------------------------------------------- |
  | none                   | `true`                                        |
  | a bag naming `"users"` | **`false`**                                   |

  So a well-typed `<Link>` on the slow path could already report itself inactive
  on the route it names, whenever a non-string-named sibling was built first.
  That half is a pre-existing defect, not a new one.

  What is new is the reach. Until `@real-router/core@0.97.4` the router coerced a
  non-string name too, so for a name resolving through `forwardTo` both calls
  computed the same boolean and the collision stayed invisible. Core now refuses
  such a name, so the two answers diverge for every shape rather than only for
  plain ones.

  A non-string name now bypasses the cache entirely — the same shape the existing
  BigInt/circular-params fallback already uses. Nothing changes for a string
  name: identical answers, and two identical string calls still share one cached
  source.

  **Who is affected:** consumers reaching the SLOW path — a `<Link>` with
  `routeParams` / `routeSearch` / `activeStrict` / `ignoreQueryParams={false}` /
  `hash`, `useIsActiveRoute`, `injectIsActiveRoute`, `RealLinkActive`, Solid's
  `link` directive, scroll-spy. The default name-only `<Link>` never reaches this
  factory.

  ⚠ Two things this does NOT close. A bypassed source subscribes per call rather
  than sharing one, so a non-string-named link now holds its own router
  subscription — bounded by the caller's own render count, and the same is true
  of the pre-existing BigInt bypass. And the FAST path is untouched:
  `createActiveNameSelector` still coerces, so a non-string name can still report
  a descendant route active there while the slow path says otherwise.

### Patch Changes

- Updated dependencies [[`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2)]:
  - @real-router/core@0.98.0

## 0.13.15

### Patch Changes

- Updated dependencies [[`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759), [`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759)]:
  - @real-router/core@0.97.0

## 0.13.14

### Patch Changes

- Updated dependencies [[`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c)]:
  - @real-router/core@0.96.0

## 0.13.13

### Patch Changes

- Updated dependencies [[`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93)]:
  - @real-router/core@0.95.0

## 0.13.12

### Patch Changes

- Updated dependencies [[`38d4059`](https://github.com/greydragon888/real-router/commit/38d40595953c5bb09e4158f28ca3e821ed93e3f8)]:
  - @real-router/core@0.94.0

## 0.13.11

### Patch Changes

- Updated dependencies [[`52c8108`](https://github.com/greydragon888/real-router/commit/52c81087cb09adcca8951ca6d06e2aa18336b1c2)]:
  - @real-router/core@0.93.0

## 0.13.10

### Patch Changes

- Updated dependencies [[`11f22b1`](https://github.com/greydragon888/real-router/commit/11f22b1d161b8d3c1bc8a676f0e01cbdeb2febc7)]:
  - @real-router/core@0.92.0

## 0.13.9

### Patch Changes

- Updated dependencies [[`69beff3`](https://github.com/greydragon888/real-router/commit/69beff3f6b2c0f4348a71366be113ea2a05c5936)]:
  - @real-router/core@0.91.0

## 0.13.8

### Patch Changes

- Updated dependencies [[`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a)]:
  - @real-router/core@0.90.0

## 0.13.7

### Patch Changes

- Updated dependencies [[`76a4dfb`](https://github.com/greydragon888/real-router/commit/76a4dfb4337bfc46a24ac0aac45819484d171992)]:
  - @real-router/core@0.89.0

## 0.13.6

### Patch Changes

- Updated dependencies [[`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161)]:
  - @real-router/core@0.88.0

## 0.13.5

### Patch Changes

- Updated dependencies [[`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084)]:
  - @real-router/core@0.87.0

## 0.13.4

### Patch Changes

- Updated dependencies [[`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a)]:
  - @real-router/core@0.86.0

## 0.13.3

### Patch Changes

- Updated dependencies [[`9df8c95`](https://github.com/greydragon888/real-router/commit/9df8c95d243a56c548be367390513400585e2e6b)]:
  - @real-router/core@0.85.0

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

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Active-route sources carry the query (search) channel — RFC-4 M2 ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  `createActiveRouteSource(router, name, params?, search?, opts?)` and the shared
  `createActiveSource` builder gain a `search` argument at position 3; `opts` (and
  `createActiveSource`'s trailing flags) shift by one. `search` participates in the
  cache key and is forwarded to `router.isActiveRoute`, so a query-scoped active
  check (`ignoreQueryParams: false`) can distinguish `?page=2` from `?page=3`. A
  `search`-bearing call also forces the slow path — the name-only
  `createActiveNameSelector` fast path is query-blind. Default matching (no
  `search`, `ignoreQueryParams: true`) is unchanged.

  **Breaking (pre-1.0, positional slot-shift):** `createActiveRouteSource` callers
  passing `opts` at position 3 move it to position 4 (query channel now occupies 3).

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Adapt to the RFC-4 M2 params/search slot-shift ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  `createActiveRouteSource` now calls `router.isActiveRoute` with the query channel
  at position 3 (unused here — the active-route source compares the single param
  bag), so `strictEquality` / `ignoreQueryParams` land in their shifted slots.

### Patch Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Correct the `stabilizeState` JSDoc reload example to the four-slot signature ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  The doc named `router.navigate(name, params, { reload: true })` as the canonical
  pairing for `invalidate(router, namespace)`. Slot 3 has been the query channel
  since RFC-4 M2, so that spelling puts `{ reload: true }` in `search` — the
  reload never fires and the rebuilt URL loses the page's own query.

- Updated dependencies [[`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507)]:
  - @real-router/core@0.82.0

## 0.12.4

### Patch Changes

- Updated dependencies [[`4ded052`](https://github.com/greydragon888/real-router/commit/4ded052cea81388ea1085653a26631a83da119ca)]:
  - @real-router/core@0.81.0

## 0.12.3

### Patch Changes

- Updated dependencies [[`22e7d44`](https://github.com/greydragon888/real-router/commit/22e7d4441fbf5f70c55f50a8ab08615991a4d427)]:
  - @real-router/core@0.80.0

## 0.12.2

### Patch Changes

- Updated dependencies [[`9b7e541`](https://github.com/greydragon888/real-router/commit/9b7e541f12a2a65148a777eb57ed0212821ab1e0)]:
  - @real-router/core@0.79.0

## 0.12.1

### Patch Changes

- Updated dependencies [[`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122)]:
  - @real-router/core@0.78.0
  - @real-router/route-utils@0.3.0

## 0.12.0

### Minor Changes

- [#1506](https://github.com/greydragon888/real-router/pull/1506) [`fb55d10`](https://github.com/greydragon888/real-router/commit/fb55d10215a73eff485fa29f4ea6b776b2fcd12c) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `createRouteEnterGate()` and `guardLeaveListener()` — the framework-agnostic route-enter/exit window-guard primitives shared by every adapter ([#1435](https://github.com/greydragon888/real-router/issues/1435)).

  - `createRouteEnterGate()` returns a stateful decision closure owning the canonical enter-guard set (skip-initial, same-route, StrictMode dedupe, and the `!previousRoute` non-nullable-contract guard). `skipSameRoute` is a per-call argument so a React ref-held gate survives StrictMode effect re-runs without resetting its dedupe state.
  - `guardLeaveListener(handler, { skipSameRoute? })` returns a core `subscribeLeave` listener owning the same-route + reentrant-abort guards and passing the handler's Promise through (so it blocks the transition).

  Both consume only `State` / `AbortSignal` — zero framework types.

## 0.11.5

### Patch Changes

- Updated dependencies [[`9d1b1b7`](https://github.com/greydragon888/real-router/commit/9d1b1b77a85442cdb46a5ec9dea798a09f6c8243)]:
  - @real-router/core@0.77.0

## 0.11.4

### Patch Changes

- [#1494](https://github.com/greydragon888/real-router/pull/1494) [`996a6da`](https://github.com/greydragon888/real-router/commit/996a6daf9a7092ea1b9878d245d663cbac8f265e) Thanks [@greydragon888](https://github.com/greydragon888)! - Unwind partially-registered listeners in createTransitionSource / createErrorSource ([#1440](https://github.com/greydragon888/real-router/issues/1440))

  Both factories registered their event listeners in a single array literal. If `api.addEventListener` threw mid-registration (the emitter rejects a duplicate listener or hits its maxListeners cap), the already-registered listeners leaked and pinned the router, and the never-assigned `unsubs` binding left the half-wired source undestroyable (TDZ on the onDestroy closure). Registration now happens one-by-one inside a try/catch that unwinds the already-registered listeners and rethrows — mirroring `@real-router/rx`'s `events$` partial-registration safety — with `unsubs` declared before the source so its onDestroy closure never hits the TDZ. Normal (non-throwing) construction is unchanged.

## 0.11.3

### Patch Changes

- [#1482](https://github.com/greydragon888/real-router/pull/1482) [`07a3901`](https://github.com/greydragon888/real-router/commit/07a39019f25e6b759d36e350875f586f0ce62ae5) Thanks [@greydragon888](https://github.com/greydragon888)! - Harden `createActiveNameSelector` per-name recompute against a latent [#767](https://github.com/greydragon888/real-router/issues/767)-analog ([#1478](https://github.com/greydragon888/real-router/issues/1478))

  The shared `router.subscribe` fan-out recomputes each name's active state (`areRoutesRelated` / `isActiveNonStrict`) outside the per-listener `try`. A throwing recompute for one name would unwind the whole callback, skipping every later name's diff/notify and leaving their active state stale — structurally the [#767](https://github.com/greydragon888/real-router/issues/767) failure mode one level up. Each name's processing is now isolated in its own `try` (re-throwing asynchronously, mirroring the per-listener guard), so the [#767](https://github.com/greydragon888/real-router/issues/767) invariant stays robust against a future param-aware / predicate recompute. No behavior change for valid routers — the recompute cannot throw today (`getState` is a frozen-field read; the rest is pure string ops).

## 0.11.2

### Patch Changes

- Updated dependencies [[`943fa4e`](https://github.com/greydragon888/real-router/commit/943fa4efc26a68ad7b5d75d6a4a91ac485cdd10d)]:
  - @real-router/core@0.76.0

## 0.11.1

### Patch Changes

- Updated dependencies [[`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc), [`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc)]:
  - @real-router/core@0.75.0

## 0.11.0

### Minor Changes

- [#1424](https://github.com/greydragon888/real-router/pull/1424) [`de242f5`](https://github.com/greydragon888/real-router/commit/de242f5b0178a574c0d3edc8cb29769931bc3f85) Thanks [@greydragon888](https://github.com/greydragon888)! - feat(sources): add `createActiveSource` — the shared fast/slow active-source builder ([#1416](https://github.com/greydragon888/real-router/issues/1416))

  Promotes the framework-agnostic fast/slow decision for an adapter `<Link>`'s
  active-route source into `@real-router/sources`, where it belongs (it uses only
  `createActiveNameSelector` + `createActiveRouteSource`). A default-options link
  (non-empty `routeName`, no custom params, non-strict, query-ignoring, no hash)
  shares the per-router `createActiveNameSelector` (one subscription for any number
  of distinct-name links); anything else falls to the per-link
  `createActiveRouteSource`. Adapter Links (vue `<Link>`, angular `RealLink` /
  `RealLinkActive`) now route through this one builder instead of each keeping a
  copy — one source of truth for the decision + the `routeName !== ""` guard,
  closing the drift that produced [#1416](https://github.com/greydragon888/real-router/issues/1416).

## 0.10.15

### Patch Changes

- [#1382](https://github.com/greydragon888/real-router/pull/1382) [`3cfa3e8`](https://github.com/greydragon888/real-router/commit/3cfa3e8514799f4f70c6323d7a4d5157baf0ed22) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix: `createActiveNameSelector` stale-generation unsubscribe no longer orphans a live subscriber ([#1206](https://github.com/greydragon888/real-router/issues/1206)), + selector listener-isolation property ([#1208](https://github.com/greydragon888/real-router/issues/1208) §4.3)

  Duplicate `(name, callback)` subscriptions produce N unsubscribe closures over a single deduped `Set`. After that generation is fully torn down and a later `subscribe` re-creates the name (a fresh `Set`), a stale closure's teardown deleted the LIVE generation's map entry — the empty stale `Set` tripped `size === 0`, so `listenersByName.delete(name)` removed the new `Set` and `disconnect()` dropped the shared router subscription, leaving the live subscriber permanently deaf. The unsubscribe closure now bails when `listenersByName.get(name)` is no longer the `Set` it captured (identity, not truthiness).

  Also closes the [#1208](https://github.com/greydragon888/real-router/issues/1208) §4.3 property gap: the selector's per-listener exception isolation ([#767](https://github.com/greydragon888/real-router/issues/767)) was killed only by a unit test and survived the entire property suite. Added a property that fails when the `try/catch` is removed, plus the `[#1206](https://github.com/greydragon888/real-router/issues/1206)` no-orphan property and two new INVARIANTS rows.

## 0.10.14

### Patch Changes

- [#1375](https://github.com/greydragon888/real-router/pull/1375) [`5afb563`](https://github.com/greydragon888/real-router/commit/5afb56364b0a943dbfc8e9b48f92bc466fc0ea62) Thanks [@greydragon888](https://github.com/greydragon888)! - Docs: correct `hash: ""` active-state semantics in `ActiveRouteSourceOptions` JSDoc + sync package docs ([#1208](https://github.com/greydragon888/real-router/issues/1208))

  The `ActiveRouteSourceOptions.hash` JSDoc — which ships into `.d.ts` and IDE tooltips — mis-stated the no-URL-plugin case. Under hash-plugin / memory-plugin the source collapses the missing `context.url` namespace to `""`, so a **non-empty** `hash` is always `false` while `hash: ""` still matches an active route ("no namespace" reads as "no fragment", [#532](https://github.com/greydragon888/real-router/issues/532)). Corrected the tooltip JSDoc (and the CLAUDE.md / README.md twins). No behavior change — this aligns the docs with existing, probe-verified behavior.

  Also synced the repo docs with the current suite: added the reconnect-reconcile / lazy-connection / catch-up invariants ([#765](https://github.com/greydragon888/real-router/issues/765)/[#766](https://github.com/greydragon888/real-router/issues/766)) to INVARIANTS.md with corrected Test Files counters (routeSource 22, activeRouteSource 19, createDismissableError 7), fixed the ARCHITECTURE.md reconnect-reconcile credit + 5-component cache key, and documented the public `primeErrorSource` export (with the "errors before the first subscriber surface on the promise, not the source" limitation, [#1215](https://github.com/greydragon888/real-router/issues/1215)) in README.

## 0.10.13

### Patch Changes

- Updated dependencies [[`2e5bb3d`](https://github.com/greydragon888/real-router/commit/2e5bb3d6e26524745fd1539b56b64ed708a23910)]:
  - @real-router/core@0.74.0

## 0.10.12

### Patch Changes

- Updated dependencies [[`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab), [`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab)]:
  - @real-router/core@0.73.0

## 0.10.11

### Patch Changes

- Updated dependencies [[`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33)]:
  - @real-router/core@0.72.0

## 0.10.10

### Patch Changes

- Updated dependencies [[`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2), [`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2)]:
  - @real-router/core@0.71.0

## 0.10.9

### Patch Changes

- Updated dependencies [[`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da), [`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da)]:
  - @real-router/core@0.70.0

## 0.10.8

### Patch Changes

- Updated dependencies [[`381c597`](https://github.com/greydragon888/real-router/commit/381c5974fd0899390f37bc0b793f2c728f494fa3)]:
  - @real-router/core@0.69.0
  - @real-router/route-utils@0.2.7

## 0.10.7

### Patch Changes

- Updated dependencies [[`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730)]:
  - @real-router/core@0.68.0

## 0.10.6

### Patch Changes

- Updated dependencies [[`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3)]:
  - @real-router/core@0.67.0

## 0.10.5

### Patch Changes

- Updated dependencies [[`e07838f`](https://github.com/greydragon888/real-router/commit/e07838f7ad20e5bb3352735bb11f260f686d7c22)]:
  - @real-router/core@0.66.0

## 0.10.4

### Patch Changes

- Updated dependencies [[`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47)]:
  - @real-router/core@0.65.0

## 0.10.3

### Patch Changes

- Updated dependencies [[`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8), [`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8)]:
  - @real-router/core@0.64.0

## 0.10.2

### Patch Changes

- Updated dependencies [[`25d6fd8`](https://github.com/greydragon888/real-router/commit/25d6fd856c68d8d75cecd14815972415480a7677)]:
  - @real-router/core@0.63.0

## 0.10.1

### Patch Changes

- Updated dependencies [[`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5)]:
  - @real-router/core@0.62.0
  - @real-router/route-utils@0.2.5

## 0.10.0

### Minor Changes

- [#1022](https://github.com/greydragon888/real-router/pull/1022) [`e458bbb`](https://github.com/greydragon888/real-router/commit/e458bbbb9cc622b944c45c800e65bf93d6048849) Thanks [@greydragon888](https://github.com/greydragon888)! - feat(sources): add `primeErrorSource(router)` — tolerant eager error-source priming ([#778](https://github.com/greydragon888/real-router/issues/778))

  `primeErrorSource(router)` eagerly creates (and subscribes) the per-router error source when the router supports the plugin API, and is a no-op otherwise. Framework adapters' `RouterProvider` call it at mount so a navigation error that fires before a `RouterErrorBoundary` mounts is still captured — without crashing on a router-like that has no internals-registry entry (a test stub, an `Object.create`-derived object). `getErrorSource` stays strict (throws for an invalid router); `primeErrorSource` is the don't-crash-the-Provider wrapper the boundary-pre-mount-error fix relies on.

## 0.9.0

### Minor Changes

- [#1017](https://github.com/greydragon888/real-router/pull/1017) [`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(sources): make createActiveRouteSource lazy to close the listener-limit crash ([#766](https://github.com/greydragon888/real-router/issues/766))

  `createActiveRouteSource` previously connected to the router **eagerly** at construction and cached every distinct `(name | params | options)` key with a no-op `destroy()`, so each unique key held a permanent `router.subscribe` handle that survived all Link unmounts. A long-lived router with per-item-params Links (infinite feed, virtualized table, pagination by id) accumulated handles until the `EventEmitter` listener limit (10000) threw in the render path.

  It now uses the **lazy connection** the docs already promised: subscribe on the first listener, disconnect on the last, reconcile the snapshot on re-subscribe (same pattern as `createRouteNodeSource` / [#765](https://github.com/greydragon888/real-router/issues/765)). The cache entry stays (a cheap closure) but holds no router subscription while it has zero listeners — unmounted Links stop costing a listener, and creating an unbounded number of unique keys no longer crashes.

  **BREAKING:** the snapshot no longer updates while the source has zero subscribers (the previously-undocumented eager behaviour). Consumers that read `getSnapshot()` without subscribing must subscribe first; framework adapters (which bridge via `useSyncExternalStore` / signals) are unaffected.

### Patch Changes

- [#1017](https://github.com/greydragon888/real-router/pull/1017) [`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(sources): isolate listener exceptions in createActiveNameSelector ([#767](https://github.com/greydragon888/real-router/issues/767))

  `createActiveNameSelector`'s notification loop had no per-listener exception isolation: a single throwing listener aborted notifications to the remaining listeners of the same route name AND every later name in the iteration, leaving their cached active state stale (a sibling `Link`'s active class frozen until the next related navigation). The loop now wraps each `listener()` in `try/catch` and re-throws asynchronously via `queueMicrotask` — mirroring `BaseSource.notify` (INVARIANTS "BaseSource 3"). One broken Link no longer freezes its siblings.

- [#1017](https://github.com/greydragon888/real-router/pull/1017) [`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(sources): freeze INITIAL_SNAPSHOT + docs cleanup ([#768](https://github.com/greydragon888/real-router/issues/768))

  `createErrorSource`'s shared `INITIAL_SNAPSHOT` singleton (returned by every error source until the first error) is now `Object.freeze`d — mirroring `createTransitionSource`'s frozen `IDLE_SNAPSHOT` — so a consumer can no longer mutate it and corrupt the shared singleton for every error source of every router. Plus documentation fixes: INVARIANTS "Cache Identity 3" now states the hash-aware contract precisely (non-empty hash → `false`; `hash: ""` → `true` under no URL plugin), the ARCHITECTURE filtering-pipeline diagram shows the `hashFlip` pre-filter branch ([#532](https://github.com/greydragon888/real-router/issues/532)), the `canonicalJson` JSDoc notes the `Date` ↔ ISO-string cache-key collision, and a stale `createRouteSource` test comment is corrected.

- [#1017](https://github.com/greydragon888/real-router/pull/1017) [`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(sources): reconcile lazy sources on reconnect — missed navigations/errors are caught up on re-subscribe ([#765](https://github.com/greydragon888/real-router/issues/765))

  `createRouteSource` now reconciles its snapshot with the current router state on first subscribe — previously only `createRouteNodeSource` did — so a navigation that lands while the source has **zero subscribers** (a `RouterProvider` under a React `<Activity>` hide→navigate→show cycle, or all `.current` readers gated behind a Svelte `{#if}`) is caught up on re-subscribe instead of replaying a stale route. The reconcile fires only when the route actually changed (no spurious re-render on a no-nav hide/show); `previousRoute` resets to `undefined` on catch-up, since the real previous route can't be reconstructed outside a live subscribe payload. `createDismissableError` likewise catches up on first subscribe, so a `RouterErrorBoundary` mounting after a boot-time navigation error now observes it.

## 0.8.10

### Patch Changes

- Updated dependencies [[`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4), [`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4)]:
  - @real-router/core@0.61.0
  - @real-router/route-utils@0.2.4

## 0.8.9

### Patch Changes

- Updated dependencies [[`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6)]:
  - @real-router/core@0.60.0

## 0.8.8

### Patch Changes

- Updated dependencies [[`e3caf73`](https://github.com/greydragon888/real-router/commit/e3caf7398daf17a85fc652fd4209aa6c5acd6cc1)]:
  - @real-router/core@0.59.0

## 0.8.7

### Patch Changes

- Updated dependencies [[`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b)]:
  - @real-router/core@0.58.0

## 0.8.6

### Patch Changes

- Updated dependencies [[`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16)]:
  - @real-router/core@0.57.0

## 0.8.5

### Patch Changes

- Updated dependencies [[`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae)]:
  - @real-router/core@0.56.0
  - @real-router/route-utils@0.2.3

## 0.8.4

### Patch Changes

- Updated dependencies [[`268dc3e`](https://github.com/greydragon888/real-router/commit/268dc3e7cb29e41f5f524f5644ad64be23eadde4)]:
  - @real-router/core@0.55.0

## 0.8.3

### Patch Changes

- Updated dependencies [[`5313156`](https://github.com/greydragon888/real-router/commit/531315635e0635f1fe98975e74d3bb0d1e14421f)]:
  - @real-router/core@0.54.0

## 0.8.2

### Patch Changes

- Updated dependencies [[`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c)]:
  - @real-router/core@0.53.0

## 0.8.1

### Patch Changes

- Updated dependencies [[`99a8c3f`](https://github.com/greydragon888/real-router/commit/99a8c3f4722c16d78d322eccb775fb29cc0fd783)]:
  - @real-router/core@0.52.0

## 0.8.0

### Minor Changes

- [#567](https://github.com/greydragon888/real-router/pull/567) [`e8f4a5c`](https://github.com/greydragon888/real-router/commit/e8f4a5c578f1094059d500b0f44ddd7ce788c534) Thanks [@greydragon888](https://github.com/greydragon888)! - `createActiveRouteSource` accepts optional `hash` to compute hash-aware active state ([#532](https://github.com/greydragon888/real-router/issues/532))

  `ActiveRouteSourceOptions` gains an optional `hash` field. When defined, the
  source treats a route as active iff:
  1. `router.isActiveRoute(name, params, strict, ignoreQueryParams)` returns
     `true`, AND
  2. `state.context.url.hash` (decoded, populated by the URL plugins) equals
     the requested fragment exactly.

  The cache key now includes `hash`, so a Link pointing to `/settings#account`
  shares its source only with consumers using the same routeName + params +
  hash. Sources with `hash === undefined` retain the legacy route-only active
  semantics — no behavior change for callers that don't pass the new option.

  Hash-plugin runtimes leave `state.context.url` undefined, so any non-undefined
  `hash` option produces `false` there — consistent with the documented
  limitation that hash-plugin doesn't support URL fragments.

  This unlocks tab-style UI in `<Link hash>` across all six framework adapters:
  the matching variant lights up `activeClassName="active"` automatically, no
  manual workaround needed.

  `stabilizeState` (used by `createRouteSource`) now also compares
  `state.context.url.hash`. Previously it short-circuited on `path` only — so
  `useRoute()` consumers would not re-render on same-path-different-hash
  transitions (the hash flipped in the URL, but the rendered tab content
  stayed stale). Treating hash as render identity fixes tab-style UIs that
  subscribe via `useRoute()` instead of (or in addition to) `<Link>`'s
  hash-aware active state.

## 0.7.3

### Patch Changes

- Updated dependencies [[`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a), [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a)]:
  - @real-router/core@0.51.0
  - @real-router/route-utils@0.2.2

## 0.7.2

### Patch Changes

- Updated dependencies [[`8e4551f`](https://github.com/greydragon888/real-router/commit/8e4551f36af69732c0889f92a08e593a723b76c6)]:
  - @real-router/core@0.50.0

## 0.7.1

### Patch Changes

- Updated dependencies [[`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23), [`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23)]:
  - @real-router/core@0.49.0

## 0.7.0

### Minor Changes

- [#479](https://github.com/greydragon888/real-router/pull/479) [`1107380`](https://github.com/greydragon888/real-router/commit/11073804666e724008847c6b34b20b445f1d6f39) Thanks [@greydragon888](https://github.com/greydragon888)! - Add optional generic parameter to `RouteSnapshot<P>` / `RouteNodeSnapshot<P>` ([#464](https://github.com/greydragon888/real-router/issues/464))

  Both snapshot types now accept an optional generic for typed `route.params`, defaulting to `Params` for full backward compatibility. Enables adapter-level propagation in `injectRoute<P>()` and similar hooks without a framework-specific snapshot shape.

## 0.6.0

### Minor Changes

- [#474](https://github.com/greydragon888/real-router/pull/474) [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3) Thanks [@greydragon888](https://github.com/greydragon888)! - feat: add `createActiveNameSelector(router)` — per-router cached O(1) active-name checker ([#467](https://github.com/greydragon888/real-router/issues/467))

  One shared `router.subscribe` handle across any number of distinct route-name consumers (vs one subscription per name via `createActiveRouteSource`). Framework adapters can adopt this for `Link` fast-paths when params/strict/ignoreQueryParams are at defaults. Based on the `routeSelector` pattern from `@real-router/solid`, now available framework-agnostic.

  API: `{ subscribe(routeName, listener), isActive(routeName), destroy }`. New `ActiveNameSelector` type exported.

- [#474](https://github.com/greydragon888/real-router/pull/474) [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3) Thanks [@greydragon888](https://github.com/greydragon888)! - feat: per-router caching for all sources + helpers for adapters ([#467](https://github.com/greydragon888/real-router/issues/467))
  - `getErrorSource(router)` and `getTransitionSource(router)` — cached factories for shared eager sources. Multiple consumers (mount/unmount cycles) reuse one instance; external `destroy()` is a no-op on the cached wrapper, so adapters with eager teardown (Angular `sourceToSignal`) are safe by default.
  - `createRouteNodeSource(router, nodeName)` now caches per `(router, nodeName)` pair — N consumers of the same node share one router subscription instead of creating N.
  - `createActiveRouteSource(router, name, params?, options?)` now caches per `(router, name, canonicalJson(params), options)`. Key-order-insensitive (`{ a:1, b:2 }` and `{ b:2, a:1 }` hit the same entry). `Symbol`/`BigInt` params fall back to creating a fresh uncached source.
  - New exports: `DEFAULT_ACTIVE_OPTIONS`, `normalizeActiveOptions(opts?)`, `canonicalJson(value)`.
  - Removed internal `shouldUpdateCache` helper — `createRouteNodeSource` now caches the `shouldUpdateNode` closure itself as part of the source cache.

- [#474](https://github.com/greydragon888/real-router/pull/474) [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3) Thanks [@greydragon888](https://github.com/greydragon888)! - feat: add `createDismissableError(router)` — per-router cached source wrapping `getErrorSource` with integrated dismissed-version state ([#467](https://github.com/greydragon888/real-router/issues/467))

  Consolidates the `dismissedVersion`/`visibleError`/`resetError` pattern that was duplicated across all 6 `RouterErrorBoundary` adapters. Snapshot shape: `{ error, toRoute, fromRoute, version, resetError }`. `destroy()` is a no-op (cached wrapper). New `DismissableErrorSnapshot` type exported.

## 0.5.1

### Patch Changes

- Updated dependencies [[`cd12f8a`](https://github.com/greydragon888/real-router/commit/cd12f8a5046e95dff8d162b9264076684a838b38)]:
  - @real-router/core@0.48.0
  - @real-router/route-utils@0.2.1

## 0.5.0

### Minor Changes

- [#443](https://github.com/greydragon888/real-router/pull/443) [`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `@real-router/internal-source` export condition for monorepo-internal src resolution ([#431](https://github.com/greydragon888/real-router/issues/431))

  A new scoped export condition `@real-router/internal-source` is added to the package exports. Monorepo-internal TypeScript checking (via `tsconfig.json` `customConditions`) and Vitest (via the `workspaceSourceAliases` helper) now resolve `@real-router/*` imports to their `src/*.ts` files directly — no `dist/` artifacts required.

  External consumers (Vite, Webpack, Node.js) don't recognize this scoped condition name, so they continue to resolve via `import` / `require` → `dist/` exactly as before. The `@real-router/internal-source` entry is invisible to non-monorepo tools and doesn't change published package behavior.

  This structurally eliminates the race condition that caused flaky CI type-checks ([#431](https://github.com/greydragon888/real-router/issues/431)) and makes the monorepo resilient to incomplete `.d.ts` generation from tsdown + rolldown RC ([#425](https://github.com/greydragon888/real-router/issues/425)).

### Patch Changes

- Updated dependencies [[`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97), [`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97)]:
  - @real-router/core@0.47.0
  - @real-router/route-utils@0.2.0

## 0.4.4

### Patch Changes

- Updated dependencies [[`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1), [`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1)]:
  - @real-router/core@0.46.0
  - @real-router/route-utils@0.1.14

## 0.4.3

### Patch Changes

- [#424](https://github.com/greydragon888/real-router/pull/424) [`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove `"development"` export condition that broke Vite consumers ([#421](https://github.com/greydragon888/real-router/issues/421))

- Updated dependencies [[`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33), [`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33)]:
  - @real-router/core@0.45.2
  - @real-router/route-utils@0.1.13

## 0.4.2

### Patch Changes

- [#419](https://github.com/greydragon888/real-router/pull/419) [`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c) Thanks [@greydragon888](https://github.com/greydragon888)! - Exclude `src/` from npm tarball to prevent Vite resolving source files ([#418](https://github.com/greydragon888/real-router/issues/418))

- Updated dependencies [[`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c), [`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c)]:
  - @real-router/core@0.45.1
  - @real-router/route-utils@0.1.12

## 0.4.1

### Patch Changes

- Updated dependencies [[`027fd5f`](https://github.com/greydragon888/real-router/commit/027fd5f300b6abdd365580f7f2d0c1229822f76f)]:
  - @real-router/core@0.45.0
  - @real-router/route-utils@0.1.11

## 0.4.0

### Minor Changes

- [#392](https://github.com/greydragon888/real-router/pull/392) [`98d5e4f`](https://github.com/greydragon888/real-router/commit/98d5e4f7fdef86569e3c162101d0fecec58474bc) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `isLeaveApproved` to `RouterTransitionSnapshot` ([#391](https://github.com/greydragon888/real-router/issues/391))

  `RouterTransitionSnapshot` now includes `isLeaveApproved: boolean` field.
  Enables direction-aware exit animations via `useRouterTransition()` in all framework adapters.

### Patch Changes

- Updated dependencies [[`98d5e4f`](https://github.com/greydragon888/real-router/commit/98d5e4f7fdef86569e3c162101d0fecec58474bc)]:
  - @real-router/core@0.44.0
  - @real-router/route-utils@0.1.10

## 0.3.3

### Patch Changes

- Updated dependencies [[`b73ba6e`](https://github.com/greydragon888/real-router/commit/b73ba6e5bbdc4e7628491d0b382b7c2827fbd780)]:
  - @real-router/core@0.43.0
  - @real-router/route-utils@0.1.9

## 0.3.2

### Patch Changes

- Updated dependencies [[`7f92e19`](https://github.com/greydragon888/real-router/commit/7f92e190053646c02c7263001fffbcdcaaa550e8)]:
  - @real-router/core@0.42.0
  - @real-router/route-utils@0.1.8

## 0.3.1

### Patch Changes

- Updated dependencies [[`fce4316`](https://github.com/greydragon888/real-router/commit/fce43162adc4423bb4423eacd23c91f19e99b7f0)]:
  - @real-router/core@0.41.0
  - @real-router/route-utils@0.1.7

## 0.3.0

### Minor Changes

- [#370](https://github.com/greydragon888/real-router/pull/370) [`36bff43`](https://github.com/greydragon888/real-router/commit/36bff43b21e065feeb0cc488b5a72873cac4e514) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `createErrorSource` factory for navigation error tracking ([#366](https://github.com/greydragon888/real-router/issues/366))

  New eager-subscription source that tracks `TRANSITION_ERROR` events. Provides `RouterErrorSnapshot` with `error`, `toRoute`, `fromRoute`, and `version` fields. Resets on `TRANSITION_SUCCESS`. Skips update when no error exists (avoids unnecessary re-renders).

## 0.2.8

### Patch Changes

- [#365](https://github.com/greydragon888/real-router/pull/365) [`ae85a49`](https://github.com/greydragon888/real-router/commit/ae85a49b77f2945f1943cdb44b74281a53f0981e) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `stabilizeState` to prevent unnecessary re-renders across all frameworks ([#339](https://github.com/greydragon888/real-router/issues/339))

  Path-based State reference stabilization: when `prev.path === next.path`, returns the previous State reference instead of creating a new snapshot. O(1) string comparison — no recursive object traversal.

  Integrated into `computeSnapshot`, `createRouteSource`, and `createTransitionSource`. Guards before `updateSnapshot` prevent unnecessary listener notifications.

- Updated dependencies [[`ae85a49`](https://github.com/greydragon888/real-router/commit/ae85a49b77f2945f1943cdb44b74281a53f0981e)]:
  - @real-router/core@0.40.1

## 0.2.7

### Patch Changes

- Updated dependencies [[`fb7d2e1`](https://github.com/greydragon888/real-router/commit/fb7d2e1fe128b69249395bc691110a078cf5d440)]:
  - @real-router/core@0.40.0

## 0.2.6

### Patch Changes

- Updated dependencies [d1ebff8]
- Updated dependencies [d1ebff8]
- Updated dependencies [d1ebff8]
  - @real-router/core@0.39.0
  - @real-router/route-utils@0.1.6

## 0.2.5

### Patch Changes

- Updated dependencies [[`0993a4f`](https://github.com/greydragon888/real-router/commit/0993a4f4dd6075e1ad979bd1230e7112bf9ee888)]:
  - @real-router/core@0.38.0

## 0.2.4

### Patch Changes

- [#321](https://github.com/greydragon888/real-router/pull/321) [`6d17481`](https://github.com/greydragon888/real-router/commit/6d17481a3240e041e4c5d5d12c2922744fd447d2) Thanks [@greydragon888](https://github.com/greydragon888)! - Rewrite README and update ARCHITECTURE.md ([#320](https://github.com/greydragon888/real-router/issues/320))

  README: added badges, source factories table with lazy/eager info, transition tracking example. ARCHITECTURE: added `createTransitionSource` to codemap, types, and test coverage list.

- Updated dependencies [[`6d17481`](https://github.com/greydragon888/real-router/commit/6d17481a3240e041e4c5d5d12c2922744fd447d2), [`6d17481`](https://github.com/greydragon888/real-router/commit/6d17481a3240e041e4c5d5d12c2922744fd447d2), [`6d17481`](https://github.com/greydragon888/real-router/commit/6d17481a3240e041e4c5d5d12c2922744fd447d2)]:
  - @real-router/core@0.37.0
  - @real-router/route-utils@0.1.5

## 0.2.3

### Patch Changes

- Updated dependencies [[`966bed6`](https://github.com/greydragon888/real-router/commit/966bed67e5f7fcc9c419a2d8e30e9c097fe8061c)]:
  - @real-router/core@0.36.0

## 0.2.2

### Patch Changes

- [#301](https://github.com/greydragon888/real-router/pull/301) [`830df9a`](https://github.com/greydragon888/real-router/commit/830df9ade36273df81acaef74926c7f4e9eacc0b) Thanks [@greydragon888](https://github.com/greydragon888)! - Deduplicate all source implementations via `BaseSource` composition ([#287](https://github.com/greydragon888/real-router/issues/287))

  Replaced all 4 wrapper classes (`RouteSource`, `RouteNodeSource`, `ActiveRouteSource`, `TransitionSource`) with factory functions that compose `BaseSource` directly. Added `onFirstSubscribe`/`onLastUnsubscribe`/`onDestroy` lifecycle hooks and auto-bound methods to `BaseSource`, eliminating all jscpd-reported code clones in the package.

## 0.2.1

### Patch Changes

- [#276](https://github.com/greydragon888/real-router/pull/276) [`7faf4c2`](https://github.com/greydragon888/real-router/commit/7faf4c24189b7f21c4c309503000e13317ffc01a) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix `RouteNodeSource` leaking router subscriptions on unmount ([#270](https://github.com/greydragon888/real-router/issues/270))

  Converted `RouteNodeSource` from eager to lazy-connection pattern: the router subscription is now created on the first listener and removed when the last listener unsubscribes. Snapshot is reconciled with current router state on reconnection to handle Activity hide/show cycles. `destroy()` remains available but is no longer required.

## 0.2.0

### Minor Changes

- [#268](https://github.com/greydragon888/real-router/pull/268) [`c6955b9`](https://github.com/greydragon888/real-router/commit/c6955b9f0b67939ba3983855290246960482d358) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `createTransitionSource` for transition lifecycle subscriptions ([#259](https://github.com/greydragon888/real-router/issues/259))

  New source that tracks router transition state (start/success/error/cancel)
  via `getPluginApi().addEventListener()`. Provides `RouterTransitionSnapshot`
  with `isTransitioning`, `toRoute`, and `fromRoute`.

  Dependency change: `@real-router/core` replaces `@real-router/types`.

## 0.1.4

### Patch Changes

- Updated dependencies [[`039b6f9`](https://github.com/greydragon888/real-router/commit/039b6f99b75207a59182bf7d1f8a65b8497a539f)]:
  - @real-router/types@0.23.0
  - @real-router/route-utils@0.1.4

## 0.1.3

### Patch Changes

- Updated dependencies [[`5613edb`](https://github.com/greydragon888/real-router/commit/5613edbce99253005ac921050f01e8d9ebec076b)]:
  - @real-router/types@0.22.0
  - @real-router/route-utils@0.1.3

## 0.1.2

### Patch Changes

- Updated dependencies [[`95f681d`](https://github.com/greydragon888/real-router/commit/95f681d53b6948d18889e6082f39eb5d1f81fd4d), [`95f681d`](https://github.com/greydragon888/real-router/commit/95f681d53b6948d18889e6082f39eb5d1f81fd4d)]:
  - @real-router/types@0.21.0
  - @real-router/route-utils@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies [[`ed81e5d`](https://github.com/greydragon888/real-router/commit/ed81e5d552b5ac8a76c7562b2479652636e5ef10)]:
  - @real-router/types@0.20.0
  - @real-router/route-utils@0.1.1

## 0.1.0

### Minor Changes

- [#218](https://github.com/greydragon888/real-router/pull/218) [`72019f2`](https://github.com/greydragon888/real-router/commit/72019f282b6b4dc4ba8a15993e19ff0ee97e1df8) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `@real-router/sources` — framework-agnostic subscription layer for router state (#217)

  Three factory functions for UI adapter authors:
  - `createRouteStore(router)` — subscribe to all navigations
  - `createRouteNodeStore(router, nodeName)` — subscribe to specific route node
  - `createActiveRouteStore(router, routeName, params?, options?)` — track route activity
