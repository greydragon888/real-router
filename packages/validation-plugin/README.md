# @real-router/validation-plugin

[![npm](https://img.shields.io/npm/v/@real-router/validation-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/validation-plugin)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/validation-plugin.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/validation-plugin)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/validation-plugin&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/validation-plugin&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Runtime validation plugin for [Real-Router](https://github.com/greydragon888/real-router). Activates descriptive type errors and argument checks across all router operations.

## Installation

```bash
npm install @real-router/validation-plugin
```

**Peer dependency:** `@real-router/core`

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { validationPlugin } from "@real-router/validation-plugin";

const router = createRouter(routes);

// Register before start()
router.usePlugin(validationPlugin());

await router.start("/");
```

That's it. From this point on, every router call validates its arguments and throws a descriptive `TypeError` or `RouterError` on bad input.

## What It Does

Without this plugin, core runs its structural guards (constructor, plugin registration, dispose) and the invariant guards the wiki's [Core Invariant Guards](https://github.com/greydragon888/real-router/wiki/validation-plugin#6-core-invariant-guards) lists; the rest of argument validation is this plugin's. With this plugin, you get the full DX layer:

- Descriptive error messages with method names and received values
- Argument shape checks for every public API call
- `forwardTo` target existence, param compatibility, and cycle detection
- Decoder/encoder async detection (sync required for `matchPath`/`buildPath`)
- Codec round trips: a key a link and a reload of the same URL commit differently — a route's `decodeParams` that does not undo its `encodeParams` or adds a key — is reported once per route, channel and key, from a real reload of the state's URL; a value the query format prints as no key — an empty array, or `null` under `nullFormat: "hidden"` — is named as the format's loss, not the codec's
- Guard answers: one that is neither `true` nor `false` is named with its type (core refuses it either way), and an async guard met by a synchronous check is reported as such
- Limits consistency checks
- Cross-field `Options` diagnostics: `warnListeners > maxListeners`, `callbackIgnoresLevel` without `callback`, `defaultRoute` pointing to a missing route (static at registration, callbacks at first use)

The plugin also runs a **retrospective pass** at registration time, validating routes and dependencies that were added before `usePlugin()` was called.

## Note on Crash Guards

Core's crash guards always run, regardless of whether this plugin is installed. They prevent the router from crashing on null or completely wrong types. This plugin adds the descriptive error layer on top. You don't need this plugin for crash prevention in production.

## API Reference

### `validationPlugin()`

<!-- doc-code: skip — a signature, not a program -->
```typescript
function validationPlugin<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(): PluginFactory<Dependencies>;
```

Returns a `PluginFactory` to pass to `router.usePlugin()`. Takes no runtime
arguments; the dependency map is a type parameter, normally inferred from the
router you register it on (#1621). Spell it explicitly only when inference has
nothing to work from:

```typescript
type Deps = Record<string, number>;

const router = createRouter<Deps>(routes);

router.usePlugin(validationPlugin()); // inferred
const factory = validationPlugin<Deps>(); // explicit
```

Without the parameter the factory would default to `object`, whose `keyof` is
`never` — and TypeScript 7 refuses to assign that where `PluginFactory<Deps>` is
expected for any `Deps` carrying an index signature.

Throws `RouterError("VALIDATION_PLUGIN_AFTER_START")` if the router is already active. Always register before `router.start()`.

```typescript
// Correct
router.usePlugin(validationPlugin());
await router.start("/");

// Throws VALIDATION_PLUGIN_AFTER_START
await router.start("/");
router.usePlugin(validationPlugin()); // too late
```

Throws `RouterError("VALIDATION_PLUGIN_ALREADY_INSTALLED")` if the router
already carries an installation. A second installation would register every
check and diagnostic kind a second time, so a call that passes would run each
check twice and each warning would print once per installation.

```typescript
const remove = router.usePlugin(validationPlugin());

// Throws VALIDATION_PLUGIN_ALREADY_INSTALLED
router.usePlugin(validationPlugin());

// Fine — after teardown the router takes an installation again
remove();
router.usePlugin(validationPlugin());
```

A clone needs no registration of its own: `cloneRouter` re-runs the base's
plugin factories, so the per-request clone an SSR scope creates arrives
validated, and a `usePlugin` on it is refused for the same reason.

```typescript
router.usePlugin(validationPlugin());

const perRequest = cloneRouter(router); // already validated
```

## Retrospective Validation

When you register the plugin, it immediately validates the current state of the router before `start()` runs. This catches problems in routes or dependencies that were added before `usePlugin()`:

```typescript
const router = createRouter([
  { name: "home", path: "/" },
  { name: "a", path: "/a", forwardTo: "ghost" }, // no route "ghost" — caught retrospectively
]);

router.usePlugin(validationPlugin()); // throws here
```

A duplicate route name never reaches this pass: core refuses it in `createRouter`, before any plugin exists.

If the retrospective pass fails, the plugin rolls back cleanly. The router is left without validation active, and the error propagates to your code.

## What Gets Validated

| Namespace     | Validated operations                                                                                                                                                                         |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routes        | `buildPath`, `matchPath`, `isActiveRoute`, `shouldUpdateNode`, `addRoute`, `removeRoute`, `updateRoute`, `forwardTo` targets and cycles                                                      |
| Options       | `limits` object shape, individual limit values; cross-field `warnListeners ≤ maxListeners`; `logger.callbackIgnoresLevel` requires `logger.callback`; `defaultRoute` callback return value   |
| Dependencies  | `setDependency` args, dependency name format, full store structure                                                                                                                           |
| Plugins       | Plugin count vs `maxPlugins` limit, plugin hook names                                                                                                      |
| Lifecycle     | Guard/hook handler type, count vs `maxLifecycleHandlers`; a guard answering neither `true` nor `false`; an async guard in a synchronous check                                                |
| Navigation    | `navigate` args, `navigateToDefault` args, `NavigationOptions` shape, `params` validation (navigate, buildPath, canNavigateTo), `start` path validation, a `defaultParams` / `defaultSearch` bag mutated after `createRouter()` |
| State         | `makeState` args, `areStatesEqual` args                                                                                                                                                      |
| Event bus     | Listener count vs `maxListeners` — a `warn` at 20 % and an `error` at 50 % on `subscribe`, `addEventListener` and a plugin's hooks                                                          |
| Retrospective | Existing route tree integrity, `forwardTo` consistency, async decoders/encoders, resolved limit values, limits consistency, static `defaultRoute` resolves to a registered route         |

## Error Messages

Errors this plugin raises itself use a `[router.METHOD]` prefix, so you can immediately tell which call failed. Two spellings are not that: the retrospective pass says `[validation-plugin]` (below), and the forward-chain checks hand the map to core, whose own refusal says `[router]` (#2456).

```
[router.navigate] Invalid route name: expected string, got number
[router.navigate] params must be a plain object, got string
[router.start] path must start with "/", got "users/profile"
[router.usePlugin] Plugin limit exceeded (50). Current: 50, Attempting to add: 1.
```

**Error types:**

- `TypeError` — wrong argument type or shape (`navigate(42)`)
- `ReferenceError` — resource not found (`getDependency("missing")`, `getRoutesApi(router).update("nonexistent", ...)`)
- `RangeError` — limit exceeded (`usePlugin()` past `maxPlugins`, `addActivateGuard()` past `maxLifecycleHandlers`)

Retrospective validation errors use `[validation-plugin]` prefix instead, since no specific method was called:

```
[validation-plugin] validateForwardToConsistency: forwardTo target "ghost" does not exist in tree (source route: "a")
```

## Related Packages

| Package                                                                                  | Description                                  |
| ---------------------------------------------------------------------------------------- | -------------------------------------------- |
| [@real-router/core](https://www.npmjs.com/package/@real-router/core)                     | Core router (required peer dependency)       |
| [@real-router/logger-plugin](https://www.npmjs.com/package/@real-router/logger-plugin)   | Development logging with transition tracking |
| [@real-router/browser-plugin](https://www.npmjs.com/package/@real-router/browser-plugin) | Browser History API integration              |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
