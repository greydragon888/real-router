---
"@real-router/sources": minor
---

Export the type `NormalizedActiveOptions` (#3454)

It is the type of `DEFAULT_ACTIVE_OPTIONS` and of what `normalizeActiveOptions()` returns: `{ strict, ignoreQueryParams, hash }`. An adapter that emits declarations can put either under a name of its own. TypeScript refused `export const defaults = DEFAULT_ACTIVE_OPTIONS` with TS4023, because the type had no name to import.
