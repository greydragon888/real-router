#!/usr/bin/env node
/**
 * Extract the unique `#NN` PR/issue references that the pending changesets name
 * in the first line of their descriptions, and format them as a Release-PR title
 * suffix: `" (#1 #2 #3)"` (leading space so it concatenates onto
 * `release: version packages`). Empty string when none.
 *
 * The first line names what the release carries. The text under it may point at
 * an issue that stays open, so it counts only when the first line names none:
 * `check-changeset.mjs` accepts a reference anywhere in the description.
 *
 * The CLI block runs only when invoked directly (the `import.meta` guard).
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const CHANGESET_DIR = join(process.cwd(), ".changeset");

/**
 * Below this, a `#N` in a changeset body is prose, not a reference.
 *
 * The repo passed issue #100 long ago (the oldest real ref in the 2026-07-30
 * release batch is #449, the newest #1589), so a low `#N` is always something
 * else: a numbered invariant ("INVARIANTS isActiveRoute #9"), a phase, a
 * contract, a list item. The 109-changeset release title carried eight such
 * fakes — `#1 #2 #6 #7 #8 #9 #16 #24` — pointing at unrelated ancient issues.
 *
 * Deliberately a magnitude heuristic, not a semantic one: the alternative is
 * asking the GitHub API whether each number resolves, which is far too much
 * machinery for a title suffix. Dropped refs are reported on stderr rather than
 * discarded silently, so a genuine low-numbered reference is visible in the
 * workflow log instead of vanishing. Raise nothing here; if the repo ever needs
 * to cite an issue below this bound, spell it out in the changeset prose.
 */
const MIN_REF = 100;

/** @param {string} token `#NN` */
const isRef = (token) => Number(token.slice(1)) >= MIN_REF;

/** @param {string} text */
const tokensOf = (text) => text.match(/#\d+/g) ?? [];

/**
 * @param {string} changeset
 * @returns {string} the first line of the description
 */
function titleOf(changeset) {
  const description = changeset.split("---\n")[2] ?? changeset;
  return description.trim().split("\n", 1)[0];
}

/**
 * @param {string} [dir] changeset directory (defaults to ./.changeset)
 * @returns {string[]} unique `#NN` refs, lexically sorted (matches `sort -u`)
 */
function extractRefs(dir = CHANGESET_DIR) {
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir).filter(
    (f) => f.endsWith(".md") && f !== "README.md",
  );
  const refs = new Set();
  const dropped = new Set();
  for (const file of files) {
    const changeset = readFileSync(join(dir, file), "utf8");
    const inTitle = tokensOf(titleOf(changeset));
    for (const token of inTitle.some(isRef) ? inTitle : tokensOf(changeset)) {
      (isRef(token) ? refs : dropped).add(token);
    }
  }
  if (dropped.size > 0) {
    process.stderr.write(
      `extract-pr-refs: ignored ${String(dropped.size)} sub-#${String(MIN_REF)} token(s) as prose, not references: ${[...dropped].sort().join(" ")}\n`,
    );
  }
  // Lexical order, as `sort -u` gives: "#1052" < "#123" < "#37".
  return [...refs].sort();
}

/**
 * @param {string[]} refs
 * @returns {string} `" (#1 #2)"` or `""`
 */
function formatRefs(refs) {
  return refs.length > 0 ? ` (${refs.join(" ")})` : "";
}

if (import.meta.main) {
  process.stdout.write(formatRefs(extractRefs()));
}
