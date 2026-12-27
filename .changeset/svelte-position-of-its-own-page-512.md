---
"@real-router/svelte": patch
---

With `scrollRestoration`, a page opened in a background tab no longer takes the position of the page before it ([#512](https://github.com/greydragon888/real-router/issues/512))

A browser draws no frames in a background tab, so a page that the app opens there, as on a sign-out timer, is not scrolled to its place yet. When the document was reloaded or left at that moment, `<RouterProvider>` saved the position of the page before under the new page too. With `navigation-plugin` and a provider mounted before `router.start()`, the new page then opened scrolled to it after the reload or Back. A position is now saved only for the page that it belongs to.
