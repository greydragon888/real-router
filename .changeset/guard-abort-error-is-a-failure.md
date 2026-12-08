---
"@real-router/core": minor
---

A guard's `AbortError` on a navigation still running fails it instead of cancelling it in silence (#3119)

**Breaking Change:** core no longer takes a guard's `AbortError` for a quiet cancel by its `name`. A guard that throws, or rejects with, a `DOMException` named `AbortError` while its navigation is still running now fails that navigation as any other error does: `navigate()` rejects with `CANNOT_ACTIVATE` / `CANNOT_DEACTIVATE`, `TRANSITION_ERROR` and `onTransitionError` fire, and the error keeps the `AbortError`'s message. Such an `AbortError` is never this navigation's own cancellation: it comes from a timer of the guard's own that calls `abort()`, a request shared with a navigation the router cancelled, or a signal the application passed to an earlier navigation and aborted without a reason.

Unchanged: a navigation the router has cancelled — superseded, `stop()`, `dispose()`, or its `opts.signal` aborted — still ends with `CANCELLED` whatever its guard throws, so a `fetch()` aborted by the guard's `signal` needs no handling. A guard's `RouterError(TRANSITION_CANCELLED)` still cancels quietly, and is the one kind of value a guard throws or rejects with to do so.

**Migration:** a guard that cancels quietly on purpose throws the `RouterError`, not an `AbortError`:

```ts
import { RouterError, errorCodes } from "@real-router/core";

lifecycle.addActivateGuard("report", () => async () => {
  if (!(await userStillWantsIt())) {
    throw new RouterError(errorCodes.TRANSITION_CANCELLED);
  }

  return true;
});
```
