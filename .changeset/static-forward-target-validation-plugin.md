---
"@real-router/validation-plugin": minor
---

Refuse a missing `forwardTo` target with core's error class and words (#3063)

`@real-router/core` now refuses a static `forwardTo` whose target the route table does not hold. This plugin's checks at `add`, `replace` and `update` still run first, and their refusals match core's.

**Breaking Change:**

- `add` and `replace` throw an `Error` where they threw a `ReferenceError`. The message is unchanged: `[router.addRoute] forwardTo target "dashbord" does not exist for route "old-dashboard"`.
- The message of `update` names the route as well: `[router.updateRoute] forwardTo target "dashbord" does not exist for route "old-dashboard"`. It ended at `does not exist`.
- `usePlugin(validationPlugin())` no longer reports such a forward among the routes registered before it: core refuses it when the route is registered, so a table given to `createRouter` fails there.

**Migration:** code that recognises the refusal by `instanceof ReferenceError` checks the message instead, and a `try` around `usePlugin` that caught it moves to the call that registers the route.
