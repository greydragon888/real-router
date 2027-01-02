---
"@real-router/validation-plugin": minor
---

Leave the refusal of a missing `{ parent }` to core (#3517)

`@real-router/core` refuses `getRoutesApi(router).add(routes, { parent })` when the route table holds no such parent. The plugin asked the same question first, and threw the same message in another error class.

**Breaking Change:** such a call throws an `Error` where it threw a `ReferenceError`. The message is unchanged: `[router.addRoute] Parent route "users" does not exist`.

**Migration:** code that recognises the refusal by `instanceof ReferenceError` checks the message instead.

Two more errors read differently:

- When the plugin refuses a route of the batch as well, the error is always about that route. For an empty name, say, it was about the parent.
- `add` and `replace` refuse a route whose `children` is `null`, `false` or `0` with `[router.addRoute] Route "users" children must be an array, got null` (`got boolean`, `got number`). It was an error of the JavaScript engine, that a value is not iterable.
