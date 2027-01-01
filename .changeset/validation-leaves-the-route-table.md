---
"@real-router/validation-plugin": minor
---

Leave to core what a route meets in its batch and in the table (#2577)

`@real-router/core` refuses a name or a URL taken twice and a `forwardTo` that leads nowhere, with this plugin and without it. This plugin judged them first, on a model of its own, and the two could part. It judges each route by itself now: the name, the path, the codecs and the types of the properties.

`update(name, { forwardTo: "" })` is accepted now, as `add` accepts it. Core takes an empty string for no `forwardTo` given, so the one that the route has stays. To remove it, pass `null`.

**Breaking Change:** the messages for these are the ones of core:

- A `forwardTo` that names no route: `[router] forwardTo target "x" does not exist for route "y"`. It began with `[router.addRoute]` or `[router.updateRoute]`.
- A path that the table has, or that the batch has twice: `[router] Duplicate route path: routes "list" and "people" resolve to the same URL, and only one of them would open. Give them distinct paths.` It was `[router.addRoute] Path "/users" is already defined`.
- A circle that `update` closes: the same message, begun at another route of the circle, `b → a → b` for `a → b → a`.

Where a batch has two defects, the error may name the other one.

Update core together with this plugin. Over an older core `add` under a `{ parent }` throws a `TypeError`.
