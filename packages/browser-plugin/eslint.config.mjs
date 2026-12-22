// @ts-check

import eslintConfig from "../../eslint.config.mjs";

export default [
  ...eslintConfig,

  // ── White-box guard ────────────────────────────────────────────────────
  //    A functional test reaches the plugin the way a consumer does: through
  //    `@real-router/browser-plugin`, never a `src` path — `src/browser-env`
  //    included, which is this package's code like the rest of `src`.
  //    `tests/helpers/**` is held too, so a helper cannot carry an internal
  //    into a functional test. A branch no public path reaches is a dead-code
  //    finding, not a reason for a direct test. `tests/property/**` and
  //    `tests/stress/**` import `src` by design and are out of scope. The
  //    allowlist is EMPTY; a genuine exception is an `ignores` entry here with
  //    its reason.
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
                "White-box: functional tests import @real-router/browser-plugin, as a consumer does, not a src path. A branch unreachable through it is a dead-code finding; a genuine exception is a documented `ignores` entry in packages/browser-plugin/eslint.config.mjs.",
            },
          ],
        },
      ],
    },
  },
];
