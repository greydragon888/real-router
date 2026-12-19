// @ts-check

// ============================================
// ESLint Configuration for solid-real-router
// Extends root config. Only Solid-specific rules below.
// eslint-plugin-solid not added — project dormant, not needed for 804 LOC.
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
    files: ["**/*.test.tsx"],
    ...testingLibraryPlugin.configs["flat/dom"],
    rules: {
      ...testingLibraryPlugin.configs["flat/dom"].rules,
      "testing-library/no-node-access": "warn",
    },
  },

  // ── White-box guard ────────────────────────────────────────────────────
  //    A functional test reaches the adapter the way a consumer does: through
  //    `@real-router/solid` or `@real-router/solid/ssr`, never a `src` path.
  //    `tests/helpers/**` is held too, so a helper cannot carry an internal
  //    into a functional test. A branch no public path reaches is a dead-code
  //    finding, not a reason for a direct test. `tests/property/**` and
  //    `tests/stress/**` import `src` by design and are out of scope. The
  //    allowlist is EMPTY; a genuine exception is an `ignores` entry here with
  //    its reason.
  //    ⚠ The rule reads static imports and re-exports only: a path inside
  //    `import()` or `vi.mock(…)` passes it.
  {
    files: ["tests/functional/**/*.{ts,tsx}", "tests/helpers/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)src(/.*)?$",
              message:
                "White-box: functional tests import @real-router/solid (or /ssr), as a consumer does, not a src path. A branch unreachable through it is a dead-code finding; a genuine exception is a documented `ignores` entry in packages/solid/eslint.config.mjs.",
            },
          ],
        },
      ],
    },
  },
);
