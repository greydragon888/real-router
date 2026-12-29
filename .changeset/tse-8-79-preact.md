---
"@real-router/preact": patch
---

Remove a redundant `?? undefined` from the class name of `<Link>` for `typescript-eslint` 8.79; behavior is unchanged (#3452)

A link that adds no active class passes its `className` on as it is.
