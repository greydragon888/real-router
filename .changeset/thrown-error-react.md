---
"@real-router/react": minor
---

`<RouterErrorBoundary>` hands `fallback` and `onError` the error as it was thrown (#3088)

**Breaking Change:** the `error` both callbacks receive was typed `RouterError` and is `RouterError | Error`, in the main, `/legacy` and `/ink` entries. `@real-router/core` now hands on what was thrown: when a `canActivate` guard throws an `AuthError`, or its `fetch` fails with a `TypeError`, the boundary gets that error, where it got a `RouterError` coded `CANNOT_ACTIVATE`. A callback that reads `error.code`, or declares its parameter as `RouterError`, stops compiling; in JavaScript the `code` of such an error is `undefined`.

- The boundary also shows `fallback` for a navigation that fails before its transition starts: a `forwardTo` callback that throws, `navigateToDefault()` with no default route. `onError` then gets `null` for `toRoute`.

**Migration:**

```diff
+ import { RouterError } from "@real-router/core";

  <RouterErrorBoundary
    fallback={(error, resetError) => (
      <div role="alert">
-       <h2>Navigation error: {error.code}</h2>
+       <h2>Navigation error: {error instanceof RouterError ? error.code : error.name}</h2>
        <button onClick={resetError}>Dismiss</button>
      </div>
    )}
  >
```
