---
"@real-router/memory-plugin": patch
---

Use the memory and navigation plugins in one TypeScript program (#3456)

When an application uses the navigation plugin and its tests use the memory plugin, TypeScript no longer reports duplicate identifiers for `canGoBack` and `canGoForward`. Both methods still return a boolean.
