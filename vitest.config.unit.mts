import { readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

import { defineConfig, mergeConfig } from "vitest/config";
import { commonConfig } from "./vitest.config.common.mjs";

/**
 * The `src/<alias>` directories of the package being tested that are SYMLINKS
 * into `shared/`, as coverage-exclude globs.
 *
 * ⚠ Computed from the filesystem rather than listed: a directory is excluded
 * because it IS a symlink, so a package whose `src/<alias>` is a real directory
 * keeps it in its own report.
 *
 * Why exclude them at all: a package that links a shared dir reports it through
 * the dir's real path, which this exclusion does not touch. Its config adds an
 * `include` entry under `../../shared/<dir>/` and sets `allowExternal`: v8
 * names the files by their real path, outside the package root, and the entry
 * starts at the package root because Vitest globs `include` from there to report
 * a file no test loads. Its thresholds hold `src/**` alone, and
 * `scripts/shared-coverage.mjs`, the `test` task of the `shared` workspace,
 * sums every consumer's report of a dir and requires each statement, branch and
 * function to be taken by one of them. Without this exclusion a root-relative
 * `src/**` include walks into the symlink and reports the dir a second time,
 * inside the package's own threshold (`navigation-plugin`: 268 statements → 687
 * at 39 %). `lint:coverage-scope` holds that every consumer measures its dir.
 */
function symlinkedSharedDirs(): string[] {
  const src = join(process.cwd(), "src");

  if (!existsSync(src)) return [];

  return readdirSync(src, { withFileTypes: true })
    .filter((entry) => entry.isSymbolicLink())
    .map((entry) => `src/${entry.name}/**`);
}

/**
 * Refuses a test file under `tests/unit` of the package being tested: the
 * `include` list below names no `tests/unit`, so the file would never run.
 */
function refuseUnitTests(): void {
  const unit = join(process.cwd(), "tests", "unit");

  if (!existsSync(unit)) return;

  const stray = readdirSync(unit, { recursive: true, encoding: "utf8" }).filter(
    (file) => /\.test\.tsx?$/.test(file),
  );

  if (stray.length > 0) {
    throw new Error(
      `${unit}: no include glob reaches tests/unit, so ${stray.join(", ")} would never run — move the files to tests/functional`,
    );
  }
}

refuseUnitTests();

/**
 * Vitest configuration for unit and integration tests
 *
 * Extends common config with:
 * - Code coverage enabled (100% thresholds)
 * - Includes functional, performance, and integration tests
 * - Excludes property-based tests
 * - Default test timeout (30s)
 * - 4 workers for parallelism
 *
 * @see https://vitest.dev/config/
 */
export default mergeConfig(
  commonConfig,
  defineConfig({
    test: {
      /**
       * Coverage configuration
       * Enabled with strict 100% thresholds (real-router standard)
       */
      coverage: {
        enabled: true,
        provider: "v8",
        reporter: [
          ["text", { skipFull: true }],
          "json",
          "json-summary",
          "lcov",
          "lcovonly",
        ],
        reportsDirectory: "./coverage",
        clean: true,
        // ⚠ Root-RELATIVE, and that is load-bearing rather than tidy. Every
        // package runs `vitest` from its own directory, so the coverage root is
        // `packages/<pkg>` and the real paths are `src/**`. A `packages/*/src/**`
        // glob only ever matched them through Vitest 4's loose "contains"
        // matching; Vitest 5 matches strictly against the root, where it matches
        // NOTHING — measured, 16 packages dropped to 0/0 with the 100 % thresholds
        // passing vacuously and `lcov.info` empty at 0 bytes.
        include: ["src/**/*.ts", "src/**/*.tsx"],
        // By the ROLE of a file, never by its name: tests and their support
        // files, configs, declarations, build and tool output, dependencies,
        // and the symlinks into `shared/`, which a consumer reports by the real
        // path. What a file is called — `index.ts`, `constants.ts`, `types.ts` —
        // leaves nothing out.
        exclude: [
          ...symlinkedSharedDirs(),
          "**/node_modules/**",
          "**/dist/**",
          "**/coverage/**",
          "**/.stryker-tmp/**",
          "**/tests/**",
          "**/*.config.*",
          "**/*.d.ts",
          "**/*.test.{ts,tsx}",
          "**/*.spec.{ts,tsx}",
          "**/__mocks__/**",
          "**/__fixtures__/**",
        ],
        thresholds: {
          statements: 100,
          branches: 100,
          functions: 100,
          lines: 100,
        },
      },

      /**
       * Reporter configuration
       */
      reporters: process.env.CI ? ["dot", "github-actions"] : ["dot"],

      /**
       * Test filtering
       * Include functional, performance, and integration tests
       * Exclude property-based tests (they run separately)
       */
      include: [
        "**/tests/functional/**/*.test.ts?(x)",
        "**/tests/performance/**/*.test.ts?(x)",
        "**/tests/integration/**/*.test.ts?(x)",
      ],
      exclude: [
        "node_modules",
        "dist",
        ".idea",
        ".git",
        ".cache",
        "coverage",
        "**/tests/property/**/*.properties.{ts,tsx}",
        "**/tests/benchmarks/**/*.bench.{ts,tsx}",
      ],

      /**
       * Test tags
       * @see https://vitest.dev/guide/filtering#test-tags
       */
      tags: [
        {
          name: "slow",
          description: "Тесты >5с (navigation stress, concurrent guards)",
          timeout: 60_000,
        },
        {
          name: "performance",
          description: "Тесты производительности navigate(), matchPath()",
          timeout: 60_000,
        },
        {
          name: "flaky",
          description: "Нестабильные тесты в CI",
          retry: process.env.CI ? 3 : 0,
          timeout: 30_000,
          priority: 1,
        },
      ],

      /**
       * Timeout configuration
       * Reduced from 240000ms to 30000ms for faster feedback
       */
      testTimeout: 30000,
      hookTimeout: 30000,

      /**
       * Pool configuration
       * Use threads pool for better performance with async tests
       * Limit parallelism to prevent memory exhaustion
       */
      pool: "threads",
      maxWorkers: 4,
    },
  }),
);
