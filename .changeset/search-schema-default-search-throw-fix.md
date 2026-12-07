---
"@real-router/search-schema-plugin": patch
---

The `defaultSearch` check reports a schema that throws as a warning instead of failing `usePlugin()` (#3114)

In mode `"development"` (the default) the plugin checks each route's `defaultSearch` against its `searchSchema`. A schema whose `~standard.validate()` threw synchronously on the default — a hand-written one that reads a number as text, say; zod answers such a throw with a rejected Promise — was not caught:

- `usePlugin()` threw, and neither the plugin nor the plugins registered in the same `usePlugin()` call were installed; `cloneRouter()` threw the same way;
- on `getRoutesApi(router).add()` / `replace()` / `update()` the throw reached core's listener isolation and was logged as `[router] Error in listener for TREE_CHANGED:` at level `error`;
- the routes after the throwing one went unchecked.

Now the throw is a finding of the check, as a rejected answer is: one `logger.warn` under the plugin's context, `Route "<name>": the schema threw on defaultSearch.`, with the thrown value, and the check goes on to the other routes. Like the check's other findings it is a warning, so the router logger's level `"error-only"` filters it out.
