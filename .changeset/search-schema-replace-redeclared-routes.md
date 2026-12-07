---
"@real-router/search-schema-plugin": patch
---

The `defaultSearch` check covers every route of the new table on `replace()`, not only the routes of new names (#3126)

In mode `"development"` (the default) the plugin checks each route's `defaultSearch` against its `searchSchema` at `usePlugin()`, and on `getRoutesApi(router).add()`, `replace()` and an `update()` of a route's `defaultSearch`. On `replace()` it checked only the routes whose names the old table did not have. A route that `replace()` declares again under a name the old table had — as a hot module replacement (HMR) update does — went unchecked until a full reload, so an edit to its `defaultSearch` or its `searchSchema` that made the schema reject the default drew no warning.

Now `replace()` checks the new table as `usePlugin()` does: each route declared again is checked, at any depth, and a route whose default its schema rejects, or throws on, is reported on every `replace()`, whether it changed or not, as a full reload reports it. `add()`, `update()`, `remove()`, `clear()` and the plugin API's `setRootPath()` check what they checked before.
