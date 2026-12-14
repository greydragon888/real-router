---
"@real-router/core": patch
---

`navigate()`, `navigateToDefault()` and `navigateToState()` report an unexpected rejection they cannot read instead of leaving it unhandled (#3244)

The three log each rejection the router does not expect, whether or not the caller catches it. When that report threw — the rejection's prototype or `code` could not be read, as with a revoked `Proxy`, or the logger's `error` threw — the report was lost and the platform got an unhandled rejection, even when the caller caught the rejection. The report now goes to `console.error` with the rejection and the error the report threw, and nothing is left unhandled, as `start()` already does.

- A throw out of the work of `navigate()` or `navigateToDefault()` rejects the returned promise instead of leaving the call synchronously, and the router logs it once as `Unexpected navigation error`. It takes exotic code, for instance a `subscribeLeave` listener that throws a value whose `code` cannot be read, or a listener of the transition error that throws while `console.error` throws too.
- A `console.error` that throws on every call leaves its own throw unhandled, as it does for `start()`: nowhere is left to report it. That now includes a throw out of `navigate()` or `navigateToDefault()` that a caller used to catch synchronously. Where `console.error` is not a function, such a report is dropped.
- Unchanged, and still synchronous: `navigate()` with a readable `params` bag carrying a declared query key (`TypeError`), `REENTRANT_NAVIGATION`, `DISPOSED`, and the refusals of `@real-router/validation-plugin`'s entry checks.
