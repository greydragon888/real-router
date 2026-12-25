---
"@real-router/ssr-utils": minor
---

`hydrateRouter()` does not take another navigation's page for the server's (#3294)

A guard that lets the server in and redirects in the browser, by `router.navigate("login")`, made `hydrateRouter()` reject with `CANCELLED` over the login page. It now resolves with the login page, as `router.start()` does.

**Breaking Change:** the wiki said that `completeHydration()` is there until it runs, the router stops, or `hydrateRouter()` rejects. After such a redirect `hydrateRouter()` resolves, and the router has no `completeHydration()`: there is nothing to complete. Call it as `router.completeHydration?.()`, and compare `state.path` if your code acts on the page the server rendered.

When the browser's routes cannot show the server's path — its codec throws, or no route matches it under `allowNotFound: false` — a navigation the application makes on the next line, or in a microtask of `onTransitionError`, opens its page and writes its URL, and `completeHydration()` does not move the router off it. The navigation was refused with `NOT_STARTED`.

Update `@real-router/core` along with this package: over earlier versions `hydrateRouter()` rejects as before.
