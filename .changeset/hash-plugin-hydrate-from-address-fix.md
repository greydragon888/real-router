---
"@real-router/hash-plugin": minor
---

Add `router.getLocation()` and `router.holdAddress()`, with which `hydrateRouter` keeps the address the browser opened (#3234)

- `router.getLocation()` returns the router path of the address the browser shows — what `start()` starts from when it is given no path.
- `router.holdAddress()` holds the address bar: the router's next commit, and each later commit of that same state, write no URL until the returned function runs or the router commits another state. A held commit records only the entry's place among the plugin's entries (`history.state` becomes `{ position }`), so a refused Back or Forward still returns to it, and a deep link opened in the hash stays in the address bar. A commit of another state ends the hold and writes its entry as any commit does.
- The `Browser` the factory takes as its second argument has an optional `replaceEntryState(state)` — `history.replaceState(state, "")` — which the default browser implements. A custom browser without it records nothing for a held entry, and a refused traversal onto that entry rewrites it.

**BREAKING CHANGE:** `onTransitionSuccess` no longer updates the browser URL for a held commit. `usePlugin` refuses with `PLUGIN_CONFLICT` a router that already has a `getLocation` or `holdAddress` member: rename the other extension.
