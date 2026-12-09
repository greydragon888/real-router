---
"@real-router/core": patch
---

`start()` and the navigate family under a global `Promise` replaced by Bluebird, zone.js or a subclass (#3106)

`start()` no longer throws with Bluebird installed as the global `Promise` before core loads, and a failing navigation left without `await` is no longer reported as an unhandled rejection under a global replaced at the call.

- With Bluebird installed before core loads, `start()` resolves, rejects and logs as with the native global. It threw `the promise constructor cannot be invoked directly`, the router started anyway, and a failing start's rejection went unhandled. Where core cannot subclass the promise its own `async` functions build — as in a build that compiles `async` away with Bluebird installed first — `start()` settles too, and the router's logger writes every unexpected `start()` rejection, handled or not.
- Under a global replaced at the call — Bluebird, zone.js, a subclass of `Promise` — a failing `navigate()`, `navigateToDefault()` or `getPluginApi(router).navigateToState()` left without `await` raises no unhandled rejection, and an unexpected failure is logged once, as with the native global. What these methods return is still of that global's class.
- With Bluebird the global at the call, a `subscribeLeave` listener that rejects fails the navigation; the navigation resolved, because Bluebird's `allSettled` reports no `status`. In a build that compiles `async` away with Bluebird installed before core loads, it still resolves.
- Under zone.js, `.finally()` on `start()`'s promise counts as handling it, so `start().finally(fn).catch(h)` is not logged. zone.js 0.16 reports no `.finally()` chain of its own promises left without a handler, so in a build that compiles `async` away, where `start()`'s promise is one of them, a `start().finally(fn)` with nothing after it is reported by neither.
- With a replacement installed before core loads and core's native `async` kept — zone.js, a subclass of `Promise` — `start()`'s promise is no longer of the replacement's class. Under zone.js, `fakeAsync`'s `flushMicrotasks()` no longer delivers a start whose interceptor throws synchronously — a real microtask turn does.
- With Bluebird's long stack traces on, its default under `NODE_ENV=development`, core still fails. With Bluebird installed before core loads, importing core throws `TypeError: Cannot redefine property: stack`; installed after, a refused navigation can throw that error from `navigate()` or never settle. Bluebird writes into the frozen `RouterError` core rejects with, as Node's `fetch` does with the navigation signal's reason in #2775.
- With the native global, none of this changes how `start()` and the navigate family settle and log, or the class of promise they hand back.
