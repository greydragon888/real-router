---
"@real-router/vue": patch
---

`createRouterPlugin` releases its router after a server render, and after an unmount on Vue 3.3 and 3.4 (#3166)

- On a server, an app with `createRouterPlugin` left its router on the list that `v-link` takes routers from, so the process kept the router of every request, also after `router.dispose()`. Without a `document`, nothing goes on that list now.
- Vue 3.3 and 3.4 have no `app.onUnmount`, so after `app.unmount()` the router stayed on the list and the plugin stayed subscribed to it. The plugin now lets go of both from `app.unmount()` there.
- In 0.28.4 on Vue 3.5, a second `app.unmount()` took the router of another app off the list, and a `v-link` of that app could then refuse to mount. A release now takes off its own router alone.
- On a server that defines a `document`, as one that fakes the DOM does, `<RouterProvider>` no longer keeps the router of a request. The plugin still does.
