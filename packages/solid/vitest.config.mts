import { mergeConfig, defineConfig } from "vitest/config";
import solidPlugin from "@solidjs/vite-plugin";
import unitConfig from "../../vitest.config.unit.mjs";

const config = mergeConfig(
  unitConfig,
  defineConfig({
    // Hot reload off: by default the plugin appends solid-refresh's
    // `if (import.meta.hot)` block to every module — dev-server code the
    // package does not ship — and coverage counts its untaken side.
    plugins: [solidPlugin({ refresh: false })],
    test: {
      environment: "jsdom",
      include: ["./tests/**/*.test.ts?(x)"],
      setupFiles: "./tests/setup.ts",
    },
    resolve: {
      // "development" needed for solid-js dev mode exports.
      conditions: ["development", "browser"],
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
