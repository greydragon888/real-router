---
"@real-router/core": minor
---

Announce a `replace()` revalidation committed during a `TRANSITION_SUCCESS` dispatch (#3192)

`getRoutesApi(router).replace()` called synchronously from a plugin's `onTransitionSuccess`, a `TRANSITION_SUCCESS` listener or a `router.subscribe` listener committed the revalidated state, but its `TRANSITION_SUCCESS` was dropped as a re-entrant emit, so every listener kept the navigation's state while `getState()` held the revalidated one.

- A revalidation that changes the state is announced once the dispatch it was called from returns, before `navigate()` settles: listeners hear the navigation's state first, then the revalidated one. `onTransitionSuccess` and a `TRANSITION_SUCCESS` listener receive the state it replaced as `fromState` and `{ replace: true, revalidate: true }` as `opts`; a `router.subscribe` listener receives the replaced state as `previousRoute`.
- Plugins receive it as they receive a top-level `replace()` revalidation: the URL plugins and `@real-router/memory-plugin` write the revalidated state to the current history entry, and `@real-router/lifecycle-plugin` runs its hooks for it.
- A revalidation equal by value to the state announced before it — route name, path, params and search — is not announced, so a listener that applies the same table on every announcement stops once the state no longer changes.
- A listener of that announcement may call `replace()` again, announced after it in turn, and may not navigate (`REENTRANT_NAVIGATION`), as no transition listener may.
- Nothing deferred is announced once a listener stops the router or an error escapes the dispatch. Past 100 such announcements in one dispatch — a listener that changes the state on every announcement — the states committed later are not announced, and `logger.error` reports it.

**Breaking change (pre-1.0).** A listener no longer runs once when a `replace()` called from a listener changes the state: it runs again with the revalidated state, where INVARIANTS and the wiki documented the re-entrant emit as coalesced. Code that must act once per navigation reads `opts.revalidate` in `onTransitionSuccess` or a `TRANSITION_SUCCESS` listener; a `router.subscribe` listener receives no `opts` and cannot tell a revalidation from a navigation.
