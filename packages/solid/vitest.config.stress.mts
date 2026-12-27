import { mergeConfig, defineConfig } from "vitest/config";
import { commonConfig } from "../../vitest.config.common.mjs";
import solidPlugin from "@solidjs/vite-plugin";

export default mergeConfig(
  commonConfig,
  defineConfig({
    plugins: [solidPlugin({ refresh: false })],
    test: {
      environment: "jsdom",
      include: ["./tests/stress/**/*.stress.tsx"],
      setupFiles: "./tests/setup.ts",
      coverage: { enabled: false },
      pool: "forks",
      execArgv: ["--expose-gc", "--single-threaded"],
      maxWorkers: 2,
      testTimeout: 60000,
      hookTimeout: 15000,
    },
  }),
);
