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
      // One source serves both majors of the peer range, so the suite runs on
      // each. `tests/functional/peer-range.test.ts` holds which.
      projects: [
        { extends: true, test: { name: "preact 11" } },
        {
          extends: true,
          resolve: {
            alias: { preact: "preact-10" },
            // From this package, whichever module asks: the two inlined below do
            // not depend on it. Here is also where knip sees it used: it does not
            // read an alias.
            dedupe: ["preact-10"],
          },
          test: {
            name: "preact 10",
            // The alias reaches only what Vite transforms, and both import
            // `preact` themselves.
            server: {
              deps: {
                inline: ["@testing-library/preact", "preact-render-to-string"],
              },
            },
          },
        },
      ],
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
