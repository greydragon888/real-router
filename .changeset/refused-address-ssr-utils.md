---
"@real-router/ssr-utils": patch
---

`onTransitionError` hears a `completeHydration()` whose address shows no page (#3017)

`completeHydration()` rejects, and the router stays on the page the server rendered, when a callback of the address's route throws — `decodeParams` for one — or when no route matches the address under `allowNotFound: false`. Only the caller and the log knew. `onTransitionError` now hears both, as it hears a failed `router.navigate()`.

- What a callback throws is logged by the router, `[router] Unexpected navigation error`, in place of `[ssr-utils] Unexpected completeHydration error`.
- The message of `ROUTE_NOT_FOUND` is the code, as `router.start()` gives it. It was `completeHydration: no route matches "/…"`; the address is in `error.path`.

Update `@real-router/core` along with this package: it calls `PluginApi.readPath()`, which earlier versions do not have.
