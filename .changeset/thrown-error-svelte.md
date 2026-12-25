---
"@real-router/svelte": minor
---

The `fallback` snippet and `onError` of `<RouterErrorBoundary>` get the error as it was thrown (#3088)

**Breaking Change:** the error both receive was typed `RouterError` and is `RouterError | Error`; so is the `error` of the re-exported `RouterErrorSnapshot`, beside its `null`. `@real-router/core` now hands on what was thrown, so a `canActivate` guard that throws an `AuthError` renders the snippet with that `AuthError`, not with a `RouterError` coded `CANNOT_ACTIVATE`. `svelte-check` refuses `{error.code}` and a parameter declared as `RouterError`. A build without it does not, and `{error.code}` renders nothing for such an error.

- The snippet also renders for a navigation that fails before its transition starts: a `forwardTo` callback that throws, `navigateToDefault()` with no default route. `onError` gets `toRoute` `null` for it.

**Migration:**

```diff
  <script lang="ts">
    import { RouterErrorBoundary } from "@real-router/svelte";
+   import { RouterError } from "@real-router/core";
  </script>

  <RouterErrorBoundary>
    {#snippet fallback(error, resetError)}
      <div class="error-toast">
-       {error.code}
+       {error instanceof RouterError ? error.code : error.name}
        <button onclick={resetError}>×</button>
      </div>
    {/snippet}
```
