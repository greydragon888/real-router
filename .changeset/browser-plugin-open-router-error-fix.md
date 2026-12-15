---
"@real-router/browser-plugin": minor
---

Stop freezing the `ROUTE_NOT_FOUND` error of an unmatched URL (#2775)

On a `popstate` to a URL no route matches, with the router option `allowNotFound: false`, the plugin emits `$$error` with a `RouterError` `ROUTE_NOT_FOUND`. That error is no longer frozen, so a tool that writes into an error it handles works on it. The plugin no longer imports `freezeThrownError` from `@real-router/core/utils`.

**Breaking change (pre-1.0).** The wiki described the errors the URL plugins raise as frozen. A write into this one in a `$$error` listener or a plugin's `onTransitionError` now lands instead of throwing `TypeError` in strict mode, and the listeners after it see it. Annotate a copy.
