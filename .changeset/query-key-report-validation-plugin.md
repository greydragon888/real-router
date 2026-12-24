---
"@real-router/validation-plugin": patch
---

The warning about a query param given in `params` names the calls it is about (#2853)

`buildPath()` and `isActiveRoute()` do not refuse a query param of the route in the `params` argument, so the plugin warns about it. The warning said that a ⌘-click, a copied link and server-rendered markup follow the wrong URL. A link of the adapters has no `href` in that case now, and logs why. The warning says instead what holds for the call itself: `router.buildPath` prints the URL without the param, `router.isActiveRoute` does not compare it with the page's query, and `router.navigate` throws on the same arguments.

A log filter or a test that matches the old text needs the new one.
