---
"@real-router/angular": minor
---

`<navigation-announcer>` announces the page that a link opens after a first page that did not open (#3364)

A guard can refuse the first page, or no route can match its address under `allowNotFound: false`. The application renders then over a router that runs and shows no page, and a link opens one. The announcer took that page for the page load: it said nothing, and the focus did not move to the `<h1>`.

- The page load is the page that `start()` opens, or the one that a guard sends it to. It is not announced, as before.
- When that page does not open, the next one is a navigation, whoever opens it: a link, the application, `navigateToNotFound(path)`. It is announced, and its `<h1>` takes the focus, as after any link.
- Another `start()` after the failure loads the page anew, and its page is not announced.

**Breaking Change:** a page that the application itself opens after the failure is announced, too.

- On a login page that `router.navigate("login")` opens then, the `<h1>` takes the focus from a field with `autofocus`. To leave the focus in the field, redirect in the guard, or open the page with `router.start("/login")`.
- The page that a `start` interceptor opens by a second `next()` is announced, though `start()` ends with it. To keep it silent, redirect in the guard; for an address that no route matches, ask `api.matchPath(path)` first and call `next()` once.
