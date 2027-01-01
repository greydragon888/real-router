# Architecture

> Detailed architecture for AI agents and contributors
>
> The engine is a subsystem of `@real-router/core` at `packages/core/src/engine/`,
> not a package. `route-tree` names its facade, the directory root;
> `path-matcher` and `search-params` are the two layers under it.

## Overview

`route-tree` is the **facade layer** that provides the route tree data structure, URL matching, path building, and route validation for `@real-router/core`. It acts as an **integration layer** between the two layers under it (`path-matcher` and `search-params`), combining them into a cohesive routing engine.

**Key role:** Core reaches `path-matcher` and `search-params` through the `route-tree` barrel, apart from one type-only import (Core Imports, below).

## Directory Structure

```
engine/
├── builder/
│   ├── buildTree.ts           — Single-pass mutable tree construction
│   ├── computeCaches.ts       — Cache computation + freeze
│   ├── createRouteTree.ts     — Public API (function)
│   ├── types.ts               — RouteTree, RouteDefinition
│   └── index.ts
├── operations/
│   ├── query.ts               — getSegmentsByName() — O(1) route lookup
│   ├── routeTreeToDefinitions.ts — Tree → RouteDefinition[] (for cloneRouter)
│   └── types.ts               — MatchResult, RouteTreeState, RouteTreeStateMeta, RouteParams, ParamSource, ParamTypeMap
├── validation/
│   ├── route-batch.ts         — validateRoute (full validation with duplicate detection), validateRouteType, assertRouteCodecIsFunction, isAsyncFunction
│   ├── route-name.ts          — The route-name rules, one predicate each
│   └── routes.ts              — Path format validation
├── path-matcher/              — The path-matcher layer: segment-trie URL matching
├── search-params/             — The search-params layer: query-string parse and build
├── createMatcher.ts           — Matcher factory (SegmentMatcher + search-params DI)
├── types.ts                   — Central re-export hub
└── index.ts                   — Public API exports
```

## Dependencies

```mermaid
graph LR
    RT[route-tree] -->|dep| PM[path-matcher]
    RT -->|dep| SP[search-params]

    PM -.->|provides| SM[SegmentMatcher]
    PM -.->|provides| BPM[buildParamMeta]
    SP -.->|provides| OPTS[makeOptions]
    SP -.->|provides| PARSE[parseQueryWith]
    SP -.->|provides| BUILD[buildWith]

    RT -.->|combines into| MATCHER[createMatcher]
```

`route-tree` wraps `path-matcher` and `search-params` into a single facade:

| Dependency        | What route-tree uses   | Purpose                                                                            |
| ----------------- | ---------------------- | ---------------------------------------------------------------------------------- |
| **path-matcher**  | `SegmentMatcher` class | Segment Trie for URL matching and path building                                    |
| **path-matcher**  | `buildParamMeta()`     | Extract param metadata from path patterns                                          |
| **path-matcher**  | `ParamMeta` type       | Parameter metadata (urlParams, queryParams, paramTypeMap, pathPattern) |
| **search-params** | `makeOptions()`        | Resolves the query options once, at matcher creation                               |
| **search-params** | `parseQueryWith()`     | Query string parsing over those options (DI into SegmentMatcher)                   |
| **search-params** | `buildWith()`          | Query string building over those options (DI into SegmentMatcher)                  |
| **search-params** | `Options` type         | `QueryParamsConfig` is `Readonly<Options>`                                         |
| **search-params** | `DEFAULT_QUERY_PARAMS` | Re-exported by the barrel                                                          |
| **search-params** | `printsNoQueryKey()`   | Re-exported by the barrel                                                          |

**Key design:** `path-matcher` has no query string handling — `route-tree` injects `search-params` functions via dependency injection at matcher creation time.

## Core Data Structures

### RouteTree

Immutable tree node. Data-only (no methods). All caches pre-computed at build time.

