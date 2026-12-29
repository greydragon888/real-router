---
"@real-router/angular": minor
---

`<route-view>` shows `routeNotFound` ahead of `routeSelf` on a 404 (#2946)

Both match there in a view whose `[routeNode]` follows the route. `routeSelf` came first, so such a view showed the index page of a section at an unknown URL when it had no `routeMatch`.

- To show that page at an unknown URL, put it in `routeNotFound`.
