---
"@real-router/angular": minor
---

`<router-error-boundary>` gives the error template and `(onError)` the error as it was thrown (#3088)

**Breaking Change:** `ErrorContext.$implicit` and the `error` of the `onError` payload were typed `RouterError` and are `RouterError | Error`; so is the `error` of the re-exported `RouterErrorSnapshot`, beside its `null`. `@real-router/core` now hands on what was thrown: when a `canActivate` guard throws an `AuthError`, the boundary gets it as it is, where it got a `RouterError` coded `CANNOT_ACTIVATE`. A handler that reads `payload.error.code`, or declares `error: RouterError`, stops compiling, unless `strictTemplates` is off.

A template keeps compiling: `let-error` is `any` there, and `{{ error.code }}` renders nothing for an error without a `code`. Look for it by hand.

- The template is also shown for a navigation that fails before its transition starts, such as a `forwardTo` callback that throws or `navigateToDefault()` with no default route. The payload's `toRoute` is `null` then.

**Migration:**

```diff
+ import { RouterError } from "@real-router/core";

  template: `
    <router-error-boundary [errorTemplate]="errorTpl"></router-error-boundary>
    <ng-template #errorTpl let-error>
-     <p>{{ error.code }}</p>
+     <p>{{ labelOf(error) }}</p>
    </ng-template>
  `,

+ labelOf(error: RouterError | Error): string {
+   return error instanceof RouterError ? error.code : error.name;
+ }
```