```typescript
interface RouteTree {
  // === Core Properties ===
  readonly name: string; // "profile"
  readonly path: string; // "/:id"
  readonly absolute: boolean; // path starts with "~"
  readonly children: ReadonlyMap<string, RouteTree>; // O(1) lookup by name
  readonly paramMeta: ParamMeta; // from path-matcher

  // === Pre-computed Caches ===
  readonly parent: RouteTree | null; // null for root
  readonly nonAbsoluteChildren: readonly RouteTree[]; // filtered children
  readonly fullName: string; // "users.profile"
  readonly paramTypeMap: Readonly<Record<string, "url" | "query">>;
}
```

**Cache purpose:**

| Cache                 | Avoids                                     | Used by                                     |
| --------------------- | ------------------------------------------ | ------------------------------------------- |
| `fullName`            | Runtime `parent.join(".")` on every lookup | All name-based operations                   |
| `paramTypeMap`        | Recomputing url vs query classification    | Route `meta`, read by `getTransitionPath()` |
| `nonAbsoluteChildren` | Filtering out absolute children per read   | `route-utils` siblings, via `getTree()`     |
| `children` Map        | O(n) array scan for child lookup           | `getSegmentsByName()`                       |

### RouteDefinition

User-facing input format. Extensible via index signature for custom fields (`canActivate`, `forwardTo`, `encodeParams`, etc.).

```typescript
interface RouteDefinition {
  [key: string]: unknown; // custom fields pass through
  name: string; // "users"
  path: string; // "/users/:id"
  children?: RouteDefinition[];
}
```

### MatchResult

Return type of `matcher.match(path)`.

```typescript
interface MatchResult<P extends RouteParams = RouteParams> {
  readonly segments: readonly RouteTree[]; // matched segments (root → leaf)
  readonly params: P; // path params
  readonly search: Readonly<Record<string, unknown>>; // query params; frozen {} without a query string
  readonly meta: Readonly<RouteTreeStateMeta>; // segment → paramTypeMap
}
```

### RouteTreeState

Simplified state from matching (name + params + search + meta). Used by core to build full `State`.

```typescript
interface RouteTreeState<P extends RouteParams = RouteParams> {
  name: string; // "users.profile"
  params: P; // { id: "123" }
  search?: Readonly<Record<string, unknown>>; // query params; {} without a query string
  meta: RouteTreeStateMeta; // { users: {}, "users.profile": { id: "url" } }
}
```

## Build Pipeline

Route tree construction is a two-phase process:

```mermaid
graph TD
    A["RouteDefinition[]"] -->|Phase 1| B["MutableRouteNode tree"]
    B -->|Phase 2| C["RouteTree (frozen)"]

    subgraph "Phase 1: buildTree()"
        B1[createNode per definition] --> B2[Recursive children processing]
        B2 --> B3[Single-pass tree construction]
    end

    subgraph "Phase 2: computeCaches()"
        C1[buildParamMeta per node] --> C2[read paramTypeMap from paramMeta]
        C2 --> C3[Compute fullName]
        C3 --> C4[processChildren — recursive Map + nonAbsoluteChildren]
        C4 --> C6["Object.freeze()"]
    end
```

### Phase 1: buildTree() — Mutable Construction

Single-pass recursive algorithm. Creates `MutableRouteNode` tree from `RouteDefinition[]`.

```typescript
interface MutableRouteNode {
  name: string;
  path: string;
  absolute: boolean;
  children: MutableRouteNode[];
  parent: MutableRouteNode | null;
}
```

- Absolute paths: detected by `path.startsWith("~")`, tilde stripped from stored `path`
- Leading-slash normalization: after the `~`-strip, a non-empty path that starts with neither `/` nor `?` (query-only) gets a `/` prepended — `foo`/`~foo` → `/foo`, `:id` → `/:id`. So the trie only ever sees leading-`/` paths (no cross-node fusion, no slash-less dead route); a leading-`/`, `~/`, `?query`, or empty root path is untouched
- Children: recursively created via `createNode()`
- Parent references: set during construction

### Phase 2: computeCaches() — Immutable Output

