---
"@real-router/react": minor
---

`/legacy` exports `useRouteEnter`, `useRouteExit` and `createDirectionTracker` (#3101)

They work on React 18 as they do in the main entry, and their types come with them. An application on React 18 had to call `router.subscribeLeave()` and `useEffect` itself. `/legacy` now offers everything the main entry does except `RouteView`, which needs `<Activity>` of React 19.2.

- `createDirectionTracker` is unstable here too: it may change in a minor release.
- Under the `react-server` condition the main entry exports the `DirectionTracker` type.
