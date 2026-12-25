---
"@real-router/core": minor
---

Add `noMatch()`: a route's `decodeParams` can answer that a URL is not the route's (#3017)

A decoder that met `/day/2026-13-45` could only throw, which refuses the URL, or let the value through. `throw noMatch()` sends the URL where a URL no route matches goes: to the nearest catch-all route (`/*rest`), or else to the not-found page, or to `ROUTE_NOT_FOUND` under `allowNotFound: false`. The 404 is decided before the page renders.

```ts
import { noMatch, type Route } from "@real-router/core";

const day: Route = {
  name: "day",
  path: "/day/:date",
  decodeParams: ({ params, search }) => {
    const date = new Date(`${params.date}T00:00:00Z`);

    // Date reads 2026-02-30 as March 2, so compare what it made of the text.
    if (
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== params.date
    ) {
      throw noMatch();
    }

    return { params: { ...params, date }, search };
  },
  encodeParams: ({ params, search }) => ({
    params: {
      ...params,
      date: (params.date as Date).toISOString().slice(0, 10),
    },
    search,
  }),
};
```

- Only a catch-all takes the URL: no other route is tried, the parent of an index route included.
- The router asks the decoder of the route the URL matched, not those of its parents, nor that of a route it forwards to: `noMatch()` on `/users/:id` covers neither `/users/abc/edit` nor an old `/people/abc` that forwards there. A child that carries the param and a route that forwards here need the check too.
- Any other error a decoder throws still refuses the URL, and `noMatch()` thrown anywhere else is an ordinary error, whose message says where it belongs.
- The error for a regex constraint in a path, `/users/:id<\d+>`, now advises `noMatch()` instead of a check in a guard.
- `PluginApi.subscribeDiagnostic("CODEC_DECLINED", (routeName, path) => …)` hears each `noMatch()` a match gets.
