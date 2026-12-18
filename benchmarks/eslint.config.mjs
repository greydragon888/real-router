// @ts-check

// ============================================
// ESLint Configuration for router-benchmarks
// Extends root config with benchmark-specific overrides
// ============================================

import eslintConfig, { withComponentFiles } from "../eslint.config.mjs";
import tsEslint from "typescript-eslint";

export default tsEslint.config(
  ...eslintConfig,

  {
    files: ["*.mjs", "*.js"],
    extends: [tsEslint.configs.disableTypeChecked],
  },

  // The apps' components (`.svelte`) take the same relaxations as their `.ts`.
  ...withComponentFiles([
    {
      // ⚠ The measured program. `adapter-bench/apps` build the bundles CodSpeed
      // measures. A fix here must leave the built bundle byte-identical, or the
      // results stop describing the code. Each rule below reports code in the
      // apps that only a change to that program would satisfy — hoisting a
      // closure, dropping a guard, reordering class fields — so it is off here.
      files: ["adapter-bench/apps/**/*.{ts,tsx}"],
      rules: {
        "unicorn/consistent-function-scoping": "off",
        "@typescript-eslint/no-unnecessary-condition": "off",
        "@typescript-eslint/member-ordering": "off",
      },
    },

    {
      // `adapter-bench` builds with `minify: false`, so writing `params["id"]`
      // as `params.id` changes the bundle text.
      files: ["adapter-bench/apps/**/*.{ts,tsx}"],
      rules: {
        "@typescript-eslint/dot-notation": "off",
        // Typing a route param as `string` makes `String(param)` redundant, and
        // removing that call changed five of the six adapter bundles.
        "@typescript-eslint/no-base-to-string": "off",
      },
    },
  ]),

  {
    // The CodSpeed benches run under tsx, not from a bundle, so no build can
    // prove a fix inert — and even `void` adds an instruction to the measured
    // function.
    files: ["adapter-bench/benches/**/*.mts"],
    rules: {
      "@typescript-eslint/no-floating-promises": "off",
      // `../dist/<fw>/app.mjs` exists only after `prebuild:adapter`.
      "import-x/no-unresolved": "off",
    },
  },

  {
    // These entries import `./packages/*/src`, a tree `git archive` materialises
    // at bundle time, so it is absent by construction.
    files: ["seam-rig/entry-*.ts"],
    rules: { "import-x/no-unresolved": "off" },
  },
);
