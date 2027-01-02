---
"@real-router/browser-plugin": minor
---

Export the type `RestorableEntry` (#3454)

It is what `isState()` narrows a `history.state` to: `{ name, params, path, search? }`. A library can build a guard of its own on it, `export const isEntry = (value: unknown) => isState(value)`, and emit declarations. TypeScript refused that with TS4023, because the type had no name to import.
