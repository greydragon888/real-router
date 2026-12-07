---
"@real-router/vue": patch
---

Send the errors of `<Link>`'s `@click` handlers, a `useRouteEnter` handler and `RouterErrorBoundary`'s `onError` to Vue's error pipeline (#3116)

A rejected promise returned by any of the three handlers, and a synchronous throw from a `<Link>` `@click` handler, now reach an ancestor's `onErrorCaptured` and then `app.config.errorHandler`, the way a failing handler Vue calls itself does. Before, the rejection was left unhandled, and the `<Link>` throw went to the adapter's own `console.error`, past both hooks.

- The info string is the one Vue passes for the same error code — in a development build `"native event handler"` for `<Link>` and `"watcher callback"` for `useRouteEnter` and `onError` — and the instance is the `Link`, the component that called `useRouteEnter`, or the `RouterErrorBoundary`.
- A failing `@click` handler still leaves the click to the Link: the remaining handlers of an array run, the Link navigates, and a handler's `preventDefault()` still cancels the navigation. The `<Link>` throw is reported from a microtask, after the Link has acted on the click, so an `errorHandler` that rethrows — as `@sentry/vue`'s does when the app has no handler of its own — reaches the platform once and cancels nothing.
- Without an `errorHandler`, a development build logs a failing `<Link>` handler with Vue's warning and `console.error` and does not rethrow it, while `useRouteEnter` and `onError` get Vue's default for a watch callback: the warning, then a rethrow. A production build logs all three with `console.error`, or throws them when `app.config.throwUnhandledErrorInProduction` is set. The `[real-router] A <Link> @click handler threw; navigation is unaffected.` message is gone.
- An `errorHandler` that navigates to an error page has the last word, but a Link target without async guards has committed by then, and `router.getState()` there may already return it. From Vue 3.5.45, an `onErrorCaptured` in the page that the navigation has unmounted by then is not asked.
