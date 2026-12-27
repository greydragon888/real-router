// dependabot-dedupe.test.mjs — the step of `dependabot-dedupe.yml` that
// repairs a Dependabot pull request's lockfiles, run in repositories of its own.
//
// Run:  node --test scripts/tests/dependabot-dedupe.test.mjs
//
// The step puts back each direct dependency the pull request resolves lower
// than the commit it branched from, then dedupes. No pull request waits for the
// workflow, so a step that stops repairing is noticed only as a red check
// nobody pushed a fix for. The cells run the step's own text under bash, with
// git and scripts/lockfile-downgrades.mjs real and pnpm replaced by a stand-in
// that logs its calls and, as `update`, writes the versions it is given.
//
// Stdlib node:test/node:assert only — scripts/ is not a vitest workspace.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { devNull, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { readClosedYaml } from "../closed-yaml.mjs";

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const STEPS = readClosedYaml(
  readFileSync(
    join(ROOT, ".github", "workflows", "dependabot-dedupe.yml"),
    "utf8",
  ),
).toJS().jobs.dedupe.steps;
const REPAIR = STEPS.find((step) => step.id === "dedupe");

const ENV = {
  PATH: process.env.PATH,
  GIT_CONFIG_GLOBAL: devNull,
  GIT_CONFIG_NOSYSTEM: "1",
};

const PNPM = `#!/usr/bin/env node
const { appendFileSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
appendFileSync(process.env.STUB_LOG, args.join(" ") + "\\n");
if (args.includes(process.env.STUB_FAIL)) process.exit(1);
if (args.includes("update")) {
  const file = join(args[args.indexOf("--dir") + 1], "pnpm-lock.yaml");
  let lock = readFileSync(file, "utf8");
  for (const arg of args) {
    const spec = /^(@?[^@]+)@(\\d.*)$/.exec(arg);
    if (spec) lock = lock.replace(new RegExp("('" + spec[1] + "':\\\\n.*\\\\n        version: ).*"), "$1" + spec[2]);
  }
  writeFileSync(file, lock);
}
`;

/** A lockfile whose one importer declares each of `versions` as `*`. */
const lockfile = (/** @type {Record<string, string>} */ versions) =>
  `lockfileVersion: '9.0'\n\nimporters:\n\n  app:\n    dependencies:\n${Object.entries(
    versions,
  )
    .map(
      ([name, version]) =>
        `      '${name}':\n        specifier: '*'\n        version: ${version}\n`,
    )
    .join("")}\npackages:\n`;

/**
 * Runs the step on a branch whose lockfiles are `pr`, cut from a `master` whose
 * lockfiles were `base` and which has committed `later` since.
 *
 * @param {Record<string, string>} base
 * @param {Record<string, string>} pr
 * @param {{ later?: Record<string, string>, fail?: string }} [options]
 */
