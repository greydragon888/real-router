---
"@real-router/core": patch
---

`canNavigateTo()` logs an `encodeParams` that throws (#2853)

`canNavigateTo()` answers `false` when the route's `encodeParams` throws, and said nothing about it. It now also writes one `warn` with the error, as it does for a `forwardTo` callback that throws: `[router.canNavigateTo] Printing route "day" threw while answering the predicate; treating the route as unreachable.` A path param that is not given is still answered with `false` alone.

The line comes with every call. A menu that asks while it renders, about a route whose encoder reads a param without checking it, `params.day.toISOString()`, logs it on every render: pass the param, or check it in the encoder.
