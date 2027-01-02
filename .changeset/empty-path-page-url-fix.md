---
"@real-router/core": patch
---

Print `/` for a page with an empty path at the top of the route table (#3518)

Without a root path, a page at the top of the table that adds no segment to the URL, such as `path: ""` or `path: "?tab"`, printed its URL without the leading slash: `""`, or `"?tab=x"` with a query. It prints `"/"` and `"/?tab=x"` now, as a page at `path: "/"` does. Under `trailingSlash: "always"` it printed them before, too.

The missing slash broke this:

- Without a query, under browser-plugin or navigation-plugin with no `base`: `navigate()` to the page left the previous address in the address bar, so a reload opened the previous page. A `<Link>` to the page had no `href`, or with a `hash` only the hash.
- Without a URL plugin, as in server rendering: a `<Link>` to the page had no `href`. With a query it had `href="?tab=x"`, which leads to the page that the link is on.
- With a query: the router did not open the URL it had printed. So `hydrateRouter()`, `getRoutesApi(router).replace()` and, under hash-plugin, a reload lost the page.
- `getStaticPaths()` listed the page as `""`.

What changes for your code:

- Under hash-plugin the address of the page is `/#/` instead of `/#`.
- A `""` group and its index route `"/"` have one path, like a group at `/users` and its index route, and `navigate()` from one to the other does the same as there.
- Where you compare `state.path` with `""`, compare it with `"/"`.
