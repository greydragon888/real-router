---
"@real-router/preact": patch
---

A component that waited for its data follows the route (#3479)

The user goes on while a part of a server page still waits for its data. The address changed and the data came, but that part stayed on the page before, and heard no click, until the user left the page. Preact does not draw a component that was told of an update while it waited. The adapter has it drawn now. For this it mends `<Suspense>` of `preact/compat`, for every component of the page.

- `useRoute()` and `<Await>` showed the page before, and `useRouteEnter()` did not call its handler, when a component stood between the `<Suspense>` and the one that waits. `useRouteNode()` showed it when a part inside the page waited from the start and the user went on twice.
- It happened without a server, too: to a page in `memo()` behind its fallback, after three quick clicks, under a layout that reads the route.
- When several parts wait under one `<Suspense>`, each is drawn in its own place. One could land beside another, or Preact threw `NotFoundError`, also on a page where nobody had gone on.
- After an error that no boundary under the `RouterProvider` has caught, and after a fallback above it, the components that read the route missed one navigation. They follow the next one now.

What to look at in an application:

- A `<Suspense>` waits for all that waits under it. A slow part follows the route now, so the page before, or the fallback, can stay until its data have come, too. Before, a quick part right in the `<Suspense>` could come first, and the slow one stayed on the page before. Give each part a `<Suspense>` of its own.
- When the data of such a part fail, the error reaches the error boundary. Before, the markup of the server stayed.
- Such a part has the text of the new page, but keeps the attributes that the server wrote, the `href` of a link among them, until they change again. A `key` from the route avoids it: `<User key={id} />`.
- A part can be lost where three `<Suspense>` stand right inside one another, or where a portal goes into the element that the application is drawn into. Put an element between the boundaries, and draw the application into an element of its own.
- A test that mocks `preact/compat` has to give it a `Suspense`.
