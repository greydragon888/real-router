---
"@real-router/ssr-utils": patch
---

Repeat the move of `completeHydration()` when a call for the page shown cancels it (#3513)

A page prerendered as `/products` and opened at `/products?page=2` shows page 1 first, and `completeHydration()` then moves the router to page 2. `@real-router/core` now cancels a navigation that leaves the page shown when the application asks for that page, and this move is such a navigation. With that core and the previous version of this package, a click on the link to `/products` while page 2 loads leaves page 1 under the address of page 2, so update the two together.

`completeHydration()` now moves once more after such a call, as it does after a newer navigation supersedes its own. A second call during the second move ends it: the promise rejects with `CANCELLED`, and the router stays on the server's page.
