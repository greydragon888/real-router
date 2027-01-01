---
"@real-router/preact": minor
---

`RouterContext`, `NavigatorContext` and `RouteContext` are no longer exported (#3479)

**Breaking Change:** the contexts that `RouterProvider` fills are internal to the adapter, as in `@real-router/react`. The hooks return what they hold:

- `useContext(RouterContext)` → `useRouter()`
- `useContext(NavigatorContext)` → `useNavigator()`
- `useContext(RouteContext)` → `useRoute()`

Outside a `RouterProvider` these hooks throw, where `useContext()` gave `null`, and `useRoute()` throws while the router shows no page. A test that filled a context by itself renders the `RouterProvider` with a router. TypeScript may suggest `RouteEnterContext` or `RouteExitContext` in the place of a missing name: those are the types that `useRouteEnter()` and `useRouteExit()` hand to their handlers.
