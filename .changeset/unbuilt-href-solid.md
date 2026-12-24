---
"@real-router/solid": patch
---

`<Link>` and `use:link` log the error that leaves an anchor without an `href` (#2853)

Both logged `Route "user" is not defined` for any URL they could not build, a missing path param or an `encodeParams` that throws included. That line is left for a route the router does not have. Otherwise the console gets `[real-router] The href of route "user" could not be built. The element will render without an href attribute.` and the error.

Under a router without a URL plugin, both also gave an `href` to an anchor whose click fails: the path of the route it names. Such an anchor has none now, and its cause is logged:

- a query param in `routeParams`: `<Link>` takes it in `routeSearch`;
- a `forwardTo` callback that throws or returns something other than the name of a route;
- a forward to a route whose URL cannot be built.

A test that fails on any `console.error` can now fail on these.
