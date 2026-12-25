---
"@real-router/vue": patch
---

`<Link>` no longer calls an existing route undefined when its URL cannot be built (#2853)

`<Link>` renders no `href` when its URL cannot be built, and logged `Route "user" is not defined` for every cause. For a route the router has, it now logs `[real-router] The href of route "user" could not be built. The element will render without an href attribute.` with the error itself: a missing path param, an `encodeParams` or a `forwardTo` callback that throws.

Without a URL plugin, a link the click would fail on could still get an `href`, the path of the route it names. It has none now, and the console says why. This is a link with a query param in `routeParams`, which belongs in `routeSearch`, and a link to a route whose `forwardTo` fails or leads to a route whose URL cannot be built. A test that fails on any `console.error` can now fail on such a link.
