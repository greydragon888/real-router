---
"@real-router/core": patch
---

Ask the next check too when one removes itself (#2577)

`addCheck` returns a function that removes the check. A check that called it while core was asking hid the next check of its position from that call. With `@real-router/validation-plugin` registered after such a check, `add({ name: "a b", path: "/x" })` was accepted.

Core asks every check that stands when it comes to the position. So one that another check removes meanwhile is still asked by that call.
