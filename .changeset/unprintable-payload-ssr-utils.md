---
"@real-router/ssr-utils": patch
---

`hydrateRouter()` logs a payload whose state its route cannot print (#2853)

`hydrateRouter()` fills in from the payload what the URL does not carry. It does so only when the payload's `params` and `search` print the URL the server rendered, and when the route's `encodeParams` threw on them it took nothing and said nothing. It now writes one `warn` with the error: `[ssr-utils] The server's state of route "day" cannot be printed, so its params and search are read from the URL alone.` The page starts as before.

A route whose codec holds a `Date` writes this line in every visitor's console: `JSON.parse` gives the encoder a string. Keep the type through the payload with a pair of functions, `serializeRouterState(state, { serialize })` on the server and `hydrateRouter(router, source, { deserialize })` in the browser.
