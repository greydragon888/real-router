---
"@real-router/core": minor
---

Freeze the objects every router shares and hands out: the `defaultParams` / `defaultSearch` defaults, the cached navigation rejections and `internalDefect` (#2837)

A router created without `defaultParams` or `defaultSearch` filled the slot with one empty object shared by every router created without it, and that object was not frozen. A write into `getPluginApi(router).getOptions().defaultSearch` was accepted and moved `navigateToDefault()` of every such router, including routers created after the write — under SSR, every later per-request clone. Two more objects of that kind were writable: the promise a navigation returns for `ROUTER_NOT_STARTED` and for `SAME_STATES`, one per case for the whole process, and `internalDefect` on `@real-router/core/utils`.

- The two defaults are now frozen, as the `queryParams` default already was. A write into them throws `TypeError` in strict mode and has no effect otherwise — the same result the write already had on a bag passed to `createRouter`.
- The `defaultParams` default is also the params object a `navigate:state` check receives during `navigateToDefault()`, so a check that writes into it now fails that navigation instead of changing the default.
- **Breaking change (pre-1.0).** The promises `navigate()`, `navigateToDefault()` and the plugin API's `navigateToState()` return for `ROUTER_NOT_STARTED` and `SAME_STATES` are frozen, as their errors already were. Setting a property on one — an own `then` or `catch`, a marker — now throws `TypeError` (a sloppy-mode assignment is dropped) instead of reaching every later caller of every router. Chain on the promise rather than writing onto it.
- **Breaking change (pre-1.0).** `internalDefect` is frozen. Replacing its `plain` changed the error core and `@real-router/validation-plugin` raise for an internal defect; the assignment now throws `TypeError` in strict mode. To reword or record such a defect, catch the error where it is thrown.
