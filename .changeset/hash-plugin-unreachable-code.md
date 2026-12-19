---
"@real-router/hash-plugin": patch
---

Remove code no use of the plugin reaches (#3290)

The plugin behaves as in the released version.

- The default browser's `getLocation` no longer catches an error from encoding the path. It encodes the path in the fragment the browser shows, which the URL parser has already percent-encoded, so the encoding does not throw.
- The `position` stamp and the writes held while the plugin's own return travels no longer handle a history state that is not an object: the plugin writes objects only.
