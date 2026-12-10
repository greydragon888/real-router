# @real-router/core

[![Mutation Score](https://img.shields.io/endpoint?style=flat-square&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fgreydragon888%2Freal-router%2Fmaster%3Fmodule%3Dcore)](https://dashboard.stryker-mutator.io/reports/github.com/greydragon888/real-router/master?module=core)
[![npm](https://img.shields.io/npm/v/@real-router/core.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/core)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/core.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/core)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/core&treeshake=[{createRouter}]&badge=detailed)](https://bundlejs.com/?q=@real-router/core&treeshake=[{createRouter}])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Simple, powerful, view-agnostic, modular and extensible router for JavaScript applications.

This is the core package of the [Real-Router](https://github.com/greydragon888/real-router) monorepo. It provides the router implementation, lifecycle management, navigation pipeline, and tree-shakeable standalone API modules.

## Installation

```bash
npm install @real-router/core
```

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { browserPluginFactory } from "@real-router/browser-plugin";

const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

const router = createRouter(routes);
router.usePlugin(browserPluginFactory());

await router.start("/");
await router.navigate("users.profile", { id: "123" });
```

## Router API

### Lifecycle

| Method        | Returns          | Description                                    |
| ------------- | ---------------- | ---------------------------------------------- |
| `start(path)` | `Promise<State>` | Start the router with an initial path          |
| `stop()`      | `this`           | Stop the router, cancel in-progress transition |
| `dispose()`   | `void`           | Permanently terminate (cannot restart)         |
| `isActive()`  | `boolean`        | Whether the router is started                  |

### Navigation

| Method                                       | Returns          | Description                                                                                                                      |
| -------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `navigate(name, params?, search?, options?)` | `Promise<State>` | Navigate to a route. Fire-and-forget safe                                                                                        |
| `navigateToDefault(options?)`                | `Promise<State>` | Navigate to the default route. Fire-and-forget safe                                                                              |
| `navigateToNotFound(path?)`                  | `State`          | Synchronously set UNKNOWN_ROUTE state. Asks the current route's `canDeactivate` first, the way `canNavigateTo` asks: without a `signal`, and only `true` allows, so a promise refuses — throws `CANNOT_DEACTIVATE` if it refuses |
| `canNavigateTo(name, params?, search?)`      | `boolean`        | Check if guards allow navigation                                                                                                 |

```typescript
await router.navigate("users.profile", { id: "123" });
// RFC-4 M2 (#1548): the 3rd arg is the query/search channel; options move to the 4th
await router.navigate("dashboard", {}, undefined, { replace: true });
await router.navigate("products", {}, { page: 2, sort: "name" }); // query via the search channel
// Descriptor form — navigate(target, options?), target = { name, params?, search? }:
await router.navigate(
  { name: "products", search: { page: 2 } },
  { replace: true },
);

// Cancellable navigation
const controller = new AbortController();
router.navigate("users", {}, undefined, { signal: controller.signal });
controller.abort();
```

### State

| Method                                                      | Returns              | Description                                                                                              |
| ----------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------- |
| `getState()`                                                | `State \| undefined` | Current router state ([frozen](https://github.com/greydragon888/real-router/wiki/State#important-notes)) |
| `getPreviousState()`                                        | `State \| undefined` | Previous router state                                                                                    |
| `areStatesEqual(s1, s2, ignoreQP?)`                         | `boolean`            | Compare two states                                                                                       |
| `isActiveRoute(name, params?, search?, strict?, ignoreQP?)` | `boolean`            | Check if route is active                                                                                 |
| `buildPath(name, params?, search?)`                         | `string`             | Build URL path from route name                                                                           |
| `isLeaveApproved()`                                         | `boolean`            | True when deactivation guards pass                                                                       |

### Events & Plugins

| Method                     | Returns       | Description                                                                                                                                                                                                                                                                                 |
| -------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `subscribe(listener)`      | `Unsubscribe` | Listen to successful transitions                                                                                                                                                                                                                                                            |
| `subscribeLeave(listener)` | `Unsubscribe` | Subscribe to **approved** route departures — tentative, not committed: an activation guard can still reject. Listener may return `Promise<void>` to block the pipeline (exit animations). Receives an `AbortSignal` that aborts (with the failure reason) if the navigation does not commit |
| `usePlugin(...plugins)`    | `Unsubscribe` | Register plugin factories                                                                                                                                                                                                                                                                   |

```typescript
const unsub = router.subscribe(({ route, previousRoute }) => {
  console.log(previousRoute?.name, "->", route.name);
});

// Save scroll position when leaving a route (fires when departure is approved —
// tentative: an activation guard can still keep you on the current route)
const unsubLeave = router.subscribeLeave(({ route }) => {
  if (route.name === "products") {
    sessionStorage.setItem("products:scroll", String(window.scrollY));
  }
});

// Async leave: exit animation blocks navigation until complete
router.subscribeLeave(async ({ signal }) => {
  await animateOut(document.querySelector(".page"), { signal });
});
```

## Standalone API

Tree-shakeable functions imported from `@real-router/core/api`. Only imported functions are bundled.

```typescript
import {
  getRoutesApi,
  getDependenciesApi,
  getLifecycleApi,
  getPluginApi,
  cloneRouter,
} from "@real-router/core/api";
```

| Function                     | Purpose               | Key methods                                                                                         |
| ---------------------------- | --------------------- | --------------------------------------------------------------------------------------------------- |
| `getRoutesApi(router)`       | Dynamic route CRUD    | `add`, `remove`, `update`, `replace`, `has`, `get`                                                  |
| `getDependenciesApi(router)` | Dependency injection  | `get`, `set`, `setAll`, `remove`, `has`                                                             |
| `getLifecycleApi(router)`    | Guard registration    | `addActivateGuard`, `addDeactivateGuard`, `remove*`                                                 |
| `getPluginApi(router)`       | Plugin infrastructure | `makeState`, `matchPath`, `addInterceptor`, `extendRouter`, `emitTransitionError`, `getRouteConfig` |
| `cloneRouter(router, deps?)` | SSR cloning           | Shares route definitions, independent state                                                         |

## Utilities

SSR/SSG/hydration helpers are published separately as [@real-router/ssr-utils](https://www.npmjs.com/package/@real-router/ssr-utils) (extracted from the SSR-era `@real-router/core/utils` subpath — that specifier is live again and now holds something else, see [Ingestion primitives](#ingestion-primitives-real-routercoreutils) below).

```typescript
import {
  serializeRouterState,
  hydrateRouter,
  getStaticPaths,
  serializeState,
} from "@real-router/ssr-utils";

// SSR: serialize the full resolved State (incl. plugin context namespaces)
const state = await router.start(req.url);
const html = `<script>window.__SSR_STATE__=${serializeRouterState(state)}</script>`;

// Client: hydrate from server payload — runs router.start(state.path) under
// a one-shot scratchpad so SSR plugins (#596) can skip the loader re-run
await hydrateRouter(router, window.__SSR_STATE__);

// SSG: enumerate all URLs for pre-rendering
const paths = await getStaticPaths(router, {
  "users.profile": async () => [
    { params: { id: "1" } },
    { params: { id: "2" } },
  ],
});
// → ["/", "/users/1", "/users/2"] (leaf routes only — "users" has a child)
```

| Function                                           | Purpose                                                                                                                                                                                                                                            |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `serializeRouterState(state, { excludeContext? })` | XSS-safe JSON serialization of a router `State` for SSR → client transport. Strips `transition`; keeps `name`, `params`, `search`, `path`, `context`. Pass `excludeContext` to drop non-JSON-safe namespaces (e.g. `rsc`)                          |
| `hydrateRouter(router, source)`                    | Hydrate a fresh router from the server-serialized payload. Deposits the parsed state onto a one-shot scratchpad consumed by SSR loader plugins (#596) so the first `start()` reuses server-resolved namespace values instead of re-running loaders |
| `serializeState(data)`                             | XSS-safe JSON serialization for embedding arbitrary data in HTML `<script>` tags (lower-level than `serializeRouterState`)                                                                                                                         |
| `getStaticPaths(router, entries?)`                 | Enumerate leaf routes and build URLs for SSG pre-rendering                                                                                                                                                                                         |
| `SerializedRouterState` (type)                     | Parsed shape produced by `serializeRouterState` after `JSON.parse` — `Omit<State, "transition">`                                                                                                                                                   |
| `StaticPathEntries` (type)                         | Type for the `entries` parameter: `Record<string, () => Promise<readonly StaticPathEntry[]>>`, where `StaticPathEntry` is `{ params?, search? }`                                                                                                   |

### Ingestion primitives (`@real-router/core/utils`)

For **plugin authors**. A plugin that copies a caller's `params` / `search` into a
record of its own is writing under a key it did not choose, and `record[key] = value`
consults the DESTINATION's prototype chain before storing. So an application that
puts anything on `Object.prototype` under a name it routes by — `id`, `tab`,
`page`, `lang`, as an ordinary library extension does — intercepts that write:

```typescript
import { putField, copyFields } from "@real-router/core/utils";

// instead of `mine[key] = value`
putField(mine, key, value);

// instead of `Object.assign(mine, bag)` — that is the same `[[Set]]` per key
copyFields(mine, bag);
```

| Function                       | Purpose                                                                                                                                                                      |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `putField(target, key, value)` | Store `value` under `key` as ordinary own DATA, whatever the destination's prototype chain says about that name. Falls back to `Object.defineProperty` only where it answers |
| `copyFields(target, source)`   | `Object.assign`'s replacement: every own enumerable key of `source`, each through `putField`                                                                                 |

Measured on the shipped plugins before the fix, with a getter under an ordinary
param name: `persistent-params` dropped the key from the URL with **no error at
all**, and `search-schema` threw out of a navigation. A getter-only accessor
throws, a getter+setter pair silently diverts the value into application code,
and a non-writable data property drops it — the middle shape is why a
throw-shaped test does not cover this.

**Not** a general utility belt, and it deliberately will not grow into one: core
obeys the same rule at every write of its own, and this publishes the rule
rather than a toolkit. Reaching for `Object.create(null)` instead is the
expensive horn — V8 keeps such an object in dictionary mode, so the price lands
on every later READ.

### Refusal raiser (`@real-router/core/utils`)

For **plugin authors**. A refusal opens with a bracketed pointer naming the call
the caller made — `[router.buildPath] Missing required param 'id'` — and that
pointer is an address a reader follows into their own code. Written once per
throw it drifts: measured before this shipped, 19 messages carried no pointer and
ten named a door that cannot reach them.

`raiser(receiver, door?)` binds the head once per door and hands back one builder
per constructor:

```typescript
import { raiser } from "@real-router/core/utils";

const at = raiser("validation-plugin");

throw at.plain`defaultRoute "${name}" does not exist`;
```

`type`, `plain`, `ref` and `range` build the matching constructor;
`code(code, fields?)` builds a `RouterError` frozen for the throw, so such a site
needs no freeze of its own. `type` and `plain` also accept `ErrorOptions` —
``at.type({ cause })`reading it threw` `` — because a `cause` the constructor
takes is non-enumerable while one assigned afterwards is not.

It RETURNS the error rather than throwing it, so `throw` stays at the site. For a
defect no caller can provoke, `internalDefect.plain` writes
`Internal error (please report): …` with no bracket, because there is no door to
name.

### Thenable adoption (`@real-router/core/utils`)

For **plugin authors**. A hook, loader or schema the application hands a plugin
may return a thenable whatever its type declares, and its rejection is that
callback failing. Core takes such a value by one rule — read `then` once, hold a
promise of your own around the function read, report the rejection where the
callback's synchronous throw is reported — and publishes the function it uses:

```typescript
import { adoptThenable } from "@real-router/core/utils";

try {
  // a thenable becomes a promise you hold; any other value answers undefined
  adoptThenable(hook(state))?.catch(report);
} catch (error) {
  report(error); // the hook threw, or reading its `then` did
}
```

| Function               | Purpose                                                                                                                                                                                                                                       |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `adoptThenable(value)` | A promise settled as `value` settles when `value` is an object or function with a callable `then`; `undefined` for any other value. `then` is read once and runs before the call returns; a read of `then` that throws throws out of the call |

⚠ Read `then` once. A second read is a second question to application code, and
a `then` that answers it differently is judged on one value and run on another.

### Net for a promise handed out (`@real-router/core/utils`)

For **plugin authors**. A promise a plugin hands the application — its own
refusal, the result of an `async` body — is either awaited or dropped. Dropped,
its rejection reaches the platform as `unhandledRejection`, or nobody sees it.
`start()` takes its own promise by one policy, and a plugin takes the same one
from the function `start()` calls:

```typescript
import { getPluginApi } from "@real-router/core/api";
import { reportUnawaited } from "@real-router/core/utils";

const { logger } = getPluginApi(router);

function load(): Promise<void> {
  return reportUnawaited(
    loadAll(),
    logger,
    "my-plugin",
    "Unexpected load error",
  );
}
```

| Function                                             | Purpose                                                                                                                                                                                                                                                    |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reportUnawaited(promise, logger, context, message)` | A promise that settles as `promise` does and never reaches the platform as unhandled. A rejection core does not expect goes to `logger.error(context, message, error)` only when nothing subscribed to the promise returned before the calling code yields |
| `isExpectedRejection(error)`                         | `true` for a `RouterError` of this copy of core whose code is an expected, caller-owned outcome — a cancelled navigation, a guard's refusal, the state already current, and others. A net logs nothing for such a rejection                                |

⚠ Not for a promise of core's `navigate` family, nor for one that rejects with
its rejection: core logs that rejection whether or not anything catches it, so a
second net logs it twice. Hand that promise out as it is.

### `getNavigator(router)` (main entry)

Frozen read-only subset of router methods for view layers. Pre-bound, safe to destructure. Imported from `@real-router/core`, not `/api`.

```typescript
import { getNavigator } from "@real-router/core";
```

```typescript
// The router's dependency map types getDep and the dependencies API
interface Dependencies {
  authService: AuthService;
  store: Store;
}

const router = createRouter<Dependencies>(routes);

// Dynamic route management
const routesApi = getRoutesApi(router);
routesApi.add({ name: "settings", path: "/settings" });
routesApi.replace(newRoutes); // atomic HMR-safe replacement

// Dependency injection for guards and plugins
const deps = getDependenciesApi(router);
deps.set("authService", authService);

// Per-route guard, registered at runtime instead of in the route config
const lifecycle = getLifecycleApi(router);
lifecycle.addActivateGuard("admin", (router, getDep) => (toState) => {
  return getDep("authService").isAuthenticated();
});
```

<!-- doc-code: skip — #2703: cloneRouter types a partial dependency override as the full map -->
```typescript
// SSR — clone with request-scoped deps, merged over the base router's
const requestRouter = cloneRouter(router, { store: requestStore });
await requestRouter.start(req.url);
```

## Route Configuration

```typescript
import type { Route } from "@real-router/core";

// The type argument is the dependency map getDep reads
const routes: Route<{ authService: AuthService }>[] = [
  {
    name: "admin",
    path: "/admin",
    canActivate: (router, getDep) => (toState, fromState, signal) => {
      return getDep("authService").isAdmin();
    },
    children: [
      {
        name: "dashboard",
        path: "/dashboard?tab",
        defaultSearch: { tab: "overview" }, // query defaults; defaultParams is the path channel
      },
    ],
  },
  {
    name: "legacy",
    path: "/old-path",
    forwardTo: "home", // URL alias — guards on source are NOT executed
  },
  {
    name: "product",
    path: "/product/:id",
    // Codecs are two-channel: receive `{ params, search }`, return `{ params,
    // search }` — transform the channel you own, pass the other through.
    // `decodeParams` receives the URL's values (a path slot is a string) and
    // returns state values; `encodeParams` receives those.
    // Within `params`, too: it holds every slot of the URL, a parent route's
    // and the root path's included, so convert `id` and spread the rest.
    // Only the URL side runs `decodeParams`: `navigate` and `buildPath` take
    // `id` as the number it returns, so it must undo `encodeParams` and add no
    // key — derive values in a `forwardState` interceptor instead.
    encodeParams: ({ params, search }) => ({
      params: { ...params, id: String(params.id) },
      search,
    }),
    decodeParams: ({ params, search }) => ({
      params: { ...params, id: Number(params.id) },
      search,
    }),
  },
];
```

## Params Contract

`router.navigate(name, params, search?)` and `router.buildPath(name, params, search?)` follow a stable contract for how each value type is serialized into the URL and stored back — **path** params land in `state.params`, **query** params in `state.search` (two channels since RFC-4 M2 / #1548), each given in its own argument: a declared query param handed in `params` is not printed by `buildPath` and makes `navigate` throw. The value-coercion rules below are identical for both channels; only the storage location differs:

### Input — values of `params` and `search`

| Value                        | URL path param (`:id`)                  | URL query param (`?q`)                               | Stored value (`state.params` path · `state.search` query) |
| ---------------------------- | --------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------- |
| `undefined`                  | Error — path param is required          | **stripped** — parameter absent from URL             | Key absent (`"q" in state.search` is `false`)             |
| `null`                       | Same as `undefined`                     | `?q` (key-only, via `nullFormat: "default"`); no key under `nullFormat: "hidden"` | `null` — under `hidden`, a reload of that URL takes the route's `defaultSearch` for the key, or none |
| `""` (empty string)          | Empty segment (caller's responsibility) | `?q=` (explicit empty value, distinct from `null`)   | `""`                                                      |
| `string`                     | Encoded per `urlParamsEncoding`         | `?q=value` (URI-encoded)                             | Unchanged                                                 |
| `number`                     | `/users/42`                             | `?q=42`                                              | `42` (number, via `numberFormat: "auto"`)                 |
| `boolean`                    | `/users/true`                           | `?q=true` / `?q=false` (via `booleanFormat: "auto"`) | `true` / `false`                                          |
| `0`, `false` (falsy-defined) | Coerced to string                       | Preserved (not stripped)                             | Preserved                                                 |
| `Date`, plain object         | Its JSON text, quotes included          | Its `String()` (`[object Object]` for an object); inside an array, a `TypeError` | The value itself — a reload of that URL reads back a string, so such a value needs a route codec |
| array                        | Its JSON text                           | As `arrayFormat` prints it (`?q=a&q=b` by default); `[]` prints no key in every format | The array — after `[]`, a reload of that URL takes the route's `defaultSearch` for the key, or none |

**`undefined` is stripped at the core boundary.** This is an explicit public contract, not an implementation detail. Plugins that add `undefined` values via `addInterceptor("forwardState")` also have them scrubbed before URL and state.

### Output — parsing query strings back (`match()`)

| URL fragment  | `booleanFormat: "auto"` (default) | `booleanFormat: "empty-true"` | `booleanFormat: "none"` |
| ------------- | --------------------------------- | ----------------------------- | ----------------------- |
| `?flag`       | `null`                            | `true`                        | `null`                  |
| `?flag=`      | `""`                              | `""`                          | `""`                    |
| `?flag=x`     | `"x"`                             | `"x"`                         | `"x"`                   |
| `?flag=true`  | `true` (coerced)                  | `"true"`                      | `"true"`                |
| `?flag=false` | `false` (coerced)                 | `"false"`                     | `"false"`               |

**`?flag` and `?flag=` are distinct**: three-state expressiveness (absent / explicit empty / has value). Matches `search-params` engine semantics.

### Example

```typescript
// Query params go through the search channel (3rd arg); path params (none here) use the 2nd.
router.navigate(
  "search",
  {},
  {
    q: "hello",
    page: undefined, // stripped
    sort: null, // becomes ?sort (key-only)
    filter: "", // becomes ?filter= (explicit empty)
    active: true, // becomes ?active=true
  },
);
// URL: /search?q=hello&sort&filter=&active=true
//
// state.search:
//   { q: "hello", sort: null, filter: "", active: true }
//   ("page" key is absent) — state.params is {} (this route has no path params)
```

### Configuration

Query string behavior is configurable via `queryParams` option on `createRouter`:

```typescript
const router = createRouter(routes, {
  queryParams: {
    booleanFormat: "empty-true", // `true` → ?flag, `false` → ?flag=false
    nullFormat: "hidden", // `null` → stripped (vs `default`: ?key)
    numberFormat: "none", // `"42"` stays string after parse
    arrayFormat: "brackets", // `[1,2]` → ?x[]=1&x[]=2
  },
});
```

See [@real-router/search-schema-plugin](https://www.npmjs.com/package/@real-router/search-schema-plugin) for schema-driven parsing with Zod/Valibot/ArkType — handles `booleanFormat` interaction and explicit type coercion.

## Error Handling

Navigation errors are instances of `RouterError` with typed error codes:

```typescript
import { RouterError, errorCodes } from "@real-router/core";

try {
  await router.navigate("admin");
} catch (err) {
  if (err instanceof RouterError) {
    // err.code: ROUTE_NOT_FOUND | CANNOT_ACTIVATE | CANNOT_DEACTIVATE
    //           | CANCELLED | SAME_STATES | DISPOSED | ...
  }
}
```

See [RouterError](https://github.com/greydragon888/real-router/wiki/RouterError) and [Error Codes](https://github.com/greydragon888/real-router/wiki/error-codes) for the full reference.

## Validation

Runtime argument validation is available via [@real-router/validation-plugin](https://www.npmjs.com/package/@real-router/validation-plugin):

```typescript
import { validationPlugin } from "@real-router/validation-plugin";

router.usePlugin(validationPlugin()); // register before start()
await router.start("/");
```

The plugin adds descriptive error messages for every public API call. Register it in development, skip in production.

## Navigator (`getNavigator`)

Returns a frozen read-only subset for view layers — pre-bound, safe to
destructure, cached per router: `navigate`, `getState`, `isActiveRoute`,
`canNavigateTo`, `subscribe`, `subscribeLeave`, `isLeaveApproved`.

**`canNavigateTo` is a synchronous `boolean`, never a Promise, and has parity with
`navigate`.** It evaluates exactly the guard set `navigate` would run — ancestors
shared with the current route are not re-checked. An async guard cannot be
evaluated synchronously, so it resolves to `false` (warned by the plugin); a guard
that **throws** also resolves to `false`, logged via `logger.warn`, and an async
guard whose promise rejects is logged the same way once it rejects. A guard answering any other non-boolean resolves to `false` too —
the verdict `navigate` reaches for it (silent in core, named by the plugin).

Parity covers every way `navigate` refuses the SAME arguments, not just the guard
verdict: a missing required path param and a declared query key handed in the
`params` bag both resolve to `false` rather than throwing.

**Total, including the resolution step** — a dynamic `forwardTo`, a `forwardState`
interceptor and the caller's own bag all run user code, and a throw from any of
them yields `false` plus a warning. `isActiveRoute` carries the same boundary over
both arms and both operands: **neither predicate may throw into a render.**

Guards are invoked with `signal === undefined`. `canNavigateTo` returns `true` for
the current route; before `start()` it runs the target's activation guards only.

**`isActive()` spans the whole live lifecycle** — `true` throughout `STARTING`,
`READY`, `TRANSITION_STARTED` and `LEAVE_APPROVED`, so it is `true` during
`STARTING` while `getState()` is still `undefined`. It is **not** a synonym for
the removed `isStarted()`.

⚠ There is **no public `isTransitioning()`** — it exists only on
`RouterInternals` for cross-namespace plumbing (#924).

## Promise-Based Navigation API

All navigation methods return `Promise<State>`. Exception:
`navigateToNotFound(path?)` is **synchronous** and returns `State`.

**`navigateToDefault()`** is not `async`: synchronous throws from
`deps.resolveDefault()` are converted to `Promise.reject`, so callers can rely on
`.catch()` / `await` uniformly.

**`start(path)` requires a path string** — core is platform-agnostic.
Browser-plugin overrides it to make the path optional. With `allowNotFound: true`
and no match, `start()` commits `UNKNOWN_ROUTE`.

**`start()` rejection vs committed state.** `start()` commits INSIDE the
interceptable chain, and SSR loader plugins run after `await next(path)` — i.e.
after the commit emitted `TRANSITION_SUCCESS`. So the facade distinguishes three
shapes:

- **Pre-commit failure** (route not found, a blocking activation guard, a sync
  interceptor throw before `next()`): the half-started FSM unwinds to IDLE —
  `getState()` is `undefined`, `isActive()` is `false`.
- **Post-commit interceptor failure** (a loader throws after `next()`):
  subscribers already observed `TRANSITION_SUCCESS`, so core does **not** roll
  back — rolling back would retract an observed success. Unless the router was
  stopped meanwhile (below), the committed state stands and the loader error
  surfaces only via the rejected `start()` promise.
- **Stopped during the start** (`stop()` before the `start()` promise settles:
  while a start interceptor waits — before `next()` or after the commit — from
  a listener of the start's own commit, or right after a `start()` whose chain
  committed synchronously): `start()` rejects with `CANCELLED`, whatever the
  interceptor chain settled with, and the router's logger writes nothing for
  it. A new `start()` in that window is unsupported. `dispose()` is not a stop:
  after the commit, `start()` settles as the chain does.

**A `start()` rejection its caller handles is not logged.** The router's logger
writes `[router.start] Unexpected start error` only when nothing subscribed to
the promise `start()` returned, as in `void router.start(path)`. Whatever
subscribes before the calling code yields — an `await`, `.then()`, `.catch()`,
`.finally()` or a `Promise` combinator — owns the error, as with any promise: a
server that renders it logs it itself, and a `.then()` without a rejection
handler leaves it to the platform as an unhandled rejection. A subscription made
after the line was written does not take it back. Where core cannot subclass the
promise its own `async` functions build — as in a build that compiles `async`
away while Bluebird is the global `Promise` when core loads — the logger writes
every unexpected `start()` rejection, caught or not. The navigate family logs
every rejection core does not expect, caught or not.

**`UNKNOWN_ROUTE` state shape**:
`{ name: UNKNOWN_ROUTE, params: {}, search: {}, path: "/the/url", transition }` —
`params` and `search` are always empty; the URL is in `state.path`. Exported both
standalone and via `constants.UNKNOWN_ROUTE`.

**`GuardFn`**: `(toState, fromState, signal?) => boolean | Promise<boolean>`.
Only `true` allows: any other answer, returned or settled by a promise, refuses.

---

## Documentation

Full documentation: [Wiki](https://github.com/greydragon888/real-router/wiki)

- [Core Concepts](https://github.com/greydragon888/real-router/wiki/core-concepts) — overview and mental model
- [Defining Routes](https://github.com/greydragon888/real-router/wiki/Route) — nesting, path syntax, guards
- [Navigation Lifecycle](https://github.com/greydragon888/real-router/wiki/navigation-lifecycle) — transitions, guards, hooks
- [RouterOptions](https://github.com/greydragon888/real-router/wiki/RouterOptions) — `defaultRoute`, `trailingSlash`, `allowNotFound`, and more
- [Plugin Architecture](https://github.com/greydragon888/real-router/wiki/plugin-architecture) — interception, extension, events

## Related Packages

| Package                                                                                                      | Description                                                               |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| [@real-router/react](https://www.npmjs.com/package/@real-router/react)                                       | React integration (`RouterProvider`, hooks, `Link`, `RouteView`)          |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin)                     | Browser History API and URL synchronization                               |
| [@real-router/hash-plugin](https://www.npmjs.com/package/@real-router/hash-plugin)                           | Hash-based routing                                                        |
| [@real-router/rx](https://www.npmjs.com/package/@real-router/rx)                                             | Observable API (`state$`, `events$`, TC39 Observable)                     |
| [@real-router/logger-plugin](https://www.npmjs.com/package/@real-router/logger-plugin)                       | Development logging                                                       |
| [@real-router/persistent-params-plugin](https://www.npmjs.com/package/@real-router/persistent-params-plugin) | Parameter persistence                                                     |
| [@real-router/route-utils](https://www.npmjs.com/package/@real-router/route-utils)                           | Route tree queries and segment testing                                    |
| [@real-router/ssr-utils](https://www.npmjs.com/package/@real-router/ssr-utils)                               | Router-level SSR/SSG/hydration helpers (serialize, hydrate, static paths) |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
