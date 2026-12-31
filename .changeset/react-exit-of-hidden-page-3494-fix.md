---
"@real-router/react": patch
---

`useRouteExit` does not run on a hidden page for a route that another page shows (#3494)

While the next page of a section loads under the `fallback` of the section, React keeps the page before it, hidden. An application may open a deeper route outside the section, `users.list.edit` beside `users`, and the `<RouteView>` inside the section took that route for one of its list. When the application sent the visitor from the editor back to the list at once, the handler of the hidden list ran, its refs `null`. A handler that reads its element threw, the router refused the navigation, and the visitor stayed at the editor. The handler does not run for that route now, nor for a 404 in the place of it.
