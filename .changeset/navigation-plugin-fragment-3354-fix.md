---
"@real-router/navigation-plugin": patch
---

A link to the page without its fragment clears `state.context.url.hash` (#3354)

On `/list#part`, a plain `<a href="/list">`, `location.href = "/list"` or `navigation.navigate("/list")` took the fragment off the address, and in Chromium and Firefox `state.context.url.hash` stayed `"part"`: a tab chosen by the fragment stayed open, and the router reported `SAME_STATES`. It now publishes `hash: ""` with `hashChanged: true`, as it did in WebKit.

In Firefox the fragment also stayed the old one after a link to a part of the page, pressed while a guard held another link. It follows the address now.
