---
"@real-router/ssr-utils": patch
---

`router.completeHydration()` no longer leaves a failure of its own unlogged (#3267)

A check a plugin registers with `addCheck` that throws as the step compares states or starts its navigation, and a URL plugin whose `getLocation()` throws, rejected the step's promise without a line of the router's logger: a dropped call left no trace. The step now writes `Unexpected completeHydration error`, an error under the `ssr-utils` context, for such a failure, and the promise still rejects with the error.

- An error the router does not expect as the step matches the address, such as a dynamic `forwardTo` that throws, is that error line too, where it was the step's warning. A refusal or a cancel the router expects keeps the warning.
- An error of the step's navigation whose `code` is `errorCodes.TRANSITION_CANCELLED` but which is not a `RouterError` gets the router's own `Unexpected navigation error` alone; the step no longer adds its warning beside it.
