---
"@real-router/preact": minor
---

The console names the error that leaves a `<Link>` without an `href` (#2853)

When the URL of a `<Link>` cannot be built, the anchor renders without an `href`. The line in the console blamed the route name for it, `Route "user" is not defined`, also when the route exists and a path param is missing or its `encodeParams` throws. For a route the router has, the line is now `[real-router] The href of route "user" could not be built. The element will render without an href attribute.`, and the error follows as the second argument. A misspelled route name is logged as before.

A router without a URL plugin gave three kinds of links the path of the route they name, though a click on them fails. These links have no `href` now, and the console says why:

- `routeParams` holds a query param of the route: pass it in `routeSearch`;
- the route's `forwardTo` callback throws, or returns something other than the name of a route;
- the route forwards to one whose URL cannot be built.

**Breaking Change:** a log filter or a test that matches `is not defined` for a route the router has should match `could not be built`. A test that fails on any `console.error` can now fail on the three kinds of links above.
