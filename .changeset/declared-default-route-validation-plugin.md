---
"@real-router/validation-plugin": minor
---

Leave the check of a string `defaultRoute` to core (#3516)

`createRouter` of `@real-router/core` now refuses a string `defaultRoute` that names no route, with this plugin and without it, so `usePlugin(validationPlugin())` no longer looks the name up.

**Breaking Change:**

- A name that none of the routes passed to `createRouter` has is refused there, with `[router] defaultRoute "hmoe" does not exist — declare the route, or pass a callback if it is added later`. `usePlugin` refused it, with `[validation-plugin] defaultRoute resolved to non-existent route: "hmoe"`, unless the route had been added before the plugin.
- A router whose default route has left the table since, by `remove`, `replace` or `clear`, takes the plugin, and `cloneRouter` copies such a router with the plugin on it. Both calls threw that error. `navigateToDefault()` rejects there with `ROUTE_NOT_FOUND`, as it does without the plugin.

The name a `defaultRoute` callback answers is checked as before, at `navigateToDefault()`.

**Migration:** move a `try` around `usePlugin` that caught this error to `createRouter`. Write a default whose route is added later as a callback: `defaultRoute: () => "home"`. Until that route is there, `navigateToDefault()` rejects with an `Error` that has no `code`.
