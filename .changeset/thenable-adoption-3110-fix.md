---
"@real-router/core": minor
---

Take a callback's thenable by one rule at every place core waits for or isolates it (#3110)

**Breaking Change:** an async guard asked synchronously — by `canNavigateTo`, by
`navigateToNotFound` (the current route's `canDeactivate`) or by the
revalidation of `getRoutesApi(router).replace()` — whose promise rejects is now
logged with the `logger.warn` a throwing guard gets,
`[router.<method>] Guard for "<name>" threw — treated as navigation-blocking (returned false)`,
once the promise rejects, after `stop()` or `dispose()` included. Core logged
nothing for such a rejection before. The verdict is unchanged: the guard still
counts as a refusal. With `@real-router/validation-plugin` installed, the
plugin's warning that the guard is async is followed by core's on the rejection.

**Migration:** nothing changes for code that does not read the log. A test setup
that fails on console output now sees this warn after the call has returned, and
a `console.warn` that throws there surfaces as an unhandled rejection. A guard
that may reject while a synchronous check asks it can catch its own failure and
answer `false`.

- A `subscribeLeave` listener that returns `null` no longer fails the navigation
  with `Cannot read properties of null (reading 'then')`; like `undefined`, it
  lets the navigation proceed without waiting.
- An `async` plugin factory is refused with the same `TypeError` as before, and a
  rejection of its promise is now consumed instead of surfacing as an unhandled
  rejection.
- A `start` interceptor that returns a thenable outside Promises/A+, a thenable
  whose `then` throws, or one whose `then` changes between reads now makes
  `start()` reject with its error, and the router can start again. Before,
  `start()` threw synchronously and refused the next call with `ALREADY_STARTED`,
  or rejected with a `TypeError` of core's while the interceptor's error escaped
  as an uncaught exception.
- `then` is read once at every place. A thenable from the logger's `callback`, a
  leave listener or a guard asked synchronously whose `then` changes between
  reads now has its own rejection reported, and a leave listener's fails the
  navigation with it. Core reported a `TypeError` of its own or left the
  navigation pending, and left that rejection unhandled.
- A listener or plugin hook whose `then` carries its own `call` property, or has
  a `null` prototype, now has its rejection logged as
  `[router] Error in listener for <EVENT>:`.
- Core reads no `then` off a primitive: a `then` planted on `Number.prototype` no
  longer turns a guard's, a check's or a teardown's number into a thenable.
- A native promise settles one microtask later at leave listeners, the logger's
  `callback` and `start()`.
- At the logger's `callback`, a leave listener and a guard asked synchronously,
  the `then` of a thenable that is not a native promise now runs inside the call
  rather than on a later job. A `then` that navigates there meets
  `REENTRANT_NAVIGATION`, except under `canNavigateTo`, where its navigation
  starts inside the call. `usePlugin` now calls the `then` of a thenable a
  factory returned, then refuses it as before.
- The promise of a guard asked synchronously that never settles keeps the
  router's logger and its `callback` reachable until it settles; the router
  itself is not retained.
- The types are unchanged.
