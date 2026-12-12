---
"@real-router/ssr-utils": patch
---

An unawaited `hydrateRouter()` no longer leaves an unhandled rejection (#3198)

The promise `hydrateRouter()` returns keeps `router.start()`'s policy for a call nobody awaits: a guard's refusal, a cancel, an already started router and a path no route matches under `allowNotFound: false` leave nothing behind, and an unexpected error is logged by the router's logger instead of leaving an unhandled rejection.

- The line reads `Unexpected hydrateRouter error` under `ssr-utils` — an unawaited `router.start()` writes `Unexpected start error` under `router.start` — for an unexpected error of the start, for a refusal `start()` throws synchronously, such as a disposed router's, and for a failure of the call's own, such as a deserializer that throws, rejects or answers `null`, or a payload that is not JSON. Each still rejects the promise, and one handled before the calling code yields is not reported. A platform handler of unhandled rejections, such as Sentry's global one, no longer sees them: route the router's logger to it.
- A value that is not a router of this copy of core — a `Proxy` over one (Vue `reactive()`), a router of another copy of `@real-router/core`, an object that is not a router — is refused with core's `TypeError` thrown synchronously, before the deserializer runs, rather than as a rejection after it: a `.catch()` on the call no longer receives it, and `await` inside `try` still does.
