---
"@real-router/angular": patch
---

An effect that has navigated no longer runs again because a link on the screen changed its state (#2946)

`realLink` and `realLinkActive` read their signals inside the effect that made the navigation, so the effect came to depend on the links of the page. "Not signed in, go to login" then ran again as the visitor opened another page, and sent them back.
