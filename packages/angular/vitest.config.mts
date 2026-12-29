import angular, {
  type AnalogIntegrationPlugin,
} from "@analogjs/vite-plugin-angular";
import { mergeConfig, defineConfig } from "vitest/config";

import { commonConfig } from "../../vitest.config.common.mjs";
import unitConfig from "../../vitest.config.unit.mjs";

// What the Angular compiler compiles in the aot project: the fixtures (inline
// @Component hosts) and the components and directives they exercise, whose
// contentChildren()/input() initializer APIs only register under a compiler
// transform. Everything else — dependency src (core/sources/…, which the plugin
// would export-mangle) and this package's plain TS (providers, functions,
// dom-utils) — keeps Vite's own transform. The merged report can count a
// conditional or logical expression of a file listed here twice, once per
// project, so the list stays as short as the fixtures allow.
const AOT_SCOPE = [
  "/packages/angular/tests/aot/",
  "/packages/angular/src/components/RouteView.ts",
  "/packages/angular/src/directives/",
];

// `angular()` takes no filter option: it reads one from the `analog.setup()`
// hook of a plugin in the same chain — this one, listed after it in the aot
// project below.
const aotScope: AnalogIntegrationPlugin = {
  name: "real-router:aot-scope",
  analog: {
    setup(ctx) {
      ctx.registerTransformFilter((_code, id) =>
        AOT_SCOPE.some((path) => id.includes(path)),
      );
    },
  },
};

// workaround: revisit:2027-06-14
// Two-project layout:
//
//   - "jit" — the pre-existing suite, transpiled by Vite itself.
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
          // The analog plugin turns Vite's own transform off unless the config
          // sets it, and every .ts outside AOT_SCOPE needs it: without this
          // option they reach the module runner as TypeScript.
          // ⚠ AOT_SCOPE stays out of it. The Angular compiler reads those files
          // from disk, so behind a pass of Oxc its source map is taken for a map
          // of that pass's output, and their coverage lands on wrong lines.
          oxc: { exclude: AOT_SCOPE.map((path) => new RegExp(path)) },
          // Never share the transform cache with the jit project — the same
          // .ts files compile to different outputs (Oxc vs Angular AOT).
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
// What keeps two `src/**` floors below 100 is in RouteView. The report joins the
// jit and the aot copy of a file by source position, and the copies end the
// conditional expression of `matchEntries` at different columns, so the jit one,
// which no jit test can run, stays beside the aot one. And the Angular compiler
// adds three functions for TestBed, `forwardRef(() => RouteMatch)` and two like
// it, which only an override of RouteView calls. The floors are measured and
// locked to catch regressions. Each file of the server's start and the browser's
// provider holds 100 on its own: the floors are the package's sum, which one
// file's untaken branch moves by less than a point.
config.test.coverage.allowExternal = true;
config.test.coverage.include = [
  ...config.test.coverage.include,
  "../../shared/dom-utils/**/*.ts",
];
config.test.coverage.thresholds = {
  "src/**": { statements: 100, branches: 99, functions: 98, lines: 100 },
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
