// extract-pr-refs.test.mjs — which issues the title of the release PR names.
//
// Run:  node --test scripts/tests/extract-pr-refs.test.mjs
//
// Each cell plants changesets in a directory of its own and runs the script
// there, as the "Extract PR references" step of `changesets.yml` does.
//
// Stdlib node:test/node:assert only — scripts/ is not a vitest
// workspace.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const SCRIPT = join(ROOT, ".changeset", "extract-pr-refs.mjs");

/** A changeset with this description. */
const changeset = (description) =>
  `---\n"@real-router/react": patch\n---\n\n${description}\n`;

/**
 * The suffix that the script prints with these files in `.changeset/`.
 *
 * @param {Record<string, string>} files
 */
function suffix(files) {
  const cwd = mkdtempSync(join(tmpdir(), "extract-pr-refs-"));

  try {
    mkdirSync(join(cwd, ".changeset"));
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(join(cwd, ".changeset", name), text);
    }
    return execFileSync(process.execPath, [SCRIPT], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("an issue that the text only points at stays out of the title", () => {
  const files = {
    "spy.md": changeset(
      "`scrollSpy` follows the box of the page (#3346)\n\n- The focus moves to the `<h1>` (#3349).\n\n---\n\n- Not covered yet: a box that nothing clears (#3462).",
    ),
  };

  assert.equal(suffix(files), " (#3346)");
});

test("a first line that names two issues gives both", () => {
  const files = {
    "exit.md": changeset("Exit hooks wait for the page (#3376, #3447)"),
  };

  assert.equal(suffix(files), " (#3376 #3447)");
});

test("a first line that names no issue leaves it to the text", () => {
  const files = {
    "once.md": changeset(
      "An href runs the interceptor once\n\nIt ran twice (#2087).",
    ),
    "gate.md": changeset(
      "Keep invariant #4 in every mode\n\nIt broke in #3500.",
    ),
  };

  assert.equal(suffix(files), " (#2087 #3500)");
});

test("each issue comes once, in lexical order, and the README has no say", () => {
  const files = {
    "README.md": "# Changesets\n\nSee #1111.\n",
    "react.md": changeset("Names in the bag (#807)"),
    "solid.md": changeset("Names in the bag (#807)"),
    "vue.md": changeset("A guard on the way out (#1052)"),
  };

  assert.equal(suffix(files), " (#1052 #807)");
});

test("without a changeset there is no suffix", () => {
  assert.equal(suffix({ "README.md": "# Changesets (#1111)\n" }), "");
});
