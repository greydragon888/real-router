---
"@real-router/vue": minor
---

`<RouterErrorBoundary>` calls `fallback` and `onError` with the error as it was thrown (#3088)

**Breaking Change:** the two function props take a `RouterError | Error`, where they took a `RouterError`. `@real-router/core` now hands on what was thrown, so a `canActivate` guard's own error, an `AuthError` for one, arrives itself and not as a `RouterError` coded `CANNOT_ACTIVATE`. A function declared with `error: RouterError` no longer fits either prop, in a template under `vue-tsc` and in `h()` alike; declare the parameter as `RouterError | Error` and ask for the class before reading `code`.

- `fallback` also renders for a navigation that fails before its transition starts, such as a `forwardTo` callback that throws or `navigateToDefault()` with no default route. `onError` gets `null` for `toRoute` then.

**Migration:**

```diff
- import type { RouterError } from "@real-router/core";
+ import { RouterError } from "@real-router/core";

- function errorFallback(error: RouterError, resetError: () => void) {
+ function errorFallback(error: RouterError | Error, resetError: () => void) {
    return h("div", { class: "error-toast" }, [
-     error.code,
+     error instanceof RouterError ? error.code : error.name,
      h("button", { onClick: resetError }, "×"),
    ]);
  }
```
