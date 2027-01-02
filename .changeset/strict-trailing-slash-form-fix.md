---
"@real-router/core": patch
---

Match a URL to a route of its own form under `trailingSlash: "strict"` (#3520)

Under `"strict"` `/users` and `/users/` are two URLs. The router took the first route on the path and checked its trailing slash after that. When that route had the other form, the URL opened nothing, though another route prints it:

- `/users` beside an index route at `"/"`. `navigate("users")` put `/users` in the address bar, and a reload showed the 404. So did `getRoutesApi(router).replace()` on that page;
- a URL of a catch-all, when a more specific route has the other form: `/about` beside `/about/` and `/*rest`, or `/docs/intro` beside `/docs/*page/` and `/*rest`.

Now `/users` opens `users`, and the catch-all opens the others. The other values of `trailingSlash` work as before.

What changes for your code under `"strict"`:

- An application that answers a 404 by trying the other form of the URL gets no 404 at these URLs. To open the index route at `/users`, declare `forwardTo: "users.list"` on `users`. To keep the 404, throw `noMatch()` from the `decodeParams` of the route that opens.
- `/users` runs the guards and the loaders of `users`, so `start("/users")` rejects when its guard refuses. Guards on its children do not cover it, as they do not cover `navigate("users")`.
- Under navigation-plugin a plain link to such a URL stays in the application, where the browser loaded the document.
- When the server sends the page of `/users/` for `/users`, hydration ends on `users`. With `allowNotFound: false` it stayed on the page of the server. Redirect `/users` to `/users/` there.
