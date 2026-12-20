---
"@real-router/angular": patch
---

Remove code in the DOM helpers that no use of the adapter reaches (#3290)

- The `RealLink` warning about a router this copy of core did not build no longer catches a throw from reading the router's brand.
- The accessibility attributes `RealLinkActive` sets no longer guard against a missing element: the directive always gets its host element.
- `NavigationAnnouncer` no longer stamps a generation on `<html>` and on its region, and its teardown no longer guards a second call: each component releases the region it captured, once.
- The announcer region goes into `<body>` with no fallback to `<html>`: on a document without `<body>`, creating the region throws.
- With `viewTransitions`, the helper no longer tracks whether the navigation succeeded: core aborts the leave signal of a navigation that does not succeed, and never of one that does.
- With `scrollSpy`, the spy no longer checks for `document` or for an empty `selector`: `provideRealRouter` creates no spy for an empty `selector`, and the `IntersectionObserver` check covers a server.
- With `scrollRestoration`, a replace is read from `transition.replace` alone: under `navigation-plugin` every `"replace"` navigation type comes with it.
