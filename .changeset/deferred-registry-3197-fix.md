---
"@real-router/ssr-data-plugin": patch
---

A deferred value that fails no longer leaves an unhandled rejection on the client (#3197)

In a streaming response, the `__rrDeferError__` script of a failed `defer()` value can run before any component reads its key, and runs for a key no component reads at all. On the client, the promise that script rejects — the one hydration puts in `state.context.ssrDataDeferred[key]` — now has a rejection handler from where it is created: in the bootstrap script `getDeferBootstrapScript()` returns, and at hydration. The browser no longer reports an `unhandledrejection` for it, nor a `rejectionhandled` when a component reads the key later.

- A component that reads the key still gets the error, and what it does with the error is unchanged.
- A key no component reads stays silent, as it does on the server.
- A platform handler of unhandled rejections, such as Sentry's global one, no longer receives this promise's rejection: report a failure in the loader that returns `defer()`, or from the component that reads the key. Angular's `injectDeferred` drops a rejection, so under Angular only the loader can report it.
