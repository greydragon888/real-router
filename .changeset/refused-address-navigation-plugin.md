---
"@real-router/navigation-plugin": minor
---

A link to a URL that fails while it is read is refused, not loaded from the server (#3017)

When a callback threw on the URL — `decodeParams`, a `forwardTo` callback, a `forwardState` interceptor — the error left the plugin's `navigate` listener as an uncaught one. The browser then loaded a link's page from the server, and after a Back, a Forward or another script's `history.pushState()` it kept the new URL over the old page. Such a navigation is now refused as a guard refuses one: the router stays, the browser returns to the entry it came from, and `finished` rejects with the error. `onTransitionError` hears it, the adapters' `RouterErrorBoundary` shows its fallback, and the router's logger writes one line, `[router] Unexpected navigation error`.

**Breaking Change:**

- A link that reached the server because its decoder threw no longer does. With `base` set, a link outside it whose path matches a route with such a decoder is refused too. Throw `noMatch()` for a URL that is not the route's: the browser then loads the page, unless a catch-all route takes the URL.
- A Back or a Forward to a page whose URL `@real-router/core` now refuses is refused, even when a link opened the page: a route with `encodeParams` and no `decodeParams`, or a decoder that leaves out a parent's param. The changelog of core lists these URLs with the fix for each.
- The plugin no longer writes `Critical error in navigate handler` for an error the router reports, one a `subscribeLeave` listener throws among them. A log filter or a test that waits for that line should wait for the router's.
- A navigation to the URL of the not-found page the router already shows commits nothing. A link to another fragment of that page leaves `state.context.url.hash` as it was.

A guard that throws on a navigation to a route is now logged too, as one line of the router. Nothing in the log showed it (#3088).

Under `allowNotFound: false`, a redirect that `onTransitionError` defers with `queueMicrotask()` can now commit before the browser returns from a URL no route matches, as it can after a guard's refusal. One that pushes leaves that URL one Back behind its page, and Back to it is refused again. One with `{ replace: true }` takes the place of that URL, where it took that of the page the user was on.

Update `@real-router/core` along with the plugin: it calls `PluginApi.readPath()`, which earlier versions do not have.
