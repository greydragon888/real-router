---
"@real-router/navigation-plugin": patch
---

Remove code no navigation through the plugin reaches (#3290)

- `traverseToLast()` matches each history entry once: the lookup hands back the state it matched the entry by, and a second match of that entry, with its two refusals, goes. The call commits the same state and rejects with the same error.
- The plugin's own traversal reads only the `committed` promise `navigation.traverseTo()` returns, and no longer marks its `finished` promise as handled: the browser marks it for every traversal it starts, and the plugin's keys come from `navigation.entries()`. A stand-in for `globalThis.navigation`, in a test environment without the Navigation API, returns from `traverseTo()` what the browser returns: without a `committed` promise, the writes the plugin holds for the traversal wait out its time limit, and a call that returns nothing throws.
- On the server, `traverseTo` of the fallback browser no longer warns: `traverseToLast()` rejects before it, and no navigate event reaches the plugin there.
