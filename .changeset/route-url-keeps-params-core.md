---
"@real-router/core": minor
---

Refuse a route whose URL drops a path param bound above it (#2570)

**Breaking Change:** `createRouter`, `add`, `replace` and `setRootPath` throw when a route's path leaves out a `:param` bound by a route above it or by the root path. In practice this is an absolute (`~`) path that does not repeat the param:

```ts
{ name: "users", path: "/users/:id", children: [{ name: "print", path: "~/print" }] }
// [router] Path "~/print" of route "users.print" drops ':id' (bound by "/users/:id"): …
```

Such a route opened at `/print`, and a reload or a link to `/print` opened it again without `id`. A call that is refused leaves the routes and the root path as they were.

- A `~` route that only groups pages is refused too, even when every page repeats the param.
- So is a route below a `~` path that repeats the param as a splat, such as `/print` under `~/r/*repo`: a splat captures only at the end of a path.
- Only the path decides. A `forwardTo`, a `defaultParams` or a codec does not stand in for the param.
- `validateRoute` of `@real-router/core/validation` no longer judges a `~` path by the params of the root it is given.

**Migration:** repeat the param in the path, and put the `~` on the pages rather than on the route that groups them:

```ts
{ name: "print", path: "~/print/:id" }, // was "~/print"
{ name: "plain", path: "/plain", children: [ // was "~"
  { name: "edit", path: "~/edit/:id" }, // was "/edit/:id"
] },
```

A page that has no value for a param of the root path, such as a login page under `setRootPath("/:lang")`, cannot stay under that root. Bind the param on a route instead, `{ name: "app", path: "/:lang", children }`, and declare the page beside it. The routes below `app` then take its name as a prefix: `home` becomes `app.home`.
