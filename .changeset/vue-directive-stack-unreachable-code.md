---
"@real-router/vue": patch
---

Remove code in the `v-link` router stack that no use of the adapter reaches (#3290)

- The internal `setDirectiveRouter`, which no entry of the package exports, is gone. An app without a `RouterProvider` gives its `v-link` elements a router by installing `createRouterPlugin(router)`.
- The release that `RouterProvider` and `createRouterPlugin` keep for their router no longer checks that the router is still on the stack: each runs it at most once, `RouterProvider` when its scope is disposed and the plugin from `app.onUnmount`, so the router always is.
