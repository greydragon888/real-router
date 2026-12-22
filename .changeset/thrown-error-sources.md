---
"@real-router/sources": minor
---

The error snapshots hold the error as it was thrown, typed `RouterError | Error | null` (#3088)

**Breaking Change:** `RouterErrorSnapshot.error` and `DismissableErrorSnapshot.error` were typed `RouterError | null`. `@real-router/core` now hands on what was thrown, so the `AuthError` of a `canActivate` guard is in the snapshot itself, where a `RouterError` coded `CANNOT_ACTIVATE` stood for it. Code that reads `snapshot.error?.code`, or passes `snapshot.error` on as a `RouterError`, stops compiling.

- `createErrorSource`, `getErrorSource` and `createDismissableError` also show a navigation that fails before its transition starts. When a `forwardTo` callback throws, or `navigateToDefault()` has no default route, `toRoute` is `null`.

**Migration:** ask for the class before the code.

```diff
+ import { RouterError } from "@real-router/core";

  const { error } = getErrorSource(router).getSnapshot();
- const label = error?.code;
+ const label = error instanceof RouterError ? error.code : error?.name;
```