Recursively processes each `MutableRouteNode` into `RouteTree`:

1. **`buildParamMeta(path)`** — extracts `urlParams`, `queryParams` **and** the `paramTypeMap` (`"url"` | `"query"` per name) from the path pattern (via `path-matcher`)
2. **`paramTypeMap`** — read directly off the `paramMeta` produced in step 1 (`computeCaches` does not build it separately)
3. **`computeFullName(node)`** — builds dot-notation name from parent chain (`"users.profile"`)
4. **`processChildren()`** — recursively processes children, builds `ReadonlyMap`, filters `nonAbsoluteChildren`
5. **`Object.freeze()`** — freezes node, children map, arrays, paramTypeMap

**Skeleton node pattern:** Node is created as a mutable skeleton, then fields are assigned after recursive child processing (children need parent reference).

## Matcher Factory

`createMatcher()` combines `SegmentMatcher` (from `path-matcher`) with `parseQueryWith`/`buildWith` (from `search-params`) via dependency injection, over the query options `makeOptions` resolves once:

```typescript
function createMatcher(options?: CreateMatcherOptions): Matcher {
  const queryOptions = makeOptions(options?.queryParams);

  return new SegmentMatcher({
    caseSensitive, // from options
    strictTrailingSlash, // from options
    strictQueryParams, // from options
    urlParamsEncoding, // from options
    parseQueryString: (qs) => parseQueryWith(qs, queryOptions), // DI: search-params
    buildQueryString: (p) => buildWith(p, queryOptions), // DI: search-params
  });
}
```

**Opaque type:** `Matcher` is a type alias for `SegmentMatcher`. Consumers use it without knowing the implementation.

### Matcher Lifecycle

```
createMatcher(options) → matcher
matcher.registerTree(tree) → ready for matching
matcher.match(path, declined?) → MatchResult | undefined
matcher.buildPath(name, params, search, opts) → string
matcher.getSegmentsByName(name) → RouteTree[] | undefined
matcher.getMetaByName(name) → RouteTreeStateMeta | undefined
matcher.hasRoute(name) → boolean
matcher.getBuildParams(name) → ReadonlySet<string> | undefined  // the slots of the route's URL
```

### CreateMatcherOptions

```typescript
interface CreateMatcherOptions {
  readonly caseSensitive?: boolean; // default: true
  readonly strictTrailingSlash?: boolean; // default: false
  readonly strictQueryParams?: boolean; // default: false
  readonly urlParamsEncoding?: "default" | "uri" | "uriComponent" | "none";
  readonly queryParams?: QueryParamsConfig; // array/boolean/null format
}
```

## Route Validation

### validateRoute() — Full Route Validation

Entry point for validating route objects before they join the tree. `@real-router/validation-plugin` calls it, through `@real-router/core/validation`, on an `addRoute` batch and on a `replaceRoutes` batch; core's own registration does not call it.

```
validateRoute(route, methodName, rootNode?, parentName?, seenNames?, seenPathsByParent?)
```

**Validation pipeline:**

1. **Type check** — must be plain object (not class instance), no getters/setters
2. **Name validation** — non-empty string, no dots, matches `/^[A-Z_a-z][\w-]*$/`, max 10,000 chars, `@@` prefix for system routes
3. **Path validation** — via `validateRoutePath()` (see below)
4. **Function properties** — `encodeParams`/`decodeParams` must be functions if present
5. **Tree duplicate check** — name doesn't exist in current tree
6. **Batch duplicate check** — name not seen in current batch
7. **Path duplicate check** — path not already defined at same parent level (tree + batch). An absolute path in the tree is left to registration, which compares URLs: the tree keeps it without its `~`, and `/x` beside `~/x` is one URL or two depending on the paths above
8. **Recursive children** — validates each child with accumulated parent name

### validateRoutePath() — Path Format Validation

```
validateRoutePath(path, routeName, methodName)
```

**Valid formats:**

