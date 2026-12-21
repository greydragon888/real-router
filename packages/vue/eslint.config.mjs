// @ts-check

// ============================================
// ESLint Configuration for vue-real-router
// Extends root config. Only Vue-specific rules below.
// All files are .ts (no .vue SFC) — eslint-plugin-vue not needed.
// ============================================

import eslintConfig from "../../eslint.config.mjs";
import tsEslint from "typescript-eslint";
import testingLibraryPlugin from "eslint-plugin-testing-library";

export default tsEslint.config(
  ...eslintConfig,

  // ============================================
  // TESTING LIBRARY — DOM variant
  // ============================================
  {
    files: ["**/*.test.ts"],
    ...testingLibraryPlugin.configs["flat/dom"],
    rules: {
      ...testingLibraryPlugin.configs["flat/dom"].rules,
      "testing-library/no-node-access": "warn",
    },
  },

  // ── White-box guard ────────────────────────────────────────────────────
  //    A functional test reaches the adapter the way a consumer does: through
  //    an entry of `@real-router/vue` (`/ssr`), never a `src` path.
  //    `tests/helpers/**` is held too, so a helper cannot carry an internal
  //    into a functional test. A branch no public path reaches is a dead-code
  //    finding, not a reason for a direct test. The other tiers
  //    (`integration`, `property`, `stress`) are out of scope. A genuine
  //    exception is an `ignores` entry here with its reason.
  //    ⚠ The rule reads static imports and re-exports only: a path inside
  //    `import()` or `vi.mock(…)` passes it.
  {
    files: ["tests/functional/**/*.ts", "tests/helpers/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)src(/.*)?$",
              message:
                "White-box: functional tests import @real-router/vue (or its /ssr entry), as a consumer does, not a src path. A branch unreachable through it is a dead-code finding; a genuine exception is a documented `ignores` entry in packages/vue/eslint.config.mjs.",
            },
          ],
        },
      ],
    },
  },
);
