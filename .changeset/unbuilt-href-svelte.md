---
"@real-router/svelte": minor
---

`<Link>` tells a route that does not exist from a URL that cannot be built (#2853)

Either way the anchor has no `href`, and the console said `Route "user" is not defined` for both. When the router has the route, the line is now `[real-router] The href of route "user" could not be built. The element will render without an href attribute.`, followed by the error: the path param that is missing, or what the route's `encodeParams` or `forwardTo` threw.

With no URL plugin, a `<Link>` with a query param in `routeParams`, or to a route whose forward fails, pointed at the path of the route it names, while its click failed. It renders without an `href` now, and logs the cause. Pass the query param in `routeSearch`.

**Breaking Change:** a log filter or a test that looks for `is not defined` about a route the router has should look for `could not be built`. A test that fails on any `console.error` can now fail on a link that got an `href` without a URL plugin and gets none now.
