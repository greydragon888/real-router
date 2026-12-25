---
"@real-router/core": minor
---

A router whose first page did not open keeps running (#3294)

When a guard refused the first page, `start()` rejected and stopped the router again. A redirect made a task later and a click on a link then failed with `NOT_STARTED`, and Back moved the address bar alone. Whether the router is started no longer depends on its first navigation: `start()` still rejects with the same error, `isActive()` is `true`, `getState()` is `undefined`, and `router.navigate("login")`, links and Back open a page. It is the same for an error a guard throws, a path no route matches under `allowNotFound: false`, a route's codec that throws, a missing path, and a `start` interceptor that fails before `next()`. Only `stop()` and `dispose()` stop the router.

**Breaking Change:**

- `if (!router.isActive()) await router.start("/home")` does nothing after a first page that did not open. Ask `router.getState() === undefined`, or call `router.navigate()`.
- A `start()` that another navigation superseded settles as that navigation does: it resolves with its page, or rejects with its failure. It rejected with `CANCELLED`. A server whose guard calls `navigate("login")` gets the login page from `await router.start(url)`: to answer with an HTTP redirect, compare `state.path` with the path of the request. For a `start` interceptor `next()` resolves with that page too, so a plugin that loads data on start loads that page's.
- A guard of the page that supersedes a `start()` must not await the promise of that `start()`: neither settles.
- Plugins do not hear `onStop` after a first page that did not open. They hear `onStart` before the error in every case; for a path that shows no page, a missing path and an interceptor that fails before `next()` they heard the error alone.
- `onTransitionError` hears a path that shows no page as soon as the path is refused. A `start` interceptor that then opens another page, or rethrows an error of its own, no longer hides the refusal from it.
- A router you give up on after such a start needs `stop()` or `dispose()`. Until then its URL plugin listens to Back and Forward.
- `usePlugin(validationPlugin())` after such a start throws `VALIDATION_PLUGIN_AFTER_START`. Install the plugin before `start()`.
- A `dispose()` before the first navigation, from an `onStart` hook for one, makes `start()` reject with `DISPOSED`. It was `NOT_STARTED`, `ROUTE_NOT_FOUND` or the codec's own error.

A second `start()` on a router that runs and shows no page begins anew, `onStop` and then `onStart`. It works in the `catch` of the first and from a microtask of `onTransitionError`, where a guard's refusal made it `ALREADY_STARTED`. Called synchronously from `onTransitionError` it throws `REENTRANT_NAVIGATION`.

- `start(path)` matches the routes an `onStart` hook adds. The route's codec and a `forwardTo` callback of the first path run after `onStart`; they ran before it.
- A navigation made on the line after a `start()` whose path shows no page opens its page, `start()` resolves with it, and `onTransitionError` hears nothing of the path. The navigation was refused with `NOT_STARTED`.
- An async `start` interceptor that answers without calling `next()` leaves a router that navigates. Every navigation was refused with `NOT_STARTED`.
- `start(); stop(); start()` in one go rejects the first call with `CANCELLED`, whatever its page would have been.
- A `start()` that waits for an async guard, is refused or is redirected settles up to three microtasks later. One whose page opens without an async guard settles when it did.
