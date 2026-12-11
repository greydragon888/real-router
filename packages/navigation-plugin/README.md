# @real-router/navigation-plugin

[![npm](https://img.shields.io/npm/v/@real-router/navigation-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/navigation-plugin)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/navigation-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/navigation-plugin)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/navigation-plugin&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/navigation-plugin&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Navigation API integration for [Real-Router](https://github.com/greydragon888/real-router). Drop-in replacement for browser-plugin with route-level history access.

## Installation

```bash
npm install @real-router/navigation-plugin
```

**Peer dependency:** `@real-router/core`

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { navigationPluginFactory } from "@real-router/navigation-plugin";

const router = createRouter([
  { name: "home", path: "/" },
  { name: "users", path: "/users/:id" },
]);

router.usePlugin(navigationPluginFactory());
await router.start(); // path inferred from browser location
```

## Why Navigation API?

The [Navigation API](https://caniuse.com/mdn-api_navigation) (~89% browser support) gives you access to the full session history as structured data. Unlike the History API, you can inspect every entry, check what routes the user has visited, and traverse directly to a specific past entry.

```typescript
// Not possible with browser-plugin:
router.peekBack(); // what's one step back?
router.hasVisited("checkout"); // did the user visit checkout?
router.getVisitedRoutes(); // all routes in this session
router.traverseToLast("users.list"); // jump back to the last users list
```

## Options

```typescript
router.usePlugin(
  navigationPluginFactory({
    base: "/app", // Base path prefix for all routes
    forceDeactivate: false, // Respect canDeactivate guards on navigations the router did not start (default)
  }),
);
```

| Option            | Type      | Default | Description                                                                                                            |
| ----------------- | --------- | ------- | ---------------------------------------------------------------------------------------------------------------------- |
| `base`            | `string`  | `""`    | Base path for all routes (e.g., `"/app"` → URLs start with `/app/...`)                                                 |
| `forceDeactivate` | `boolean` | `false` | If `true`, a navigation the router did not start that lands on a route — back/forward, a link or `location.assign()`, another script's `history.pushState()` — skips `canDeactivate` guards; one that lands on no route under `allowNotFound: true` still asks them (see [Form Protection](#form-protection)). Default `false` respects guards — matches browser-plugin on back/forward. |

## Router Extensions

### Compatible extensions (same as browser-plugin)

| Method                                                    | Returns              | Description                                                                                                                                         |
| --------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `buildUrl(name, params?, search?, options?: { hash? })`   | `string`             | Build full URL with base path. Query channel at position 3 (RFC-4 M2, #1548); options shift to 4. `options.hash` (decoded) is encoded and appended. |
| `matchUrl(url)`                                           | `State \| undefined` | Parse URL to router state                                                                                                                           |
| `replaceHistoryState(name, params?, search?, options?: { hash? })` | `void`      | Update browser URL without triggering navigation. The URL and the `history.state` record are both built from the RESOLVED target, so both are built from one state — a `forwardTo` route writes its destination, and a query key injected by `persistent-params` reaches both (#1585). Query channel at position 3 (RFC-4 M2, #1548); options shift to 4. Tri-state `hash`: `undefined` preserves, `""` clears, value sets. |

```typescript
router.buildUrl("users", { id: "123" });
// => "/app/users/123" (with base "/app")

router.matchUrl("/app/users/123");
// => { name: "users", params: { id: "123" }, search: {}, path: "/users/123" }

// Update URL silently (no transition, no guards)
router.replaceHistoryState("users", { id: "456" });
```

### Exclusive extensions (Navigation API only)

| Method                          | Returns              | Description                                    |
| ------------------------------- | -------------------- | ---------------------------------------------- |
| `peekBack()`                    | `State \| undefined` | State of the previous history entry            |
| `peekForward()`                 | `State \| undefined` | State of the next history entry                |
| `hasVisited(routeName)`         | `boolean`            | Whether any history entry matches the route    |
| `getVisitedRoutes()`            | `string[]`           | Unique route names across all history entries  |
| `getRouteVisitCount(routeName)` | `number`             | How many history entries match the route       |
| `traverseToLast(routeName)`     | `Promise<State>`     | Navigate to the last history entry for a route |
| `canGoBack()`                   | `boolean`            | Whether there's a previous history entry       |
| `canGoForward()`                | `boolean`            | Whether there's a next history entry           |
| `canGoBackTo(routeName)`        | `boolean`            | Whether any previous entry matches the route   |

#### `peekBack` / `peekForward`

```typescript
// Show a preview of where back/forward would take the user
const prev = router.peekBack();
if (prev) {
  console.log(`Back goes to: ${prev.name}`);
}

const next = router.peekForward();
if (next) {
  console.log(`Forward goes to: ${next.name}`);
}
```

#### `hasVisited` / `getVisitedRoutes` / `getRouteVisitCount`

```typescript
// Check if the user has been to a route in this session
if (router.hasVisited("checkout")) {
  showResumeCheckoutBanner();
}

// Get all routes visited in this session
const visited = router.getVisitedRoutes();
// => ["home", "users.list", "users.view", "checkout"]

// How many times did the user visit the product page?
const count = router.getRouteVisitCount("products.view");
```

#### `traverseToLast`

```typescript
// Jump directly to the last time the user was on users.list
// (skips intermediate entries — no back/forward stepping)
await router.traverseToLast("users.list");
```

The page the router shows is not a destination: besides the current entry, `traverseToLast` skips every entry of that page — the page with another fragment, the same URL visited earlier, or the same page with or without a trailing slash under `trailingSlash: "preserve"`. With no other entry of the route, it rejects with `No history entry for route "<name>"`. The router commits the state the entry's URL matches, as a Back onto that entry does, so `state.path` keeps the entry's query and trailing slash.

#### `canGoBack` / `canGoForward` / `canGoBackTo`

```typescript
// Disable back button when there's nowhere to go
const backDisabled = !router.canGoBack();
const forwardDisabled = !router.canGoForward();

// Show "back to list" only if the user actually came from the list
if (router.canGoBackTo("users.list")) {
  showBackToListButton();
}
```

## URL Fragment ("hash") Support

`navigation-plugin` ships first-class URL-fragment support: `<Link hash>` from any framework adapter, programmatic `router.navigate(name, params, search?, { hash })` (options at position 4 since RFC-4 M2, #1548), and a `state.context.url = { hash, hashChanged }` namespace populated on every transition.

```typescript
// Programmatic — tri-state opts.hash (options at position 4 since RFC-4 M2)
router.navigate("settings", {}, undefined, { hash: "profile" }); // set
router.navigate("settings", {}, undefined, { hash: "" }); // clear
router.navigate("settings"); // preserve current

// In subscribers
router.subscribe(({ route }) => {
  console.log(route.context.url?.hash); // "profile"
  console.log(route.context.url?.hashChanged); // true when the fragment changed
});
```

Browser-driven hash-only clicks (`event.hashChange === true` from the Navigation API) bypass core's `SAME_STATES` rejection via `force: true, hashChange: true` — subscribers fire normally on tab-style URLs.

See the [Hash Fragment Support](https://github.com/greydragon888/real-router/wiki/Hash) wiki page for the full surface (encoding, F5 priming, hash-aware active state).

## Navigation Metadata

Navigation metadata is available on `state.context.navigation` after each transition. The plugin writes it via the claim-based State Context API, and it is frozen (`Object.freeze`) for mutation protection.

```typescript
// In subscribe callbacks — the payload is { route, previousRoute }
router.subscribe(({ route }) => {
  const meta = route.context.navigation;
  console.log(meta?.navigationType); // "push" | "replace" | "traverse" | "reload"
  console.log(meta?.userInitiated); // true if user clicked back/forward/link
  console.log(meta?.direction); // "forward" | "back" | "unknown"
  console.log(meta?.sourceElement); // the DOM element that initiated the nav, or null
  console.log(meta?.info); // data passed via navigation.navigate({ info })
});
```

In guards during browser-initiated navigation, meta is available on `toState.context.navigation` (written in `onTransitionStart`):

```typescript
import { getLifecycleApi } from "@real-router/core/api";

const lifecycle = getLifecycleApi(router);
lifecycle.addActivateGuard("checkout", () => (toState) => {
  const meta = toState.context.navigation;
  if (meta?.userInitiated) {
    // user clicked back/forward or a link
  }
  return true;
});
```

In framework components, access via the route's context:

```typescript
// React example
const { route } = useRoute();
const meta = route.context.navigation;
```

### NavigationMeta

| Field            | Type                                            | Description                                         |
| ---------------- | ----------------------------------------------- | --------------------------------------------------- |
| `navigationType` | `"push" \| "replace" \| "traverse" \| "reload"` | Type of navigation                                  |
| `userInitiated`  | `boolean`                                       | Whether the user clicked back/forward/link          |
| `direction`      | `"forward" \| "back" \| "unknown"`              | Direction in the history stack                      |
| `sourceElement`  | `Element \| null`                               | DOM element that initiated the navigation, or null  |
| `info`           | `unknown`                                       | Ephemeral data from `navigation.navigate({ info })` |

### NavigationDirection

```typescript
type NavigationDirection = "forward" | "back" | "unknown";
```

Exported from the package for use in type annotations.

### Cross-document loads (F5, back/forward across page boundaries)

After a cross-document navigation — F5, browser back/forward across the JS context boundary, a fresh URL bar entry — the plugin reads [`navigation.activation.navigationType`](https://developer.mozilla.org/en-US/docs/Web/API/NavigationActivation/navigationType) (Baseline 2026: Chrome 123+, Firefox 147+, Safari 26.2+) and primes `state.context.navigation` for the first transition:

| `navigation.activation.navigationType` | `state.context.navigation.navigationType` | `direction` |
| -------------------------------------- | ----------------------------------------- | ----------- |
| `"reload"`                             | `"reload"`                                | `"unknown"` |
| `"traverse"`                           | `"traverse"`                              | `"unknown"` |
| `"push"`                               | `"push"`                                  | `"forward"` |
| `"replace"`                            | `"replace"`                               | `"unknown"` |

`userInitiated` is always `false` for the primed first transition — the browser does not expose whether F5 came from a key press or `location.reload()`.

On browsers without `navigation.activation` (Chrome 102–122, custom mocks), the first transition falls back to `"replace"`.

### `buildUrl` vs `buildPath`

```typescript
router.buildPath("users", { id: 1 }); // "/users/1"       — core, no base
router.buildUrl("users", { id: 1 }); // "/app/users/1"   — plugin, with base
```

### `replaceHistoryState` vs `navigate({ replace: true })`

```typescript
router.replaceHistoryState(name, params); // URL only, no transition
router.navigate(name, params, undefined, { replace: true }); // Full transition + URL update
```

## Feature Detection

Use `navigationPluginFactory` when the Navigation API is available, fall back to `browserPluginFactory` otherwise:

```typescript
import { browserPluginFactory } from "@real-router/browser-plugin";
import { navigationPluginFactory } from "@real-router/navigation-plugin";

const plugin =
  "navigation" in globalThis
    ? navigationPluginFactory({ base })
    : browserPluginFactory({ base });

router.usePlugin(plugin);
```

## Form Protection

`canDeactivate` guards run by default on every navigation the router did not start — back/forward, a link or `location.assign()` to a route, another script's `history.pushState()` — no extra configuration needed:

```typescript
router.usePlugin(navigationPluginFactory());

import { getLifecycleApi } from "@real-router/core/api";

const lifecycle = getLifecycleApi(router);
lifecycle.addDeactivateGuard(
  "checkout",
  (router, getDep) => (toState, fromState) => {
    return !hasUnsavedChanges(); // false blocks back/forward
  },
);
```

`forceDeactivate: true` covers a navigation that lands on a route. One that lands on a URL no route matches, under `allowNotFound: true` — a Back onto an entry whose route has left the table, another script's `history.pushState()` — goes through `navigateToNotFound`, which takes no options and still asks the guard. A catch-all route such as `/*rest` in place of `allowNotFound: true` makes such a URL land on a route, and the option covers it. The catch-all also keeps every URL inside the application: a link or `location.assign()` to a URL no other route matches becomes a router transition instead of a page load (see [Links, Forms and Downloads](#links-forms-and-downloads)).

A refused back/forward takes the browser back to the page it started from, and leaves history as it was: the page the user tried to reach is still one Back (or Forward) away. A refused link to a route leaves its own entry one step ahead of the page, until the next link followed from there replaces it. A page the router refuses to enter — an authenticated one after logout — stays in history and turns Back away each time.

Guards run for the navigations the router takes. One the browser keeps (see [Links, Forms and Downloads](#links-forms-and-downloads)) leaves the page without them — protect unsaved work there with `beforeunload`.

## Links, Forms and Downloads

A same-origin link, `location.assign()` or GET form to a URL that a route matches becomes a router transition — a plain `<a href>` to it is a single-page navigation. The browser keeps the navigations a router cannot perform, as it does under `browser-plugin`:

- a link, `location.assign()` or GET form to a URL **no route matches** loads that page from the server;
- a **POST** form submission goes to the server, whatever the URL;
- an `<a download>` downloads, whatever the URL;
- `location.reload()` reloads the document.

To keep URLs no route matches inside the application, declare a catch-all route such as `/*rest`.

## Scroll

The browser applies a navigation's scroll once the router lands: to the top or to the fragment, and on Back and Forward its own restore. A Back or Forward in a document whose `history.scrollRestoration` is `"manual"` gets none: the page restores it, as an adapter's `scrollRestoration` does in modes `"restore"` and `"top"`. An application that sets `"manual"` itself restores that position itself, as under the History API.

`history.pushState()` and `replaceState()` that keep the path and the query get none either, as under the History API: the state of a history-backed modal and the fragment a scroll-spy writes leave the page where it is. So do `location.href` and `navigation.navigate()` to the URL with the fragment it already has; a link to that URL keeps the browser's scroll.

## Limitations

The first two concern a navigation to a URL the router rewrites — a `forwardTo` source, a trailing slash `trailingSlash: "never"` strips, a query `defaultSearch` adds, among others:

- **`navigateerror` fires with `AbortError`, and `finished` rejects**, where the plugin cannot give the navigation the router's URL before its commit: on every such navigation in a browser without precommit handlers (Safari; Chrome before 141), and on `history.pushState()` / `replaceState()` in any browser. The scroll is applied all the same, unless the page restores it (see [Scroll](#scroll)), so telemetry that records `navigateerror` sees noise there, not failures.
- **On those navigations the plugin calls `event.scroll()` once the router lands**, except on a Back or Forward the page restores. A `navigate` listener of the app's own that intercepts one with `scroll: "manual"` and calls `event.scroll()` after that gets `InvalidStateError`: a navigation scrolls once.

Details: [Wiki — Edge Cases](https://github.com/greydragon888/real-router/wiki/navigation-plugin#edge-cases).

**In WebKit, a `beforeunload` listener can cancel the plugin's write.** A WebKit build that runs `beforeunload` for `navigation.navigate()` — Safari 26.6 among them — lets a listener that calls `preventDefault()` cancel the write of the router's URL after a click: the browser asks whether to leave, the write does not happen, and the router stands on the new route while the URL stays on the old one. The browser reports the cancelled write as an unhandled `AbortError`, and the plugin leaves that report in place: it is the only signal of the cancel the plugin gets. Have such a listener stand down for a navigation the router has allowed.

**In Firefox, a Back pressed while the plugin returns can move the URL and not the router.** After a refused Back the plugin takes the browser back with `navigation.traverseTo()`, and Firefox 155 announces no `navigate` for a `history.back()` made while that traversal travels; the browser's own Back in that moment ends the same way. A second Back then leaves the router where it was, or on a navigation committed meanwhile, and moves the URL to the Back's entry ([#2884](https://github.com/greydragon888/real-router/issues/2884)).

## SSR Support

The plugin is SSR-safe. In a non-browser environment it falls back to no-ops via `createNavigationFallbackBrowser`:

```typescript
// Server-side — no errors, methods return safe defaults
router.usePlugin(navigationPluginFactory());
router.buildUrl("home"); // returns path without base
router.matchUrl("/home"); // returns State — matchUrl is pure and works in SSR
router.matchUrl("/does-not-exist"); // returns undefined when no route matches
```

`matchUrl` is environment-agnostic — it delegates to `api.matchPath()` over the route tree. What the SSR fallback disables is the **browser-side side effects**: `navigate`, `replaceState`, `traverseTo`, `addNavigateListener` all become no-ops (with a one-time warn). `buildUrl` / `matchUrl` remain fully functional.

## Documentation

Full documentation: [Wiki — navigation-plugin](https://github.com/greydragon888/real-router/wiki/navigation-plugin)

- [Configuration Options](https://github.com/greydragon888/real-router/wiki/navigation-plugin#3-configuration-options)
- [Lifecycle Hooks](https://github.com/greydragon888/real-router/wiki/navigation-plugin#5-lifecycle-hooks)
- [History Extensions](https://github.com/greydragon888/real-router/wiki/navigation-plugin#exclusive-extensions-navigation-api-only)
- [Behavior & Edge Cases](https://github.com/greydragon888/real-router/wiki/navigation-plugin#9-behavior)

## Related Packages

| Package                                                                                  | Description                                    |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                     | Core router (required peer dependency)         |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin) | History API fallback (broader browser support) |
| [@real-router/hash-plugin](https://www.npmjs.com/package/@real-router/hash-plugin)       | Hash-based routing (`#/path`)                  |
| [@real-router/react](https://www.npmjs.com/package/@real-router/react)                   | React integration                              |
| [@real-router/logger-plugin](https://www.npmjs.com/package/@real-router/logger-plugin)   | Development logging                            |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
