---
"@real-router/angular": patch
---

Remove code in the adapter's internal helpers that no use of the adapter reaches (#3290)

- The signal bridge behind `injectRouteNode`, `injectIsActiveRoute`, `injectRouterTransition`, `RouterErrorBoundary` and the `ROUTE` token unsubscribes on destroy and no longer calls the source's `destroy()` inside a `try`/`finally`. `RealLink`, `RealLinkActive`, `RouteView` and the source `injectRoute` uses to commit its component tear down the same way. Every source they take is cached, its `destroy()` a no-op, or lazy, leaving the router with its last listener, so nothing a consumer sees changes.
- `injectRouter`, `injectNavigator` and `injectRoute` throw outside a `provideRealRouter` context on the `null` Angular answers for a token no injector provides. A provider whose value is `undefined` no longer counts as a missing one.
- The content-stable `routeParams` of `RealLink` and `RealLinkActive` no longer checks for a first value: two absent params compare equal on their own.
