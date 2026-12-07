---
"@real-router/core": patch
---

Export the `TreeChangedRootPath` type from `@real-router/core` and `@real-router/core/types` (#3125)

`TreeChangedRootPath` is the `rootPath` member of `TreeChangedEvent`, the event `getRoutesApi(router).subscribeChanges()` delivers. The documentation lists every `op` variant as exported from both entries, yet this was the only member neither entry exported.

- Importing it by name reported TS2305, and a declaration build failed wherever an exported declaration's inferred type had to name it — the narrowed `rootPath` event, say — since the type could not be named. Both now compile.
- A local stand-in such as `Extract<TreeChangedEvent, { op: "rootPath" }>` can give way to the import. A module with `export * from "@real-router/core"` beside another `export *` that also brings a `TreeChangedRootPath` reports TS2308; removing the stand-in, or re-exporting it by name, resolves it.
