// strict-commonjs.test.mjs — the check that every CommonJS file a package
// ships runs as strict code (`tsdown.base.cjs-strict.mjs`), and the base
// config's use of it (`tsdown.base.ts`).
//
// Run:  node --test scripts/tests/strict-commonjs.test.mjs
//
// The predicate's cells are module bodies. The plugin's are bundles handed to
// its `generateBundle`, builds of a one-file package through the installed
// tsdown with the base config — its own path, and a package's own
// `outputOptions` or `plugins` that drop the directive — and the outputs of
// solid's rollup config. The smoke test's cells are package directories laid
// out the way npm installs them.

import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";

import { build } from "tsdown";

import { createConfig } from "../../tsdown.base.ts";
import {
  commonJsFailures,
  isStrictCommonJs,
  strictCommonJsPlugin,
} from "../../tsdown.base.cjs-strict.mjs";

/** solid's builds: its declaration bundles write `file`, its JS ones `dir`. */
const { default: solidBuilds } =
  await import("../../packages/solid/rollup.config.mjs");

const scratch = mkdtempSync(join(tmpdir(), "strict-commonjs-"));

after(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** Writes `files` (path → text) under `root`. */
const lay = (root, files) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
};

const SLOPPY = "exports.value = 1;\n";
const STRICT = '"use strict";\nexports.value = 1;\n';

describe("isStrictCommonJs", () => {
  test("a directive in either quote makes the body strict", () => {
    assert.equal(isStrictCommonJs(STRICT), true);
    assert.equal(isStrictCommonJs("'use strict'\nexports.value = 1;"), true);
  });

  test("a body without the directive is sloppy", () => {
    assert.equal(isStrictCommonJs(SLOPPY), false);
  });

  test("the directive counts anywhere in the prologue, after a comment or another directive", () => {
    assert.equal(isStrictCommonJs(`/*!\n * banner\n */\n${STRICT}`), true);
    assert.equal(isStrictCommonJs(`"use client";\n${STRICT}`), true);
  });

  test("the directive does not count after a statement or inside a function", () => {
    assert.equal(isStrictCommonJs(`exports.a = 1;\n${STRICT}`), false);
    assert.equal(
      isStrictCommonJs('function f() {\n  "use strict";\n}\nexports.f = f;'),
      false,
    );
  });

  test("a leading hashbang line, which Node accepts, keeps the prologue after it", () => {
    assert.equal(isStrictCommonJs(`#!/usr/bin/env node\n${STRICT}`), true);
    assert.equal(isStrictCommonJs(`#!/usr/bin/env node\n${SLOPPY}`), false);
  });

  test("the body is a function body: a top-level return compiles", () => {
    assert.equal(isStrictCommonJs(`${STRICT}return;\n`), true);
    assert.equal(isStrictCommonJs(`${SLOPPY}return;\n`), false);
  });

  test("a body that does not compile throws instead of answering", () => {
    assert.throws(() => isStrictCommonJs("const = 1;"), SyntaxError);
    assert.throws(() => isStrictCommonJs(`${STRICT}export {};`), SyntaxError);
  });

  test("the body is compiled inside the wrapper's parameters, as Node compiles it", () => {
    assert.throws(() => isStrictCommonJs(`${STRICT}let require;`), SyntaxError);
  });
});

describe("strictCommonJsPlugin, handed a bundle", () => {
  /** What the plugin's `this.error` throws, and nothing else does. */
  class Reported extends Error {}

  /** Runs the plugin's `generateBundle` and returns what it reported. */
  const generate = (format, bundle) => {
    const reported = [];
    const context = {
      error(message) {
        reported.push(message);
        throw new Reported(message);
      },
    };

    try {
      strictCommonJsPlugin().generateBundle.call(context, { format }, bundle);
    } catch (error) {
      if (!(error instanceof Reported)) {
        throw error;
      }
    }

    return reported;
  };

  const chunk = (fileName, code) => [
    fileName,
    { type: "chunk", fileName, code },
  ];

  test("an output of another format passes untouched, declarations included", () => {
    const bundle = Object.fromEntries([
      chunk("index.mjs", SLOPPY),
      chunk("index.d.ts", "export declare const value: number;"),
    ]);

    assert.deepEqual(generate("es", bundle), []);
  });

  test("a CommonJS output whose chunks are strict passes, and its assets are not judged", () => {
    const bundle = Object.fromEntries([
      chunk("index.js", STRICT),
      [
        "index.js.map",
        { type: "asset", fileName: "index.js.map", source: "{}" },
      ],
    ]);

    assert.deepEqual(generate("cjs", bundle), []);
  });

  test("a CommonJS output fails once, naming every chunk that is not strict code", () => {
    const bundle = Object.fromEntries([
      chunk("index.js", SLOPPY),
      chunk("shared-1a2b.js", STRICT),
      chunk("ssr.js", SLOPPY),
    ]);
    const reported = generate("cjs", bundle);

    assert.equal(reported.length, 1);
    assert.match(reported[0], /: index\.js, ssr\.js\. /);
    assert.doesNotMatch(reported[0], /shared-1a2b/);
  });
});

