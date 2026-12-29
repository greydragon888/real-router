---
"@real-router/preact": minor
---

`<RouteView>` shows `<RouteView.NotFound>` ahead of `<RouteView.Self>` on a 404 (#2946)

Both match there in a view whose `nodeName` follows the route, `nodeName={route.name.split(".")[0]}`. `<RouteView.Self>` came first, so such a view showed the index page of a section at an unknown URL when it had no `<RouteView.Match>`, or only `exact` ones.

- To show that page at an unknown URL, put it in `<RouteView.NotFound>`.
