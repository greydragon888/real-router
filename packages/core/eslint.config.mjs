// @ts-check

import eslintConfig from "../../eslint.config.mjs";

export default [
  ...eslintConfig,
  {
    files: ["tests/**/*.ts"],
    rules: {
      // Conflicts with @typescript-eslint/no-floating-promises which requires `void` prefix
      "sonarjs/void-use": "off",
      // `void bag.prop` reads a getter for its side effect — the read counters and
      // hostile bags count exactly these reads. The rule's autofix deletes the read,
      // and `hostile-bags-battery` then fails its own assertion.
      "@typescript-eslint/no-meaningless-void-operator": "off",
      // Tests use defensive optional chaining even when types guarantee non-null
      "@typescript-eslint/no-unnecessary-condition": "off",
      // Tests extensively use expect() inside try/catch blocks (468 occurrences)
      "vitest/no-conditional-expect": "off",
    },
  },

  // `Record<never, never>` is the FSM's "no payload map" default. TypeScript has no
  // spelling for an object type with no keys that does not resolve to `{}`, so the
  // rule would report every alternative too.
  {
    files: ["src/utils/fsm/**/*.ts", "tests/**/fsm/**/*.ts"],
    rules: {
      "@typescript-eslint/no-generated-empty-object-type": "off",
    },
  },

  // White-box guardrail:
  // FUNCTIONAL tests must exercise the PUBLIC API (@real-router/core, /api,
  // /utils, /validation) — never a relative `src/*` path. This structurally
  // prevents the mutation-shortcut regression class where a survived mutant was
  // killed by calling an internal function directly instead of strengthening the
  // public contract (which hides dead/unreachable code from the coverage gate).
  //
  // ⚑ One exemption, by NAME rather than by file: `getInternals` and
  // `RouterInternals` come from `src/internals`, which no subpath publishes.
  // A test that asks about the door itself, or reaches a member no
  // public surface carries, imports exactly those two names; every other export
  // of that module stays refused. That is why the rule below is a PAIR of regex
  // patterns — a gitignore-style negation cannot re-include a file whose parent
  // directory the first pattern excludes.
  //
  // Scope is deliberately `tests/functional/**/*.test.ts` ONLY. Other suites have
  // a legitimately different relationship with internals and are NOT constrained:
  //   - `tests/property/**` — generative tests of internal PURE functions
  //     (`nameToIDs`, etc.) are their whole purpose; this is the Stryker-invisible
  //     coverage the functional Stryker-mirrors lean on. They import from src by
  //     design.
  //   - `tests/stress/**` — reach the internals they measure directly.
  //   - `tests/helpers/**` — fixture infrastructure (`setStateMetaParams` builds
  //     meta-carrying State fixtures; there is no public "set meta" API).
  //   - `tests/benchmarks/**` — measure pure functions directly.
  //
  // The allowlist is EMPTY — every functional test exercises the public API.
  // The 7 once-suspected "unreachable" branches were all resolved: 5 were in fact
  // reachable publicly (matchSourceTrailingSlash via forwardTo, subscribe-leave's
  // L47 via a sync-listener stop(), transitionPath FAST PATH 1/3 via start() +
  // shouldUpdateNode(makeState), shouldUpdateNode itself), and the rest were
  // removed as dead defensive cruft from src (state `?? ""`, freezeStateInPlace
  // `!state`, reverseArray's order, assertLoggerConfig `config === null`).
  // If a future branch is GENUINELY unreachable through the public surface, add an
  // `ignores: [...]` entry here with a one-line justification of why.
  {
    files: ["tests/functional/**/*.test.ts"],
    // TEMPORARY blackbox exemptions (fsm + event-emitter + logger → core/src/utils).
    ignores: [
      // Folded-in utils primitives keep their own functional suites, which
      // import the module they OWN via a relative ../../../src/utils/* path
      // (frozen fsm copy + dissolved event-emitter + dissolved logger — the
      // per-router RouterLogger). To be rewritten onto a public surface later.
      "tests/functional/utils/**/*.test.ts",
      // Structural core-invariant test: it asserts the FSM engine core
      // ACTUALLY builds on (src/utils/fsm) exposes no forceState bypass, so
      // it must import FSM from src — the frozen standalone @real-router/fsm copy
      // would give this lock no mutation-discriminating power over the live code.
      "tests/functional/fsm-state-authority.test.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)src(/(?!internals$).*)?$",
              message:
                "White-box: functional tests must exercise the public API (@real-router/core, /api, /utils, /validation), not internal src/* paths. If a branch is genuinely unreachable via the public surface, add a documented KEEP-narrow exception to the eslint allowlist in packages/core/eslint.config.mjs.",
            },
            {
              regex: "(^|/)src/internals$",
              allowImportNames: ["getInternals", "RouterInternals"],
              message:
                "White-box: from src/internals a functional test imports the door alone — getInternals and RouterInternals — and nothing else of that module.",
            },
          ],
        },
      ],
    },
  },

  // ── Channel-correctness subsystem boundary ────────────────────────────────
  //    `src/channels/` owns the channel guard, one of core's always-on invariant
  //    guards (params is the path channel, search the query channel, the router
  //    moves nothing between them). It is a SUBSYSTEM, not a namespace method,
  //    because the rule has no owning module — it runs from the facade, from
  //    `internals`, from the `forwardState` seam, from the `decodeParams`
  //    boundary, from `updateRoute` and from four registration entry points.
  //    The rule used to live in two files both named `helpers.ts`, which is how
  //    an existence precondition landed on one half and not the other.
  //
  //    The boundary that keeps it one place: declared query names arrive as
  //    DATA (`readonly string[]`, or a `queryNamesOf` accessor), never as a
  //    matcher — the same inversion `src/pipeline` makes with its
  //    `RouteResolver` port. Reaching into a namespace or the engine from here
  //    would grow a SECOND derivation of the one registry that both classifies
  //    and prints, which is the drift this subsystem exists to end.
  {
    files: ["src/channels/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "**/namespaces",
                "**/namespaces/**",
                "**/engine",
                "**/engine/**",
                "**/pipeline",
                "**/pipeline/**",
                "**/internals",
                "**/Router",
              ],
              message:
                "Subsystem boundary: src/channels/ takes declared query names as DATA, never as a matcher/store. Importing a namespace, the engine or the pipeline here re-creates the second derivation of the one query registry — pass `readonly string[]` or a `queryNamesOf` accessor from the caller instead (see `RoutesNamespace/helpers.assertRouteDefaultChannelsFor`).",
            },
          ],
        },
      ],
    },
  },

  // ── `src/api/` is the TOP layer ────────────────────────────────────────────
  //    It holds the standalone doors the `@real-router/core/api` entry loads.
  //    A door reaches core through `getInternals`, and nothing else in `src/`
  //    imports from `api/` — so whatever a door and the facade both need lives
  //    below both, and the directory keeps meaning "the `/api` entry".
  //
  //    ⚠ Resolved paths, not specifier globs: `src/types/api.ts` shares the
  //    name and is not this layer, which a `**/api` pattern cannot tell apart.
  //    `basePath` is pinned to this file so the zone does not depend on the
  //    directory eslint is run from.
  {
    files: ["src/**/*.ts"],
    ignores: ["src/api/**"],
    rules: {
      "import-x/no-restricted-paths": [
        "error",
        {
          basePath: import.meta.dirname,
          zones: [
            {
              target: "./src",
              from: "./src/api",
              message:
                "Layer boundary: src/api/ holds the standalone doors the @real-router/core/api entry loads, and nothing else in src/ imports from it. Move what a door and the facade both need below both — `throwIfDisposed` in internals.ts is the precedent.",
            },
          ],
        },
      ],
    },
  },

  // ── Engine layer-boundary + white-box tiers (ported from the former
  //    packages/engine/eslint.config.mjs when the routing engine folded into
  //    core/src/engine). Globs re-scoped: src/ → src/engine/, tests/ →
  //    tests/engine/. §4 layer-import patterns match RELATIVE internal imports
  //    (unchanged by the fold, so no src/engine prefix); §5 whitebox patterns
  //    match the tests' src/engine paths, so they carry the src/engine/ prefix —
  //    §5a's facade tier now ALLOWS the src/engine barrel (functional tests can no
  //    longer import the standalone `engine` package) while still banning deeper.

  // §4 — search-params layer is a leaf: no sibling layer / engine root.
  {
    files: ["src/engine/search-params/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "**/path-matcher",
                "**/path-matcher/**",
                "**/createMatcher",
                "**/builder/**",
                "**/operations/**",
                "**/validation/**",
              ],
              message:
                "Layer boundary (§4): the search-params layer is a self-contained leaf — it must not import the path-matcher layer or the engine root. Query reaches the matcher via the DI seam, not a direct import.",
            },
          ],
        },
      ],
    },
  },
  // §4 — path-matcher layer is a leaf: no query layer / engine root.
  {
    files: ["src/engine/path-matcher/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "**/search-params",
                "**/search-params/**",
                "**/createMatcher",
                "**/builder/**",
                "**/operations/**",
                "**/validation/**",
              ],
              message:
                "Layer boundary (§4): the path-matcher layer is a self-contained leaf — search-params is wired via the DI seam, never imported directly, and the engine root must not be reached upward.",
            },
          ],
        },
      ],
    },
  },
  // §4 — route-tree root imports a layer ONLY through its barrel.
  {
    files: [
      "src/engine/*.ts",
      "src/engine/builder/**/*.ts",
      "src/engine/operations/**/*.ts",
      "src/engine/validation/**/*.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "**/path-matcher/*",
                "**/path-matcher/**",
                "**/search-params/*",
                "**/search-params/**",
              ],
              message:
                "Layer boundary (§4): import a layer only through its barrel (./path-matcher, ../search-params), never deep into its internals.",
            },
          ],
        },
      ],
    },
  },
  // §5 — facade tier: engine functional tests exercise the engine public API
  // (the src/engine barrel), never deeper internals.
  {
    files: ["tests/engine/functional/**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/src/engine/*", "**/src/engine/**"],
              message:
                "White-box (facade tier, §5): functional tests must exercise the engine public API via the src/engine barrel (createRouteTree, createMatcher, getSegmentsByName, routeTreeToDefinitions, validateRoute, + public types), not internal src/engine/* paths. A test of an internal pure function belongs in tests/engine/property/ (exempt).",
            },
          ],
        },
      ],
    },
  },
  // §5 — path-matcher layer unit tier: import the layer BARREL, never internals
  // or another layer. KEEP-narrow allowlist (documented in-file).
  {
    files: ["tests/engine/unit/path-matcher/**/*.test.ts"],
    ignores: [
      "tests/engine/unit/path-matcher/createSegmentNode.test.ts",
      "tests/engine/unit/path-matcher/percentEncoding.test.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "**/src/engine/path-matcher/*",
                "**/src/engine/path-matcher/**",
                "**/src/engine/search-params/**",
                "**/src/engine/builder/**",
                "**/src/engine/operations/**",
                "**/src/engine/validation/**",
                "**/src/engine/index",
                "**/src/engine/types",
                "**/src/engine/createMatcher",
              ],
              message:
                "White-box (path-matcher layer tier, §5): unit tests import the path-matcher layer BARREL (../../../src/engine/path-matcher), never its internal files or another layer. A KEEP-narrow exception goes in the allowlist; a test of a genuinely internal pure function belongs in tests/engine/property/path-matcher/ (exempt).",
            },
          ],
        },
      ],
    },
  },
  // §5 — search-params layer unit tier: import the layer BARREL. KEEP-narrow
  // allowlist (documented in-file).
  {
    files: ["tests/engine/unit/search-params/**/*.test.ts"],
    ignores: ["tests/engine/unit/search-params/makeOptions.singleton.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "**/src/engine/search-params/*",
                "**/src/engine/search-params/**",
                "**/src/engine/path-matcher/**",
                "**/src/engine/builder/**",
                "**/src/engine/operations/**",
                "**/src/engine/validation/**",
                "**/src/engine/index",
                "**/src/engine/types",
                "**/src/engine/createMatcher",
              ],
              message:
                "White-box (search-params layer tier, §5): unit tests import the search-params layer BARREL (../../../src/engine/search-params), never its internal files or another layer. A KEEP-narrow exception goes in the allowlist; a test of a genuinely internal pure function belongs in tests/engine/property/search-params/ (exempt).",
            },
          ],
        },
      ],
    },
  },
];
