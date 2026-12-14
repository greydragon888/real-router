---
"@real-router/navigation-plugin": minor
---

Add `router.getLocation()` and `router.holdAddress()`, with which `hydrateRouter` keeps the address the browser opened (#3234)

- `router.getLocation()` returns the router path of the address the browser shows — what `start()` starts from when it is given no path.
- `router.holdAddress()` holds the address bar: the router's next commit, and each later commit of that same state, write no history entry until the returned function runs or the router commits another state. A commit of another state ends the hold and writes its entry as any commit does.
- The page load's navigation record goes to the navigation that moves the router to the state the address shows — the step `router.completeHydration()` takes — so the load's `navigationType` (`"reload"`, `"traverse"`, …) is published there; the held start reports `"replace"`. A navigation to another state before the step publishes its own `navigationType`, as without the hold, and its commit drops the load's record. A navigation the router refuses leaves the record to the step — a link, a Back or a `history.pushState()` the browser starts included — and a move a newer navigation supersedes leaves it to the move after it. A release of the hold drops the record, so when a guard refuses or redirects the hydration's start, or a `stop()` ends it, the navigation that commits next publishes the `navigationType` it derives, as without the hold. A `start()` after a hydration refused before its start begins a transition — one whose payload path no route matches under `allowNotFound: false` — derives its type too, where without the hold it publishes the load's.

**BREAKING CHANGE:** `onTransitionSuccess` no longer writes the history entry for a held commit. `usePlugin` refuses with `PLUGIN_CONFLICT` a router that already has a `getLocation` or `holdAddress` member: rename the other extension.
