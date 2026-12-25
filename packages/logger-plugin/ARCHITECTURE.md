# Architecture

> Detailed architecture for AI agents and contributors

## Overview

`@real-router/logger-plugin` is a **development logging plugin** for the router with transition tracking, parameter diffing, and Performance API integration. It implements the `PluginFactory` interface from `@real-router/core` and passively observes all router lifecycle events.

**Key role:** Zero-overhead in production (tree-shakeable), rich diagnostics in development — console groups, adaptive timing (ms/μs), params diff for same-route navigation, and browser DevTools performance marks/measures.

## Package Structure

```
logger-plugin/
├── src/
│   ├── factory.ts                     — loggerPluginFactory: validates options, merges defaults,
│   │                                    returns PluginFactory → new LoggerPlugin(config).getPlugin(),
│   │                                    refusing a router REGISTERED already holds
│   ├── plugin.ts                      — LoggerPlugin class: pre-computes flags in constructor,
│   │                                    getPlugin() returns Plugin with lifecycle hooks + teardown
│   ├── validation.ts                  — validateOptions: level, context, boolean flags (TypeError)
│   ├── types.ts                       — LoggerPluginConfig, LogLevel
│   ├── constants.ts                   — LOGGER_CONTEXT, ERROR_PREFIX, DEFAULT_CONFIG
│   ├── index.ts                       — Public API exports (loggerPluginFactory + types)
│   └── internal/
│       ├── console-groups.ts          — GroupManager (closure): open/close with duplicate guard
│       ├── formatting.ts             — Route name, timing, label formatting
│       ├── params-diff.ts            — Params diff by core's value comparison + formatted logging
│       ├── performance-marks.ts      — PerformanceTracker: a PerformanceSpan per interval, with env detection
│       └── timing.ts                 — now() provider: performance.now() or monotonic Date.now() fallback
```

## Dependencies

```mermaid
graph LR
    LP["@real-router/logger-plugin"] -.->|peer| CORE["@real-router/core"]

    CORE -.->|provides| PF[PluginFactory]
    CORE -.->|provides| TYPES["Plugin, State, NavigationOptions, RouterError"]
    CORE -.->|provides| FNS["areParamValuesEqual, putField"]

    subgraph plugin [Plugin Instance]
        HOOKS["7 lifecycle hooks"] -->|use| INTERNAL[internal utilities]
    end
```

| Import source         | What it uses                                | Purpose                                                                          |
| --------------------- | ------------------------------------------- | -------------------------------------------------------------------------------- |
| **@real-router/core** | `PluginFactory`, `Plugin`                   | Types of the factory and of what it returns                                      |
| **@real-router/core** | `State`, `NavigationOptions`, `RouterError` | Lifecycle hook parameter types; `onTransitionError` takes `RouterError \| Error` |

The plugin takes two functions from core at run time, both in `internal/params-diff.ts`: `areParamValuesEqual` from `@real-router/core/validation` tells a changed value from an unchanged one, and `putField` from `@real-router/core/utils` writes an entry of the diff.

## Core Data Structures

### Default Configuration (internal)

```typescript
const DEFAULT_CONFIG: Required<LoggerPluginConfig> = {
  level: "all",
  usePerformanceMarks: false,
  showParamsDiff: true,
  showTiming: true,
  context: "logger-plugin",
};
```

Not exported — used internally by `loggerPluginFactory` to merge with user options.

### Pre-Computed Flags

```typescript
// Computed once in LoggerPlugin constructor — no runtime condition checks
readonly #logLifecycle = config.level === "all";
readonly #logTransition = config.level !== "none" && config.level !== "errors";
readonly #logError = config.level !== "none";
readonly #shouldLogParams = this.#logTransition && config.showParamsDiff;
readonly #shouldShowTiming = config.showTiming;
readonly #prefix = `[${config.context}]`;
```

| Level           | logLifecycle | logTransition | logError |
| --------------- | ------------ | ------------- | -------- |
| `"all"`         | true         | true          | true     |
| `"transitions"` | false        | true          | true     |
| `"errors"`      | false        | false         | true     |
| `"none"`        | false        | false         | false    |

### Plugin Instance State

```typescript
// Private fields on LoggerPlugin — created per router instance
#lifetime: PerformanceSpan | undefined = undefined; // from onStart to onStop
#transition: HeardTransition | undefined = undefined; // from onTransitionStart to its end

interface HeardTransition {
  readonly context: State["context"]; // every event of the transition carries it
  readonly startTime: number | null; // null without showTiming
  readonly label: string; // "{from}→{to}"
  readonly span: PerformanceSpan | undefined; // undefined without usePerformanceMarks
}
```

An event is the transition's **own** when its `toState` carries the record's `context`. Core announces ends with no start before them — a failure that starts no transition, a revalidation of `replace()`, a not-found commit — and a plugin registered on a running router hears ends whose starts it missed. Such an end is one console line, without marks, measures or timing.

