---
"@real-router/validation-plugin": patch
---

The async checks call core's `isAsyncFunction` (#2398)

- The checks that refuse an async `decodeParams`, `encodeParams` or `forwardTo` at `add` and `replace`, the checks of `update`, which judge `canActivate` and `canDeactivate` as well, and the codec check of the pass at `usePlugin` call `isAsyncFunction`, which `@real-router/core/validation` now exports and core's own `forwardTo` check calls. The plugin keeps no copy of the rule.
- Which callbacks are refused, and with which message, does not change.
