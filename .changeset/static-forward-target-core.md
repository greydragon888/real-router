---
"@real-router/core": minor
---

Refuse a static `forwardTo` whose target the route table does not hold (#3063)

**Breaking Change:** `createRouter`, `add`, `replace` and `update` throw when a route's string `forwardTo` names no route of the table, and the error names both: `[router] forwardTo target "dashbord" does not exist for route "old-dashboard"`. A refused `add`, `replace` or `update` leaves the table as it was.

They accepted such a forward before, and the calls that read the route disagreed about it: `navigate("old-dashboard")` rejected with `ROUTE_NOT_FOUND` naming `old-dashboard`, the route that does exist, `start()` on its URL landed on the 404 page under the default `allowNotFound`, and `buildPath("old-dashboard")` answered its URL.

- A target is a full dotted name: `settings` forwards to its child with `forwardTo: "settings.general"`.
- The order of the routes inside one table or one batch does not matter.
- `constants.UNKNOWN_ROUTE` is refused too. Leave such a route out instead: an undeclared URL lands on the 404 page.
- What a `forwardTo` callback returns is checked as before, when the forward is resolved.

**Migration:** a forward to a route that a later `add` brings is refused until that route is there. Set it after the `add`, or make it a callback:

```ts
routes.add({ name: "board", path: "/board" }, { parent: "admin" });
routes.update("admin", { forwardTo: "admin.board" });

// or in the definition of `admin`
forwardTo: () => "admin.board",
```
