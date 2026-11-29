---
"@real-router/core": minor
---

Reject with `CANCELLED` a `start()` whose router is stopped before that start settles (#2976)

When `stop()` runs before the `start()` promise settles — while a start
interceptor waits, before `next()` or after the commit, from a plugin's
`onStart` or a `subscribe` listener of the start's own commit, or right after a
`start()` whose chain committed synchronously — `start()` rejects with
`CANCELLED`, whatever the interceptor chain settled with, and the router's
logger writes nothing for it. Core asks the router's state once the start
interceptor chain has settled, which is after `start()` returns even for a
chain that commits synchronously: back at `IDLE` means it was stopped during
this start. A start that fails by itself keeps its own error, and `dispose()`
is not a stop: after the commit, `start()` settles as the chain does. A
`stop()` and a new `start()` before the first `start()` settles are
unsupported: each start's outcome then depends on the other.

**Breaking Change:** such a `start()` settled in one of three ways. It resolved
with the state of the stopped router, `start(path)` followed by `stop()`
included. Or it rejected with the interceptor's own error — an `AbortError`,
for an interceptor that waited on a signal aborted together with the stop —
and the logger wrote `[router.start] Unexpected start error` for it. Or, after
a `stop()` from `onStart`, it rejected with `NOT_STARTED`.

**Migration:** an awaited `start()` that a `stop()` can interrupt catches
`CANCELLED`. A fire-and-forget `void router.start(path)` needs nothing:
`CANCELLED` is a suppressed code. A server entry recognises a closed request by
the request's aborted `signal`, not by this code — see `@real-router/ssr-utils`.