### Internal Managers

```typescript
// Created in LoggerPlugin constructor
readonly #groups: GroupManager = createGroupManager(supportsConsoleGroups());
readonly #perf: PerformanceTracker = createPerformanceTracker(
  config.usePerformanceMarks,
  config.context,
);
```

Both use the **capability detection + no-op pattern**: if the environment lacks `console.group`, or its `performance` has no `mark`, `measure` or `getEntriesByName`, the calls become no-ops.

## Core Algorithm

### Lifecycle Hook Flow

```
router.usePlugin(loggerPluginFactory(options))
    │
    ├── validateOptions(options)
    ├── Config merge: { ...DEFAULT_CONFIG, ...options }
    └── Return factory → called per router instance
            │
            ├── REGISTERED.has(router)? → throws; REGISTERED.add(router) once the plugin is built
            └── new LoggerPlugin(config).getPlugin()
                    │
                    ├── Constructor: create GroupManager + PerformanceTracker
                    └── getPlugin() returns plugin object with 7 hooks:

onStart()
    ├── #lifetime = perf.start("router:start")
    └── if logLifecycle → console.log("[ctx] Router started")

onTransitionStart(toState, fromState?)
    ├── resetTransitionState()   (what is left of a start heard after its own end)
    ├── if logTransition → groups.open("Router transition")
    ├── #transition = { context, startTime: now(), label: "{from}→{to}",
    │                   span: perf.start("router:transition-start:{label}") }
    └── if logTransition:
            ├── console.log("[ctx] Transition: {from} → {to}", { from, to })
            └── if shouldLogParams && sameRoute:
                    ├── diff state.params → log "params …" line if changed
                    └── diff state.search → log "search …" line if changed

onTransitionLeaveApprove(toState, fromState?)
    ├── if own → span.mark("router:leave-approved:{label}")
    └── if logTransition → console.log("[ctx] Leave approved", { to, from })

onTransitionSuccess(toState, fromState?, opts)
    ├── if own → span.end("router:transition-end:{label}", "router:transition:{label}")
    ├── if logTransition:
    │       ├── opts.revalidate → console.log("[ctx] State revalidated: {from} → {to}", { to, from })
    │       └── otherwise → console.log("[ctx] Transition success (Xms when own)", { to, from })
    └── if own → resetTransitionState()

onTransitionCancel(toState, fromState?)
    ├── if own → span.end("router:transition-cancel:{label}", "router:transition-cancelled:{label}")
    ├── if logTransition → console.warn("[ctx] Transition cancelled (Xms when own)", { to, from })
    └── resetTransitionState()

onTransitionError(toState?, fromState?, err)
    ├── if own → span.end("router:transition-error:{label}", "router:transition-failed:{label}")
    ├── if logError → console.error("[ctx] Transition error: {code or name} (Xms when own)", { error, stack, to, from })
    └── if own → resetTransitionState()   (in a finally: a console may throw on an error it cannot print)

onStop()
    ├── groups.close()
    ├── #lifetime?.end("router:stop", "router:lifetime")
    └── if logLifecycle → console.log("[ctx] Router stopped")

teardown()
    ├── REGISTERED.delete(router)
    ├── #lifetime?.drop()
    └── resetTransitionState()
```

### #resetTransitionState()

```typescript
#resetTransitionState(): void {
  this.#groups.close();
  this.#transition?.span?.drop();
  this.#transition = undefined;
}
```

Called **after** the log line, which reads the record's start time. A cancel always calls it: core runs one transition at a time, so none is left running. A start calls it first: a plugin registered earlier can cancel a transition as it starts, and the logger then hears the end before the start.

## Internal Utilities

### timing.ts — Monotonic Time Provider

```
Module load
    │
    ├── performance.now available?
    │   ├── YES → nowFn = () => performance.now()
    │   └── NO  → nowFn = createMonotonicDateNow()
    │
    └── export now = () => nowFn()
```

**Monotonic fallback** (`createMonotonicDateNow`): tracks `lastTimestamp` and `timeOffset` at module level. If `Date.now()` goes backward (clock skew), adds offset to maintain monotonicity.

### formatting.ts — Adaptive Timing

```
formatTiming(startTime, now)
    ├── startTime === null → ""
    ├── durationMs is NaN/Infinity/negative → " (?)"
    ├── durationMs < 0.1 → " (X.XXμs)"
    └── durationMs ≥ 0.1 → " (X.XXms)"
```

Always 2 decimal places via `.toFixed(2)`.

### params-diff.ts — Params Diff

```
getParamsDiff(fromParams, toParams)
    ├── Iterate fromParams: detect changed + removed keys
    │       └── changed = !areParamValuesEqual(from, to)   (the comparison areStatesEqual makes)
    ├── Iterate toParams: detect added keys
    ├── hasChanges flag (perf: avoids Object.keys().length × 3)
    └── return { changed, added, removed } | null
```

