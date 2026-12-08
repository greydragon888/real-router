# @real-router/ssr-utils

[![npm](https://img.shields.io/npm/v/@real-router/ssr-utils.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/ssr-utils)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/ssr-utils.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/ssr-utils)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/ssr-utils&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/ssr-utils&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Router-level SSR/SSG/hydration helpers for [Real-Router](https://github.com/greydragon888/real-router). Serialize state for transport, hydrate on the client, enumerate static paths, isolate per-request router clones, and give loaders typed errors and a deadline.

## Installation

```bash
npm install @real-router/ssr-utils
```

Requires `@real-router/core` as a peer dependency.

## Quick Start

```typescript
// Server
import { serializeRouterState } from "@real-router/ssr-utils";

const state = await router.start(req.url);
const html = `<script>window.__SSR_STATE__=${serializeRouterState(state)}</script>`;

// Client
import { hydrateRouter } from "@real-router/ssr-utils";

await hydrateRouter(router, window.__SSR_STATE__);
```

## API

| Export                                              | Description                                                        |
| --------------------------------------------------- | ------------------------------------------------------------------ |
| `serializeState(data, opts?)`                       | XSS-safe JSON serialization for embedding in HTML `<script>` tags  |
| `serializeRouterState(state, opts?)`                | XSS-safe `State` serializer — strips `transition`, keeps `context` |
| `hydrateRouter(router, source, opts?)`              | Hydrate a fresh router from server-serialized state                |
| `getHydrationState(router)`                         | The state an in-flight `hydrateRouter` call deposited, or `null`   |
| `getStaticPaths(router, entries?)`                  | Enumerate leaf routes and build URLs for SSG pre-rendering         |
| `createRequestScope(request, base, deps?)`          | Per-request router clone, stopped when the request closes          |
| `withTimeout(routeName, ms, loader, opts?)`         | Race a loader against a deadline; rejects with `LoaderTimeout`     |
| `LoaderNotFound`, `LoaderRedirect`, `LoaderTimeout` | Loader errors a server handler maps to 404, 30x and 504            |

### `serializeRouterState(state, options?)`

<!-- doc-code: skip — three alternatives in one fence -->
```typescript
const json = serializeRouterState(state);

// Strip a non-JSON-serializable plugin namespace (e.g. an RSC ReactNode tree)
const json = serializeRouterState(state, { excludeContext: ["rsc"] });

// Non-JSON types (Date / Map / Set / RegExp / BigInt) via devalue
import * as devalue from "devalue";
const json = serializeRouterState(state, { serialize: devalue.stringify });
```

### `hydrateRouter(router, source, options?)`

```typescript
const router = createAppRouter();
router.usePlugin(browserPluginFactory());
await hydrateRouter(router, window.__SSR_STATE__);

// Pair with a custom serializer
await hydrateRouter(router, window.__SSR_STATE__, {
  deserialize: devalue.parse,
});
```

`deserialize` may be async — a parser loaded on demand, say: `hydrateRouter`
awaits the promise or other thenable it returns before the router starts, and
its rejection rejects the call, as its throw does.

SSR loader plugins (`@real-router/ssr-data-plugin`, `@real-router/rsc-server-plugin`)
automatically skip their post-hydration re-fetch when the server-resolved
value is already present in the hydrated state — no extra wiring needed.

### `getHydrationState(router)`

For plugin authors: returns what the in-flight `hydrateRouter` call deposited
for `router`, or `null` outside one. Read it from a `start` interceptor — the
value is restored when `hydrateRouter`'s `start()` settles, so later starts
read `null`. There is no way to write it: only `hydrateRouter` does.

```typescript
getPluginApi(router).addInterceptor("start", async (next, path) => {
  const state = await next(path);
  const hydrated = getHydrationState(router); // SerializedRouterState | null

  if (hydrated?.name === state.name) {
    // reuse hydrated.context instead of loading again
  }

  return state;
});
```

⚠ The plugin and `hydrateRouter` must resolve the same copy of
`@real-router/ssr-utils` — two copies hold two scratchpads, and the read
returns `null` without an error.

### `getStaticPaths(router, entries?)`

<!-- doc-code: skip — two alternatives in one fence -->
```typescript
const paths = await getStaticPaths(router);
// ["/", "/about", ...] — static leaves only; a leaf with a path slot needs an entry, or this throws

// Per-route entry sets for dynamic segments. An entry names its CHANNELS —
// `params` for path slots, `search` for `?`-declared query names, both optional.
const paths = await getStaticPaths(router, {
  "users.profile": async () => [
    { params: { id: "1" } },
    { params: { id: "2" } },
  ],
  // `/list?sort&page` — the query channel varies the page
  list: async () => [
    { search: { sort: "asc", page: "1" } },
    { search: { sort: "desc", page: "1" } },
  ],
  // `/doc/:id?rev` — both channels at once
  doc: async () => [{ params: { id: "a" }, search: { rev: "1" } }],
});
```

A key that cannot reach the URL throws rather than silently collapsing pages: a
name the route declares with `?` handed in `params`, or one it declares nowhere
that the active `queryParamsMode` will not print, would make every entry
differing only in it generate the same file (#1580). A key the route's
`decodeParams` drops throws as well, and so does one the URL loses to another
route: `/:slug` given `about` builds `/about`, which a static `/about` takes.

A value in `search` that the query format prints as no key counts as absence,
as `undefined` does: an empty array under every `arrayFormat`, or `null` under
`nullFormat: "hidden"`. So `{ search: { tags: [] } }` builds the URL without
`tags` (#3035, #3037). The value asked about is the entry's own, before the
route's `encodeParams`: one that prints, but that the encoder leaves out of the
URL, still throws unless the route's `decodeParams` or `defaultSearch` gives it
back. In `params` an empty array is a value like any other.

A leaf that declares `forwardTo` throws too, unless the manifest also carries its
target. A `<Link>` renders where the click lands, so the href names the target's
URL — an entry supplied for the source alone writes a file nobody visits and
leaves the one they do visit missing (#2256). Enumerate the target, or drop the
source from `entries` and let the link resolve at runtime.

### `createRequestScope(request, base, deps?)`

<!-- doc-code: skip — two alternatives in one fence -->
```typescript
export async function render(url: string, req: IncomingMessage) {
  const scope = createRequestScope(req, baseRouter, { currentUser });
  try {
    scope.router.usePlugin(ssrDataPluginFactory(loaders));
    await scope.router.start(url);
    return await renderShell(scope.router);
  } catch (error) {
    if (req.signal.aborted) return undefined; // closed: neither a page nor an error
    throw error;
  } finally {
    await scope.dispose();
  }
}

// `await using` (Node 24+, Bun, Deno, modern browsers) in place of `finally`
export async function render(url: string, req: IncomingMessage) {
  await using scope = createRequestScope(req, baseRouter, { currentUser });
  scope.router.usePlugin(ssrDataPluginFactory(loaders));
  try {
    await scope.router.start(url);
    return await renderShell(scope.router);
  } catch (error) {
    if (req.signal.aborted) return undefined; // closed: neither a page nor an error
    throw error;
  }
}
```

`request` is anything whose `signal` is an `AbortSignal`: a Web `Request`, or a
Node `IncomingMessage` through its `req.signal`. The clone gets that signal in
its dependencies under `abortSignal` — loaders read `getDep("abortSignal")` for
cooperative cancellation.

A request is closed when its `signal` aborts, and only then. The scope then
stops `scope.router`: the signals of a guard still running and of
`lifecycle-plugin`'s hooks abort, and a `start()` still running rejects with
`CANCELLED` — before the commit, and after it while a start interceptor such as
an SSR loader still works. A `start()` of a request closed before it rejects the
same way once its interceptor chain reaches the scope's own start interceptor:
one added after the scope runs first, and if it settles before it calls
`next()`, its outcome stands. The start interceptors of this repository's
plugins call `next()` before they wait on anything. A React render started
after the close throws on `useRoute`, since the stopped router has no active
route. So the entry above asks `req.signal.aborted` in its `catch`, not the
code of a rejection: a closed request whose `start()` or render rejects gets
neither a page nor an error. If the request closes while the render runs and
the render resolves, the entry returns that page to a client that is gone.

⚠ A Node request's `req.signal` aborts only when the client goes away from
Node 24.20.0 on the 24 line and 26.7.0 on the 26 line. On 24.16–24.19 and
26.1–26.6 it also aborts once the request message completes normally, so there
the scope stops `scope.router` at that moment, while the client may still wait
for its response. On 26.0, before 24.16 and on Node 22 a request has no
`signal`, and `createRequestScope(req)` throws a `TypeError`. On all of these
versions, pass an object whose `signal` aborts only when the client goes away.

### Loader errors and `withTimeout(routeName, ms, loader, options?)`

A loader throws `LoaderNotFound` or `LoaderRedirect`, and `withTimeout` rejects
with `LoaderTimeout` once the deadline passes; the server's handler maps each to
an HTTP status. `@real-router/ssr-data-plugin/errors` and
`@real-router/rsc-server-plugin/errors` re-export the same four names.

```typescript
import {
  LoaderNotFound,
  LoaderRedirect,
  LoaderTimeout,
  withTimeout,
} from "@real-router/ssr-utils";

// A loader: the deadline and the request's signal both abort `signal`.
async function loadUser(id: string, upstreamSignal: AbortSignal) {
  const user = await withTimeout(
    "users.profile",
    250,
    ({ signal }) => fetchUser(id, { signal }),
    { upstreamSignal },
  );

  if (!user) throw new LoaderNotFound(`user:${id}`);

  return { user };
}

// The handler: each loader error is an HTTP status.
function statusOf(error: unknown): number {
  if (error instanceof LoaderNotFound) return 404;
  if (error instanceof LoaderRedirect) return error.status;
  if (error instanceof LoaderTimeout) return 504;

  // The router logs nothing for a start() rejection the handler catches, so an
  // unexpected error is logged here.
  console.error(error);

  return 500;
}
```

`instanceof` holds across copies of this package and across its two builds: an
error made by another copy, or by the CommonJS build while the handler imports
the ES module one, is still an instance, because each class admits a value that
carries its mark as well as what its prototype chain admits. An application's
subclass reads its own prototype chain alone, so `instanceof ProductNotFound`
admits no plain `LoaderNotFound`. The `code` field —
`"LOADER_NOT_FOUND"`, `"LOADER_REDIRECT"`, `"LOADER_TIMEOUT"` — tells them apart
as well, without importing the classes.

#### Render what arrived instead of answering 504

When a loader misses its deadline, there are two outcomes to choose from: let
`LoaderTimeout` reach the handler, which answers 504 as above, or catch it in
the loader and return what arrived. A loader that returns what arrived keeps
each result as it comes, lets every other error through, and tells the server
whether the deadline fired:

```typescript
import { LoaderTimeout, withTimeout } from "@real-router/ssr-utils";

async function loadCatalog(upstreamSignal: AbortSignal) {
  const arrived: { cars?: unknown; offices?: unknown } = {};

  try {
    await withTimeout(
      "catalog",
      3000,
      ({ signal }) =>
        Promise.all([
          fetchCars({ signal }).then((cars) => {
            arrived.cars = cars;
          }),
          fetchOffices({ signal }).then((offices) => {
            arrived.offices = offices;
          }),
        ]),
      { upstreamSignal },
    );

    return { ...arrived, timedOut: false };
  } catch (error) {
    // A not-found, a redirect, a failure and the request's close still reach
    // the handler.
    if (!(error instanceof LoaderTimeout)) throw error;

    return { ...arrived, timedOut: true };
  }
}
```

The page renders what arrived, and the client can load the rest. The server
entry of a store-backed app does the same for its store after `start()`: see
`waitForStore` in [Data Loading](https://github.com/greydragon888/real-router/wiki/Data-Loading#store-backed-data).

⚠ The filter admits any `LoaderTimeout`: when a `withTimeout` inside the work
misses its own deadline and the work rejects with its error, the loader returns
what arrived as well. If the work has deadlines of its own, also compare
`error.route` and `error.ms` with the values this call passed.

## Documentation

Full documentation: [Wiki — ssr-utils](https://github.com/greydragon888/real-router/wiki/ssr-utils)

## Related Packages

| Package                                                                                        | Description                                                     |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                           | Core router                                                     |
| [@real-router/ssr-data-plugin](https://www.npmjs.com/package/@real-router/ssr-data-plugin)     | Per-route data loading — composes with the hydration scratchpad |
| [@real-router/rsc-server-plugin](https://www.npmjs.com/package/@real-router/rsc-server-plugin) | Per-route `ReactNode` (RSC) loading — same composition          |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
