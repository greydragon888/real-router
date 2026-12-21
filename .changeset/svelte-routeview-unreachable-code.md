---
"@real-router/svelte": patch
---

Remove code in the `RouteView` segment walk that no use of the adapter reaches (#3290)

- The walk no longer skips the snippet names `self` and `notFound`: both are named props of `RouteView`, so the rest of its props, which the walk reads, never holds them. A route literally named `self` or `notFound` still never selects its snippet as a segment.
