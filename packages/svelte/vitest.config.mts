import { mergeConfig, defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import unitConfig from "../../vitest.config.unit.mjs";

const config = mergeConfig(
  unitConfig,
  defineConfig({
    plugins: [svelte()],
    resolve: {
      conditions: ["browser"],
    },
    test: {
      environment: "jsdom",
      include: ["./tests/**/*.test.ts"],
      setupFiles: "./tests/setup.ts",
    },
  }),
);

// Own code is `src/**`, which the thresholds hold. The report also takes
// shared/dom-utils, which this package links, ungated here: the gate of
// shared/ sums every consumer's report of it (vitest.config.unit.mts).
//
// workaround: revisit:2027-06-14
// One branch of `src/**` no test reaches: the `?? ''` the compiler writes
// around the text interpolation `{state.error.message}` in Lazy.svelte, which
// only an Error without a message would take. The other metrics hold 100.
config.test.coverage.allowExternal = true;
config.test.coverage.include = [
  ...config.test.coverage.include,
  "src/**/*.{ts,svelte,svelte.ts}",
  "../../shared/dom-utils/**/*.ts",
];
config.test.coverage.thresholds = {
  "src/**": { statements: 100, branches: 99, functions: 100, lines: 100 },
};

export default config;
