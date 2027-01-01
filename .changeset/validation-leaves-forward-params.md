---
"@real-router/validation-plugin": minor
---

Leave the params of a static `forwardTo` to core (#2572)

`@real-router/core` refuses a forward whose last route cannot get its path params, with this plugin and without it. This plugin no longer judges them. Its check compared the URLs of one route and the next, and refused forwards that work. They are accepted now:

- `defaultParams` give the param, on the route that forwards, on the last one or on one between them: `/profile` to `/users/:id` with `defaultParams: { id: "me" }`.
- Only a route on the way has the param: `/f` to `/a/:id`, which forwards to `/b`.
- The next route forwards by a callback.
- A codec gives the param: `decodeParams` of the route that forwards or `encodeParams` of the last one.
- The root path binds the param, and `setRootPath("/:lang")` comes after the plugin: `/signin` to `~/login/:lang`.

**Breaking Change:**

- `usePlugin(validationPlugin())` no longer throws `[validation-plugin] validateForwardToConsistency: …`. `createRouter` throws earlier, with `[router.addRoute] forwardTo target "user" requires params [id] that are not available in source route "profile"`, so a `try` around `usePlugin` does not catch it.
- The message of `add`, `replace` and `update` goes on with what to do. For a chain it may name the route that the chain begins at, where it named the last one that forwards.
- A codec that leaves the param out is no longer reported at registration. The navigation throws `[router.buildPath] Missing required param 'id'`.
