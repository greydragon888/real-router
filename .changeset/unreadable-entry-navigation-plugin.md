---
"@real-router/navigation-plugin": minor
---

The history helpers answer about an entry whose URL cannot be read, instead of throwing (#3017)

One entry whose URL the route's `decodeParams` refuses, or whose `forwardTo` callback or `forwardState` interceptor throws, made `peekBack()`, `peekForward()`, `hasVisited()`, `getVisitedRoutes()`, `getRouteVisitCount()` and `canGoBackTo()` throw, often from a render. `traverseToLast()` rejected with that error when the entry was newer than the one it looks for.

The helpers now read such an entry as one no route matches: `peekBack()` and `peekForward()` answer `undefined` for it, and the others go on without it. Each reading of it logs one `warn` with the error: `[navigation-plugin] The history entry "…" cannot be read, so it is skipped`. `traverseToLast()` goes to the last entry of the route it can read, and with none it rejects with `No history entry for route "…"`.

**Breaking Change:**

- A `try` around a helper no longer catches the codec's error. Read it from the router's logger, or call `matchUrl()` with the URL, which throws it.
- An entry whose state its route cannot print counts as unreadable too. The helpers used to answer with that state. The changelog of `@real-router/core` lists these URLs with the fix for each.
- `traverseToLast()` compares an entry with the current page by the state it reads, and does not pass that state through the `forwardState` interceptors a second time.
