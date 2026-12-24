---
"@real-router/hash-plugin": minor
---

`onTransitionError` hears an edited hash that fails while it is read (#3017)

A hash the user edits, a native `<a href="#/…">` and a Back to an entry another script wrote are read from the URL. When a callback threw on that URL — `decodeParams`, a `forwardTo` callback, a `forwardState` interceptor — the plugin put the address back and wrote `[hash-plugin] Critical error in onPopState` to the console, and nothing else heard of it. The address still goes back. The error is now reported as that of a failed `router.navigate()`: `onTransitionError` hears it once, the adapters' `RouterErrorBoundary` shows its fallback, and the router's logger writes one line, `[router] Unexpected navigation error`.

**Breaking Change:**

- The plugin no longer writes `Critical error in onPopState` for an error the router reports, one a `subscribeLeave` listener throws on Back among them. A log filter or a test that waits for that line should wait for the router's, which goes through the `logger` option. The plugin's line is left for a failure of its own, such as a `history.replaceState()` the browser refuses while the address goes back. It replaces `Failed to recover from critical error`, and is no longer lost when that happens after a guard's refusal.
- Under `allowNotFound: false`, a Back or a Forward to an entry recorded as a not-found page reads its URL, as a reload does: a route that matches it opens. The traversal was refused with `ROUTE_NOT_FOUND`.

A guard that throws on a Back to a route is now logged too, as one line of the router. Nothing in the log showed it (#3088).

Under `allowNotFound: false`, a redirect that `onTransitionError` defers with `queueMicrotask()` can now commit before a URL no route matches goes back, as it can after a guard's refusal. One that pushes leaves that URL one Back behind its page, and Back to it is refused again. Pass `{ replace: true }` to put the page in its place.

Update `@real-router/core` along with the plugin: it calls `PluginApi.readPath()`, which earlier versions do not have.
