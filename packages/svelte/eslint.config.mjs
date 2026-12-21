// @ts-check

// ============================================
// ESLint Configuration for svelte-real-router
// Extends root config, which lints `.svelte` and `.svelte.ts` (section 15.2).
// Only the package's own test rules below.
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
      "testing-library/no-node-access": "off",
    },
  },

  // ── White-box guard ────────────────────────────────────────────────────
  //    A functional test reaches the adapter the way a consumer does: through
  //    an entry of `@real-router/svelte` (`/ssr`), never a `src` path.
  //    `tests/helpers/**` is held too, `.svelte` helpers included, so a helper
  //    cannot carry an internal into a functional test. A branch no public
  //    path reaches is a dead-code finding, not a reason for a direct test.
  //    The other tiers (`integration`, `property`, `stress`) are out of scope.
  //    ⚠ One exception: the three option types of `RouterProvider`'s props,
  //    which no entry exports, from `src/dom-utils`. `ComponentProps<typeof
  //    RouterProvider>` would name them, but the typed rules read a `.svelte`
  //    component imported into a `.svelte` file as `any`.
  //    ⚠ The rule reads static imports and re-exports only: a path inside
  //    `import()` or `vi.mock(…)` passes it.
  {
    files: [
      "tests/functional/**/*.ts",
      "tests/helpers/**/*.ts",
      "tests/helpers/**/*.svelte",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)src(?!/dom-utils$)(/.*)?$",
              message:
                "White-box: functional tests import @real-router/svelte (or its /ssr entry), as a consumer does, not a src path. A branch unreachable through it is a dead-code finding; a genuine exception is a documented entry in packages/svelte/eslint.config.mjs.",
            },
            {
              regex: "(^|/)src/dom-utils$",
              allowImportNames: [
                "RouteAnnouncerOptions",
                "ScrollRestorationOptions",
                "ScrollSpyOptions",
              ],
              message:
                "White-box: from src/dom-utils a test takes only the option types of RouterProvider's props, which no entry of @real-router/svelte exports.",
            },
          ],
        },
      ],
    },
  },
);
