---
"@real-router/vue": patch
---

`<RouteView>` shows `<RouteView.NotFound>` when its page calls `router.navigateToNotFound()` (#2946)

The router went to the not-found page at the same URL, and the screen kept the page that had found no record. A page of a nested `<RouteView>` went, and left its layout empty.

- A `<RouteView>` without a `<RouteView.NotFound>` is empty there, as at any URL the router does not know. Give it one.
- A `<RouteView>` whose `node-name` follows the route, `route.name.split(".")[0]`, shows its `<RouteView.NotFound>` on a 404, or its `<RouteView.Self>` if it has one. It threw `Segment contains invalid characters`, and at an unknown URL the application did not mount. The view reads `node-name` once, so give it a `:key` with the same value.
- An answer that comes after the visitor has left the page opens the 404 over the next one, where it went unseen before. Compare `router.getState()?.path` with the path of the request before calling `navigateToNotFound()`.
- The watchers of a page that `keepAlive` holds go on running while another page is shown, so one of `route.value.params.id` that calls `navigateToNotFound()` for an unknown `id` looks up the `id` of the other page. Read the route by the node of the page there: `useRouteNode("item").route.value?.params.id`.
- After `force: true` onto the page shown and after `replace()` of the route table, `useRoute()` updates, as after any other navigation, and `useRouteEnter()` with `skipSameRoute: false` runs for the `force`. A watcher of `route` that itself makes such a call no longer stops: let it watch `() => route.value.path`.
- A `replace()` of the route table that drops the route of the page shown puts `<RouteView.NotFound>` on the screen until the next navigation lands. To keep the page, leave its route in the new table.
- After `force: true` onto the page shown, what a loader of `@real-router/ssr-data-plugin` published in `route.value.context` is gone until it runs again, as after a `reload`. Call `invalidate(router, "data")` ahead of the navigation.
