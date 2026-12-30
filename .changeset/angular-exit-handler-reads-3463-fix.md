---
"@real-router/angular": patch
---

An `effect()` that navigates does not run again for what an exit handler reads (#3463)

The signals that a handler of `injectRouteExit` read became dependencies of the `effect()` that had called `router.navigate()`. A handler that counts the saves under way with `saves.set(saves() + 1)`, and back as they end, made that effect run again and again. What a handler reads is no longer a dependency of the effect.
