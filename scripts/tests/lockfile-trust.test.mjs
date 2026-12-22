// lockfile-trust.test.mjs — every pnpm workspace refuses a release whose trust
// evidence is weaker than an earlier release's, and the lockfile it trusts is
// verified before CI runs what it installs.
//
// Run:  node --test scripts/tests/lockfile-trust.test.mjs
//
// pnpm's `trustPolicy: no-downgrade` refuses a version published without the
// trusted publisher or provenance that an earlier version of its package
// carried. Each workspace sets it beside `trustLockfile: true`, and each half
// can go missing without a sound:
//   - without `trustPolicy`, such a release installs like any other;
//   - without `trustLockfile: true`, Dependabot's lockfile update fails on the
//     entries younger than its cooldown and runs again without the cooldown:
//     Dependabot passes `--config.trust-lockfile=true` itself only while
//     pnpm-workspace.yaml sets neither key.
// No install verifies a trusted lockfile, so two places do. `lint:dedupe`, on
// pre-push and in CI, runs `pnpm dedupe --check` in each workspace, which
// resolves every version under the policy. A step of ci.yml's `check` job
// verifies the lockfile of each workspace whose lockfile or
// pnpm-workspace.yaml a pull request changes. The step comes after the job's
// install, which runs no script, and before its first step that runs a
// dependency. Every job that installs a workspace whole waits for `check`.
// The cells pin that step and run it under bash, with git real and pnpm
// replaced.
//
// `trustPolicyExcludePrune` drops an exclusion once the lockfile no longer
// holds its version: an install or `pnpm dedupe` rewrites pnpm-workspace.yaml.
// So whatever commits a lockfile after `pnpm dedupe` commits the workspace's
// pnpm-workspace.yaml with it. Otherwise the next install leaves the tree
// dirty, and pre-push refuses a dirty tree.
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
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, posix } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { parse } from "yaml";

import { CHECKS } from "../checks.mjs";
import { readClosedYaml } from "../closed-yaml.mjs";
import { withoutGitEnv } from "../git-env.mjs";

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const read = (path) => readFileSync(join(ROOT, path), "utf8");

/** The pnpm workspaces: each directory whose lockfile git tracks, `.` the root. */
const WORKSPACES = execFileSync(
  "git",
  ["ls-files", "--", ":(glob)**/pnpm-lock.yaml"],
  { cwd: ROOT, encoding: "utf8" },
)
  .split("\n")
  .filter(Boolean)
  .map((file) => posix.dirname(file));

/** Each workspace's pnpm-workspace.yaml, read. */
const SETTINGS = Object.fromEntries(
  WORKSPACES.map((dir) => [
    dir,
    parse(read(posix.join(dir, "pnpm-workspace.yaml"))),
  ]),
);

