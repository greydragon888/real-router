---
"@real-router/svelte": patch
---

Remove a redundant `?? undefined` from the class of `<Link>` for `typescript-eslint` 8.79; behavior is unchanged (#3452)

A link that adds no active class passes its `class` prop on as it is.
