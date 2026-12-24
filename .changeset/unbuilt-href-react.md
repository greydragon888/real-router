---
"@real-router/react": minor
---

`<Link>` logs why it has no `href`, and has none where the click would fail (#2853)

A `<Link>` whose URL cannot be built renders without an `href`. The console said `Route "user" is not defined` whatever the cause was. It now says so only about a route the router does not have. Any other cause, such as a missing path param or an `encodeParams` that throws, is logged as `[real-router] The href of route "user" could not be built. The element will render without an href attribute.`, with the error as the second argument.

Without a URL plugin, some links got the path of the route they name, and no line, though a click on them fails. They now have no `href`, and the line says why:

- a query param given in `routeParams`: move it to `routeSearch`;
- a `forwardTo` callback that throws, or that returns something other than the name of a route;
- a route that forwards to one whose URL cannot be built.

**Breaking Change:** the text of the line. A log filter or a test that looks for `is not defined` about a route the router has should look for `could not be built`. A test that fails on any `console.error` can now fail on the links listed above.
