// stress-single-threaded.test.mjs — a stress config that exposes `gc()` runs V8
// without background tasks.
//
// Run:  node --test scripts/tests/stress-single-threaded.test.mjs
//       (run by `scripts/scripts-tests.mjs`, in Repo Lints and in pre-push)
//
// A heap guard of a stress suite reads `process.memoryUsage().heapUsed` after a
// forced GC. V8's background tasks keep running around that read, so a healthy
// test reads apart from run to run by up to hundreds of KB (#3130).
// `--single-threaded` turns them off, and the reading repeats. What was
// measured: IMPLEMENTATION_NOTES "Stress forks run V8 single-threaded".
//
// The check reads the `execArgv` array literal of each
// `packages/*/vitest.config.stress.mts` that names `"--expose-gc"`. A config
// that names it anywhere else fails as unreadable, not as passed.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { packages } from "../repo-model.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const EXPOSE_GC = /["']--expose-gc["']/;

/**
 * Why a stress config breaks the rule, or `undefined` when it holds or does
 * not expose `gc()`.
 *
 * @param {string} text the config's source
 * @returns {string | undefined}
 */
function verdict(text) {
  if (!EXPOSE_GC.test(text)) {
    return undefined;
  }

  const arrays = [...text.matchAll(/execArgv:\s*\[([^\]]*)\]/g)];
  const flags =
    arrays.length === 1
      ? [...arrays[0][1].matchAll(/["']([^"']*)["']/g)].map((m) => m[1])
      : [];

  if (!flags.includes("--expose-gc")) {
    return 'names "--expose-gc" outside one execArgv array literal';
  }

  return flags.includes("--single-threaded")
    ? undefined
    : 'exposes gc() without "--single-threaded" in execArgv';
}

test("every stress config that exposes gc() runs V8 single-threaded", () => {
  const read = [];
  const broken = [];

  for (const pkg of packages(ROOT)) {
    const file = join(ROOT, pkg.dir, "vitest.config.stress.mts");

    if (!existsSync(file)) {
      continue;
    }

    const text = readFileSync(file, "utf8");

    if (EXPOSE_GC.test(text)) {
      read.push(pkg.name);
    }

    const why = verdict(text);

    if (why !== undefined) {
      broken.push(`${pkg.dir}/vitest.config.stress.mts: ${why}`);
    }
  }

  assert.ok(read.length > 0, "no stress config exposes gc(): nothing was read");
  assert.deepEqual(broken, []);
});

test("the verdict tells a held rule from each way to break it", () => {
  const config = (argv) =>
    `export default { test: { pool: "forks", execArgv: ${argv} } };`;

  assert.equal(
    verdict(config('["--expose-gc", "--single-threaded"]')),
    undefined,
  );
  assert.equal(
    verdict(config('["--single-threaded", "--expose-gc"]')),
    undefined,
  );
  assert.equal(
    verdict(
      `// --expose-gc enables global.gc()\n${config('["--expose-gc", "--single-threaded"]')}`,
    ),
    undefined,
  );
  assert.equal(verdict(config("[]")), undefined);
  assert.equal(
    verdict('export default { test: { pool: "threads" } };'),
    undefined,
  );

  assert.match(
    verdict(config('["--expose-gc"]')),
    /without "--single-threaded"/,
  );
  assert.match(
    verdict(config('["--expose-gc", "--single-threaded-gc"]')),
    /without "--single-threaded"/,
  );
  assert.match(
    verdict(
      `const argv = ["--expose-gc", "--single-threaded"];\n${config("argv")}`,
    ),
    /outside one execArgv array literal/,
  );
});
