---
"@real-router/angular": minor
---

`provideClientRouter()` boots the application when its first page does not open (#3294)

A guard that refused the first page in the browser made `bootstrapApplication()` reject, and the application did not start. It now renders over a router that runs and shows no page, and a link, Back or `router.navigate("login")` opens one. The same holds when no route matches the address under `allowNotFound: false`, and when a guard or a route's codec throws. A refusal writes nothing; an error that a guard or a codec threw goes to the router's logger as `[angular] the first page did not open`.

**Breaking Change:**

- A `catch` on `bootstrapApplication()` does not hear of such a page. Listen to `onTransitionError`, or ask `router.getState()`.
- The application can render before the router shows a page. `injectRoute()`, `injectRouteEnter()` and `injectDeferred()` throw then, so a root component that calls one still fails the bootstrap, now with that error. Read the page there through `injectRouteNode("")`, whose `route` may be `undefined`.
- `startServerRouter()` resolves when a guard redirects by `router.navigate("login")`, and the server renders the login page at the address the request asked for. It rejected with `CANCELLED`. To answer with an HTTP redirect, let the guard refuse, and redirect where the server handles that rejection.

State from the server that does not parse, and a loader that fails after its page opened, reject the bootstrap as before.

Update `@real-router/core` along with this package: over earlier versions both functions reject as before.
