# RouterLogger (`core/src/utils/logger`)

> [!NOTE]
> **One `RouterLogger` per router (#724)**, built from `options.logger` in the
> `Router` constructor and stored on `RouterInternals.logger` (the `ctx`). Reached via
> `getInternals(router).logger` inside core; namespaces get it through their
> deps, and a plugin reaches it through `PluginApi.logger`, a frozen view.

`RouterLogger` provides configurable-level, callback-capable logging for a single router
instance.

## Exports

| Export | Kind | Description |
|--------|------|-------------|
| `RouterLogger` | Class | Per-router logger — `new RouterLogger(config?)` (no singleton); `index.ts` exports only this |
| `reportToHostConsole` | Function (`RouterLogger.ts`) | The host console's `error`, where the host has one: this logger's callback failures, and a report `reportUnexpected`, the report of both of core's nets and of the 404 door, could not deliver. Core reads the console in this module alone — `scripts/tests/env-read-census.test.mjs` holds it |
| `LOG_LEVELS` | Constant (`constants.ts`) | Numeric severity mapping: `{ log: 0, warn: 1, error: 2 }` |
| `LEVEL_CONFIGS` | Constant (`constants.ts`) | Threshold mapping: `{ all: 0, "warn-error": 1, "error-only": 2, none: 3 }` |
| `LogLevel` / `LogLevelConfig` / `LogCallback` / `LoggerConfig` | Types (`core/src/types/router.ts`) | The logger contract lives in core's own types and is re-exported by `@real-router/core` |

## Logger API

| Method | Description |
|--------|-------------|
| `configure(config)` | Merge partial config (level, callback, callbackIgnoresLevel) |
| `getConfig()` | Returns current config snapshot (new object each call) |
| `log(context, message, ...args)` | Log at "log" level |
| `warn(context, message, ...args)` | Log at "warn" level |
| `error(context, message, ...args)` | Log at "error" level |
| `isInCallback()` | Whether the user callback is on the stack — read by the router's reentrancy ban |

## Module Structure

```
core/src/utils/logger/
├── RouterLogger.ts  -- RouterLogger class (per-router instance; NO singleton), reportToHostConsole, writeToHostConsole
├── constants.ts     -- LOG_LEVELS, LEVEL_CONFIGS numeric mappings
└── index.ts         -- exports { RouterLogger }
```

## Gotchas

- **Per-router instance (no singleton)** -- each router builds its own `RouterLogger` from `options.logger` in the constructor and stores it on `RouterInternals.logger`; `configure()` affects only that instance, so config never leaks across routers (#724). Reached via `getInternals(router).logger`
- **Callback errors are swallowed — synchronous throws AND async rejections** -- a synchronous `throw` is caught and reported as `[router] Error in callback:`; an async callback whose returned Promise rejects is isolated too (`[router] Error in async callback:`), so it is **not** leaked as a Node `unhandledRejection` — process-fatal under the default `--unhandled-rejections=throw` (#1161). Both report through `reportToHostConsole`, which calls `console.error` directly (avoids recursive logger calls), mirroring core's `subscribe` isolation (#944)
- **Re-entrant callbacks are a safe no-op** -- if `callback` calls `logger.*`, an `#inCallback` re-entrancy guard skips the nested callback invocation (the nested message still reaches the console once). Without it the call would recurse ~5.9k deep to a swallowed `RangeError` (#791)
- **The callback cannot navigate the router that logs** -- `Router.#assertNotReentrant` asks `isInCallback()` first and throws `REENTRANT_NAVIGATION` for a navigation or a restart started from the callback; a deferred one runs (#2786). Core `INVARIANTS.md` "Reentrancy & dispatch" row 5
- **`callbackIgnoresLevel`** -- when true, callback receives ALL messages even if console output is filtered; when false (default), callback follows the same threshold as console
- **Level `"none"` early exit** -- when level is `"none"` and `callbackIgnoresLevel` is false, `#writeLog` returns immediately without any processing
- **Console safety** -- every line goes out through `writeToHostConsole`, which checks `typeof console !== "undefined"` and `typeof console[level] === "function"` before calling. A console may throw on an argument it cannot print, as Node's does on an `Error` whose `cause` is a revoked `Proxy`: the line then goes out once more, with what the console threw in place of the arguments. Only a console that throws on that line too throws out of the log call
- **Context formatting** -- empty context produces plain message; non-empty context produces `[context] message`
- **Invalid level throws** -- `configure()` throws `Error` for invalid level strings. Validation uses `Object.hasOwn(LEVEL_CONFIGS, level)`, not `level in LEVEL_CONFIGS`, so inherited `Object.prototype` keys like `"toString"`/`"valueOf"` are rejected instead of being accepted as a level (#895) — same own-property discipline as the `callback` check below
- **`configure` merges own properties only** -- the `callback` key is detected with `Object.hasOwn(config, "callback")`, so a config whose `callback` lives on the prototype (e.g. `Object.create({ callback })`) is ignored, not installed (#792). Mirrors the own-property discipline used in `search-params`/`type-guards`
- **Exported constants are frozen** -- `LEVEL_CONFIGS` and `LOG_LEVELS` are `Object.freeze`d (#897). They back each instance's cached threshold (`#currentThreshold = LEVEL_CONFIGS[level]`), so an otherwise-legal `LEVEL_CONFIGS["error-only"] = …` or `delete LEVEL_CONFIGS.none` from any code in the process would silently corrupt filtering everywhere (including core's logs). Freezing makes the runtime match the `Record`/readonly intent — same immutability discipline as the `callback`/`level` input checks above
- **Property-based tests** -- `tests/property/` covers callback invocation, level filtering, and error handling with fast-check
- **No stress tests (intentional, not a gap)** -- a `RouterLogger` instance has a fixed field set (level, one `callback` ref, `callbackIgnoresLevel`, the cached threshold, `#inCallback`) — no growing collections, subscriptions, timers, or create/destroy lifecycle. There is no memory/concurrency/perf-sensitive path a stress test could discriminate: a "stable heap over N logs" test would be GC-masking theatre (per-call `...args` are never retained), and the hot path is simple and allocation-free — its correctness locked by functional + property tests. The only stateful-under-load behaviors — the re-entrancy guard and throwing-callback recovery — are locked by functional + property tests, not by load. Do not add `tests/stress/` here