| Format              | Example                   | Purpose                                                            |
| ------------------- | ------------------------- | ------------------------------------------------------------------ |
| Empty string        | `""`                      | Grouping/root routes                                               |
| Absolute            | `"/users"`, `"/api/v2"`   | Standard paths                                                     |
| Absolute with tilde | `"~/dashboard"`           | Override parent path                                               |
| Query-only          | `"?page"`, `"?q&limit"`   | Query parameter routes                                             |
| Relative segment    | `"profile"`, `"settings"` | Normalized to a `/`-child (`/profile`), appended to parent         |
| Parameterized       | `"/:id"`                  | Dynamic URL params                                                 |
| Splat               | `"/*path"`                | Catch-all params — binds only as the LAST segment of the assembled path; an earlier one matches empty and `buildPath` omits it |

**Rejected:**

| Rule                             | Example                         | Reason                                                                 |
| -------------------------------- | ------------------------------- | ---------------------------------------------------------------------- |
| Non-string                       | `null`, `123`                   | Type safety                                                            |
| Whitespace (`\s`)                | `"/users /list"`                | Any whitespace rejected                                                |
| Invalid path format              | `"a/b"`                         | Must match `/^([/?~]\|[^/]+$)/`                                        |
| Double slashes                   | `"//users"`                     | Malformed URLs                                                         |
| Optional modifier                | `"/:id?"`, `"/*rest?"`          | Optionality is expressed with sibling routes (`optional-removed`)      |
| Regex constraint                 | `"/:id<\d+>"`, `"/a>b"`         | `<`/`>` reserved; `decodeParams` throws `noMatch()` (`constraint-removed`) |
| Fused mid-segment marker         | `"/a:b"`, `"/x:id"`             | almost always a typo for `/a/:b`                                       |
| Duplicate param name             | `"/:id/:id"`, `"/:x/*x"`        | the second binding silently overwrites the first at match              |
| Non-ASCII static segment         | `"/café"`, `"/меню"`            | match compares statics raw and rejects non-ASCII input — never matches |
| Malformed query declaration      | `"/a?fil<ter"`                  | a query name carrying `<`/`>` never round-trips                        |

The gate reads one path, so it does not judge it against the ones above.
Registration does: `registerTree` refuses a route whose path leaves out a
`:param` bound by an ancestor or by the root path, so a `~` path repeats each
of them (`assertKeepsParamsAbove` in `path-matcher/registration/index.ts`). It
refuses two routes at one URL too: two that end on one node of the trie
(`assertFree` in `path-matcher/registration/trie.ts`), and a route under a splat
whose URL opens another one, which it learns from the finished trie
(`#assertOpens` in `path-matcher/SegmentMatcher.ts`).

### Validation Errors

A malformed route surfaces as `TypeError`. A duplicate, which
`validation/route-batch.ts` finds — a name in the tree or in the batch, a path at
one level — surfaces as a plain `Error`. Each head is built by the raiser. There
is no package-specific error-subclass hierarchy.

## Query Operations

### getSegmentsByName()

O(1) per level lookup using `ReadonlyMap`. Returns segment chain from root to target.

```typescript
getSegmentsByName(tree, "users.profile");
// → [usersNode, profileNode]

getSegmentsByName(tree, "nonexistent");
// → null
```

**Optimizations:**

- Single-segment names skip `split(".")` allocation
- Root with non-empty path included as first segment

### routeTreeToDefinitions()

Converts `RouteTree` back to `RouteDefinition[]`. Used by `cloneRouter()` for SSR.

- Reconstructs `~` prefix for absolute paths
- Recursively converts children
- Does NOT preserve custom fields (`canActivate`, `forwardTo`, etc.)

## Usage in @real-router/core

### Integration Points

