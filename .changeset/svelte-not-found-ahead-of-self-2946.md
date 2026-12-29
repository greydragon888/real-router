---
"@real-router/svelte": minor
---

`<RouteView>` shows `notFound` ahead of `self` on a 404 (#2946)

Both match there in a view whose `nodeName` follows the route, `route.current.name.split(".")[0]` under a `{#key}`. `self` came first, so such a view showed the index page of a section at an unknown URL when it had no snippet for a segment.

- To show that page at an unknown URL, pass it as `notFound`.
