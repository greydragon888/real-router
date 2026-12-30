---
"@real-router/vue": patch
---

A `watchEffect()` that navigates does not run again for what an exit handler reads (#3463)

The refs that a handler of `useRouteExit` read became dependencies of the `watchEffect()` that had called `router.navigate()`. A handler that counts the saves under way in a ref, up as one starts and down as it ends, made that effect run again and again. What a handler reads is no longer a dependency of the effect.
