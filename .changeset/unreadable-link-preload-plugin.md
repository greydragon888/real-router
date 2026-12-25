---
"@real-router/preload-plugin": minor
---

A link whose URL cannot be read preloads nothing, and neither does a link to another site (#3017)

- Pointing at a link whose URL the route's `decodeParams` refuses, or whose `forwardTo` throws, raised an uncaught error in the window. The plugin now preloads nothing and logs one `warn` with the error: `[preload-plugin] The link "…" cannot be read, so it is not preloaded`.
- A link to another origin, or outside the application's `base`, was read by its path alone, so `https://other.example/users/1` ran the `preload` of this application's `/users/:id`. It is skipped now. Under `@real-router/hash-plugin`, so is a link whose fragment is no path.
- A link inside an SVG image raised an uncaught error too, and is skipped.

**Breaking Change:** the plugin reads links with `router.urlToPath()`, which the URL plugins add from this release on, and no longer with `router.matchUrl()`. Update `@real-router/browser-plugin`, `@real-router/hash-plugin` or `@real-router/navigation-plugin` along with it. A URL plugin without the method preloads nothing, and one `warn` says so when the router starts. A URL plugin of your own should add the method.

It also needs the `@real-router/core` of this release, for `PluginApi.readPath()`.
