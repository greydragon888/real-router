---
"@real-router/solid": patch
---

`<RouterErrorBoundary>` shows the latest of several errors in a row (#3188)

The page kept the fallback of the first error, while `onError` got the later ones too. The fallback is now built anew for each new error object, as Solid's own `<ErrorBoundary>` does it.

- The focus and the text of an input inside the fallback start over with each error, and what the fallback starts, a redirect for one, starts again. Keep what must outlive an error in a signal outside `fallback`.
- A repeated `SAME_STATES` keeps the fallback: it is one error object.
