---
"@real-router/angular": patch
---

`realLink` removes an `href` it can no longer build, and logs the error (#2853)

- An `<a realLink>` whose URL stopped being buildable, when its `routeParams` lost a path param for one, kept the `href` of its previous target. The attribute is removed now, and comes back with the next URL that can be built. An anchor without an `href` takes no focus.
- The console said `Route "user" is not defined` for any URL that could not be built. It says so only about a route the router does not have now. For any other cause it logs `[real-router] The href of route "user" could not be built. The element will render without an href attribute.` with the error.
- Without a URL plugin, an anchor whose click fails got the path of the route it names. It gets no `href` now, and the cause is logged: a query param in `routeParams`, which belongs in `routeSearch`, a `forwardTo` callback that throws or returns something other than the name of a route, or a forward to a route whose URL cannot be built.

A test that fails on any `console.error` can now fail on the anchors of the last item.