```mermaid
graph TD
    subgraph core ["@real-router/core"]
        RN[RoutesNamespace]
        RS[routesStore]
        VAL["validation.ts (plugin door)"]
        GR[getRoutesApi]
        CR[cloneRouter]
    end

    subgraph rt [engine]
        CRT[createRouteTree]
        CM[createMatcher]
        VR[validateRoute]
        BPM2[buildParamMeta]
        PNQ[printsNoQueryKey]
        IAF[isAsyncFunction]
        RTD[routeTreeToDefinitions]
        NTD[nodeToDefinition]
    end

    RS -->|creates| CRT
    RS -->|creates| CM
    RS -->|converts| RTD
    VAL -->|re-exports| VR
    VAL -->|re-exports| BPM2
    VAL -->|re-exports| PNQ
    VAL -->|re-exports| IAF
    RS -->|calls| IAF
    RN -->|delegates to| CM
    CR -->|converts| RTD
    GR -->|converts| NTD
```

(Segment lookup / existence used elsewhere in core go through the **matcher methods** `matcher.getSegmentsByName` / `matcher.hasRoute`, not the standalone `operations/query.ts` export.)

The graph draws the data paths, not every importer; Core Imports, below, derives those.

### routesStore — Tree Lifecycle

```typescript
// Initial creation (in createRoutesStore)
const tree = createRouteTree(DEFAULT_ROUTE_NAME, rootPath, definitions);
const matcher = createMatcher(matcherOptions);
matcher.registerTree(tree);

// After route changes (in rebuildTreeInPlace)
const { tree, matcher } = rebuildTree(definitions, rootPath, matcherOptions);
// Both tree and matcher rebuilt together — always in sync
```

**Key invariant:** `tree` and `matcher` are always rebuilt as a pair. Never update one without the other.

### RoutesNamespace — Matcher Delegation

| Facade method                        | Delegates to                                      | route-tree API                          |
| ------------------------------------ | ------------------------------------------------- | --------------------------------------- |
| `matchPath(path)`                    | `matcher.match(path, declined?)`                  | `MatchResult` extraction                |
| `buildPath(route, params, search)`   | `matcher.buildPath(route, params, search, opts)`  | Path string building                    |
| `hasRoute(name)`                     | `matcher.hasRoute(name)`                          | Boolean check                           |
| `getUrlParams(name)`                 | `matcher.getSegmentsByName(name)`                 | `segment.paramMeta.urlParams` iteration |
| `buildStateResolved(name, params)`   | `matcher.getSegmentsByName()` + `getMetaByName()` | `RouteTreeState` construction           |
| `forwardState(name, params, search)` | `getSegmentsByName()`                             | Forward chain validation                |

### cloneRouter — Tree Serialization

```typescript
// api/cloneRouter.ts
const routes = routeTreeToDefinitions(sourceStore.tree);
const newRouter = new Router(routes, options, mergedDeps);
```

Tree is read synchronously — no concurrency concerns in single-threaded JS.

### Core Imports

Every import of the engine from core outside it:

```bash
rg -n 'from "(\.\./)+engine(/[^"]*)?"|from "\./engine(/[^"]*)?"' packages/core/src --glob '!engine/**'
```

Each goes through the barrel but one, and that one is type-only: `types/route-node-types.ts` imports `ArrayFormat`, `BooleanFormat`, `NullFormat` and `NumberFormat` from `search-params/types`, and the barrel exports none of the four.

## Performance Characteristics

### Build Time

| Operation         | Complexity | Notes                         |
| ----------------- | ---------- | ----------------------------- |
| Tree construction | O(n)       | Single-pass, n = total routes |
| Cache computation | O(n)       | One pass per node             |
| Freeze            | O(n)       | `Object.freeze()` per node    |

### Runtime

| Operation                 | Complexity  | Notes                  |
| ------------------------- | ----------- | ---------------------- |
| `match(path)`             | O(segments) | Segment Trie traversal |
| `buildPath(name, params)` | O(segments) | Path injection         |
| `getSegmentsByName(name)` | O(depth)    | Map.get() per level    |
| `hasRoute(name)`          | O(depth)    | Map.get() per level    |

### Memory Optimizations

