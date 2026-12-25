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

onStart()                  → #lifetime = perf.start("router:start") + log if logLifecycle
onTransitionStart()        → resetTransitionState + groups.open + #transition = { context, start time, label, perf.start } + log + params+search diff (channel-labelled, RFC-4 M2) if same route
onTransitionLeaveApprove() → log "Leave approved" if logTransition; for the transition's own leave also span.mark("router:leave-approved:{label}")
onTransitionSuccess()      → log the success, or "State revalidated" for a revalidation; for the transition's own success also span.end + timing + resetTransitionState
onTransitionCancel()       → warn + resetTransitionState; for the transition's own cancel also span.end + timing
onTransitionError()        → error with its code, or its name; for the transition's own error also span.end + timing + resetTransitionState
onStop()                   → groups.close + #lifetime.end("router:stop", "router:lifetime") if onStart was heard + log if logLifecycle
teardown()                 → REGISTERED.delete(router) + drop the marks of #lifetime + resetTransitionState
```

## Gotchas

### `LoggerPlugin` class with `getPlugin()` pattern

Follows the same pattern as `HashPlugin` and `PersistentParamsPlugin`. The class holds private state (the router's lifetime and the transition in flight) and pre-computed flags. `getPlugin()` returns a plain `Plugin` object with closures over `this`. No `getPluginApi()`, no interceptors, no module augmentation.

### Pre-computed flags avoid runtime branching

All `config.level` checks are resolved once in the constructor into boolean flags (`#logLifecycle`, `#logTransition`, `#logError`). Hooks only check booleans, never compare strings at runtime. (The cancel branch's `console.warn` is gated by `#logTransition` — there is no separate `#logWarning` field.)

### `#resetTransitionState()` ordering

Called **after** the log line, which reads the start time from `#transition`. Closes the group, clears the marks and drops the record. A cancel always calls it, since core runs one transition at a time; a success or an error calls it only when it is the transition's own, and an error in a `finally`: a console may throw on an error it cannot print, and the group closes all the same. `onTransitionStart` calls it first: a plugin registered earlier can cancel a transition as it starts, and the logger then hears the end before the start.

### An event belongs to the transition whose `context` it carries

`#transition` is the record of a transition from the start the plugin hears to its end. `#transitionOf(toState)` hands it to an event only when `toState` carries its `context`. An end that belongs to no record is one console line: no mark, no measure, no timing.

- A failure that starts no transition (`SAME_STATES`, or a `forwardTo` callback that throws) comes on `onTransitionError`, possibly while another transition is in flight (#2779); `tests/functional/early-refusal-2779.test.ts` holds the cases.
- A revalidation of `replace()` and a not-found commit come on `onTransitionSuccess` with no start before them, and a plugin registered on a running router has missed the start of the router and of the navigation in flight (#3194); `tests/functional/end-without-start-3194.test.ts` holds the cases, `tests/property/transitionEnds.properties.ts` random sequences of them.

### Monotonic time fallback

`timing.ts` detects `performance.now()` at module load. If unavailable, falls back to `createMonotonicDateNow()` which uses module-level `lastTimestamp`/`timeOffset` to guarantee monotonicity even if system clock goes backward.

### GroupManager prevents duplicate groups

Closure-based `isOpened` flag prevents `console.group()` from being called twice without `groupEnd()`. Opens on `onTransitionStart`, closes on `#resetTransitionState` and `onStop`.

### An interval owns its marks

`PerformanceTracker.start()` marks a start and returns a `PerformanceSpan`: `mark()` marks a moment inside the interval, `end()` measures it and clears its entries, `drop()` clears the marks of one that will not end.

The page shares the names of the marks: another router that runs the same transition takes a name, and the application can clear it. `end()` measures by name while the last mark of the start's name is the interval's own, and by the times of its own marks otherwise (#3194). The name comes first: the engine rounds the times it reports, and a DevTools recording would show a short transition as a point. It is also all there is in Firefox before 101, where `performance.mark()` returns nothing.

`performance.measure()` is under a try/catch that logs a warning and continues.

### Environment detection is one-shot

`supportsConsoleGroups()` and `supportsPerformanceAPI()` are called once (at manager creation), not per hook invocation. If the environment changes after creation, the managers won't adapt.

### `null as never` in validation

`validateOptions` checks `options === (null as never)` before the `typeof` check. This is a runtime defense: `typeof null === "object"` in JavaScript, so without this guard null would pass the type check and crash on property access. TypeScript excludes null from the parameter type, so `as never` satisfies `@typescript-eslint/no-unnecessary-condition`.

### Params diff runs on both channels independently (RFC-4 M2 / #1548)

`#logParamsIfNeeded` calls `getParamsDiff`/`logParamsDiff` twice per same-route transition — once for `state.params` (path), once for `state.search` (query) — each gated on its own `hasChanges` result. A transition can therefore print 0, 1, or 2 diff lines (`params …` / `search …`); a query-only change (e.g. `?page=2` → `?page=3`) now surfaces under `search` even though `params` is unchanged.

Which values count as changed is core's call, `areParamValuesEqual` (#3171): a new array of the same elements, or `1` against `"1"`, prints nothing. `tests/functional/params-diff.test.ts` holds the log to the router's own answer.

## Log Level Matrix

| Level          | logLifecycle | logTransition | logError |
| -------------- | ------------ | ------------- | -------- |
| `"all"`        | true         | true          | true     |
| `"transitions"`| false        | true          | true     |
| `"errors"`     | false        | false         | true     |
| `"none"`       | false        | false         | false    |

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
    ├── performance-marks.ts — PerformanceTracker (closure): opens a PerformanceSpan per interval, with env detection
    └── timing.ts           — now() provider: performance.now() or monotonic Date.now() fallback
```

No module augmentation (`declare module`) — the plugin adds no methods to the router instance.
