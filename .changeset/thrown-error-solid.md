---
"@real-router/solid": minor
---

`<RouterErrorBoundary>` gives `fallback` and `onError` what was thrown (#3088)

**Breaking Change:** both props of `RouterErrorBoundaryProps` take a `RouterError | Error`, where they took a `RouterError`. `@real-router/core` now hands on what was thrown: a `canActivate` guard that throws an `AuthError` puts that `AuthError` into the fallback, not a `RouterError` coded `CANNOT_ACTIVATE`. A callback that reads `error.code`, or annotates its parameter as `RouterError`, stops compiling. Without a type check it renders nothing where the code was.

- A navigation that fails before its transition starts shows the fallback too — a `forwardTo` callback that throws, `navigateToDefault()` with no default route — and calls `onError` with `toRoute` `null`.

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
