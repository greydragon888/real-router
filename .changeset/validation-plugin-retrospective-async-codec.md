---
"@real-router/validation-plugin": minor
---

The retrospective pass refuses an async `decodeParams` / `encodeParams` registered before `usePlugin` (#2348)

- A codec registered before the plugin is installed — at `createRouter`, or by `add`, `replace`, `update` or `cloneRouter` — is judged by its own source: an async one throws `[validation-plugin] Route "<name>" decoder cannot be async` (or `encoder`) at `usePlugin`, as `add`, `replace` and `update` refuse it once the plugin is installed.
- The pass no longer checks that a codec or a `forwardTo` callback is a function, or that a `forwardTo` callback is synchronous: core refuses both at every registration door (#2394, #2397, #3111). A `forwardTo` callback made to look async after registration is no longer refused at `usePlugin`.

**BREAKING CHANGE:** a synchronous codec whose own source names `__awaiter` — TypeScript output below ES2017 with an `async` function inside the codec — is now refused at `usePlugin` too, as `add` with the plugin installed refused it already. Compile such a codec for ES2017 or later, or move the async work out of it.
