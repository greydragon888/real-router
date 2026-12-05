---
"@real-router/preact": patch
---

Reorder the relative imports of `RouteView` for `eslint-plugin-import-x` 4.19; behavior is unchanged (#3089)

The import of `useRouteNode` from the hooks directory now comes before the sibling imports.
