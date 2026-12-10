---
"@real-router/core": minor
---

Publish `start()`'s net and the predicate it asks from `@real-router/core/utils` (#3196)

A package that hands the application a promise of its own — a refusal it raises, the result of an `async` body — gives it `start()`'s unhandled-rejection policy without copying the net or core's list of expected codes.

- `reportUnawaited(source, logger, context, message)` returns a promise that settles as `source` does and never reaches the platform as an unhandled rejection. A rejection core does not expect is logged with `logger.error(context, message, error)` only when nothing subscribed to that promise by then: an `await`, `.then()`, `.catch()` or `.finally()` attached before the calling code yields counts, and that caller owns the rejection. Pass the logger `getPluginApi(router).logger` hands you; a report that throws goes to `console.error` with the rejection.
- `isExpectedRejection(error)` answers whether core treats a rejection as an expected, caller-owned outcome: `true` for a `RouterError` of this copy of core whose code is one of them — a cancelled navigation, a guard's refusal, the state already current, and others — and `false` for anything else, a `RouterError` of another copy of core and an object that only carries such a `code` included. The codes themselves stay unpublished.
- `start()` calls `reportUnawaited`. A start interceptor that throws a value whose prototype cannot be read is printed with `console.error` under `[router.start] Unexpected start error`, rather than leaving an unhandled rejection behind.
- ⚠ Do not wrap a promise of the `navigate` family, nor one that rejects with its rejection, as an `async` function awaiting it does: core logs that rejection whether or not anything catches it, so a second net logs it twice.
