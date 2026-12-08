---
"@real-router/ssr-utils": patch
---

Await a `deserialize` that answers a promise, and reject with its reason (#3117)

`hydrateRouter` took what `deserialize` returned for the parsed state, so an
`async` deserializer — a parser loaded on demand, say, which the
`(json: string) => unknown` type admits — handed it a promise. With a URL
plugin the router started from the URL and the hydration scratchpad held the
promise, so the SSR loader plugins ran their loaders again on first paint;
without one, the call rejected with
`TypeError: [router.start] path must be a string, got undefined`. A rejection
of the deserializer was unhandled either way.

The answer is now adopted by core's `adoptThenable` and awaited before the
router is read or started: the router hydrates with the payload it parsed, and
a rejection rejects `hydrateRouter` with the deserializer's own reason, as its
throw does. A synchronous answer is not awaited, so `router.start()` still runs
within the call's synchronous part.
