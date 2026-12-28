---
"@real-router/svelte": patch
---

Type the result of the link action without Svelte's deprecated `ActionReturn` (#3423)

Svelte 5.62 deprecated actions and the types of `svelte/action`. The function that `createLinkAction()` returns now declares its result, an object with `update` and `destroy`, with a type of the adapter's own. The shape is the same, so an application changes nothing.
