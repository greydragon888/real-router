---
"@real-router/solid": patch
---

Remove code in the DOM helpers that no use of the adapter reaches (#3290)

- The `<Link>` warning about a router this copy of core did not build no longer catches a throw from reading the router's brand.
- The accessibility attributes the `use:link` directive sets no longer guard against a missing element: the directive always gets the element it is attached to.
- With `announceNavigation`, the announcer no longer stamps a generation on `<html>` and on its region, and its teardown no longer guards a second call: each provider releases the region it captured, once.
- The announcer region goes into `<body>` with no fallback to `<html>`: on a document without `<body>`, creating the region throws.
- With `viewTransitions`, the helper no longer tracks whether the navigation succeeded: core aborts the leave signal of a navigation that does not succeed, and never of one that does.
- With `scrollSpy`, the spy no longer checks for `document` or for an empty `selector`: the provider creates no spy for an empty `selector`, and the `IntersectionObserver` check covers a server.
- With `scrollRestoration`, a replace is read from `transition.replace` alone: under `navigation-plugin` every `"replace"` navigation type comes with it.
