---
"@real-router/navigation-plugin": minor
---

`traverseToLast()` keeps the entry's trailing slash and skips the page the router shows with or without one (#3051)

`router.traverseToLast(name)` commits the state the entry's URL matches, as a browser Back onto that entry does, instead of a navigation that rebuilds the path from the route. Under the default `trailingSlash: "preserve"`, the committed `state.path` keeps the entry's trailing slash, so the slash no longer sets the router's path apart from the address bar: a traversal onto `/users/view/1/` commits `/users/view/1/`, where it committed `/users/view/1`.

The page the router shows is read the way every entry is, so its entries are skipped whatever trailing slash either URL keeps: from `/users/view/2/`, an earlier entry at `/users/view/2` or `/users/view/2/` is no destination. A "previous product" button on such a page reaches the previous product rather than the one on screen. The 0.19.0 note that an earlier entry at the URL of a page with a trailing slash is still a destination no longer holds.

**Breaking Change:** when the route has no other entry, a call that reached an entry of the page the router shows now rejects with `No history entry for route "<name>"`. After the call, `getState().path` keeps the entry's trailing slash, where it was the path a navigation to the route builds.

**Migration:** handle the `No history entry for route` rejection as for a route with no entry. After `traverseToLast()`, check the route by name and params — `router.isActiveRoute(name, params)` — rather than comparing `state.path` with `buildPath()`, or set `trailingSlash` to `"never"` or `"always"`, under which the two paths are equal.
