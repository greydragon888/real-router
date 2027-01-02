---
"@real-router/core": minor
---

Open another route at the URL of the page shown (#3320)

Without `reload` or `force`, `navigate()` refused with `SAME_STATES` every navigation to the `path` of the page shown. Two pages can have one path, and the second one did not open. For example:

- a 404 and the route of its URL. The router starts at `/reports/q3`, which no route matches yet, `getRoutesApi(router).add()` brings the route, and `navigate("report", { id: "q3" })` was refused. So was the way back from a 404 that a page had shown in its own place with `navigateToNotFound()`;
- an index route and its parent.

The name of the route counts too now: these navigations go on, and the guards decide. So do `navigateToDefault()`, and `navigateToState()` and `readPath().navigate()` of `PluginApi`. A navigation to the page shown is refused as before.

**Breaking Change:**

- A 404 component that navigates to `previousRoute` by itself goes round with a page that shows this 404 in its own place: the page opens, and shows the 404 again. Leave the way back to the user.
- `reload: true` or `force: true`, passed to get past this refusal, can go.
- Update the history plugins with core. An earlier `browser-plugin`, `hash-plugin` or `memory-plugin` adds a history entry when the router goes from an index route to its parent, or back.
