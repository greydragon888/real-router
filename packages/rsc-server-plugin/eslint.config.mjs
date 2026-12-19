// @ts-check

import eslintConfig from "../../eslint.config.mjs";

export default [
  ...eslintConfig,

  // ── White-box guard ────────────────────────────────────────────────────
  //    A functional test reaches the plugin the way a consumer does: through
  //    `@real-router/rsc-server-plugin` and its `/errors` subpath, never a
  //    `src` path — `src/shared-ssr` included, which is this package's code
  //    like the rest of `src`. A branch no public path reaches is a dead-code
  //    finding, not a reason for a direct test. `tests/property/**` and
  //    `tests/stress/**` import `src` by design and are out of scope. The
  //    allowlist is EMPTY; a genuine exception is an `ignores` entry here with
  //    its reason.
  //    ⚠ The rule reads static imports and re-exports only: a path inside
  //    `import()` or `vi.mock(…)` passes it, and so does a test that reads a
  //    `src` file as text, as an authority does.
  {
    files: ["tests/functional/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)src(/.*)?$",
              message:
                "White-box: functional tests import @real-router/rsc-server-plugin, as a consumer does, not a src path. A branch unreachable through it is a dead-code finding; a genuine exception is a documented `ignores` entry in packages/rsc-server-plugin/eslint.config.mjs.",
            },
          ],
        },
      ],
    },
  },
];
