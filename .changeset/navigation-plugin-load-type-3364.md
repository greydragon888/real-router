---
"@real-router/navigation-plugin": minor
---

A page that a `<Link>` opens after a failed `start()` no longer passes for the page of the document's load (#3364)

Under `allowNotFound: false` an address that no route matches fails `start()`. The router runs then, and a `<Link>` opens a page. That page had the `navigationType` of the load: `"reload"` after F5, `"traverse"` after Back from another site, `"push"` on a visit. With the first two `scrollRestoration: { mode: "restore" }` opened it where the visitor had left it before, not at the top. So it was after a route's codec had refused the address, or a `start` interceptor had thrown.

- Such a page has the `navigationType` of its own navigation, `"replace"`, and opens as the page of any link does. The same goes for a page of `router.navigate()`, and for one that a `start` interceptor opens itself after the failure.
- A page that stays at the address belongs to the load, as before: the not-found page of `navigateToNotFound(path)`, or a route that the app adds for the address and opens. So does the page of another `start()`.

**Breaking Change:** on such a page `state.context.navigation` tells nothing of the load. Its `direction` is `"unknown"`, after a visit too, and a `canActivate` guard of the page finds no `state.context.navigation`, as in any `router.navigate()`. To learn how the document was opened, read `globalThis.navigation?.activation?.navigationType`.
