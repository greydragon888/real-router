import { readFileSync } from "node:fs";
import { basename } from "node:path";

import { defineConfig } from "tsdown";

import type { UserConfig } from "tsdown";

// `ngc` compiles `src/` into `.ngc/` in partial mode, and this config bundles
// what it emitted: one FESM file and one declaration file per entry point. No
// setting here knows about Angular.

const manifest = JSON.parse(
  readFileSync(new URL("package.json", import.meta.url), "utf8"),
) as {
  name: string;
  exports: Record<
    string,
    { "@real-router/internal-source": string; default: string }
  >;
};

/** The entry points of `exports`, each named after the file it publishes. */
const entry = (extension: ".js" | ".d.ts"): Record<string, string> =>
  Object.fromEntries(
    Object.values(manifest.exports).map((target) => [
      basename(target.default, ".mjs"),
      target["@real-router/internal-source"]
        .replace("./src/", "./.ngc/")
        .replace(/\.ts$/, extension),
    ]),
  );

/** Hands rolldown the maps `ngc` wrote, so the published ones lead to `src/`. */
const ngcSourceMaps: UserConfig["plugins"] = {
  name: "ngc-source-maps",
  load(id) {
    return /\/\.ngc\/.*\.(?:js|d\.ts)$/.test(id)
      ? {
          code: readFileSync(id, "utf8"),
          map: readFileSync(`${id}.map`, "utf8"),
        }
      : null;
  },
};

const common: UserConfig = {
  format: "esm",
  tsconfig: false,
  plugins: [ngcSourceMaps],
  // ⚠ Not `"ci-only"`: rolldown only warns about an import it cannot resolve
  // and publishes it as written.
  failOnWarn: true,
  deps: {
    // `/ssr` imports the main entry by the package's name: inlined, it would
    // carry a second copy of the injection tokens.
    neverBundle: [manifest.name],
    // An import of a package the manifest does not declare fails the build.
    onlyBundle: [],
  },
};

export default defineConfig([
  {
    ...common,
    entry: entry(".js"),
    outDir: "dist/fesm2022",
    outExtensions: () => ({ js: ".mjs" }),
    target: "es2022",
    platform: "neutral",
    sourcemap: true,
    dts: false,
    // The consumer's bundler shakes the package, after the Angular linker.
    treeshake: false,
    inputOptions: { experimental: { attachDebugInfo: "none" } },
    outputOptions: {
      comments: { jsdoc: false, legal: true, annotation: true },
      hoistTransitiveImports: false,
    },
  },
  {
    ...common,
    entry: entry(".d.ts"),
    outDir: "dist/types",
    dts: { dtsOnly: true, sourcemap: true },
  },
]);
