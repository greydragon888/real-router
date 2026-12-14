---
"@real-router/rsc-server-plugin": minor
---

Answer the navigation that completes hydration from the payload, or with the loader (#3234)

- The commit `router.completeHydration()` marks (`state.context.hydration`) takes the payload's `rsc` value when the payload answers for the state it moves to — the same route and params, the same value for each query key the route declares and for each key named like one of its path slots, and an `rsc` entry — and runs the route's loader with the navigation's signal otherwise. `"client-only"` still skips the loader. A loader rejection fails the step: the router stays on the server's page, logs the rejection once as an error it does not expect, and `router.completeHydration()` rejects with it. Every other navigation runs as before.
- With `hydrateRouter` completing the started state from the payload, a payload whose keys the URL leaves out (a route's `encodeParams`) matches the state it hydrates: no warning and no loader run on first paint.

**BREAKING CHANGE:** the hydration skip is no longer single-shot. After the first render, the navigation `router.completeHydration()` makes reads the payload too, and runs the loader — without `invalidate(router, "rsc")` — when the payload does not answer for its state.
