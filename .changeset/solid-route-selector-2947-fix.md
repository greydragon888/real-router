---
"@real-router/solid": minor
---

Answer `routeSelector(name)` with `router.isActiveRoute`, so a `<Link>` to a route that declares `forwardTo` is lit on the page the forward lands on (#2947)

**Breaking Change:** `RouterContext`'s `routeSelector(name)`, the active check of a default-props `<Link>`, no longer compares route names.

- `RouterProvider` builds it over the shared `createActiveNameSelector` of `@real-router/sources`. A link to a forwarding route is lit on the page the forward lands on and dark once the user leaves it; a link with no params to a route with `defaultParams`, or to a route whose path declares a param with no default, is lit only where core says so.
- `routeSelector("")` is `false` in every router state and asks core nothing; it was `true` before the first `start()`.
- With `@real-router/validation-plugin`, `routeSelector(name)` throws for a name the plugin's `isActiveRoute` check refuses (a malformed or non-string name) while the router has a state, as the slow path already did in every state. A name a link reads before `start()` is held without asking core, and each navigation re-throws the refusal asynchronously.
- Each `RouterProvider` holds three router subscriptions instead of one: the shared selector, one per router; its route source; and a listener that delivers answers on an emission the route source does not pass on.
- Wrap route subtrees in an `ErrorBoundary`: when a computation throws in the batch that writes the route, Solid drops the rest of that batch, and later navigations do not re-run the link classes it dropped. The released provider re-ran a dropped link class at its next flip.

**Migration:** a link with no params to a param route is lit only where core says. To keep a menu item lit on every page of such a route, point it at the parent route, which is lit on every page under it when it declares no params of its own. Code that reads `routeSelector("")` before `start()` gets `false`.
