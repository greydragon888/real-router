---
"@real-router/browser-plugin": patch
---

Remove a redundant `?? undefined` from `matchUrl()` for `typescript-eslint` 8.79; behavior is unchanged (#3452)

`matchUrl()` returns the router's own answer for the path of the URL: a `State`, or `undefined` when no route matches.
