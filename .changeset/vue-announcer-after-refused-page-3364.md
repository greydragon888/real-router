---
"@real-router/vue": minor
---

`announceNavigation` announces the page that a link opens after a first page that did not open (#3364)

A guard can refuse the first page, or no route can match its address under `allowNotFound: false`. The router runs then, and a link opens a page. The announcer took that page for the page load: it said nothing, and the focus did not move to the `<h1>`.

- The page load is the page that `start()` opens, or the one that a guard sends it to. It is not announced, as before.
- When that page does not open, the next one is a navigation, whoever opens it: a link, the app, `navigateToNotFound(path)`. It is announced, and its `<h1>` takes the focus, as after any link.
- Another `start()` after the failure loads the page anew, and its page is not announced.
- A router that the app keeps in `ref()` or `reactive()` reaches the provider as a `Proxy`, and the page after a failure stays silent there, as before. Keep the router in `shallowRef()`, or pass it through `markRaw()`.

**Breaking Change:** a page that the app itself opens after the failure is announced, too.

- On the login page of `start().catch(() => router.navigate("login"))` the `<h1>` takes the focus from a field with `autofocus`. To leave the focus in the field, redirect in the guard, or open the page with `router.start("/login")`.
- The page that a `start` interceptor opens by a second `next()` is announced, though `start()` ends with it. To keep it silent, redirect in the guard; for an address that no route matches, ask `api.matchPath(path)` first and call `next()` once.
