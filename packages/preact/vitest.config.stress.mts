import { fileURLToPath } from "node:url";

import { mergeConfig, defineConfig } from "vitest/config";
import { commonConfig } from "../../vitest.config.common.mjs";

export default mergeConfig(
  commonConfig,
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
