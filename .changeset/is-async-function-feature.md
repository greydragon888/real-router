---
"@real-router/core": minor
---

Add `isAsyncFunction` to `@real-router/core/validation`: whether a route callback is async (#2398)

- `isAsyncFunction(fn)` takes a function. It answers `true` when the function's constructor is named `AsyncFunction` — an `async` function, arrow or method, bound or not — or when its source names `__awaiter`, as TypeScript output below ES2017 does, a synchronous function with an `async` one inside included. Any other function answers `false`, an async generator too.
- It reads the source through `Function.prototype.toString` as it stood when core loaded: a function's own `toString` is not called, and neither is a replacement of `Function.prototype.toString` made later.
- Core refuses an async `forwardTo` by it, and `@real-router/validation-plugin` asks it of the codecs, `forwardTo` and the guard factories, so the plugin's checks follow core's rule rather than a copy of it.
