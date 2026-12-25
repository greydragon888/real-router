---
"@real-router/validation-plugin": patch
---

Check a static `forwardTo` by the params its two URLs carry (#2570)

The check at `usePlugin`, `add`, `replace` and `update` compared the params declared on the way to each route, without the root path's. A URL carries others: the root path's params are in it, and the `*splat` of a route above is not.

- A forward that works is no longer refused: `/signin` to `~/login/:lang` under `setRootPath("/:lang")`, or `/go` to the page `/edit` below `/files/*path`.
- A forward that cannot open by its URL is refused now, with the same message: the page `/edit` below `/files/*path` to `/wiki/*path`, because `/files/edit` holds no `path`. Without the plugin opening it fails with `[router.buildPath] Missing required param 'path'`. Forward such a page to a route that needs no `path`.