Channel-agnostic — called once for `state.params` (path) and once for `state.search`
(query), each diffed and logged independently under a `params`/`search`-labelled line.
Only triggered for **same-route navigation** (`toState.name === fromState.name`).

### console-groups.ts — Group Manager

Closure-based `isOpened` flag prevents duplicate `console.group()` calls. Opens on `onTransitionStart`, closes on `resetTransitionState` (the transition's own success or error, a cancel, the next start, teardown) and on `onStop`.

### performance-marks.ts — Performance Tracker

```
createPerformanceTracker(enabled, context)
    ├── isSupported = enabled && supportsPerformanceAPI()
    └── start(startMark) → performance.mark(startMark) → PerformanceSpan, or undefined if unsupported
            ├── mark(name) → performance.mark(name)
            ├── end(endMark, measureName)
            │       ├── performance.mark(endMark)
            │       ├── try { performance.measure } catch → console.warn
            │       └── clear the marks of the span and the measure, by name
            └── drop() → clear the marks of the span, by name
```

A span measures between its own two marks. The page shares their names, so `end()` looks up the last mark of the start's name: while it is the span's own, `performance.measure(measureName, startMark, endMark)` goes by name; when it is another router's, or the application has cleared it, the measure takes `{ start, end }`, the times of the span's marks. An engine whose `performance.mark()` returns nothing (Firefox before 101) has the name alone. Times do not come first: the engine rounds the ones it reports, and a DevTools recording would show a transition shorter than the rounding as a point.

## Performance API Marks

When `usePerformanceMarks: true`:

| Event              | Mark name                              | Measure name                              |
| ------------------ | -------------------------------------- | ----------------------------------------- |
| Router start       | `router:start`                         | —                                         |
| Transition start   | `router:transition-start:{from}→{to}`  | —                                         |
| Leave approval     | `router:leave-approved:{from}→{to}`    | —                                         |
| Transition success | `router:transition-end:{from}→{to}`    | `router:transition:{from}→{to}`           |
| Transition cancel  | `router:transition-cancel:{from}→{to}` | `router:transition-cancelled:{from}→{to}` |
| Transition error   | `router:transition-error:{from}→{to}`  | `router:transition-failed:{from}→{to}`    |
| Router stop        | `router:stop`                          | `router:lifetime`                         |

All marks/measures are visible in browser DevTools Performance tab. A leave approval and an end are marked, and an end is measured, only when the plugin heard the start.

## Console Output

| Hook                  | Method          | Guard             | Format                                  |
| --------------------- | --------------- | ----------------- | --------------------------------------- |
| `onStart`             | `console.log`   | `logLifecycle`    | `[ctx] Router started`                  |
| `onStop`              | `console.log`   | `logLifecycle`    | `[ctx] Router stopped`                  |
| `onTransitionStart`   | `console.log`   | `logTransition`   | `[ctx] Transition: {from} → {to}`       |
| `onTransitionLeaveApprove` | `console.log` | `logTransition` | `[ctx] Leave approved`                 |
| `onTransitionSuccess` | `console.log`   | `logTransition`   | `[ctx] Transition success (Xms)` — no timing on a not-found commit |
| `onTransitionSuccess` of a revalidation | `console.log` | `logTransition` | `[ctx] State revalidated: {from} → {to}` |
| `onTransitionCancel`  | `console.warn`  | `logTransition`   | `[ctx] Transition cancelled (Xms)`      |
| `onTransitionError`   | `console.error` | `logError`        | `[ctx] Transition error: {code or name} (Xms)` — the error's own `code` when it is a string, its `name` otherwise; no timing on a failure that starts no transition |
| params diff (`state.params`) | `console.log` | `shouldLogParams` | `[ctx]  params Changed: { ... }` |
| search diff (`state.search`) | `console.log` | `shouldLogParams` | `[ctx]  search Changed: { ... }` |

## Environment Detection

| API                | Check                                                                                         | Fallback                        |
| ------------------ | --------------------------------------------------------------------------------------------- | ------------------------------- |
| `console.group`    | `typeof console !== "undefined"` + `group` + `groupEnd` are functions                         | Groups disabled (no-op)         |
| `performance.mark` | `typeof performance !== "undefined"` + `mark`, `measure` and `getEntriesByName` are functions | Marks/measures disabled (no-op) |
| `performance.now`  | `typeof performance !== "undefined"` + `now` is a function                                    | Monotonic `Date.now()` wrapper  |

All checks happen once (at manager/provider creation), not per call.

## See Also

- [core CLAUDE.md](../core/CLAUDE.md) — Core package architecture (PluginFactory interface)
- [event-emitter ARCHITECTURE.md](../core/src/utils/event-emitter/ARCHITECTURE.md) — Event emitter (delivers lifecycle events to plugins)
- [ARCHITECTURE.md](../../ARCHITECTURE.md) — System-level architecture
- [INVARIANTS.md](INVARIANTS.md) — Property-based test invariants
