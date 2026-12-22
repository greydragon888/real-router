import { readdirSync } from "node:fs";

import { defineConfig } from "tsdown";

import { strictCommonJsPlugin } from "./tsdown.base.cjs-strict.mjs";

import type { UserConfig } from "tsdown";

/**
 * Options for creating tsdown configuration
 */
export interface CreateConfigOptions {
  /**
   * Target platform
   * - "neutral" - universal code (works everywhere)
   * - "browser" - browser only
   * - "node" - Node.js only
   *
   * @default "neutral"
   */
  platform?: "neutral" | "browser" | "node";

  /**
   * Enable minification
   *
   * @default true
   */
  minify?: boolean;

  /**
   * Enable sourcemaps
   *
   * @default true
   */
  sourcemap?: boolean;

  /**
   * Custom tsdown options (will override base options)
   */
  custom?: Partial<UserConfig>;
}

/**
 * Whether the package being built symlinks a `shared/` directory into its
 * `src/`. A package's `bundle` script runs tsdown from that package's directory.
 */
const hasSharedSymlink = (): boolean =>
  readdirSync("src", { withFileTypes: true }).some((entry) =>
    entry.isSymbolicLink(),
  );

/**
 * Creates tsdown configuration for ESM and CJS formats
 *
 * Generates dual format output with co-located type definitions.
 * Uses separate outDir per format to match tsup's output structure:
 * ```
 * dist/
 * ├── esm/
 * │   ├── index.mjs
 * │   ├── index.mjs.map
 * │   └── index.d.mts
 * └── cjs/
 *     ├── index.js
 *     ├── index.js.map
 *     └── index.d.ts
 * ```
 */
export const createConfig = (opts: CreateConfigOptions = {}): UserConfig[] => {
  const {
    platform = "neutral",
    minify = true,
    sourcemap = true,
    custom = {},
  } = opts;

  const commonConfig: Partial<UserConfig> = {
    // Entry point
    entry: ["src/index.ts"],

    // Target ES2022 - widely compatible
    target: "es2022",

    // Platform
    platform,

    // Generate type definitions with declaration maps (.d.ts.map)
    // Maps .d.ts → .ts source for IDE go-to-definition
    //
    // ⚠ A package whose `src/` symlinks into `shared/` resolves declaration
    // imports with `tsc`: `oxc` follows the symlink to `shared/…`, the
    // TypeScript program holds the path through it, and rolldown-plugin-dts
    // then builds one program per shared module. `tsc` resolution is slower
    // where nothing is symlinked — core's unbundled pass — so the rest keep
    // `oxc`.
    // workaround: revisit:2027-06-14
    dts: {
      sourcemap: true,
      ...(hasSharedSymlink() && { resolver: "tsc" as const }),
    },

    // Sourcemaps
    sourcemap,

    // Minification (oxc minifier)
    minify,

    // ⚠ Minified output keeps ANNOTATION comments unless told otherwise, and
    // oxc counts the source's `/* v8 ignore … -- @preserve: <reason> */`
    // coverage pragmas as annotations alongside `@__PURE__` — `legal: false`
    // does not reach them. Kept, they ship in `dist`, and the `@preserve` in
    // their text makes a consumer's bundler keep them too (esbuild's default
    // `legalComments` for a bundle). `@__PURE__` goes with them: one switch
    // governs both.
    // workaround: revisit:2027-06-14
    outputOptions: {
      comments: { annotation: false },
      // An ES module is strict whatever it holds; a CommonJS file is strict
      // only under a "use strict" directive. The sources carry none, so
      // rolldown's default `"auto"` emits none, and `require()` would run the
      // CJS build as sloppy code while `import` and the tests run the same
      // code strict. `true` emits the directive in the CJS build; ESM output
      // is unchanged.
      strict: true,
    },

    // Shims for CJS compatibility (__dirname, __filename)
    shims: true,

    // Fail on warnings in CI
    failOnWarn: "ci-only",

    // Validate the published package on every bundle, consolidating the former
    // separate `lint:package` (publint) / `lint:types` (attw) turbo tasks into
    // the build itself — so a package can't be bundled without being validated.
    // publint: package.json exports + file existence; attw: .d.ts resolution
    // across node10 / node16-cjs / node16-esm / bundler (same coverage as the
    // old `attw --pack .`). tsdown runs each ONCE after the full dist (verified
    // on the core pilot — not per ESM/CJS config). Packages built without this
    // config (solid = rollup, angular = ngc and a tsdown config of its own,
    // svelte = svelte-package) are NOT covered here and declare their own `lint:package` / `lint:types` scripts instead —
    // all three do. ⚠ Those two pass `--ignore-rules` for findings
    // judged intended against a reference library of the same build (see each
    // package's CLAUDE.md); this config ignores nothing.
    publint: true,
    // ⚠ `profile` is explicit because tsdown defaults to `esm-only`, which
    // ignores node10 and CJS resolution failures. This repo publishes dual
    // ESM/CJS, and `dist/cjs` has been the half that broke unnoticed before, so
    // the coverage named above (node10 / node16-cjs / node16-esm / bundler) is
    // required rather than default.
    attw: { profile: "strict" },
  };

  // Generate separate configs for ESM and CJS (matching tsup's per-format outDir)
  return [
    defineConfig({
      ...commonConfig,
      format: "esm",
      outDir: "dist/esm",
      ...custom,
    }),
    defineConfig({
      ...commonConfig,
      format: "cjs",
      // ⚠ tsdown builds `cjs` for Node.js whatever `platform` says. From 0.23.4 it
      // warns on `"browser"`, and `failOnWarn` makes that warning a failed
      // `bundle` under CI alone. `"neutral"` reaches the same rolldown
      // `platform: "node"`.
      platform: platform === "browser" ? "neutral" : platform,
      outDir: "dist/cjs",
      ...custom,
      // After `custom`, so a package's own `plugins` join the check instead of
      // replacing it, and run before it: the build fails when a chunk it
      // emits is not strict code, whatever turned the directive off.
      plugins: [custom.plugins, strictCommonJsPlugin()],
    }),
  ];
};

/**
 * Creates configuration for browser-only package
 */
export const createBrowserConfig = (
  opts: Omit<CreateConfigOptions, "platform"> = {},
): UserConfig[] => createConfig({ ...opts, platform: "browser" });

/**
 * Creates configuration for isomorphic package (browser + server)
 */
export const createIsomorphicConfig = (
  opts: Omit<CreateConfigOptions, "platform"> = {},
): UserConfig[] => createConfig({ ...opts, platform: "neutral" });
