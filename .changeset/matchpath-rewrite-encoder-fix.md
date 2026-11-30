---
"@real-router/core": patch
---

Keep the match when the route's encoder throws while `matchPath` rebuilds the path (#3016)

Under `rewritePathOnMatch: true` (the default), `matchPath` rebuilds `state.path` through the route's `encodeParams`, and that call ran outside the guard #1157 put on the rebuild. An encoder that could not print what its own decoder made of a URL — `toISOString()` on the Invalid Date of `/day/garbage`, say — threw out of the doors whose match rebuilds the path: `start()` rejected, `replace()` threw after swapping the tree, browser-plugin and hash-plugin rolled the URL back on popstate, and the `matchUrl` methods, navigation-plugin's navigate listener and history extensions, preload-plugin's hover and touch listeners and `getStaticPaths` failed with the encoder's error.

- The encoder now runs inside that guard, so a throw there returns the match with the URL as it came — the state `rewritePathOnMatch: false` returns. `buildPath` still throws the encoder's error, and `navigate` rejects with it.
- `getStaticPaths` therefore gives its `rewritePathOnMatch: false` answer as well: an entry whose value the encoder prints as no key, such as an empty tag list, is still refused, now with ssr-utils' own lost-key message instead of the encoder's error.
- The rebuild hands the encoder a shallow copy of each channel, as `buildPath` does. The keys an encoder writes in place stay in the copy: `state.params` and `state.search` of a matched URL keep what the URL decoded, `state.path` prints the edit, and a write or `delete` on a `search` key no longer throws a `TypeError`. To keep a normalised value in the state, return it from `decodeParams`.
- `getStaticPaths` refuses an entry whose undeclared key such an encoder used to hide from its lost-key check, as its README states.
