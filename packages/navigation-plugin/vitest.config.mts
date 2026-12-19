import { mergeConfig, defineProject } from "vitest/config";
import unitConfig from "../../vitest.config.unit.mjs";

/**
 * Vitest configuration for navigation-plugin package
 * Extends root unit config with jsdom environment for browser API testing
 */
const config = mergeConfig(
  unitConfig,
  defineProject({
    test: {
      environment: "jsdom",
      setupFiles: "./tests/setup.ts",
    },
  }),
);

// Own code is `src/**`, which the thresholds hold. The report also takes
// shared/browser-env, which this package links, ungated here: the gate of
// shared/ sums every consumer's report of it (vitest.config.unit.mts).
config.test.coverage.allowExternal = true;
config.test.coverage.include = [
  ...config.test.coverage.include,
  "../../shared/browser-env/**/*.ts",
];
config.test.coverage.thresholds = {
  "src/**": { statements: 100, branches: 100, functions: 100, lines: 100 },
};

export default config;
