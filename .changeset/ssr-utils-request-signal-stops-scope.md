---
"@real-router/ssr-utils": minor
---

`createRequestScope` stops its router when the request's `signal` aborts (#2976)

A request is closed when its `signal` aborts, and only then. The scope then
stops `scope.router`: the signal of a guard still running and the signals
`lifecycle-plugin` hands its hooks abort, and a `start()` still running rejects
with `CANCELLED` — before the commit, and after it while a start interceptor
such as an SSR loader still works. A `start()` of a request closed before it —
before the scope was built or after — rejects the same way once its interceptor
chain reaches the scope's own start interceptor: one added after the scope runs
first, and if it settles before it calls `next()`, its outcome stands. The
router's logger writes nothing for a `CANCELLED` start. A closed request no
longer leaves its router running until `dispose()`, and `scope.dispose()`
removes the scope's `abort` listener from the request's signal.

**Breaking Change:** `createRequestScope(request, base, deps?)` takes a
`RequestLike` — a Web `Request`, or a Node request through its `req.signal` —
and reads nothing else of it. `IncomingMessageLike` and `RequestScopeSource` are
removed, and so is the Node branch that aborted a signal of its own on the
request's `"close"` event: that event says the request message ended — for a
POST, once its body has been read, while the client still waits for its
response. A request whose `signal` is not an `AbortSignal` — one without a
boolean `aborted`, or without `addEventListener` or `removeEventListener` —
throws a `TypeError` that names what to pass, before any clone of `base` is
built.

**Migration:**

- Pass the request itself — a Node request with its `req.signal`, or a Web
  `Request` — not an object whose signal comes from `req.on("close")`.
- A server entry answers a closed request with neither a page nor an error, and
  recognises it by the aborted `signal`, not by the code of a rejection: a React
  render started after the close throws on `useRoute`, since the stopped router
  has no active route.
- A Node request's `req.signal` aborts only when the client goes away from Node
  24.20.0 on the 24 line and 26.7.0 on the 26 line. On 24.16–24.19 and
  26.1–26.6 it also aborts once the request message completes normally, so the
  scope stops the router while the client may still wait for its response. On
  26.0, before 24.16 and on Node 22 a request has no `signal`, and
  `createRequestScope(req)` throws. On all of these, pass an object whose
  `signal` aborts only when the client goes away.
