import { readFileSync } from "node:fs";

import babel from "@rollup/plugin-babel";
import nodeResolve from "@rollup/plugin-node-resolve";
import { transform } from "@solidjs/compiler";
import dts from "rollup-plugin-dts";

import { externalFrom } from "./rollup.external.mjs";

const extensions = [".js", ".ts", ".tsx"];

const external = externalFrom(
  JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")),
);

/**
 * Both entries in ONE input, in every build: rollup then emits each module
 * once, in a chunk both entries import. An input per entry would inline
 * `context.ts` into each of them, and `/ssr`'s hooks would read contexts the
 * main entry's `RouterProvider` never provides.
 */
const input = { index: "src/index.tsx", ssr: "src/ssr.tsx" };

const stripTypes = () =>
  babel({
    extensions,
    babelHelpers: "bundled",
    babelrc: false,
    presets: ["@babel/preset-typescript"],
    exclude: "node_modules/**",
  });

/** Compiles the JSX and leaves the types, which `stripTypes` takes after it. */
const solidPlugin = () => ({
  name: "solid",
  transform(code, id) {
    if (!id.endsWith(".tsx")) {
      return null;
    }

    const result = transform(code, { filename: id, sourceMap: true });

    return { code: result.code, map: result.map };
  },
});

/**
 * The JS bundle — compiled by `@solidjs/compiler` for the DOM, for consumers
 * whose bundler does not compile Solid.
 */
const compiledJs = {
  input,
  output: {
    dir: "dist/esm",
    format: "es",
    entryFileNames: "[name].mjs",
    chunkFileNames: "[name]-[hash].mjs",
  },
  external,
  plugins: [nodeResolve({ extensions }), solidPlugin(), stripTypes()],
};

/**
 * Source bundle — types stripped, JSX kept, published under the `solid`
 * export condition. `@solidjs/vite-plugin` compiles a dependency that declares it
 * for the consumer's own target (DOM, hydratable or SSR), which is what an SSR
 * build needs: the DOM output above calls `template()` at module load.
 */
const sourceJsx = {
  input,
  jsx: "preserve",
  output: {
    dir: "dist/source",
    format: "es",
    entryFileNames: "[name].jsx",
    chunkFileNames: "[name]-[hash].jsx",
  },
  external,
  plugins: [nodeResolve({ extensions }), stripTypes()],
};

/**
 * Puts back the `type` that rollup-plugin-dts drops from `export type { … } from`
 * another package. Without it a class reads as a value, and an application
 * imports a name the JS does not export.
 *
 * ⚠ It marks every re-export from another package: the entries re-export no
 * value from one.
 *
 * workaround: revisit:2027-06-14
 */
const typeReExports = {
  name: "type-re-exports",
  renderChunk: (code) =>
    code.replaceAll(/^export (\{[^}]*\} from )/gmu, "export type $1"),
};

/** Declaration bundles, from tsc's output, beside the JS they describe. */
const dtsBundles = ["index", "ssr"].map((entry) => ({
  input: `dist/types/${entry}.d.ts`,
  output: { file: `dist/esm/${entry}.d.mts`, format: "es" },
  external,
  plugins: [dts(), typeReExports],
}));

export default [compiledJs, sourceJsx, ...dtsBundles];
