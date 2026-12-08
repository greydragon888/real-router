import { mergeConfig, defineConfig } from "vitest/config";
import { commonConfig } from "../../vitest.config.common.mjs";

export default mergeConfig(
  commonConfig,
  defineConfig({
    test: {
      environment: "node",
      include: [
        "./tests/stress/**/*.stress.ts",
        "./tests/engine/stress/**/*.stress.ts",
      ],
      setupFiles: ["./tests/setup.ts"],
      coverage: { enabled: false },
      pool: "forks",
      // --expose-gc enables global.gc() for heap measurements; --single-threaded
      // keeps V8 background tasks off, so a heap reading repeats from run to run
      execArgv: ["--expose-gc", "--single-threaded"],
      maxWorkers: 2,
      testTimeout: 60000,
      hookTimeout: 15000,
    },
  }),
);
