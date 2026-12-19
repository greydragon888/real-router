---
"@real-router/navigation-plugin": patch
---

Remove the path encoder's error fallback and the held writes' handling of a state that is not an object (#3290)

The plugin behaves as in the released version.

- The default browser's `getLocation` no longer catches an error from encoding the path. It encodes the path of the address the browser shows, which the URL parser has already percent-encoded, so the encoding does not throw.
- The writes held while the plugin's own traversal travels no longer handle a state that is not an object: the plugin writes objects only.