describe("tsdown.base.ts builds strict CommonJS and fails without it", () => {
  const fixture = join(scratch, "package");

  lay(fixture, {
    "package.json": JSON.stringify({ name: "fixture", private: true }),
    "src/index.ts":
      "export const write = (target: Record<string, number>): void => {\n  target.added = 1;\n};\n",
  });

  /**
   * Builds the fixture with `createConfig` from its own directory, the way a
   * package's `bundle` script runs tsdown. Resolves to the error of the first
   * config that fails, or `undefined`.
   */
  const bundle = async (custom = {}) => {
    const cwd = process.cwd();

    rmSync(join(fixture, "dist"), { recursive: true, force: true });
    process.chdir(fixture);

    try {
      const configs = createConfig({
        custom: {
          dts: false,
          publint: false,
          attw: false,
          logLevel: "silent",
          ...custom,
        },
      });

      for (const config of configs) {
        await build({ ...config, config: false });
      }

      return undefined;
    } catch (error) {
      return error;
    } finally {
      process.chdir(cwd);
    }
  };

  /** What a package's own `outputOptions` replaces the base's with. */
  const ownOutputOptions = { comments: { annotation: false } };

  test("the base config's own path emits the directive in the CJS build alone", async () => {
    assert.equal(await bundle(), undefined);

    const cjs = readFileSync(join(fixture, "dist/cjs/index.js"), "utf8");
    const esm = readFileSync(join(fixture, "dist/esm/index.mjs"), "utf8");

    assert.equal(isStrictCommonJs(cjs), true);
    assert.doesNotMatch(esm, /use strict/);
  });

  test("a package's own outputOptions, which drop the directive, fail the CJS build", async () => {
    const error = await bundle({ outputOptions: ownOutputOptions });

    assert.match(String(error?.message), /real-router:strict-commonjs/);
    assert.match(String(error?.message), /not strict code: index\.js\./);
    assert.equal(existsSync(join(fixture, "dist/cjs/index.js")), false);
  });

  test("a package's own plugins join the check, which judges the chunks they leave", async () => {
    let stripped = 0;
    const strip = {
      name: "strip-directive",
      generateBundle(options, output) {
        if (options.format !== "cjs") {
          return;
        }

        for (const file of Object.values(output)) {
          if (file.type === "chunk" && file.code.includes('"use strict";')) {
            file.code = file.code.replace('"use strict";', "");
            stripped += 1;
          }
        }
      },
    };
    const error = await bundle({ plugins: [strip] });

    assert.equal(stripped, 1);
    assert.match(String(error?.message), /not strict code: index\.js\./);
  });
});

describe("packages/solid/rollup.config.mjs, which rollup builds", () => {
  test("every CommonJS output of JS carries the check", () => {
    const outputs = solidBuilds.flatMap((options) => [options.output].flat());
    const commonJs = outputs.filter(
      (output) => output.format === "cjs" && output.dir !== undefined,
    );

    assert.notEqual(commonJs.length, 0);

    for (const output of commonJs) {
      assert.ok(
        (output.plugins ?? []).some(
          (plugin) => plugin.name === "real-router:strict-commonjs",
        ),
        output.dir,
      );
    }
  });
});

describe("commonJsFailures, over packages as npm installs them", () => {
  const scope = join(scratch, "node_modules", "@real-router");

  lay(scope, {
    // No `type`: `.js` is CommonJS, `.mjs` and declarations are not judged,
    // and the package's own node_modules is not read.
    "a/package.json": "{}",
    "a/dist/cjs/index.js": SLOPPY,
    "a/dist/cjs/shared.js": STRICT,
    "a/dist/cjs/index.d.ts": "export declare const value: number;",
    "a/dist/esm/index.mjs": "export const value = 1;",
    "a/dist/legacy.cjs": SLOPPY,
    "a/node_modules/dep/package.json": "{}",
    "a/node_modules/dep/index.js": SLOPPY,
    // `"type": "module"`: `.js` is ESM, `.cjs` is still CommonJS, and a
    // nested package.json without `type` makes its `.js` CommonJS again.
    "b/package.json": JSON.stringify({ type: "module" }),
    "b/index.js": "export const value = 1;",
    "b/legacy.cjs": STRICT,
    "b/nested/package.json": "{}",
    "b/nested/index.js": SLOPPY,
    // `"type": "commonjs"`, the default spelled out.
    "c/package.json": JSON.stringify({ type: "commonjs" }),
    "c/lib/index.js": STRICT,
  });

  test("a line for each file that is not strict code, and none for the rest", () => {
    const { checked, failures } = commonJsFailures(scope);

    assert.equal(checked, 6);
    assert.deepEqual(failures.toSorted(), [
      "@real-router/a/dist/cjs/index.js is not strict code",
      "@real-router/a/dist/legacy.cjs is not strict code",
      "@real-router/b/nested/index.js is not strict code",
    ]);
  });

  test("a scope without a single CommonJS file fails", () => {
    const esmOnly = join(scratch, "esm-only", "@real-router");

    lay(esmOnly, {
      "svelte/package.json": JSON.stringify({ type: "module" }),
      "svelte/dist/index.js": "export const value = 1;",
    });

    assert.deepEqual(commonJsFailures(esmOnly), {
      checked: 0,
      failures: [`no CommonJS file was found under ${esmOnly}`],
    });
  });

  test("a .js file with no package.json above it is CommonJS, as Node loads it", () => {
    const bare = mkdtempSync(join(tmpdir(), "strict-commonjs-bare-"));

    try {
      // The cell means something only where nothing above declares a type.
      for (let dir = bare; ; dir = dirname(dir)) {
        assert.equal(existsSync(join(dir, "package.json")), false, dir);

        if (dirname(dir) === dir) {
          break;
        }
      }

      lay(bare, { "@real-router/loose/index.js": SLOPPY });

      assert.deepEqual(commonJsFailures(join(bare, "@real-router")).failures, [
        "@real-router/loose/index.js is not strict code",
      ]);
    } finally {
      rmSync(bare, { recursive: true, force: true });
    }
  });
});
