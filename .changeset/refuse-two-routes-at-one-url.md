---
"@real-router/core": minor
---

Refuse two routes at one URL (#3381)

A URL opens one route, so registration throws on a table in which two routes share one, whichever is declared first:

```ts
createRouter([
  {
    name: "files",
    path: "/files/*path",
    children: [{ name: "edit", path: "/edit" }],
  },
  { name: "editor", path: "/files/edit" },
]);
// [router] Duplicate route path: routes "files.edit" and "editor" resolve to the same URL, and only one of them would open. Give them distinct paths.
```

A route under a splat prints its URL without the splat's text, so both routes are at `/files/edit`. The table was accepted: `navigate("files.edit")` opened that page, and a reload opened `editor`.

Two pairs stay as they were. A route and its own index route share a URL, and the index route opens there. A splat right under a splat, such as `/*file` under `/docs/*page`, leaves to the outer route the URLs that its `decodeParams` declines with `noMatch()`.

**Breaking Change:** `createRouter`, `add`, `replace`, `remove` and `setRootPath` throw, and change nothing, when the table would hold:

- Two index routes of one parent, or two at the top of the table: `""`, `"?tab"`, `"/"`. The later one took the URL, or at `/` the one with `"/"`.
- A route with `path: ""` and children beside another one, or beside an index route. Both are at the URL of their parent, as two index routes are. One alone is accepted, and the index route goes inside it.
- A page under a splat, and a route that takes its URL: one at that URL or a wider one, such as `/files/:name`.
- A catch-all under a splat, and one other catch-all that takes all its URLs: `/x/*rest` under `/files/*path`, and `/files/:name/*tail`.

`remove` throws when the route it takes out is what kept two others apart. In that case, remove one of the two routes in the message first.

**Migration**

Two pages at the same URL, as in the example, need different paths. Beside a wider route, such as `/files/:name`, give the page under the splat an absolute path. It keeps its name and its URL, and the wider route does not take it:

```ts
{ name: "edit", path: "~/files/edit" } // was "/edit"
```

Where a route with `path: ""` gives its pages one guard or one layout, give it a path of its own, and the pages absolute ones. The pages keep their names and URLs:

```ts
{ name: "shop", path: "/shop", children: [
  { name: "front", path: "/" },
  {
    name: "account",
    path: "/account", // was ""
    forwardTo: "shop.account.orders",
    canActivate: requireAuth,
    children: [
      { name: "orders", path: "~/shop/orders" }, // was "/orders"
      { name: "settings", path: "~/shop/settings" }, // was "/settings"
    ],
  },
] }
```

An absolute path leaves the root path too: under `setRootPath("/app")` it is `~/app/shop/orders`.

`createRouter` takes no root path. So a table whose routes only a root path keeps apart, such as `""` beside `"~/"` under `/app`, goes in after it: `createRouter()`, `setRootPath("/app")`, then `add(routes)`.

To swap the index route of a running router, `replace` the table. `remove` and then `add` do it too, but not while that page is open: `remove` keeps the route of an open page.

The message ended with `— the later would shadow the earlier. Give them distinct paths.` A test that matches it whole needs the new text.
