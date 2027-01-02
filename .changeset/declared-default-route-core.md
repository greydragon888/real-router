---
"@real-router/core": minor
---

Refuse a string `defaultRoute` that the route table does not hold (#3516)

**Breaking Change:** `createRouter` throws when `defaultRoute` is a string and no route passed beside it has that name: `[router] defaultRoute "hmoe" does not exist — declare the route, or pass a callback if it is added later`. An empty table holds no route, so `createRouter([], { defaultRoute: "home" })` throws too.

It accepted the name before, and the mistake showed only when the application called `navigateToDefault()`: the call rejected with `ROUTE_NOT_FOUND`, unless the route had been added by then, and core logged nothing when nobody awaited it.

- A nested route is named in full: `shop.cart`, not `cart`.
- An empty string configures no default route, as before.
- `createRouter` does not ask a callback. `navigateToDefault()` asks it on every call, as before.
- The string is judged once, in `createRouter`. When its route leaves the table later, `navigateToDefault()` rejects with `ROUTE_NOT_FOUND`, as before, on the router and on a clone made after that.

**Migration:** when the route is added after `createRouter`, make the default a callback:

```ts
const router = createRouter([], { defaultRoute: () => "home" });

getRoutesApi(router).add({ name: "home", path: "/" });
```
