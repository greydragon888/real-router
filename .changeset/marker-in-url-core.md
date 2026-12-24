---
"@real-router/core": patch
---

A URL that spells a route's marker keeps the param (#3017)

A link written with the pattern in place of the value, `/users/:id/edit`, opened the child route `edit` of `/users/:id` with no `id` in `params`. It now opens with `id` equal to `":id"`, as `/users/:id` itself does.
