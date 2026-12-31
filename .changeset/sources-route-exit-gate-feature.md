---
"@real-router/sources": minor
---

Add `createRouteExitGate`: `guardLeaveListener` for an adapter that shows a route after the router has announced it (#3484)

A navigation may leave a route that the framework has not shown yet, while the page before is still on the screen. That page has had its exit, and `guardLeaveListener` asks it again.

- `createRouteExitGate(handler, { shown, keeps }, options?)` asks the adapter which route the framework has shown last, and whether the views around the component would keep its page for a route.
- It returns `onLeave`, the listener for `router.subscribeLeave()`, and `release()`, which the adapter calls as the component goes.
- A page that has had its exit hears the exit from a route that is not on the screen only if that route is its own, or if the router comes back to one of its own. For the exit from such a route the router waits for a handler until `release()` at the latest.
- Where `shown()` is `undefined`, the gate does what `guardLeaveListener` does.

The types are `ExitPage` and `RouteExitGate`. `guardLeaveListener` stays as it is.
