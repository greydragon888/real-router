---
"@real-router/memory-plugin": minor
---

Keep one history entry for an index route and its parent (#3320)

The two have one path under the default `trailingSlash`, and `@real-router/core` opens the one from the other now. The navigation overwrites the entry of that path, and `back()` goes to the one before it, whichever of the two is shown.

**Breaking Change:** with `force: true` or `reload: true`, this navigation added an entry and dropped the ones after it, so `back()` stayed at the path. It overwrites the entry now, with `replace: false` too, and `forward()` still has the ones after it.
