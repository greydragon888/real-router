---
"@real-router/react": minor
---

Log the rejection of a promise `<InkLink>`'s `onSelect` returns, as its throw is logged (#3115)

An async `onSelect` that rejected left the rejection unhandled, and under Node's default `--unhandled-rejections=throw` the CLI exited with status 1 right after navigating. `<InkLink>` now takes what `onSelect` returns through `adoptThenable` from `@real-router/core/utils` and logs a rejection with the message a throw already gets — `[real-router] InkLink onSelect threw; proceeding with navigation.` — followed by the reason. `onSelect` is typed `() => unknown` instead of `() => void`, so typed lint (`@typescript-eslint/no-misused-promises`) no longer flags an async `onSelect`.

**Breaking Change:** `onSelect`'s return type is `unknown`, so code that returns its result from a function declared to return `void` no longer compiles (`TS2322: Type 'unknown' is not assignable to type 'void'`). A callback passed to `onSelect` is accepted whatever it returns, as before.

**Migration:**

```diff
- const forward = (): void => props.onSelect?.();
+ const forward = (): void => {
+   props.onSelect?.();
+ };
```

- The navigation still starts at once and does not wait for the promise.
- Any thenable counts, a promise of another realm or a library's own thenable included. Its `then` is read once and called before the navigation starts: a throw from reading it is logged as a throw of `onSelect` is, and a lazy thenable — one that starts its work when `then` is called — now runs where it was dropped before.
- A returned promise that would not have gone unhandled is now logged too when it rejects: one the app handles itself, one a test mock returns (`vi.fn().mockRejectedValue(...)`), or the promise `router.navigate(...)` returns — `CANCELLED` when `<InkLink>`'s own navigation supersedes it, `SAME_STATES` when it targets the route already shown.
- Node no longer sees the rejection as unhandled, whatever `--unhandled-rejections` says: a process-level `unhandledRejection` handler, an error tracker's for one, does not receive it, and under `warn-with-error-code` the process exits with status 0 rather than 1. A throw from `onSelect` does not reach `uncaughtException` either.
- With the non-default `ignoreVoidReturningFunctions: true` of `@typescript-eslint/no-confusing-void-expression`, an arrow whose body is a void call (`onSelect={() => log(x)}`) is now flagged; a block body clears it.
- A promise `onSelect` drops itself (`() => { void work(); }`) never reaches `<InkLink>` and stays unhandled.
