---
"@real-router/route-utils": minor
---

Export the type `RouteTreeNode` (#3454)

It is the tree that `getRouteUtils()` and the constructor of `RouteUtils` take: `{ fullName, children, nonAbsoluteChildren }`. A function of an application can take it by name, `(root: RouteTreeNode) => getRouteUtils(root)`, and a library can wrap `getRouteUtils` and emit declarations. TypeScript refused such a wrapper with TS4023, because the type had no name to import.
