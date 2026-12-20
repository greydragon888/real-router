// @ts-check

// ============================================
// ESLint Configuration for react-real-router
// Extends root config. Only React-specific rules below.
// ============================================

import eslintConfig from "../../eslint.config.mjs";
import tsEslint from "typescript-eslint";
import eslintReact from "@eslint-react/eslint-plugin";
import testingLibraryPlugin from "eslint-plugin-testing-library";

export default tsEslint.config(
  ...eslintConfig,

  // ============================================
  // @eslint-react v5 — recommended-type-checked (all-in-one)
  // Includes rules-of-hooks, exhaustive-deps, static-components,
  // and web-api-no-leaked-{fetch,event-listener,timeout,interval,resize-observer}.
  // ============================================
  {
    ...eslintReact.configs["recommended-type-checked"],
    files: ["**/*.tsx"],
    rules: {
      ...eslintReact.configs["recommended-type-checked"].rules,
      "@eslint-react/no-use-context": "off",
      "@eslint-react/no-context-provider": "off",
      // Experimental rules (useful for library code)
      "@eslint-react/immutability": "warn",
      "@eslint-react/refs": "warn",
    },
  },

  // ============================================
  // TEST OVERRIDES — tests use intentional anti-patterns
  // ============================================
  {
    files: ["tests/**/*.tsx"],
    rules: {
      "@eslint-react/exhaustive-deps": "off",
      "@eslint-react/use-state": "off",
      "@eslint-react/immutability": "off",
      "@eslint-react/refs": "off",
    },
  },

  // ============================================
  // TESTING LIBRARY — React variant
  // ============================================
  {
    files: ["**/*.test.tsx", "**/*.stress.tsx"],
    ...testingLibraryPlugin.configs["flat/react"],
    rules: {
      ...testingLibraryPlugin.configs["flat/react"].rules,
      "testing-library/prefer-user-event-setup": "warn",
      "testing-library/no-node-access": "warn",
    },
  },

  // ============================================
  // STRESS TEST OVERRIDES
  // ============================================
  {
    files: ["tests/**/*.stress.tsx"],
    rules: {
      "import-x/no-extraneous-dependencies": "off",
      "testing-library/no-manual-cleanup": "off",
      "testing-library/render-result-naming-convention": "off",
      "testing-library/prefer-screen-queries": "off",
      "testing-library/no-container": "off",
      "testing-library/no-node-access": "off",
      "testing-library/no-unnecessary-act": "off",
      "@eslint-react/no-nested-component-definitions": "off",
      "@eslint-react/no-array-index-key": "off",
      "@eslint-react/static-components": "off",
    },
  },

  // ============================================
  // A11Y TEST OVERRIDES
  // ============================================
  {
    files: ["tests/**/*.a11y.test.tsx"],
    rules: { "testing-library/no-node-access": "off" },
  },

  // ── White-box guard ────────────────────────────────────────────────────
  //    A functional test reaches the adapter the way a consumer does: through
  //    an entry of `@real-router/react` (`/ssr`, `/legacy`, `/legacy/ssr`,
  //    `/ink`), never a `src` path. `tests/helpers/**` is held too, so a helper
  //    cannot carry an internal into a functional test. A branch no public path
  //    reaches is a dead-code finding, not a reason for a direct test. The
  //    other tiers (`integration`, `performance`, `property`, `stress`) are out
  //    of scope. A genuine exception is an `ignores` entry here with its reason.
  //    ⚠ The rule reads static imports and re-exports only: a path inside
  //    `import()` or `vi.mock(…)` passes it.
  {
    files: ["tests/functional/**/*.{ts,tsx}", "tests/helpers/**/*.{ts,tsx}"],
    ignores: [
      // Imports the RSC entry, `src/index.react-server.ts`, by its path: the
      // package name reaches that file only under the `react-server`
      // condition, and the vitest alias maps `@real-router/react` to
      // `src/index.ts`. The file it imports is an entry, not an internal.
      "tests/functional/react-server-entry.test.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)src(/.*)?$",
              message:
                "White-box: functional tests import @real-router/react (or a subpath entry), as a consumer does, not a src path. A branch unreachable through it is a dead-code finding; a genuine exception is a documented `ignores` entry in packages/react/eslint.config.mjs.",
            },
          ],
        },
      ],
    },
  },
);