function repair(base, pr, { later = {}, fail = "" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dependabot-dedupe-"));
  const repo = join(dir, "repo");
  const bin = join(dir, "bin");
  const git = (/** @type {string[]} */ ...args) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", ...args],
      {
        cwd: repo,
        env: ENV,
        stdio: "pipe",
      },
    );
  const commit = (
    /** @type {Record<string, string>} */ locks,
    /** @type {string} */ message,
  ) => {
    for (const [workspace, text] of Object.entries(locks)) {
      mkdirSync(join(repo, workspace), { recursive: true });
      writeFileSync(join(repo, workspace, "pnpm-lock.yaml"), text);
    }
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", message);
  };

  try {
    mkdirSync(repo);
    mkdirSync(bin);
    git("init", "-q", "-b", "master");
    // The runner's checkout holds the repository's scripts and yaml files.
    symlinkSync(join(ROOT, "scripts"), join(repo, "scripts"));
    writeFileSync(join(repo, ".gitignore"), "scripts\n");
    for (const workspace of [".", "examples", "cross-router-bench"]) {
      mkdirSync(join(repo, workspace), { recursive: true });
      writeFileSync(join(repo, workspace, "pnpm-workspace.yaml"), "a: 1\n");
    }
    commit(
      {
        ".": lockfile({ turbo: "2.0.0" }),
        examples: lockfile({ svelte: "5.0.0" }),
        "cross-router-bench": lockfile({ vite: "8.0.0" }),
        ...base,
      },
      "base",
    );
    git("switch", "-q", "-c", "pr");
    git("switch", "-q", "master");
    commit(later, "master moves");
    git("update-ref", "refs/remotes/origin/master", "master");
    git("switch", "-q", "pr");
    commit(pr, "chore(deps): bump svelte");

    writeFileSync(join(bin, "pnpm"), PNPM);
    chmodSync(join(bin, "pnpm"), 0o755);
    writeFileSync(join(dir, "log"), "");
    writeFileSync(join(dir, "output"), "");
    writeFileSync(join(dir, "step.sh"), REPAIR.run);

    // The runner's shell for a `run:` without `shell:`.
    const result = spawnSync("bash", ["-e", join(dir, "step.sh")], {
      cwd: repo,
      encoding: "utf8",
      env: {
        ...ENV,
        PATH: [bin, ENV.PATH].join(delimiter),
        GITHUB_OUTPUT: join(dir, "output"),
        STUB_LOG: join(dir, "log"),
        STUB_FAIL: fail,
      },
    });
    return {
      code: result.status,
      err: result.stderr,
      calls: readFileSync(join(dir, "log"), "utf8").split("\n").filter(Boolean),
      output: readFileSync(join(dir, "output"), "utf8"),
      examples: readFileSync(join(repo, "examples", "pnpm-lock.yaml"), "utf8"),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const BASE = {
  examples: lockfile({
    svelte: "5.0.0",
    "@real-router/react": "0.40.0",
    "@real-router/vue": "0.29.0",
  }),
};

test("a release the bump took back goes to the version of the commit it branched from, before the dedupe", () => {
  const result = repair(BASE, {
    examples: lockfile({
      svelte: "5.1.0",
      "@real-router/react": "0.39.3",
      "@real-router/vue": "0.28.3",
    }),
  });

  assert.equal(result.code, 0, result.err);
  assert.equal(result.calls.length, 2, result.calls.join("\n"));

  const [update, dedupe] = result.calls.map((call) => call.split(" "));

  assert.deepEqual(update.slice(0, 3), ["--dir", "examples", "update"]);
  for (const arg of [
    "-r",
    "--lockfile-only",
    "--no-save",
    "--ignore-scripts",
    "@real-router/react@0.40.0",
    "@real-router/vue@0.29.0",
  ]) {
    assert.ok(update.includes(arg), `${update.join(" ")} lacks ${arg}`);
  }
  assert.ok(!update.some((arg) => arg.startsWith("svelte")), "the bump stays");
  assert.equal(dedupe.join(" "), "--dir examples dedupe --ignore-scripts");
  assert.equal(
    result.examples,
    lockfile({
      svelte: "5.1.0",
      "@real-router/react": "0.40.0",
      "@real-router/vue": "0.29.0",
    }),
  );
  assert.equal(result.output, "changed=true\n");
});

test("a bump that takes nothing back is deduped alone, and an untouched workspace is left alone", () => {
  const result = repair(BASE, {
    examples: BASE.examples.replace("version: 5.0.0", "version: 5.1.0"),
  });

  assert.equal(result.code, 0, result.err);
  assert.deepEqual(result.calls, ["--dir examples dedupe --ignore-scripts"]);
  assert.equal(result.output, "changed=false\n");
});

test("what master changed after the pull request branched is not the pull request's to repair", () => {
  const result = repair(
    BASE,
    { ".": lockfile({ turbo: "2.0.1" }) },
    {
      later: {
        examples: BASE.examples.replace("0.40.0", "0.41.0"),
        ".": lockfile({ turbo: "2.0.2" }),
      },
    },
  );

  assert.equal(result.code, 0, result.err);
  assert.deepEqual(result.calls, ["--dir . dedupe --ignore-scripts"]);
});

test("a version pnpm cannot put back fails the step, and nothing is said to have changed", () => {
  const result = repair(
    BASE,
    { examples: BASE.examples.replace("0.40.0", "0.39.3") },
    { fail: "update" },
  );

  assert.notEqual(result.code, 0);
  assert.equal(result.calls.length, 1, "no dedupe after it");
  assert.equal(result.output, "");
});

test("the checkout fetches the history the merge base is asked of", () => {
  const checkout = STEPS.find((step) =>
    step.uses?.startsWith("actions/checkout@"),
  );

  assert.equal(checkout?.with["fetch-depth"], 0);
});
