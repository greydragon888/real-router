---
"@real-router/core": minor
---

Log a `start()` rejection only when nothing handles it (#2868)

The router's logger writes `[router.start] Unexpected start error` only for a
`start()` rejection that nothing subscribed to, as in `void router.start(path)`.
Whatever subscribes before the calling code yields — `await` in a `try`,
`.catch()`, `.then(_, onRejected)`, `.finally()` or a `Promise` combinator —
owns the error, as with any promise, and the router writes nothing for it. An
SSR server that maps a loader's `LoaderNotFound`, `LoaderRedirect` or
`LoaderTimeout` to a 404, 30x or 504 no longer gets an error entry with a stack
for each such request.

- A rejection nothing handles is logged as before and still never reaches the
  platform as an unhandled rejection. A subscription made after the line was
  written does not take it back.
- `navigate()` and the rest of the navigate family are unchanged: they log every
  rejection the router does not expect, caught or not.
- A server that catches an unexpected `start()` error and renders a 500 page
  logs the error in that branch itself: the router's line is no longer there.
- The promise `start()` returns is an instance of a `Promise` subclass:
  `instanceof Promise` holds, `Promise.resolve()` of it is a new promise rather
  than the same one, and `await` on it resumes two microtask turns later.
