---
"@real-router/navigation-plugin": patch
---

An unawaited `router.traverseToLast()` no longer leaves an unhandled rejection (#2848)

`traverseToLast()` hands back the promise of the navigation it starts, so core's policy for that promise applies: a guard's refusal, a cancel and a router that has not started no longer leave an unhandled rejection, and an unexpected navigation error is logged once by the router and leaves none either.

- A refusal raised before the navigation starts — among them `No history entry for route "<name>"`, a browser with no current entry and `REENTRANT_NAVIGATION` from a router listener — still rejects the promise, and nothing is thrown synchronously. Where it left an unhandled rejection, the router's logger now reports it once under `navigation-plugin` as `Unexpected traverseToLast error` when nothing handles it. A refusal handled before the calling code yields is not reported: attach a `.catch()` where a missing entry is an ordinary outcome. "No history entry" stays a plain `Error`.
