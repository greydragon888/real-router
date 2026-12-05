---
"@real-router/svelte": patch
---

Reorder the relative imports of `RouteView` for `eslint-plugin-import-x` 4.19; behavior is unchanged (#3089)

The import of `useRouteNode` from the composables directory now comes before the import of the sibling `RouteView.helpers`.
