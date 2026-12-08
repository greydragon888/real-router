---
"@real-router/preload-plugin": patch
---

Refuse an async function written in place of a preload factory, and consume its promise (#3113)

A route's `preload` takes a factory, `(router, getDependency) => preloadFn`. An
`async` function written there — `preload: async () => { await import("./Page"); }`
— returned a promise, which the plugin cached as the preload function: its call
failed silently inside the plugin on every hover, the first included, and the
promise's rejection was unhandled. TypeScript rejects that form; JavaScript code or an `any`-typed
factory reached it.

The plugin now refuses such an answer as it refuses a factory that throws:
silently, nothing is cached, and no preload function runs. The promise is
consumed and its reason dropped. The factory therefore runs again on every
hover or touch over a link to the route — at the event, before the `delay`
timer — where it ran on the first one only. A function the factory returns is
the preload function, and the plugin does not read it.

What a preload function returns is adopted by core's `adoptThenable`: a
returned promise whose `constructor` getter throws no longer escapes as an
uncaught exception from the hover timer.
