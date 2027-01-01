---
"@real-router/core": patch
---

Read the path params of a route off the URL it prints (#2578)

Core collected them from the path of the route and the paths above it. So it counted the splat of a parent route, which the URL of a child does not hold: under `/files/*path` the URL of the child `/view` is `/files/view`.

- **A query param named like that splat is a query param.** With a child `/edit?path`, `navigate("files.edit", { path: "x" })` opened `/files/edit` and lost the value. It throws a `TypeError` now, as it does for any other query param of a route given in `params`. Pass it in `search`. For the same reason core refuses a table where `defaultParams` of that child hold `path`, or where a route `/old/*path` has a `forwardTo` to it.
- `areStatesEqual` does not compare the value of the splat by default. So `isActiveRoute("files.view")` is `true` on the page that `navigate("files.view", { path: "x" })` opens. It was `false`, although the link leads to the same URL.
- `getDeclaredQueryNames` of `PluginApi` names a query param once when two levels of the route declare it.
- `@real-router/validation-plugin` warned that the codec of such a route drops the value of the splat. It says now that the route does not declare the param.
