---
"@real-router/sources": minor
---

`createRouteSource` and `createRouteNodeSource` show a navigation to the URL already shown (#2946)

**Breaking Change:** a connected source no longer compares the `path` and the hash of two states. When a navigation that was no `reload` kept both, the source kept the old `route` object, so a page that found no record and called `navigateToNotFound()` stayed on the screen while the router was at the 404. Now `createRouteSource` takes every state that the router announces, and `createRouteNodeSource` every one that touches its node. Each brings a new snapshot and tells the listeners: after `navigateToNotFound()`, after `force: true` onto the page shown, and after `replace()` of the route table.

- One exception: the not-found page committed again at the URL it is shown at, by another `navigateToNotFound()` or by a `replace()`. The snapshot stays, no listener is told, and `previousRoute` is still the page the visitor left.
- A `replace()` that drops the route of the page shown puts the not-found page on the screen until the next navigation lands, and an async guard or a leave animation can hold that one. The router already committed the not-found page there. To keep the page, leave its route in the new table.
- After `force: true` onto the page shown, `route.context` is that of the new navigation. What a loader published there is gone until the loader runs again, as after a `reload`: call `invalidate(router, "data")` ahead of the navigation.
- `createRouteEnterGate` answers once per `route.transition`, where it answered once per `route` object. A page that stays through `replace()` is a new state with the same `transition`, and its enter handler does not run for it.

**Migration:** what depends on `route` runs for each of these navigations. An effect that itself navigates to the page shown with `force`, or calls `replace()`, no longer stops, as one with `reload` never did. Let it depend on `route.path`.
