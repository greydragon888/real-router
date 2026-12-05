---
"@real-router/angular": patch
---

Reorder relative imports of `injectNavigator`, `injectRoute` and `injectRouter` for `eslint-plugin-import-x` 4.19; behavior is unchanged (#3089)

The import from `../providers` now comes before the sibling imports.
