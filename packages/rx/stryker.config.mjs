/**
 * Stryker mutation testing configuration for rx
 *
 * Standalone config - does not extend base to avoid sandbox resolution issues.
 *
 * @type {import('@stryker-mutator/api/core').PartialStrykerOptions}
 */
export default {
  packageManager: "pnpm",
  testRunner: "vitest",
  checkers: ["typescript"],

  // Explicitly load plugins (required for pnpm strict node_modules)
  plugins: [
    "@stryker-mutator/vitest-runner",
    "@stryker-mutator/typescript-checker",
  ],

  // Mutate rx source files
  mutate: [
    "src/**/*.ts",
    "!src/index.ts", // Barrel export - skip
    "!src/types.ts", // Type definitions - skip
    "!src/operators/index.ts", // Operators barrel - skip
  ],

  // Vitest runner configuration
  vitest: {
    configFile: "vitest.stryker.config.mts",
    related: false, // Disable related test detection (barrel export issue)
  },

  // Coverage analysis - perTest for optimal mutation testing
  coverageAnalysis: "perTest",

  // Local tsconfig
  tsconfigFile: "tsconfig.json",

  // Mutation score thresholds (public package - moderate thresholds).
  // Note: stryker runs only the functional/integration `.test.ts` suite; the
  // property/stress suites are excluded by convention. Async/operator/lifecycle
  // depth lives there, so measure the real score on first run and tune.
  thresholds: {
    high: 90,
    low: 70,
    break: 60,
  },

  // Performance settings
  concurrency: 2, // 2 parallel processes
  timeoutMS: 10000, // 10s timeout
  timeoutFactor: 3, // 3x safety margin

  // Reporters
  reporters: ["progress", "clear-text", "html", "json", "dashboard"],
  // Stryker Dashboard upload (badge). API key via STRYKER_DASHBOARD_API_KEY env.
  // version "master" → badge tracks master; run mutation on master to publish.
  dashboard: {
    project: "github.com/greydragon888/real-router",
    version: "master",
    module: "rx",
  },
  htmlReporter: {
    fileName: "reports/mutation-report.html",
  },
  jsonReporter: {
    fileName: "reports/mutation-report.json",
  },

  // DO NOT exclude tests/ - they are needed in sandbox!
  ignorePatterns: [
    "dist",
    "coverage",
    "node_modules",
    ".turbo",
    ".vitest",
    ".vitest-cache",
    ".bench",
  ],

  // Incremental mode (cache results between runs)
  incremental: true,
  incrementalFile: ".stryker-tmp/incremental.json",

  // Clean temp dir between runs
  cleanTempDir: true,

  // Strict type checking for each mutant
  disableTypeChecks: false,

  // Fresh runner for each mutant
  maxTestRunnerReuse: 0,
};
