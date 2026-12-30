import { fileURLToPath } from "node:url";

import { mergeConfig, defineConfig } from "vitest/config";
import unitConfig from "../../vitest.config.unit.mjs";

/**
 * Vitest configuration for preact-real-router package
 * Extends root unit config with jsdom environment for Preact testing
 */
const config = mergeConfig(
  unitConfig,
  defineConfig({
    resolve: {
      // The tests unmount inside `act`: the reason is in the file.
      alias: [
        {
          find: new RegExp("^@testing-library/preact$"),
          replacement: fileURLToPath(
            new URL("./tests/helpers/testing-library.ts", import.meta.url),
          ),
        },
      ],
    },
    test: {
      environment: "jsdom",
      include: ["./tests/**/*.test.ts?(x)"],
      setupFiles: "./tests/setup.ts",
    },
  }),
);

// Own code is `src/**`, which the thresholds hold. The report also takes
// shared/dom-utils, which this package links, ungated here: the gate of
// shared/ sums every consumer's report of it (vitest.config.unit.mts).
config.test.coverage.allowExternal = true;
config.test.coverage.include = [
  ...config.test.coverage.include,
  "../../shared/dom-utils/**/*.ts",
];
config.test.coverage.thresholds = {
  "src/**": { statements: 100, branches: 100, functions: 100, lines: 100 },
};

export default config;
