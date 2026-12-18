// tsdown.base.cjs-strict.mjs — does a CommonJS file run as strict code?
//
// Node runs a CommonJS file as the body of a function, and that body is strict
// only when its directive prologue holds "use strict". An ES module is strict
// whatever it holds. So the two builds of one source can follow different
// rules: a write to a frozen object throws a TypeError in the ESM build and
// does nothing in a sloppy CJS one.
//
// V8 answers the question, not a reading of the text. Appended to a strict
// body, a function with a repeated parameter name is an early SyntaxError; a
// sloppy body compiles it. Nothing is executed.
//
// `strictCommonJsPlugin` runs in the CJS build of every package
// `tsdown.base.ts` configures and in the CJS output of
// `packages/solid/rollup.config.mjs`; the smoke test
// (`scripts/smoke-test-packages.sh`, Phase 6) runs `commonJsFailures` over
// every installed package. The file name puts this module under turbo's
// `tsdown.base.*` input, beside the config that loads it.
// `scripts/tests/strict-commonjs.test.mjs` holds each answer.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import vm from "node:vm";

/** The parameters Node's CommonJS loader wraps a module body in. */
const WRAPPER = ["exports", "require", "module", "__filename", "__dirname"];

/** A declaration that only strict code refuses at compile time. */
const PROBE = "\n;function probe(a, a) {}";

/**
 * Whether `code`, loaded by `require()`, runs as strict code. A body that does
 * not compile on its own throws its SyntaxError: it is neither.
 *
 * @param {string} code
 * @returns {boolean}
 */
export const isStrictCommonJs = (code) => {
  vm.compileFunction(code, WRAPPER);

  try {
    vm.compileFunction(code + PROBE, WRAPPER);
  } catch {
    return true;
  }

  return false;
};

/**
 * A rollup or rolldown plugin that fails the build when a chunk of a CommonJS
 * output is not strict code. Outputs of other formats pass untouched.
 */
export const strictCommonJsPlugin = () => ({
  name: "real-router:strict-commonjs",
  generateBundle(options, bundle) {
    if (options.format !== "cjs") {
      return;
    }

    const sloppy = Object.values(bundle)
      .filter((file) => file.type === "chunk" && !isStrictCommonJs(file.code))
      .map((file) => file.fileName);

    if (sloppy.length > 0) {
      this.error(
        `CommonJS output that is not strict code: ${sloppy.join(", ")}. ` +
          `require() would run it under rules the ESM build refuses — ` +
          `emit "use strict" (output.strict: true).`,
      );
    }
  },
});

/** The `type` of the nearest package.json at or above `dir`, if any. */
const packageTypeAt = (dir) => {
  const manifest = join(dir, "package.json");

  if (existsSync(manifest)) {
    return JSON.parse(readFileSync(manifest, "utf8")).type;
  }

  const parent = dirname(dir);

  return parent === dir ? undefined : packageTypeAt(parent);
};

/**
 * The files under `dir` that Node loads as CommonJS — `.cjs`, and `.js` whose
 * nearest package.json does not declare `"type": "module"` — and those of
 * them that are not strict code, relative to `dir`. A nested `node_modules`
 * is not read.
 */
const judgeCommonJs = (dir) => {
  const sloppy = [];
  let checked = 0;

  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);

      if (entry.isDirectory()) {
        if (entry.name !== "node_modules") {
          walk(path);
        }
      } else if (
        entry.name.endsWith(".cjs") ||
        (entry.name.endsWith(".js") && packageTypeAt(current) !== "module")
      ) {
        checked += 1;

        if (!isStrictCommonJs(readFileSync(path, "utf8"))) {
          sloppy.push(relative(dir, path));
        }
      }
    }
  };

  walk(dir);

  return { checked, sloppy };
};

/**
 * What goes wrong with the CommonJS files of the packages in `scope` (a
 * directory of package directories, such as `node_modules/@real-router`):
 * a line for each file that is not strict code, and one when no package
 * holds a CommonJS file at all.
 *
 * @param {string} scope
 * @returns {{ checked: number, failures: string[] }}
 */
export const commonJsFailures = (scope) => {
  const failures = [];
  let checked = 0;

  for (const name of readdirSync(scope)) {
    const result = judgeCommonJs(join(scope, name));

    checked += result.checked;

    for (const file of result.sloppy) {
      failures.push(`${basename(scope)}/${name}/${file} is not strict code`);
    }
  }

  if (checked === 0) {
    failures.push(`no CommonJS file was found under ${scope}`);
  }

  return { checked, failures };
};
