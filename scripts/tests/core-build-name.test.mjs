// core-build-name.test.mjs — the name of a build of core tells the build from
// one of other sources (`packages/core/scripts/build-name.mjs`).
//
// Run:  node --test scripts/tests/core-build-name.test.mjs
//
// Phase 5 of `scripts/smoke-test-packages.sh` holds the rest: what is packed
// carries the name of the sources it was built from.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

import { buildName } from "../../packages/core/scripts/build-name.mjs";

const FIXTURES = mkdtempSync(join(tmpdir(), "core-build-name-"));

after(() => rmSync(FIXTURES, { recursive: true, force: true }));

/** @type {Record<string, string | undefined>} */
const PACKAGE = {
  "package.json": '{ "version": "1.2.3" }',
  "src/index.ts": 'export * from "./engine/deep/trie";\n',
  "src/a.ts": "export const a = 1;\n",
  "src/b.ts": "export const b = 1;\n",
  "src/z.ts": "export const z = 1;\n",
  "src/engine/match.ts": "export const match = 1;\n",
  "src/engine/deep/trie.ts": "export const trie = 1;\n",
  "src/utils/fsm/fsm.ts": "export const fsm = 1;\n",
};

/**
 * The name of the build of {@link PACKAGE} with `changes`, where `undefined`
 * takes a file out.
 *
 * @param {Record<string, string | undefined>} [changes]
 */
function nameWith(changes = {}) {
  const root = mkdtempSync(join(FIXTURES, "package-"));

  for (const [path, text] of Object.entries({ ...PACKAGE, ...changes })) {
    if (text === undefined) continue;

    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }

  return buildName(root);
}

test("the name is the version and a fingerprint, the same on every machine", () => {
  assert.equal(nameWith(), "1.2.3+68349f03");
});

for (const [change, files] of Object.entries({
  "a character of a nested file": {
    "src/engine/deep/trie.ts": "export const trie = 2;\n",
  },
  "a file added": { "src/engine/deep/edge.ts": "" },
  "a file taken out": { "src/utils/fsm/fsm.ts": undefined },
  "a file renamed": {
    "src/a.ts": undefined,
    "src/c.ts": PACKAGE["src/a.ts"],
  },
  "a file's text moved into the one before it": {
    "src/a.ts": "export const a = 1;\nsrc/b.tsexport const b = 1;\n",
    "src/b.ts": undefined,
  },
  "the version": { "package.json": '{ "version": "1.2.4" }' },
})) {
  test(`${change} makes another build`, () => {
    assert.notEqual(nameWith(files), nameWith());
  });
}

test("a file outside the sources does not make another build", () => {
  assert.equal(
    nameWith({
      "README.md": "# core\n",
      "tests/a.test.ts": "export const tested = true;\n",
    }),
    nameWith(),
  );
});
