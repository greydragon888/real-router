---
"@real-router/vue": minor
---

Type `useRouteEnter`'s handler and `<RouterErrorBoundary>`'s `onError` as returning `unknown` (#3147)

When one of these callbacks returns a promise or another thenable, the adapter adopts it and returns the adopted promise from a Vue hook or `watch` callback, and Vue reports its rejection as it reports a throw. Their types still declared `=> void`, so typed lint reported an `async` handler as a misused promise (`@typescript-eslint/no-misused-promises`). `RouteEnterHandler` and the `onError` prop now declare `=> unknown`, and `RouterErrorBoundaryProps` follows. Every function these slots accepted still fits, and nothing changes at runtime.

**Breaking Change:** a call of either slot now has the type `unknown`, so code that uses its result as `void` stops compiling. It fails with TS2322 for `(): void => props.onError?.(error, toRoute, fromRoute)`, a function declared `: void` or `: Promise<void>` that returns the call, or a `void` variable the call initialises, and with TS2345 for the call passed to a `void` parameter. A `RouteEnterHandler`, or an `onError` read from `RouterErrorBoundaryProps`, no longer fits a function type that returns `void | Promise<void>`, the shape of `useRouteExit`'s handler. A statement call, and an arrow whose `void` type comes from its context, compile as before.

**Migration:**

- Call the slot as a statement, or drop the `: void` annotation.
- An `eslint-disable` that silenced a report the old type caused (`no-misused-promises` on an `async` handler, for one) now suppresses nothing. ESLint reports it as unused, which fails a run with `--max-warnings 0`: remove it.
- A handler that dropped its promise to quiet the old report (`() => void save()`) still hands the adapter nothing, and the rejection stays unhandled. Return the promise instead: a rejection then reaches Vue's error pipeline, an ancestor's `onErrorCaptured` and then `app.config.errorHandler`.

Also:

- With the non-default `ignoreVoidReturningFunctions: true` of `@typescript-eslint/no-confusing-void-expression`, an arrow whose body is a void call (`() => log()`) is now flagged; a block body clears it.
- An app that keeps handlers typed `RouteEnterHandler` and calls them itself gets no report for an `async` one any longer: `no-misused-promises` flagged it where it was registered, and `no-floating-promises` does not see a promise in `unknown`. A promise such a call drops stays unhandled.
