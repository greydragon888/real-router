---
"@real-router/core": minor
---

Stop freezing the `RouterError` the router hands out, so Node's `fetch` and Bluebird can write into it (#2775)

Every `RouterError` the router built — thrown, rejected with, or the reason of an aborted navigation's signal — was frozen. Node's `fetch` writes a stack trace into an aborted signal's reason before it rejects with it, and Bluebird's long stack traces rewrite `stack` on a rejection value; both throw on a frozen object. A `fetch(url, { signal })` started in a guard or a `subscribeLeave` listener rejected with `TypeError: Cannot define property stack, object is not extensible` instead of the router's error. With Bluebird as the global `Promise` and long stack traces on — its default under `NODE_ENV=development` — importing core threw when Bluebird was installed first; installed after core, a refused navigation rejected with Bluebird's `TypeError` or stayed pending.

- `fetch` in a guard or a `subscribeLeave` listener rejects with `signal.reason`, the router's `RouterError`: `CANCELLED` when `stop()`, `dispose()` or a newer navigation cancels the navigation, the failure's error when it fails.
- Under Bluebird with long stack traces, core imports and each refused navigation rejects with its `RouterError`.
- With Bluebird installed before core, `navigate()` before `start()` and `navigate()` to the current route rejected with Bluebird's `TypeError` even with long stack traces off. They reject with `NOT_STARTED` and `SAME_STATES`.
- A navigation's `NOT_STARTED` and `SAME_STATES` rejections and the `ALREADY_STARTED` rejection of `start()` carry errors every router shares. Their fields stay locked: writing or deleting `code`, `message` or another field the router wrote throws `TypeError` in strict mode, and so does `setCode()`.
- Under the platform `Promise`, a navigation's `NOT_STARTED` and `SAME_STATES` rejections are still pre-allocated frozen promises, the same from every router. With a `Promise` replacement installed before core loads, each call returns a new promise of that class that rejects with the same error, as it already did for one installed after core loads.
- The errors `@real-router/validation-plugin` throws are built by core's `raiser`, so they are no longer frozen either.
- `freezeThrownError` from `@real-router/core/utils` is deprecated and returns its argument; the router no longer calls it. The releases of `@real-router/browser-plugin`, `@real-router/hash-plugin`, `@real-router/navigation-plugin` and `@real-router/validation-plugin` that import it still load with this core.

**Breaking change (pre-1.0).** The wiki described a caught navigation error as frozen, with an in-place write throwing `TypeError`. Except for a field the router wrote on a shared error, such a write — `err.retried = true`, or `err.setCode(...)` in a `$$error` listener or a plugin's `onTransitionError` — now lands, and every later reader of that failure sees it: the listeners after it, the caller's `.catch()`, and the router, which logs `Unexpected navigation error` when the code no longer names an expected outcome. Annotate or re-code a copy. On a shared error, a field you add reaches every later caller, across routers and SSR requests, so annotate a copy of those too. A reporter that marks the errors it captured, as Sentry does, reports each shared error once and skips its later occurrences.
