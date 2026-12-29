---
"@real-router/hash-plugin": patch
---

Remove a redundant `?? undefined` from `matchUrl()` for `typescript-eslint` 8.79; behavior is unchanged (#3452)

`matchUrl()` returns the router's own answer for the path in the hash: a `State`, or `undefined` when no route matches.
