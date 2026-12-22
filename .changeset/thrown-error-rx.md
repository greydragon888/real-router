---
"@real-router/rx": minor
---

The `TRANSITION_ERROR` event of `events$` carries the error as it was thrown (#3088)

**Breaking Change:** the `error` of that `RouterEvent` was typed `RouterError` and is `RouterError | Error`. `@real-router/core` now hands on what was thrown: a `canActivate` guard that throws an `AuthError` puts that error on the event, which carried a `RouterError` coded `CANNOT_ACTIVATE`. A stream that reads `event.error.code`, or passes `event.error` on as a `RouterError`, stops compiling.

- A navigation that fails before its transition starts, as when a `forwardTo` callback throws, now emits `TRANSITION_ERROR` too, with no `TRANSITION_START` before it.

**Migration:**

```diff
+ import { RouterError } from "@real-router/core";

  events$(router).subscribe({
    next: (event) => {
      if (event.type === "TRANSITION_ERROR") {
-       report(event.error.code);
+       report(event.error instanceof RouterError ? event.error.code : event.error.name);
      }
    },
  });
```
