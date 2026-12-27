import angular, {
  type AnalogIntegrationPlugin,
} from "@analogjs/vite-plugin-angular";
import { mergeConfig, defineConfig } from "vitest/config";

import { commonConfig } from "../../vitest.config.common.mjs";
import unitConfig from "../../vitest.config.unit.mjs";

// AOT-transform scope = the MINIMUM that needs the Angular compiler: the
// fixtures themselves (inline @Component hosts) plus the components/directives
// they exercise (whose contentChildren()/input() initializer APIs only register
// under a compiler transform). Everything else — dependency src
// (core/sources/…, which the plugin would export-mangle) AND this package's
// plain TS (providers, functions, dom-utils) — keeps the default esbuild
// pipeline. Plain TS matters for coverage, not just safety: the Angular emit
// maps function positions differently than esbuild, so every file it compiles
// DOUBLES its function entries in the merged jit+aot coverage report (measured
// 2026-07-18: a package-wide filter collapsed the functions metric
// 98.18% → 87.19% while statements stayed green). Keeping the AOT emit down to
// the files the fixtures actually assert on confines that duplication to code
// the fixtures fully execute.
//
// `angular()` takes no filter option: it reads one from the `analog.setup()`
// hook of a plugin in the same chain — this one, listed after it in the aot
// project below.
const aotScope: AnalogIntegrationPlugin = {
  name: "real-router:aot-scope",
  analog: {
    setup(ctx) {
      ctx.registerTransformFilter(
        (_code, id) =>
          id.includes("/packages/angular/tests/aot/") ||
          id.includes("/packages/angular/src/components/RouteView.ts") ||
          id.includes("/packages/angular/src/directives/"),
      );
    },
  },
};

// workaround: revisit:2027-06-14
// Two-project layout:
//
//   - "jit" — the pre-existing suite, transpiled by esbuild exactly as before.
//     Signal-based initializer APIs (`contentChildren()`, `input()`) are NOT
//     registered without a compiler transform, so `contentChildren` queries
//     stay empty there (the documented JIT ceiling, CLAUDE.md "Coverage
//     Ceiling").
//   - "aot" — ONLY `tests/aot/**`, compiled by @analogjs/vite-plugin-angular
//     (full Ivy AOT), where those queries populate for real. Hosts the
//     RouteView fallback/duplicate-marker fixtures that are structurally
//     unreachable under JIT.
//
// Coverage is a ROOT-only option: one run → one merged report across both
// projects, so AOT-only hits count toward the thresholds below. That merge is
// the load-bearing property — a separate `test:aot` config would produce a
// separate report and the `v8 ignore` in RouteView.ts could never be removed.
const config = mergeConfig(
  unitConfig,
  defineConfig({
    test: {
      projects: [
        {
          // Inherits the merged root config: workspace src aliases,
          // globals/mocks/pool settings.
          extends: true,
          test: {
            name: "jit",
            environment: "jsdom",
            include: ["./tests/**/*.test.ts"],
            exclude: ["./tests/aot/**"],
            setupFiles: "./tests/setup.ts",
          },
        },
        {
          // Hand-rolled config — `extends: false`: the analog plugin must be
          // FIRST in the plugin chain, and inheriting the root would put any
          // plugin the root config declares ahead of it. Inheriting is the
          // default for an inline project.
          extends: false,
          plugins: [
            angular({
              tsconfig: new URL("./tsconfig.spec.aot.json", import.meta.url)
                .pathname,
              // Type-checking is the package's own tsc gate; skipping it here
              // keeps the AOT program fast.
              disableTypeChecking: true,
              // The plugin turns its JIT emit on under Vitest unless told
              // otherwise, and the tests pass on either emit.
              jit: false,
            }),
            aotScope,
          ],
          // Same workspace src aliases as every other suite (coverage runs
          // against src). Read off the exported common config rather than
          // re-deriving them.
          resolve: { alias: commonConfig.resolve?.alias ?? {} },
          // The analog plugin disables vite's built-in esbuild transform
          // unless the user config sets one (`config.esbuild ?? false` in its
          // config hook). With the narrow transformFilter above, every .ts
          // OUTSIDE the AOT scope (providers, dom-utils, dependency src)
          // still needs that esbuild pass — without this line they reach the
          // module runner as raw TS and rollup fails on `import type`.
          esbuild: {},
          // Never share the transform cache with the jit project — the same
          // .ts files compile to different outputs (esbuild vs Angular AOT).
          cacheDir: "./.vitest-aot",
          test: {
            name: "aot",
            environment: "jsdom",
            globals: true,
            pool: "threads",
            // Projects of one run share a worker budget: Vitest refuses two
            // that differ in it unless `sequence.groupOrder` splits them.
            maxWorkers: unitConfig.test?.maxWorkers,
            include: ["./tests/aot/**/*.test.ts"],
            // The common config's setup file runs first here too — it holds
            // every cell to the read budget. Read off the exported config, as
            // the aliases above are, since this project inherits nothing.
            setupFiles: [
              ...[commonConfig.test?.setupFiles ?? []].flat(),
              "./tests/aot/setup.ts",
            ],
          },
        },
      ],
    },
  }),
);

// Own code is `src/**`, which the thresholds hold. The report also takes
// shared/dom-utils, which this package links, ungated here: the gate of
// shared/ sums every consumer's report of it (vitest.config.unit.mts).
//
// What keeps the `src/**` floors below 100: the dual-tested files (RouteView,
// RealLink, RealLinkActive) reach the merged report twice. The jit (esbuild)
// copy maps every statement, the paths only AOT runs among them, and those stay
// untaken; the aot (Angular) copy maps few statements and does not hold those
// lines, so it cannot show them run — the aot tests assert what the paths
// produce. Compiling these files with the Angular compiler in the jit project
// too only makes the jit copy as coarse. The floors are measured and locked to
// catch regressions. Each file of the server's start and the browser's
// provider holds 100 on its own: the floors are the package's sum, which one
// file's untaken branch moves by less than a point.
config.test.coverage.allowExternal = true;
config.test.coverage.include = [
  ...config.test.coverage.include,
  "../../shared/dom-utils/**/*.ts",
];
config.test.coverage.thresholds = {
  "src/**": { statements: 96, branches: 86, functions: 98, lines: 97 },
  "src/ssr/{functions/startServerRouter,functions/provideClientRouter,internal/handoff}.ts":
    {
      statements: 100,
      branches: 100,
      functions: 100,
      lines: 100,
      perFile: true,
    },
};

export default config;
