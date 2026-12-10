---
"@real-router/sources": minor
---

Answer a link's active state with `router.isActiveRoute`, so a link to a route that declares `forwardTo` is lit on the page the forward lands on (#2947)

**Breaking Change:** the active state of a default-options `<Link>` is no longer a comparison of route names, and `createActiveRouteSource` no longer skips navigations between routes its name is not related to.

- `createActiveNameSelector`, behind the default-options `<Link>` of React, Preact, Vue, Svelte and Angular, asks `router.isActiveRoute(name)` once per subscribed name on every navigation and notifies a name only when its answer changes. A link to a forwarding route (a target, a callback, a forward out of the route's own subtree) is lit on the page the forward lands on and dark once the user leaves it.
- Core compares params as well: a link with no params to a route with `defaultParams` is lit only where the current params equal those defaults, and a link with no params to a route whose path declares a param with no default (`users.view` at `/users/:id`) is dark on `/users/123`. Both were lit by name.
- `createActiveRouteSource` asks core on every navigation, so its answer follows a forward too.
- `isActive(name)` answers a subscribed name from the answer it holds and asks core for any other name. While the router has no state the selector does not ask core, so a dynamic `forwardTo` does not run for it before `start()` or after `stop()`.
- With `@real-router/validation-plugin`, a name its `isActiveRoute` check refuses (a malformed or non-string name) throws from `createActiveNameSelector().subscribe` while the router has a state, before the name is registered, as `createActiveRouteSource` and `router.isActiveRoute` already did in every state. A name subscribed before `start()` is registered without asking core, and each navigation re-throws the refusal asynchronously.
- A `createActiveNameSelector().subscribe` the router refuses at its listener limit (`limits.maxListeners`) throws and leaves nothing behind: the refused listener is never called, and the selector disconnects once its last consumer leaves. The selector registered the name before it connected, so a refused listener was called once the selector connected for another name, and the selector stayed connected after every later consumer left.
- Every navigation costs at most one `router.isActiveRoute` call per subscribed name and per connected `createActiveRouteSource`. For a route whose `forwardTo` is a callback, a call runs the callback whenever the route is not active without the forward.
- `@real-router/route-utils` is no longer a dependency.

**Migration:** a link with no params to a param route is lit only where core says. To keep a menu item lit on every page of such a route, point its active check at the parent route, which is lit on every page under it when it declares no params of its own; a link with params is lit on the page it points at.
