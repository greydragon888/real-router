---
"@real-router/navigation-plugin": patch
---

Remove a redundant `?? undefined` from `matchUrl()` for `typescript-eslint` 8.79; behavior is unchanged (#3452)

`sourceElement` of the navigation metadata stays `null` in a browser whose `NavigateEvent` lacks that field.
