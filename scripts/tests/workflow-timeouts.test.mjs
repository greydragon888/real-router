// workflow-timeouts.test.mjs — every job of a workflow declares
// `timeout-minutes` as a positive whole number.
//
// Run:  node --test scripts/tests/workflow-timeouts.test.mjs
//
// A job without it waits out GitHub's 360-minute default: a hung step holds the
// pull request, or the shared self-hosted runner, for six hours and then ends
// as an opaque cancellation. A job that calls a reusable workflow (`uses:`) is
// exempt, as GitHub refuses the key there. The value is read as GitHub reads
// it, through the `yaml` parser, closed (`scripts/closed-yaml.mjs`); an
// expression is refused, since nothing here can tell what it evaluates to.
// IMPLEMENTATION_NOTES "Every job of a workflow declares `timeout-minutes`"
// records how the values are sized.

import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { isMap, isScalar } from "yaml";

import { readClosedYaml } from "../closed-yaml.mjs";
import { readWorkflows } from "../runner-labels.mjs";

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const REAL = readWorkflows(join(ROOT, ".github", "workflows"));

/**
 * The findings for a set of workflow files, one line per job that does not
 * declare a positive whole `timeout-minutes`.
 *
 * @param {Record<string, string>} files workflow file name → its text
 * @returns {string[]}
 */
function judge(files) {
  const findings = [];

  for (const [file, text] of Object.entries(files)) {
    const jobs = readClosedYaml(text).get("jobs", true);
    if (!isMap(jobs) || jobs.items.length === 0) {
      findings.push(`${file}: no map of jobs under jobs:`);
      continue;
    }
    for (const { key, value } of jobs.items) {
      const id = isScalar(key) ? String(key.value) : "?";
      if (!isMap(value)) {
        findings.push(`${file}: ${id}: the job is not a map`);
        continue;
      }
      if (value.has("uses")) continue;
      const timeout = value.get("timeout-minutes", true);
      if (timeout === undefined) {
        findings.push(`${file}: ${id}: no timeout-minutes`);
      } else if (
        !isScalar(timeout) ||
        !Number.isInteger(timeout.value) ||
        timeout.value <= 0
      ) {
        findings.push(
          `${file}: ${id}: timeout-minutes is not a positive whole number`,
        );
      }
    }
  }

  return findings;
}

const workflow = (jobs) => `name: x\non:\n  push:\njobs:\n${jobs}`;
const job = (id, extra = "") =>
  `  ${id}:\n    runs-on: ubuntu-latest\n${extra}    steps:\n      - run: echo\n`;

test("the repository's workflows: every job declares timeout-minutes", () => {
  assert.ok(Object.keys(REAL).length > 0, "no workflow was read");
  assert.deepEqual(judge(REAL), []);
});

const GREEN = {
  "a whole number": workflow(job("lint", "    timeout-minutes: 10\n")),
  "a reusable workflow call": workflow(
    "  call:\n    uses: ./.github/workflows/other.yml\n",
  ),
};

for (const [name, text] of Object.entries(GREEN)) {
  test(`green: ${name}`, () => {
    assert.deepEqual(judge({ "zz.yml": text }), []);
  });
}

const RED = {
  "no timeout-minutes": [workflow(job("lint")), "no timeout-minutes"],
  "an expression": [
    workflow(job("lint", "    timeout-minutes: ${{ inputs.minutes }}\n")),
    "not a positive whole number",
  ],
  "a quoted number": [
    workflow(job("lint", '    timeout-minutes: "10"\n')),
    "not a positive whole number",
  ],
  "a fraction": [
    workflow(job("lint", "    timeout-minutes: 1.5\n")),
    "not a positive whole number",
  ],
  zero: [
    workflow(job("lint", "    timeout-minutes: 0\n")),
    "not a positive whole number",
  ],
  "one job of two": [
    workflow(job("lint", "    timeout-minutes: 10\n") + job("test")),
    "test: no timeout-minutes",
  ],
  "a job that is not a map": [
    workflow("  lint: ubuntu-latest\n"),
    "the job is not a map",
  ],
  "no jobs": ["name: x\non:\n  push:\njobs: {}\n", "no map of jobs"],
};

for (const [name, [text, reason]] of Object.entries(RED)) {
  test(`red: ${name}`, () => {
    const findings = judge({ "zz.yml": text });
    assert.ok(
      findings.some((finding) => finding.includes(reason)),
      `expected "${reason}" in:\n${findings.join("\n")}`,
    );
  });
}