/** An exclusion names one version: `name@1.2.3`, `@scope/name@1.2.3-rc.1`. */
const ONE_VERSION = /^(?:@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+(?:-[\w.-]+)?$/u;

const SETUP = "./.github/actions/setup";
const JOBS = readClosedYaml(read(".github/workflows/ci.yml")).toJS().jobs;
const CHECK_STEPS = JOBS.check.steps;

/** The step of `check` that verifies the changed lockfiles. */
const GATE_ID = "lockfile_trust";

/** The flags that make pnpm verify a lockfile it would otherwise trust. */
const VERIFY = "install --frozen-lockfile --lockfile-only --config.trust-lockfile=false";

const GATE_RUN = `set -euo pipefail
CHANGED=$(git diff --name-only HEAD^1 HEAD -- ':(glob)**/pnpm-lock.yaml' ':(glob)**/pnpm-workspace.yaml')
DIRS=$(printf '%s\\n' "$CHANGED" | sed -e '/^$/d' -e 's|/[^/]*$||' -e 's|^[^/]*\\.yaml$|.|' | sort -u)
while IFS= read -r dir; do
  [ -n "$dir" ] || continue
  pnpm --dir "$dir" ${VERIFY}
done <<< "$DIRS"
`;

/**
 * The jobs that install part of a workspace and run none of its npm packages,
 * each with the `install-args` that make it so.
 */
const PARTIAL = {
  // The root's `vale` alone, an `aqua:` binary that scripts/check-prose.sh runs.
  "prose-lint": "--frozen-lockfile --filter ./toolchain/repo>vale",
};

test("every pnpm workspace refuses a trust downgrade, trusts its lockfile, prunes its exclusions and opens no age window", () => {
  assert.ok(WORKSPACES.includes("."), `the root among ${WORKSPACES}`);
  assert.ok(WORKSPACES.length > 1, `workspaces: ${WORKSPACES}`);

  for (const [dir, settings] of Object.entries(SETTINGS)) {
    assert.equal(settings.trustPolicy, "no-downgrade", `${dir}: trustPolicy`);
    assert.equal(settings.trustLockfile, true, `${dir}: trustLockfile`);
    assert.equal(
      settings.trustPolicyExcludePrune,
      true,
      `${dir}: trustPolicyExcludePrune`,
    );
    assert.equal(
      settings.trustPolicyIgnoreAfter,
      undefined,
      `${dir}: trustPolicyIgnoreAfter admits every version older than it`,
    );
    for (const entry of settings.trustPolicyExclude ?? []) {
      assert.match(String(entry), ONE_VERSION, `${dir}: an exclusion`);
    }
  }
});

test("lint:dedupe resolves every workspace's versions again, on pre-push and in CI", () => {
  const check = CHECKS.find(({ id }) => id === "lint:dedupe");

  assert.ok(check?.stages.includes("pre-push"), "lint:dedupe runs on pre-push");
  assert.ok(check.stages.includes("ci"), "lint:dedupe runs in CI");

  const script = JSON.parse(read("package.json")).scripts["lint:dedupe"];
  const checked = script
    .split("&&")
    .map((command) =>
      /^\s*pnpm(?: --dir (\S+))? dedupe --check\s*$/u.exec(command),
    );

  assert.ok(checked.every(Boolean), `each command a dedupe check: ${script}`);
  assert.deepEqual(
    checked.map((match) => match[1] ?? ".").sort(),
    [...WORKSPACES].sort(),
    "the workspaces lint:dedupe checks",
  );
});

test("every job of ci.yml that installs a workspace whole waits for the check job", () => {
  const installing = Object.entries(JOBS).filter(
    ([id, job]) =>
      id !== "check" && (job.steps ?? []).some((step) => step.uses === SETUP),
  );

  assert.ok(installing.length > 5, `jobs with the setup action: ${installing.length}`);
  for (const [id, job] of installing) {
    if (Object.hasOwn(PARTIAL, id)) {
      const setup = job.steps.find((step) => step.uses === SETUP);

      assert.equal(setup.with?.["install-args"], PARTIAL[id], `${id} installs part`);
      continue;
    }
    assert.ok([job.needs ?? []].flat().includes("check"), `${id} needs check`);
  }
});

test("the check job verifies the changed lockfiles right after its install, before a step runs a dependency", () => {
  const setup = CHECK_STEPS.findIndex((step) => step.uses === SETUP);
  const gate = CHECK_STEPS.findIndex((step) => step.id === GATE_ID);

  assert.ok(setup >= 0, "check installs through the setup action");
  assert.match(
    String(CHECK_STEPS[setup].with?.["install-args"]),
    /(?:^|\s)--ignore-scripts(?:\s|$)/u,
    "the install before the step runs no script",
  );
  assert.equal(gate, setup + 1, "the step right after the install");
  assert.equal(
    CHECK_STEPS[gate].if,
    CHECK_STEPS[setup].if,
    "it runs whenever the install runs",
  );
  assert.deepEqual(Object.keys(CHECK_STEPS[gate]), ["name", "id", "if", "run"]);
  assert.equal(CHECK_STEPS[gate].run, GATE_RUN);
});

/**
 * Runs the step in a repository of two commits, the second writing `changed`,
 * with `pnpm` a stand-in that logs its arguments and fails in `failIn`. With
 * `changed` null the repository has one commit, and `HEAD^1` does not resolve.
 *
 * @param {string[] | null} changed
 * @param {string} [failIn]
 * @returns {{ code: number | null, calls: string[] }}
 */
function runGate(changed, failIn) {
  const dir = mkdtempSync(join(tmpdir(), "lockfile-trust-"));

  try {
    const repo = join(dir, "repo");
    const bin = join(dir, "bin");
    const log = join(dir, "pnpm.log");
    const env = withoutGitEnv({ ...process.env });
    const git = (...args) =>
      execFileSync(
        "git",
        [
          "-c",
          "user.name=test",
          "-c",
          "user.email=test@example.com",
          "-c",
          "commit.gpgsign=false",
          "-c",
          "core.hooksPath=/dev/null",
          ...args,
        ],
        { cwd: repo, env, stdio: "pipe" },
      );
    const write = (file, text) => {
      mkdirSync(dirname(join(repo, file)), { recursive: true });
      writeFileSync(join(repo, file), text);
    };

    mkdirSync(repo);
    mkdirSync(bin);
    git("init", "-q");
    for (const ws of [".", "examples", "cross-router-bench"]) {
      write(posix.join(ws, "pnpm-lock.yaml"), "base\n");
      write(posix.join(ws, "pnpm-workspace.yaml"), "base\n");
    }
    write("README.md", "base\n");
    git("add", "-A");
    git("commit", "-q", "-m", "base");
    if (changed !== null) {
      for (const file of changed) write(file, "head\n");
      git("add", "-A");
      git("commit", "-q", "--allow-empty", "-m", "head");
    }
    writeFileSync(log, "");
    writeFileSync(
      join(bin, "pnpm"),
      `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\n[ "$2" = '${failIn ?? ""}' ] && exit 1\nexit 0\n`,
    );
    chmodSync(join(bin, "pnpm"), 0o755);

    const result = spawnSync("bash", ["-e", "-c", GATE_RUN], {
      cwd: repo,
      encoding: "utf8",
      env: { ...env, PATH: [bin, env.PATH].join(delimiter) },
    });

    return {
      code: result.status,
      calls: readFileSync(log, "utf8").split("\n").filter(Boolean),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const verified = (...dirs) => dirs.map((dir) => `--dir ${dir} ${VERIFY}`);

test("the step verifies each workspace whose lockfile or pnpm-workspace.yaml changed, once", () => {
  assert.deepEqual(runGate(["pnpm-lock.yaml"]), {
    code: 0,
    calls: verified("."),
  });
  assert.deepEqual(runGate(["pnpm-workspace.yaml", "pnpm-lock.yaml"]), {
    code: 0,
    calls: verified("."),
  });

  const several = runGate([
    "examples/pnpm-workspace.yaml",
    "cross-router-bench/pnpm-lock.yaml",
    "examples/pnpm-lock.yaml",
  ]);

  assert.equal(several.code, 0);
  assert.deepEqual(
    [...several.calls].sort(),
    verified("cross-router-bench", "examples").sort(),
  );
});

test("the step verifies nothing when no lockfile or pnpm-workspace.yaml changed", () => {
  assert.deepEqual(runGate(["README.md"]), { code: 0, calls: [] });
  assert.deepEqual(runGate([]), { code: 0, calls: [] });
});

test("the step fails when pnpm refuses a lockfile, and when git cannot name the change", () => {
  const refused = runGate(
    ["examples/pnpm-lock.yaml", "cross-router-bench/pnpm-lock.yaml"],
    "examples",
  );

  assert.notEqual(refused.code, 0, "a refused lockfile fails the step");
  assert.ok(refused.calls.some((call) => call.startsWith("--dir examples ")));
  assert.notEqual(runGate(null).code, 0, "a git that fails fails the step");
  assert.deepEqual(runGate(null).calls, []);
});

/** The words of a shell line that name a lockfile or pnpm-workspace.yaml literally. */
function namedFiles(line) {
  return line
    .split(/\s+/u)
    .map((word) => word.replaceAll(/["';]/gu, ""))
    .filter((word) => /^(?:[\w.-]+\/)*pnpm-(?:lock|workspace)\.yaml$/u.test(word));
}

/** The lines of `text` that name a lockfile, each with its workspace file missing beside it. */
function lockfilesAlone(lines) {
  const alone = [];

  for (const line of lines) {
    const files = new Set(namedFiles(line));
    for (const file of files) {
      if (!file.endsWith("pnpm-lock.yaml")) continue;
      const settings = posix.join(posix.dirname(file), "pnpm-workspace.yaml");
      if (!files.has(settings)) alone.push(`${line.trim()} — no ${settings}`);
    }
  }
  return alone;
}

const PRE_COMMIT = read(".husky/pre-commit").split("\n");
const DEDUPE_STEPS = readClosedYaml(
  read(".github/workflows/dependabot-dedupe.yml"),
).toJS().jobs.dedupe.steps;

test("a lockfile committed after pnpm dedupe goes with its workspace's pnpm-workspace.yaml", () => {
  const hookAdds = PRE_COMMIT.filter((line) => /^\s*git add\s/u.test(line));
  const workflowLines = DEDUPE_STEPS.flatMap((step) =>
    String(step.run ?? "").split("\n"),
  ).filter((line) => /^\s*(?:git add|if git diff --quiet --)\s/u.test(line));

  assert.ok(hookAdds.length >= WORKSPACES.length, `the hook's git add lines: ${hookAdds.length}`);
  assert.equal(
    workflowLines.length,
    2,
    "the dedupe workflow's change check and its git add",
  );
  assert.deepEqual(lockfilesAlone(hookAdds), [], ".husky/pre-commit");
  assert.deepEqual(lockfilesAlone(workflowLines), [], "dependabot-dedupe.yml");
});
