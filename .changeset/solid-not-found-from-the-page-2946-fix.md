---
"@real-router/solid": patch
---

`<RouteView>` shows `<RouteView.NotFound>` when its page calls `router.navigateToNotFound()` (#2946)

The router went to the not-found page at the same URL, and the screen kept the page that had found no record. A page of a nested `<RouteView>` went, and left its layout empty.

- A `<RouteView>` without a `<RouteView.NotFound>` is empty there, as at any URL the router does not know. Give it one.
- An answer that comes after the visitor has left the page opens the 404 over the next one, where it went unseen before. Compare `router.getState()?.path` with the path of the request before calling `navigateToNotFound()`.
- After `force: true` onto the page shown and after `replace()` of the route table, `useRoute()` updates, as after any other navigation, and `useRouteEnter()` with `skipSameRoute: false` runs for the `force`. An effect on `route().route` that itself makes such a call no longer stops: give it a `createMemo` of `route().route.path`.
- A `replace()` of the route table that drops the route of the page shown puts `<RouteView.NotFound>` on the screen until the next navigation lands. To keep the page, leave its route in the new table.
- After `force: true` onto the page shown, what a loader of `@real-router/ssr-data-plugin` published in `route().route.context` is gone until it runs again, as after a `reload`. Call `invalidate(router, "data")` ahead of the navigation.
