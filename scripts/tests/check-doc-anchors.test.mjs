// Mutation guard for the design-doc anchor checker.
//
// A green guard that guards nothing is the failure mode this repo has hit
// before, so every check in `check-doc-anchors.mjs` gets a falsifying input
// here — a document that MUST red — plus a positive control that must stay
// green. If a future edit makes a check inert, the matching case flips.
//
// The script resolves an anchor against the files under its cwd, so each case
// runs it with the cwd at a fixture tree under os.tmpdir(), never at the
// checkout (#2563): the suite runs its files concurrently, and a fixture in the
// live tree is one a sibling's walk can list and then find gone. The tree holds
// the `helpers.ts` files the ambiguity cases need, so they do not depend on how
// many the repository has, and it keeps the target and the doc in directories
// of their own, as they were in the checkout.
//
// `scripts/scripts-tests.mjs` runs it in pre-push and Repo Lints.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, before, after } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIXTURE_DIR = realpathSync(
  mkdtempSync(join(tmpdir(), "anchor-fixture-")),
);
const TARGET = join(FIXTURE_DIR, "src", "zzAnchorFixtureTarget.ts");
const DOC = join(FIXTURE_DIR, "docs", "doc.md");

/**
 * Files one basename names. Two sit under the root a doc can declare, one of
 * them AT it, so the root case needs the exact hit at the root to win over a
 * deeper one.
 */
const HELPERS = [
  "packages/core/src/helpers.ts",
  "packages/core/src/api/helpers.ts",
  "packages/react/src/helpers.ts",
];

// 5 lines, line 3 blank, line 5 a bare closer.
const TARGET_SRC = [
  "export const a = 1;",
  "const b = 2;",
  "",
  "if (b) {",
  "}",
].join("\n");

before(() => {
  mkdirSync(dirname(TARGET), { recursive: true });
  mkdirSync(dirname(DOC), { recursive: true });
  writeFileSync(TARGET, TARGET_SRC);
  for (const helper of HELPERS) {
    mkdirSync(dirname(join(FIXTURE_DIR, helper)), { recursive: true });
    writeFileSync(join(FIXTURE_DIR, helper), "export const help = 1;\n");
  }
});

after(() => rmSync(FIXTURE_DIR, { recursive: true, force: true }));

/**
 * ⚠ `spawnSync`, not `execFileSync`: every diagnostic this script writes —
 * warnings included — goes to stderr, and `execFileSync` hands back stdout
 * only. Asserting on its return value would make the two warning cases pass
 * against an empty string, i.e. a green test for a check that never ran.
 *
 * @returns {{code: number, out: string}}
 */
function run(markdown) {
  writeFileSync(DOC, markdown);
  const r = spawnSync(
    process.execPath,
    [join(ROOT, "scripts", "check-doc-anchors.mjs"), DOC],
    { cwd: FIXTURE_DIR, encoding: "utf8" },
  );
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

test("positive control: a resolvable anchor passes", () => {
  const { code } = run("Text `zzAnchorFixtureTarget.ts:2` more.");
  assert.equal(code, 0);
});

test("a name that matches no file is an error", () => {
  const { code, out } = run("Text `zzNoSuchFixture.ts:2`.");
  assert.equal(code, 1);
  assert.match(out, /— no such file: zzNoSuchFixture\.ts/);
});

test("a line past the end of the file is an error", () => {
  const { code, out } = run("Text `zzAnchorFixtureTarget.ts:99`.");
  assert.equal(code, 1);
  assert.match(out, /points past the end/);
});

test("backticks pair as CommonMark pairs them", () => {
  // The anchor points past the end, so the exit code says whether the
  // pairing leaves it a code span (1) or text (0). Weaken one term of the
  // pairing regex, and one of the rows flips.
  const anchor = "`zzAnchorFixtureTarget.ts:99`";
  const rows = [
    ["See ``a `b` c`` and " + anchor, 1],
    ["Run `` then " + anchor, 1],
    ["Run ``` " + anchor, 1],
    ["Text `x`` " + anchor, 0],
    ["Text ``a` " + anchor, 0],
    ["See `zzAnchorFixtureTarget.ts:1` and " + anchor, 1],
    ["Text `x``y` " + anchor, 1],
  ];

  for (const [line, expected] of rows)
    assert.equal(run(`${line}.`).code, expected, line);
});

test("an inverted range is an error", () => {
  const { code, out } = run("Text `zzAnchorFixtureTarget.ts:4-2`.");
  assert.equal(code, 1);
  assert.match(out, /inverted range/);
});

test("an ambiguous basename is an error", () => {
  const { code, out } = run("Text `helpers.ts:1`.");
  assert.equal(code, 1);
  assert.match(out, /ambiguous/);
});

test("a doc root resolves an otherwise ambiguous basename", () => {
  const { code, out } = run(
    "<!-- anchors-root: packages/core/src -->\n\nText `helpers.ts:1`.",
  );
  assert.equal(code, 0, out);
  assert.match(out, /✓ 1 anchors resolve/);
});

test("a bare :NNN inherits the file named in the same paragraph", () => {
  const { code } = run("See `zzAnchorFixtureTarget.ts:1` and `:2`.");
  assert.equal(code, 0);
});

test("a bare :NNN does NOT inherit across a blank line", () => {
  const { code, out } = run("See `zzAnchorFixtureTarget.ts:1`.\n\nAnd `:2`.");
  assert.equal(code, 1);
  assert.match(out, /no preceding file to attach to/);
});

test("an anchor landing on a blank line warns but does not fail", () => {
  const { code, out } = run("Text `zzAnchorFixtureTarget.ts:3`.");
  assert.equal(code, 0);
  assert.match(out, /BLANK line/);
});

test("an anchor landing on a bare closer warns but does not fail", () => {
  const { code, out } = run("Text `zzAnchorFixtureTarget.ts:5`.");
  assert.equal(code, 0);
  assert.match(out, /bare closer/);
});

test("anchors inside a fenced code block are ignored", () => {
  const { code } = run(
    ["```", "`zzNoSuchFixture.ts:99`", "  policy.keys(src)", "```"].join("\n"),
  );
  assert.equal(code, 0);
});
