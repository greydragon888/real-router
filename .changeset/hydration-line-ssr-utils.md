---
"@real-router/ssr-utils": minor
---

`completeHydration()` logs that the router stays on the server's page only while it does (#3017)

A `completeHydration()` whose navigation is refused or cancelled logs `[ssr-utils] completeHydration: the router stays on the page the server rendered`. The line was also written when the application had left that page by then — an `onTransitionError` that calls `router.navigate("login")` from a microtask, for one — or had stopped the router. It is now written only if the router is still on the server's State.

**Breaking Change:** the wiki gave each failure of the step one line of the router's logger. A refusal after which the application has already moved the router, or stopped it, now writes none. The promise rejects with it as before, and `onTransitionError` hears it: read the refusal there rather than from the log.

- With `@real-router/validation-plugin`, stopping the router while the step waits for a navigation of the application, or while its own runs, resolves the promise, as it does without that plugin. The promise rejected with `TypeError: [router.areStatesEqual] Invalid state1: …`, which was logged as `Unexpected completeHydration error`.
- A guard of the target that throws rejects the promise with the error it threw, and core logs that error (#3088). It rejected with `CANNOT_ACTIVATE` and logged the line above.
