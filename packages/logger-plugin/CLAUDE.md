# @real-router/logger-plugin

> Development logging plugin — transition tracking, parameter diffing, Performance API integration

## Configuration

```typescript
loggerPluginFactory({
  level: "all",              // "all" | "transitions" | "errors" | "none" (default: "all")
  showTiming: true,          // adaptive ms/μs timing (default: true)
  showParamsDiff: true,      // params/search diff for same-route nav (default: true)
  usePerformanceMarks: false, // Performance API marks/measures (default: false)
  context: "logger-plugin",  // console prefix (default: "logger-plugin")
})
```

Validation runs at factory call time. Invalid `level`, non-boolean flags, or empty `context` throw `TypeError` with `[@real-router/logger-plugin]` prefix.

## Lifecycle Hook Flow

```
router.usePlugin(loggerPluginFactory(options))
    │
    ├── validateOptions(options)
    ├── Config merge: { ...DEFAULT_CONFIG, ...options }
    └── Return PluginFactory closure
            │
            ├── REGISTERED.has(router)? → throws; REGISTERED.add(router) once the plugin is built
            └── new LoggerPlugin(config).getPlugin()
                    │
                    ├── Constructor: pre-compute flags, create GroupManager + PerformanceTracker
                    └── getPlugin(): return Plugin with 7 hooks + teardown

onStart()                  → perf.mark("router:start") + log if logLifecycle
onTransitionStart()        → groups.open + record timing + perf.mark + log + params+search diff (channel-labelled, RFC-4 M2) if same route
onTransitionLeaveApprove() → perf.mark("router:leave-approved:{label}") + log "Leave approved" if logTransition
onTransitionSuccess()      → perf.mark + perf.measure + log with timing + resetTransitionState
onTransitionCancel()       → perf.mark + perf.measure + warn + resetTransitionState
onTransitionError()        → error with its code, or its name; for the transition's own error also perf.mark + perf.measure + timing + resetTransitionState
onStop()                   → groups.close + perf.mark + perf.measure("router:lifetime") + log if logLifecycle
teardown()                 → REGISTERED.delete(router) + resetTransitionState
```

## Gotchas

### `LoggerPlugin` class with `getPlugin()` pattern

Follows the same pattern as `HashPlugin` and `PersistentParamsPlugin`. The class holds private state (transition timing, labels, perf marks) and pre-computed flags. `getPlugin()` returns a plain `Plugin` object with closures over `this`. No `getPluginApi()`, no interceptors, no module augmentation.

### Pre-computed flags avoid runtime branching

All `config.level` checks are resolved once in the constructor into boolean flags (`#logLifecycle`, `#logTransition`, `#logError`). Hooks only check booleans, never compare strings at runtime. (The cancel branch's `console.warn` is gated by `#logTransition` — there is no separate `#logWarning` field.)

### `#resetTransitionState()` ordering

Called **after** timing is read — preserves `#transitionStartTime` until the log message is formatted. Clears: `#groups.close()`, `#transitionLabel = ""`, `#startMarkName = ""`, `#transitionStartTime = null`. `onTransitionError` calls it in a `finally`: a console may throw on an error it cannot print, and the group closes all the same.

### A failure that starts no transition is not the transition's error

Core reports a failure that starts no transition (`SAME_STATES`, or a `forwardTo` callback that throws) on `onTransitionError`, possibly while another transition is in flight. `#announced` holds the `toState` the last `onTransitionStart` received, and an error ends the transition only when its `toState` carries that state's `context`. Any other error is logged without timing and leaves the marks and the group to the transition's own end (#2779); `tests/functional/early-refusal-2779.test.ts` holds the cases.

### Monotonic time fallback

`timing.ts` detects `performance.now()` at module load. If unavailable, falls back to `createMonotonicDateNow()` which uses module-level `lastTimestamp`/`timeOffset` to guarantee monotonicity even if system clock goes backward.

### GroupManager prevents duplicate groups

Closure-based `isOpened` flag prevents `console.group()` from being called twice without `groupEnd()`. Opens on `onTransitionStart`, closes on `#resetTransitionState`.

### Performance measure can fail silently

`createPerformanceTracker.measure()` wraps `performance.measure()` in try/catch. If start/end marks don't exist (e.g., interrupted lifecycle), it logs a warning and continues.

### Environment detection is one-shot

`supportsConsoleGroups()` and `supportsPerformanceAPI()` are called once (at manager creation), not per hook invocation. If the environment changes after creation, the managers won't adapt.

### `null as never` in validation

`validateOptions` checks `options === (null as never)` before the `typeof` check. This is a runtime defense: `typeof null === "object"` in JavaScript, so without this guard null would pass the type check and crash on property access. TypeScript excludes null from the parameter type, so `as never` satisfies `@typescript-eslint/no-unnecessary-condition`.

### Params diff runs on both channels independently (RFC-4 M2 / #1548)

`#logParamsIfNeeded` calls `getParamsDiff`/`logParamsDiff` twice per same-route transition — once for `state.params` (path), once for `state.search` (query) — each gated on its own `hasChanges` result. A transition can therefore print 0, 1, or 2 diff lines (`params …` / `search …`); a query-only change (e.g. `?page=2` → `?page=3`) now surfaces under `search` even though `params` is unchanged.

Which values count as changed is core's call, `areParamValuesEqual` (#3171): a new array of the same elements, or `1` against `"1"`, prints nothing. `tests/functional/params-diff.test.ts` holds the log to the router's own answer.

## Log Level Matrix

| Level          | logLifecycle | logTransition | logWarning | logError |
| -------------- | ------------ | ------------- | ---------- | -------- |
| `"all"`        | true         | true          | true       | true     |
| `"transitions"`| false        | true          | true       | true     |
| `"errors"`     | false        | false         | false      | true     |
| `"none"`       | false        | false         | false      | false    |

## Module Structure

```
src/
├── factory.ts              — loggerPluginFactory: validates options, merges defaults,
│                             returns PluginFactory → new LoggerPlugin(config).getPlugin(),
│                             refusing a router REGISTERED already holds
├── plugin.ts               — LoggerPlugin class: pre-computes flags in constructor,
│                             getPlugin() returns Plugin with 7 lifecycle hooks + teardown
├── validation.ts           — validateOptions: level, context, boolean flags (TypeError)
├── constants.ts            — LOGGER_CONTEXT, ERROR_PREFIX, DEFAULT_CONFIG
├── types.ts                — LoggerPluginConfig, LogLevel
├── index.ts                — Public exports: loggerPluginFactory, types
└── internal/
    ├── console-groups.ts   — GroupManager (closure): open/close with duplicate guard
    ├── formatting.ts       — formatRouteName, formatErrorLabel, formatTiming (adaptive μs/ms), createTransitionLabel
    ├── params-diff.ts      — getParamsDiff (channel-agnostic, values by core's areParamValuesEqual), logParamsDiff (channel-labelled: params/search)
    ├── performance-marks.ts — PerformanceTracker (closure): mark/measure with env detection
    └── timing.ts           — now() provider: performance.now() or monotonic Date.now() fallback
```

No module augmentation (`declare module`) — the plugin adds no methods to the router instance.
