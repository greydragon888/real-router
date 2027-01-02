---
"@real-router/core": minor
---

Cancel the navigation in flight when the application asks for the page shown (#3513)

A visitor clicks a link to a slow page, changes their mind and clicks the link of the page still on screen. That second call was refused with `SAME_STATES` and left the first navigation running, so the visitor was taken to the slow page all the same.

The call is refused as before, and it now cancels the navigation that leaves the page shown, whether for another route, other params or another query. That one rejects with `CANCELLED`, and the router stays. This holds for the application's own calls without `force` or `reload`: `navigate()`, `navigateToDefault()`, a click on a `<Link>` or a link directive, a redirect from a guard.

- A navigation that stays on the page shown runs on: a `reload`, a `force`, a new fragment.
- A call for a route that does not exist leaves the navigation in flight alone, as before.
- So does a refused `PluginApi.navigateToState()` or `readPath(path).navigate()`. A URL plugin makes these calls for the steps of the browser.

**Breaking Change:**

- A guard that redirects to the page already shown cancels the navigation it was asked about, as a redirect to any other page does. That navigation rejects with `CANCELLED`. It rejected with `CANNOT_ACTIVATE` or `CANNOT_DEACTIVATE`, with the guard's own error when it threw after the redirect, or opened its page when it answered `true`. Core no longer logs the error of a guard that throws there.
- Code that repeats `navigate()` for the page shown while the visitor goes elsewhere, such as an effect that runs on every render, cancels the visitor's navigation. Such a call had no effect on it.

**Migration:** where you expect the refusal of such a guard, handle `CANCELLED` too. What a synchronous guard answered or threw is in `error.getField("reason")`, unless the navigation had waited for a promise before that guard. In an effect, ask whether the page is already shown before the call:

```ts
if (router.buildPath("list", {}, { page }) !== router.getState()?.path) {
  void router.navigate("list", {}, { page });
}
```

For a route with `forwardTo`, build the path of the route it forwards to.
