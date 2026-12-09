---
"@real-router/sources": minor
---

Type the listener of `RouterSource.subscribe` and `ActiveNameSelector.subscribe` as returning `unknown` (#3172)

When a listener returns a promise or another thenable, a source or an active-name selector adopts it and re-throws its rejection in a microtask, as it re-throws the listener's throw. Both slots still declared the listener `() => void`, so typed lint reported an `async` listener as a misused promise (`@typescript-eslint/no-misused-promises`). They now declare `() => unknown`, and so does the `subscribe` of every source and selector the factories return. Every listener these slots accepted still fits, `subscribe` still fits the `(onStoreChange: () => void) => () => void` shape of React's `useSyncExternalStore`, and nothing changes at runtime.

**Breaking Change:** an implementation of either interface now receives a listener typed `() => unknown`, and `Parameters<RouterSource<T>["subscribe"]>[0]` is that type too. Code that uses the listener's call as `void` stops compiling: TS2322 for `(): void => listener()`, a function declared `: void` or `: Promise<void>` that returns the call, or a `void` variable the call initialises, and TS2345 for the call passed to a `void` parameter. The listener no longer fits a callback type that returns a union with `void`, such as `guardLeaveListener`'s handler, which returns `void | Promise<void>` (TS2345). Under `strictFunctionTypes`, which `strict` turns on, an implementation whose listener parameter is declared `() => void | Promise<void>` no longer fits either interface (TS2328, or TS2416 for a class). A statement call `listener();`, and an arrow whose `void` type comes from its context (`queueMicrotask(() => listener())`), compile as before, and so does an implementation that declares its listener `() => void`.

**Migration:**

- Call the listener as a statement, or drop the `: void` annotation.
- In an implementation, declare the listener `() => unknown`; an object literal can also leave it unannotated.
- An `eslint-disable` that silenced a report the old type caused now suppresses nothing: `no-misused-promises` on an `async` listener, or `no-confusing-void-expression` above an implementation's `listener()` call whose value it uses. ESLint reports it as unused, which fails a run with `--max-warnings 0`: remove it. A cast that read the listener's answer (`listener() as unknown`) now draws `no-unnecessary-type-assertion`: drop it.
- A listener that dropped its promise to quiet the old report (`() => void save()`) still hands the source nothing, and the rejection stays unhandled. Return the promise instead: its rejection is then re-thrown in a microtask, where the host's error handlers see it.

Also:

- With the non-default `ignoreVoidReturningFunctions: true` of `@typescript-eslint/no-confusing-void-expression`, a listener arrow whose body is a void call (`() => log()`) is now flagged; a block body clears it.
- A `RouterSource` written by hand that calls its listeners and drops what they return gets no report for an `async` listener any longer: `no-misused-promises` flagged it where it was passed, and `no-floating-promises` does not see a promise in `unknown`. Its rejection stays unhandled. The package's own sources adopt what a listener returns, so a wrapper over one can return the listener's answer from the listener it registers. The same goes for a listener kept under `Parameters<RouterSource<T>["subscribe"]>[0]` and called by hand.
