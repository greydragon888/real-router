---
"@real-router/preact": minor
---

`<RouterErrorBoundary>` passes the thrown error itself to `fallback` and `onError` (#3088)

**Breaking Change:** `RouterErrorBoundaryProps` types the first parameter of `fallback` and `onError` as `RouterError | Error`, not `RouterError`. `@real-router/core` now hands on what was thrown, so an error thrown by a guard reaches both callbacks as it is, where they got a `RouterError` coded `CANNOT_ACTIVATE` or `CANNOT_DEACTIVATE`. A callback that reads `error.code`, or declares the parameter as `RouterError`, stops compiling; in JavaScript `error.code` is `undefined` for an error that has none.

- `fallback` is also shown for a navigation that fails before its transition starts, as when a `forwardTo` callback throws or `navigateToDefault()` has no default route; `toRoute` of `onError` is `null` then.

**Migration:**

```diff
+ import { RouterError } from "@real-router/core";

  <RouterErrorBoundary
    fallback={(error, resetError) => (
      <div class="error-toast">
-       {error.code} <button onClick={resetError}>×</button>
+       {error instanceof RouterError ? error.code : error.name}
+       <button onClick={resetError}>×</button>
      </div>
    )}
  >
```
