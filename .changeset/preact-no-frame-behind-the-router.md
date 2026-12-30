---
"@real-router/preact": patch
---

No frame is painted on a route that the router has already left (#3270)

The hooks and components that show the route subscribed to the router after the browser had painted, and until then they showed what they had read before. One frame could be wrong:

- A `<Link>` whose params change with the route, such as "Next" in a paged list, was painted active for its new target.
- A `<RouteView>` whose `nodeName` follows the route, `nodeName={route.name.split(".")[0]}`, was painted empty. `useRouteNode(name)` answered for the previous `name`.
- `<RouterProvider>` with another `router` handed down the new `navigator` with the route of the old router. On Preact 11 a `useRouteNode()` that had waited in `<Suspense>` came back with the route from before.
- When the first of two navigations in a row opened a section, `await router.navigate("users.list"); await router.navigate("users.profile")`, the section was painted with the list.
- A page that redirects from its `useLayoutEffect` was painted when the application started on it. When it opened together with a menu, the menu was painted with the link to that page active.

A page that redirects from its `useEffect` is still painted for a frame: Preact runs `useEffect` after the paint.

`useRouterTransition()` now renders its component once for a navigation that starts and ends before Preact renders, as in `@real-router/react`. It did not render it at all.