- `nonAbsoluteChildren` — pre-filtered array: `route-utils` reads a node's non-absolute children without filtering
- `children` Map — O(1) vs O(n) array iteration
- `paramTypeMap` — cached classification, avoids recomputing per navigation
- Conditional spread in `createMatcher()` — avoids `undefined` properties (exactOptionalPropertyTypes)

## Potential Development

Ideas grouped by what they actually optimize. The hot path (`match` → `buildPath`) is determined by `path-matcher` (Segment Trie), not `route-tree` — so most ideas here affect **build/load time**, not runtime navigation speed.

### Build/Load Time Optimization

#### Incremental Tree Updates

Currently, any route change (`addRoute`, `removeRoute`) triggers a full `rebuildTree()` — O(n) rebuild of tree + matcher from scratch. For applications with frequent dynamic route registration this is the main bottleneck.

- **What it optimizes:** `addRoute`/`removeRoute` — from O(n) to O(1)
- **What it does NOT optimize:** `match()`/`buildPath()` — the matcher is identical after construction regardless of how it was built
- **Approach:** Insert/detach nodes in existing tree, register/deregister segments in trie incrementally
- **Challenge:** Maintaining immutability guarantees — would require copy-on-write or structural sharing
- **Trigger:** Applications with 500+ routes and frequent runtime `addRoute` calls

#### Async Route Loading

Lazy-loaded route subtrees (code splitting) to reduce initial bundle and speed up first `start()`.

- **What it optimizes:** Initial load time — smaller bundle, faster first `start()`
- **What it does NOT optimize:** Runtime navigation by already-loaded routes
- **Approach:** Placeholder node replaced with full subtree after async load
- **Challenge:** Matcher registration for not-yet-loaded routes, fallback matching, race conditions with concurrent navigations
- **Trigger:** Large SPAs with 100+ routes where most are not visited in a typical session

### Developer Experience

#### Route Tree Diffing

Tree diff algorithm — identify exactly which routes changed between two trees.

- **Impact:** DX only (development tooling, logging). No production performance effect
- **Approach:** Compare old and new `RouteTree`, produce delta (added/removed/changed nodes)
- **Challenge:** Deep comparison of frozen objects, handling renamed vs removed+added
- **Prerequisite:** `SegmentMatcher.patchTree(delta)` — incremental trie updates (see "Incremental Tree Updates" above). Without it, diffing has no consumer — full rebuild is needed regardless
- **Note:** HMR does NOT require diffing. `routesApi.replace()` solves HMR via full tree rebuild + state revalidation

#### Param value validation & typed params

The path grammar has no inline regex constraints (`:id<\d+>`) — `<` and `>` are
reserved in path segments. To restrict the values a URL may carry, throw
`noMatch()` from the `decodeParams` of every route whose URL carries the param:
the URL goes to a catch-all route or to no route. A match asks the decoder of the
matched route alone, so a parent's does not judge its children's URLs. The decoder
judges URLs alone; the params a caller hands `navigate()` are for a guard
(`canActivate`). The planned direction for typed/validated params is
**typed params** ("type as data"), not composable regex constraints.

### Likely Not Worth Investigating

#### Lazy Cache Computation

Compute `paramTypeMap` lazily (on first access) instead of eagerly for all nodes.

- **Why unlikely:** `computeCaches()` runs once at build time. For typical SPA (50-200 routes) this is microseconds. Lazy computation would add a "is computed?" check on every navigation — likely slower overall due to branch prediction overhead on the hot path
- **When it could matter:** Trees with 10,000+ routes where most are never matched (unlikely in practice)

## See Also

- [CLAUDE.md](CLAUDE.md) — Engine facade layer (route-tree) architecture, gotchas, and the folded-in `path-matcher` / `search-params` layers
- [INVARIANTS.md](INVARIANTS.md) — Property-based test invariants
- [../../CLAUDE.md](../../CLAUDE.md) — Core package architecture
- [../../../../ARCHITECTURE.md](../../../../ARCHITECTURE.md) — System-level architecture (repo root)
