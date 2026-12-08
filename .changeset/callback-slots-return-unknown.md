---
"@real-router/core": minor
---

Type the callbacks whose result core consumes as returning `unknown` (#3118)

Core reads what these callbacks return, adopts a thenable and handles its
rejection as it handles a throw, yet their types declared `=> void`, so typed
lint reported an `async` plugin hook or subscriber as a misused promise
(`@typescript-eslint/no-misused-promises`). They now declare `=> unknown`:

- `LogCallback`, the `callback` of `options.logger`;
- the eight `Plugin` hooks — `onStart`, `onStop`, `onTransitionStart`,
  `onTransitionLeaveApprove`, `onTransitionCancel`, `onTransitionError`,
  `onTransitionSuccess` and `teardown` — and with them the callback of
  `getPluginApi().addEventListener`;
- `SubscribeFn`, the listener of `router.subscribe`;
- the handlers of `getPluginApi().subscribeDiagnostic` and
  `getRoutesApi().subscribeChanges`.

Every function these slots accepted still fits, and nothing changes at runtime:
nothing waits for the value, and a rejection is still handled where a throw is.
`CheckFn` keeps `=> void`, because a check that returns a thenable refuses its
door.

**Breaking Change:**

- `Listener` and `Subscription` are no longer exported from `@real-router/core`
  or `@real-router/core/types`. No door of core takes or returns either.
- A call of one of these slots now has the type `unknown`, so code that uses its
  result as `void` stops compiling with TS2322:
  `(): void => plugin.onStart?.()`, a function declared `: void` that returns
  the call, or a `void` variable the call initialises. A statement call, and an
  arrow whose `void` type comes from its context, compile as before.

**Migration:**

- For the observable API, import `Observer` and `Subscription` from
  `@real-router/rx`: `observable(router).subscribe(observer)` takes an
  `Observer<SubscribeState>` and returns that `Subscription`, which also carries
  `closed`. Elsewhere, declare the shape locally.
- Call the slot as a statement, or drop the `: void` annotation.
