---
"@real-router/core": minor
---

Refuse a route whose URL cannot open the target of its static `forwardTo` (#2572)

Registration follows a static `forwardTo` to the last route of its chain, and throws when the URL of the route that forwards cannot open that route:

```ts
createRouter([
  { name: "profile", path: "/profile", forwardTo: "user" },
  { name: "user", path: "/users/:id" },
]);
// [router.addRoute] forwardTo target "user" requires params [id] that are not available in source route "profile". …
```

The table was accepted, and opening `/profile` failed with `[router.buildPath] Missing required param 'id'`.

**Breaking Change:** `createRouter`, `add`, `replace`, `update`, `remove` and `setRootPath` throw, and change nothing, in two cases:

- A path param of the last route has no value. It is neither in the URL of the route that forwards nor in the `defaultParams` along the chain, the last route's own included.
- The last route declares with `?` a name that arrives as a path param: from the URL of the route that forwards, as in `/old/:page` to `/list?page`, or from the `defaultParams` of a route that forwards. This is a `TypeError`.

`remove` throws when the chain of another route, cut short by the removal, would end at a route that it cannot open. Remove the route that forwards first.

Two things are left to the navigation: a chain that ends at a callback, and what a codec does, `decodeParams` of the route that forwards or `encodeParams` of the last one.

A forward to a `~` route from a route without `~` may wait for the root path to bind the param. `start()` judges it then, and rejects on every URL, so a server that clones the router per request fails on each one. Once the router runs, the calls above judge such a forward at once:

- In an `onStart` hook or a `start` interceptor, set the root path first and add the routes after it.
- A plugin that puts the old root path back in `teardown` cannot do it while a forward needs the new one. The router logs the error and keeps the root path. Remove the forward or stop the router first.

**Migration** for a forward that worked:

- Only the application gives the param: in `navigate("profile", { id })`, in the `defaultParams` option beside `defaultRoute`, or in an interceptor of `forwardState`. Write `forwardTo: () => "user"`.
- `update()` sets the default or the codec after the forward is in the table: set it before, or in the same call. Replace a default in one call, without `null` first.

For a forward that did not work the message names the ways. An old URL with the value in its query, `/user.php?id=7`, takes a `decodeParams` that returns `id` in `params`, and no `?id` in the path.
