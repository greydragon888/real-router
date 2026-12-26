// verify.test.mjs — scripts/verify.mjs on fixture registries: order and exit
// code, the git environment each stage gives a check, tools and their
// alternatives, SKIP and FAIL by stage, --context, the CI output, and the
// `release-pr` context Repo Lints adds.
//
// Run:  node --test scripts/tests/verify.test.mjs
//       (in the tooling group, and in CI in Repo Lints' step for
//       `node:skip-facts` as well, outside verify: the contexts and the `plan`
//       this suite holds decide whether that group runs)
//
// The git-environment cells run real commits in throwaway repositories, each
// next to a control arm that shows the difference the cell is about: a cell
// that cannot fail proves nothing.
//
// ⚠ The harness drops GITHUB_ACTIONS, GITHUB_STEP_SUMMARY, VERIFY_STAGE and
// every GIT_*, TELEMETRY_* and TURBO_* variable from the environment it
// inherits, and each cell sets what it needs. This suite runs inside
// `verify --stage ci` in CI and inside pre-push on a push from a linked
// worktree; inherited, those would write the fixtures into the summary of the
// real run, aim their git calls at this repository and report the fixtures to
// the telemetry collector.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  jobKeys,
  lastStep,
  topLevelKeysClosed,
  workflowEnvClosed,
} from "../ci-gate.mjs";
import { CLEAN_ENV } from "../check-id.mjs";
import { CHECKS } from "../checks.mjs";
import { readClosedYaml } from "../closed-yaml.mjs";
import { localEnvVars } from "../git-env.mjs";
import { readWorkflows } from "../runner-labels.mjs";
import { TOOLING } from "../scripts-tests.mjs";
import {
  CONTEXT_FACTS,
  CONTEXTS,
  DEPENDABOT_ACTIONS,
  contextsOf,
} from "../verify.mjs";

const repoRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const VERIFY = join(repoRoot, "scripts", "verify.mjs");
const GIT_ENV_MODULE = pathToFileURL(
  join(repoRoot, "scripts", "git-env.mjs"),
).href;

// Repo Lints runs this file with the run's facts in its env; a cell passes its own.
const DROPPED = new Set([
  "GITHUB_ACTIONS",
  "GITHUB_STEP_SUMMARY",
  "VERIFY_STAGE",
  ...CONTEXT_FACTS,
]);
const ENV = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(?:GIT|TELEMETRY|TURBO)_/.test(key) && !DROPPED.has(key),
    ),
  ),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
};

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "verify-")));
after(() => rmSync(scratch, { recursive: true, force: true }));

let serial = 0;
const fresh = (name) => {
  const dir = join(scratch, `${name}-${++serial}`);
  mkdirSync(dir);
  return dir;
};

/** A registry module holding `checks`; returns its path. */
function registry(checks) {
  const file = join(fresh("registry"), "checks.mjs");
  writeFileSync(
    file,
    `export const CHECKS = ${JSON.stringify(checks, null, 2)};\n`,
  );
  return file;
}

/** A check that appends `text` to `log` and exits with `code`. */
const writes = (id, log, text, stages, extra = {}, code = 0) => ({
  id,
  run: [
    process.execPath,
    "-e",
    `require("fs").appendFileSync(${JSON.stringify(log)}, ${JSON.stringify(text)}); process.exit(${code});`,
  ],
  stages,
  why: `fixture ${id}`,
  ...extra,
});

function verify(args, { env = {}, cwd = scratch } = {}) {
  return spawnSync(process.execPath, [VERIFY, ...args], {
    cwd,
    env: { ...ENV, ...env },
    encoding: "utf8",
  });
}

const read = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

const git = (cwd, ...args) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    cwd,
    env: ENV,
    encoding: "utf8",
    stdio: "pipe",
  }).trim();

// ── Order and exit code ──────────────────────────────────────────────────────

test("the checks of the stage run in registry order, and the first failure stops the run with its code", () => {
  const log = join(fresh("order"), "log");
  const file = registry([
    writes("a", log, "a\n", ["pre-push"]),
    writes("b", log, "b\n", ["pre-push"], {}, 3),
    writes("c", log, "c\n", ["pre-push"]),
    writes("d", log, "d\n", ["ci"]),
  ]);

  const run = verify(["--stage", "pre-push", "--registry", file]);

  assert.equal(run.status, 3, run.stdout + run.stderr);
  assert.equal(read(log), "a\nb\n");
});

test("a stage runs its own checks only, and a clean run exits 0", () => {
  const log = join(fresh("stage"), "log");
  const file = registry([
    writes("a", log, "a\n", ["pre-commit", "pre-push"]),
    writes("b", log, "b\n", ["pre-push"]),
    writes("c", log, "c\n", ["pre-commit"]),
  ]);

  const run = verify(["--stage", "pre-commit", "--registry", file]);

  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.equal(read(log), "a\nc\n");
});

test("a command that cannot start fails the run with 127", () => {
  const file = registry([
    { id: "x", run: ["no-such-binary-6f1c"], stages: ["pre-push"], why: "x" },
  ]);

  const run = verify(["--stage", "pre-push", "--registry", file]);

  assert.equal(run.status, 127, run.stdout + run.stderr);
});

test("no stage, an unknown stage or an unknown context is a usage error", () => {
  const file = registry([]);

  for (const args of [
    [],
    ["--stage", "pre-merge"],
    ["--stage", "ci", "--context", "dependabot"],
    ["--stage", "ci", "--registry"],
  ]) {
    const run = verify([
      ...args,
      ...(args.includes("--registry") ? [] : ["--registry", file]),
    ]);
    assert.equal(
      run.status,
      2,
      `${args.join(" ")}: ${run.stdout}${run.stderr}`,
    );
    assert.match(run.stderr, /usage: verify\.mjs --stage/);
  }
});

// ── What a check sees ────────────────────────────────────────────────────────

test("each check sees VERIFY_STAGE, the stage it runs in", () => {
  for (const stage of ["pre-commit", "pre-push", "ci"]) {
    const log = join(fresh("stage-var"), "log");
    const file = registry([
      {
        id: "s",
        run: [
          process.execPath,
          "-e",
          `require("fs").writeFileSync(${JSON.stringify(log)}, String(process.env.VERIFY_STAGE));`,
        ],
        stages: [stage],
        why: "s",
      },
    ]);

    const run = verify(["--stage", stage, "--registry", file]);

    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(read(log), stage);
  }
});

test("git's repository variables are off in every stage, except GIT_INDEX_FILE in pre-commit", () => {
  const names = localEnvVars();
  assert.ok(
    names.includes("GIT_DIR") && names.includes("GIT_INDEX_FILE"),
    names.join(" "),
  );
  const planted = Object.fromEntries(
    names.map((name) => [name, `/planted/${name}`]),
  );

  for (const [stage, seen] of [
    ["pre-commit", ["GIT_INDEX_FILE"]],
    ["pre-push", []],
    ["ci", []],
  ]) {
    const log = join(fresh("git-vars"), "log");
    const file = registry([
      {
        id: "v",
        run: [
          process.execPath,
          "-e",
          `require("fs").writeFileSync(${JSON.stringify(log)}, JSON.stringify(${JSON.stringify(names)}.filter((n) => n in process.env)));`,
        ],
        stages: [stage],
        why: "v",
      },
    ]);

    const run = verify(["--stage", stage, "--registry", file], {
      env: planted,
    });

    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.deepEqual(JSON.parse(read(log)), seen, stage);
  }
});

/**
 * A repository with `c` committed, `a` staged for a `git commit -o a`, a
 * stranger `d` staged beside it, and a pre-commit hook that runs `verify` on
 * `file` at `stage`.
 */
function repoWithStranger(file, stage) {
  const dir = fresh("repo");
  git(dir, "init", "-q");
  writeFileSync(join(dir, "c"), "c\n");
  git(dir, "add", "c");
  git(dir, "commit", "-q", "--no-verify", "-m", "c");
  writeFileSync(join(dir, "a"), "a\n");
  writeFileSync(join(dir, "d"), "d\n");
  git(dir, "add", "a", "d");

  const hooks = fresh("hooks");
  writeFileSync(
    join(hooks, "pre-commit"),
    `#!/bin/sh\nexec "${process.execPath}" "${VERIFY}" --stage ${stage} --registry "${file}"\n`,
  );
  chmodSync(join(hooks, "pre-commit"), 0o755);
  git(dir, "config", "core.hooksPath", hooks);
  return dir;
}

/** `git commit -o a` in `dir`, hermetic. */
const commitOnly = (dir) =>
  spawnSync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "commit",
      "-q",
      "-o",
      "a",
      "-m",
      "a",
    ],
    {
      cwd: dir,
      env: ENV,
      encoding: "utf8",
    },
  );

test("pre-commit judges the index of the commit being made; without GIT_INDEX_FILE a check would see the stranger", () => {
  const lsFiles = (log) => [
    process.execPath,
    "-e",
    `require("fs").writeFileSync(${JSON.stringify(log)}, require("child_process").execFileSync("git", ["ls-files"], { encoding: "utf8" }));`,
  ];

  const seen = {};
  for (const stage of ["pre-commit", "pre-push"]) {
    const log = join(fresh("ls"), "log");
    const file = registry([
      { id: "ls", run: lsFiles(log), stages: [stage], why: "ls" },
    ]);
    const dir = repoWithStranger(file, stage);

    const commit = commitOnly(dir);

    assert.equal(commit.status, 0, commit.stdout + commit.stderr);
    seen[stage] = read(log);
  }

  assert.equal(seen["pre-commit"], "a\nc\n");
  // Control arm: the same hook at a stage that drops GIT_INDEX_FILE reads
  // .git/index, where the stranger is staged.
  assert.equal(seen["pre-push"], "a\nc\nd\n");
});

test("a pre-commit check that builds its own repository through withoutGitEnv leaves the commit alone", () => {
  const script = join(fresh("own-repo"), "own-repo.mjs");
  writeFileSync(
    script,
    [
      'import { execFileSync } from "node:child_process";',
      'import { mkdtempSync, writeFileSync } from "node:fs";',
      'import { join } from "node:path";',
      `import { withoutGitEnv } from ${JSON.stringify(GIT_ENV_MODULE)};`,
      "const [scratch, mode] = process.argv.slice(2);",
      'const env = mode === "clean" ? withoutGitEnv(process.env) : process.env;',
      'const own = mkdtempSync(join(scratch, "own-"));',
      'const g = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: own, env, stdio: "pipe" });',
      'g("init", "-q");',
      'writeFileSync(join(own, "f"), "f\\n");',
      'g("add", "f");',
      "",
    ].join("\n"),
  );

  const committed = {};
  for (const mode of ["clean", "raw"]) {
    const file = registry([
      {
        id: "own",
        run: [process.execPath, script, fresh("own-scratch"), mode],
        stages: ["pre-commit"],
        why: "own",
      },
    ]);
    const dir = repoWithStranger(file, "pre-commit");

    const commit = commitOnly(dir);

    committed[mode] =
      commit.status === 0
        ? git(dir, "show", "--name-only", "--format=", "HEAD")
            .split("\n")
            .sort()
            .join(" ")
        : `failed: ${commit.stderr.trim().split("\n").at(-1)}`;
  }

  assert.equal(committed.clean, "a");
  // Control arm: with the environment it inherited, the inner `git add` writes
  // into the index of the outer commit.
  assert.notEqual(committed.raw, "a", committed.raw);
});

test("without GIT_DIR a check finds its repository from its directory, in the main checkout and in a linked worktree", () => {
  const main = fresh("main");
  git(main, "init", "-q");
  mkdirSync(join(main, "sub"));
  writeFileSync(join(main, "sub", "f"), "f\n");
  git(main, "add", ".");
  git(main, "commit", "-q", "--no-verify", "-m", "f");
  const worktree = join(scratch, `wt-${++serial}`);
  git(main, "worktree", "add", "-q", worktree);

  const topLevel = (log) => [
    process.execPath,
    "-e",
    `process.chdir("sub"); require("fs").writeFileSync(${JSON.stringify(log)}, require("child_process").execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim());`,
  ];

  // The GIT_DIR git exports to a hook: the main `.git`, or the worktree's own
  // directory under it.
  for (const [cwd, gitDir] of [
    [main, git(main, "rev-parse", "--absolute-git-dir")],
    [worktree, git(worktree, "rev-parse", "--absolute-git-dir")],
  ]) {
    const log = join(fresh("top"), "log");
    const file = registry([
      { id: "top", run: topLevel(log), stages: ["pre-push"], why: "top" },
    ]);

    const run = verify(["--stage", "pre-push", "--registry", file], {
      cwd,
      env: { GIT_DIR: gitDir },
    });

    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(read(log), cwd);

    // Control arm: the same command with GIT_DIR inherited takes its own
    // directory for the root of the work tree.
    const inherited = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: join(cwd, "sub"),
      env: { ...ENV, GIT_DIR: gitDir },
      encoding: "utf8",
    }).trim();
    assert.equal(inherited, join(cwd, "sub"));
  }
});

// ── Tools ────────────────────────────────────────────────────────────────────

/** A directory holding an executable stub for each of `names`. */
function stubs(...names) {
  const bin = fresh("bin");
  for (const name of names) {
    writeFileSync(join(bin, name), "#!/bin/sh\nexit 0\n");
    chmodSync(join(bin, name), 0o755);
  }
  return bin;
}

test("any one alternative of a tool will do: no semgrep, but uvx, and the check runs", () => {
  const log = join(fresh("alt"), "log");
  const file = registry([
    writes("sast", log, "ran\n", ["pre-push", "ci"], {
      tools: [["semgrep-6f1c-absent", "uvx-6f1c"]],
    }),
  ]);
  const PATH = `${stubs("uvx-6f1c")}${delimiter}${ENV.PATH ?? ""}`;

  for (const stage of ["pre-push", "ci"]) {
    const run = verify(["--stage", stage, "--registry", file], {
      env: { PATH },
    });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  }
  assert.equal(read(log), "ran\nran\n");
});

test("a missing tool is a loud SKIP in a hook and a FAIL in CI", () => {
  const log = join(fresh("missing"), "log");
  const file = registry([
    writes("needs", log, "needs\n", ["pre-commit", "pre-push", "ci"], {
      tools: ["tool-6f1c-absent"],
    }),
    writes("after", log, "after\n", ["pre-commit", "pre-push", "ci"]),
  ]);

  for (const stage of ["pre-commit", "pre-push"]) {
    const run = verify(["--stage", stage, "--registry", file]);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(
      run.stdout,
      /SKIP needs: tool-6f1c-absent not found — the check did NOT run/,
    );
  }
  assert.equal(read(log), "after\nafter\n");

  const ci = verify(["--stage", "ci", "--registry", file]);
  assert.equal(ci.status, 127, ci.stdout + ci.stderr);
  assert.match(ci.stdout, /needs: tool-6f1c-absent not found/);
  assert.equal(read(log), "after\nafter\n", "CI stops at the failure");
});

test("a tool in node_modules/.bin of verify's root is found and runs, as `pnpm run` puts that directory first on PATH", () => {
  // A copy of verify, so the root is a fixture's: its `node_modules/.bin`
  // holds the tool, and the PATH the run inherits does not.
  const root = fresh("root");
  mkdirSync(join(root, "scripts"));
  for (const name of ["verify.mjs", "git-env.mjs", "verify-telemetry.mjs"]) {
    copyFileSync(join(repoRoot, "scripts", name), join(root, "scripts", name));
  }
  const bin = join(root, "node_modules", ".bin");
  mkdirSync(bin, { recursive: true });
  const log = join(fresh("local"), "log");
  writeFileSync(
    join(bin, "tool-6f1c-local"),
    `#!/bin/sh\nprintf '%s\\n' "$VERIFY_STAGE" >> ${JSON.stringify(log)}\n`,
  );
  chmodSync(join(bin, "tool-6f1c-local"), 0o755);
  const file = registry([
    {
      id: "local",
      run: ["tool-6f1c-local"],
      stages: ["pre-push", "ci"],
      tools: ["tool-6f1c-local"],
      why: "fixture local",
    },
  ]);

  // Once with the inherited PATH alone, and once with a tool of the same name
  // on it: the root's is found without it, and runs ahead of it.
  const shadow = fresh("shadow");
  writeFileSync(
    join(shadow, "tool-6f1c-local"),
    `#!/bin/sh\necho inherited >> ${JSON.stringify(log)}\n`,
  );
  chmodSync(join(shadow, "tool-6f1c-local"), 0o755);

  for (const PATH of [ENV.PATH ?? "", `${shadow}${delimiter}${ENV.PATH ?? ""}`]) {
    for (const stage of ["pre-push", "ci"]) {
      // From another directory: the root is verify's, not the caller's.
      const run = spawnSync(
        process.execPath,
        [join(root, "scripts", "verify.mjs"), "--stage", stage, "--registry", file],
        { cwd: scratch, env: { ...ENV, PATH }, encoding: "utf8" },
      );
      assert.equal(run.status, 0, `${stage}: ${run.stdout}${run.stderr}`);
      assert.doesNotMatch(run.stdout, /not found/, stage);
    }
  }
  assert.equal(
    read(log),
    "pre-push\nci\npre-push\nci\n",
    "the root's tool ran in both stages, with and without the other one",
  );
});

// ── CI contexts ──────────────────────────────────────────────────────────────

test("--context skips in CI the checks whose ciSkip names it, before looking for their tools", () => {
  const log = join(fresh("context"), "log");
  const file = registry([
    writes("docs", log, "docs\n", ["pre-push", "ci"], {
      ciSkip: ["dependabot-pr", "no-source"],
    }),
    writes("sast", log, "sast\n", ["ci"], {
      ciSkip: ["no-source"],
      tools: ["tool-6f1c-absent"],
    }),
    writes("deps", log, "deps\n", ["pre-push", "ci"]),
  ]);

  const ci = verify([
    "--stage",
    "ci",
    "--context",
    "dependabot-pr,no-source",
    "--registry",
    file,
  ]);
  assert.equal(ci.status, 0, ci.stdout + ci.stderr);
  assert.match(ci.stdout, /SKIP docs: ciSkip dependabot-pr/);
  assert.match(ci.stdout, /SKIP sast: ciSkip no-source/);
  assert.equal(read(log), "deps\n");

  // A hook runs every check of its stage: ciSkip is a CI rule.
  const hook = verify([
    "--stage",
    "pre-push",
    "--context",
    "dependabot-pr",
    "--registry",
    file,
  ]);
  assert.equal(hook.status, 0, hook.stdout + hook.stderr);
  assert.equal(read(log), "deps\ndocs\ndeps\n");
});

// ── The CI contexts of Repo Lints ────────────────────────────────────────────
//
// `contextsOf` in verify.mjs derives a run's contexts from the facts the
// `Run the checks` step of ci.yml passes in its `env:`, and the cells below
// hold its table. The wiring is read closed: the workflow's top-level keys and
// `env:` names, the job's keys — it has no `env:` of its own — and the step,
// whose `env:` is exactly the facts, each bound to its one expression, and
// semgrep's pins, and whose script is exactly the call of `verify`. A variable
// a shell or node reads at startup is not one of those names.
// What earlier steps of the job write to $GITHUB_ENV reaches this step, whose
// own `env:` wins only for the names it sets. The steps before the skip
// machinery's, and those of `.github/actions/setup`, are held key for key
// below, with the file its stamp step runs, so the setup action's stamp is
// the one part of this repository that writes there. ⚠ What the actions they
// call write — `actions/checkout`, `pnpm/action-setup`, `actions/setup-node`,
// `astral-sh/setup-uv` — and what `pnpm install` runs is not read.

const CI = readFileSync(
  join(repoRoot, ".github", "workflows", "ci.yml"),
  "utf8",
);
const REPOSITORY = "greydragon888/real-router";

/**
 * The keys Repo Lints may carry. `timeout-minutes` can only end the job as
 * cancelled, which fails the gate; any other key changes how its step runs, or
 * whether.
 */
const CHECKS_JOB_KEYS = new Set([
  "name",
  "runs-on",
  "timeout-minutes",
  "needs",
  "steps",
]);

/** The step's `env:`: each fact `contextsOf` reads, bound to its expression, and semgrep's pins. */
const CHECKS_STEP_ENV = {
  PR_AUTHOR: "${{ github.event.pull_request.user.login }}",
  ACTOR: "${{ github.actor }}",
  HAS_DEDUPE_FIXER: "${{ secrets.DEPENDABOT_PUSH_TOKEN != '' }}",
  HEAD_REF: "${{ github.head_ref }}",
  HEAD_REPO: "${{ github.event.pull_request.head.repo.full_name }}",
  REPO: "${{ github.repository }}",
  NO_SOURCE: "${{ needs.check.outputs.no_source }}",
  SEMGREP_VERSION: /^"\d+\.\d+\.\d+"$/,
  SEMGREP_EXCLUDE_NEWER: /^"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ"$/,
};

/** The step's script. */
const CHECKS_SCRIPT = "node scripts/verify.mjs --stage ci\n";

/**
 * Repo Lints' `Run the checks` step, read closed. The workflow reads closed
 * (`readClosedYaml`), its top-level keys and `env:`
 * names are closed (`scripts/ci-gate.mjs`), the job's keys are those above,
 * the step is read by `lastStep` with the names of `CHECKS_STEP_ENV`, each
 * bound as it says, and its script is `CHECKS_SCRIPT`. Any other shape returns
 * `undefined`.
 *
 * @param {string} yaml the text of ci.yml
 * @returns {{ env: Record<string, string>, run: string } | undefined}
 */
function parseChecksStep(yaml) {
  if (!topLevelKeysClosed(yaml) || !workflowEnvClosed(yaml)) return undefined;

  let keys;
  try {
    keys = jobKeys(yaml, "repo-lints");
  } catch {
    return undefined;
  }
  if (!keys || !keys.every((key) => CHECKS_JOB_KEYS.has(key))) return undefined;

  const names = Object.keys(CHECKS_STEP_ENV);
  const step = lastStep(yaml, "repo-lints", "Run the checks", new Set(names));

  if (!step || step.run !== CHECKS_SCRIPT) return undefined;
  if (Object.keys(step.env).length !== names.length) return undefined;

  for (const [name, bound] of Object.entries(CHECKS_STEP_ENV)) {
    const value = step.env[name];
    if (value === undefined) return undefined;
    if (bound instanceof RegExp ? !bound.test(value) : value !== bound)
      return undefined;
  }

  return step;
}

/** Every fact set, the way the release PR of a run Dependabot started would set them. */
const ALL_FACTS = {
  PR_AUTHOR: "dependabot[bot]",
  ACTOR: "dependabot[bot]",
  HAS_DEDUPE_FIXER: "true",
  HEAD_REF: "changeset-release/master",
  HEAD_REPO: REPOSITORY,
  REPO: REPOSITORY,
  NO_SOURCE: "true",
};

test("Repo Lints' step binds the facts and calls verify, and nothing else", () => {
  assert.ok(
    parseChecksStep(CI),
    "parseChecksStep() could not read Repo Lints' `Run the checks` step",
  );
});

test("Repo Lints runs node:skip-facts in a step of its own before verify, and nothing in it can keep it from failing", () => {
  // The step before `Run the checks`: its name, `shell: sh` and a plain
  // one-line `run:` — the check's command behind `CLEAN_ENV` — and no other
  // key. An `if:`, a `continue-on-error:` or an `env:` could keep its tests
  // from failing the job; `sh` reads no BASH_ENV, and `CLEAN_ENV` hands node
  // PATH and HOME alone, so of what an earlier step writes to $GITHUB_ENV only
  // those two reach it.
  const steps = readClosedYaml(CI).getIn(["jobs", "repo-lints", "steps"], true);
  const step = steps.items.at(-2);
  const run = step.get("run", true);

  assert.deepEqual(
    step.items.map((pair) => String(pair.key.value)),
    ["name", "shell", "run"],
  );
  assert.equal(step.get("name"), "Hold the skip machinery");
  assert.equal(step.get("shell"), "sh");
  assert.equal(run.type, "PLAIN");
  assert.equal(
    run.value,
    CLEAN_ENV +
      CHECKS.find((check) => check.id === "node:skip-facts").run.join(" "),
  );
});

test("the step's command keeps a failing suite failing under an injected NODE_TEST_CONTEXT or BASH_ENV, where a bare node --test and bash would not", () => {
  // What a step above, or the setup action, could write to $GITHUB_ENV: a
  // NODE_TEST_CONTEXT under which a failing suite exits 0, or a BASH_ENV that
  // exits at once. The runner refuses a NODE_OPTIONS there. A failing suite
  // stands in for the step's own.
  const dir = fresh("hold");
  const suite = join(dir, "fails.test.mjs");
  const payload = join(dir, "exit.sh");
  writeFileSync(
    suite,
    'import { test } from "node:test";\ntest("fails", () => {\n  throw new Error("ran");\n});\n',
  );
  writeFileSync(payload, "exit 0\n");
  const step = readClosedYaml(CI)
    .getIn(["jobs", "repo-lints", "steps"], true)
    .items.at(-2);
  const command = String(step.get("run")).replace(
    / node --test .*$/,
    ` node --test ${suite}`,
  );
  // As the runner runs a step: its text in a file, `sh -e {0}`. Under `-c`,
  // with stdin a socket and no SHLVL, bash takes itself for a shell rshd
  // started and reads ~/.bashrc in place of BASH_ENV.
  let scripts = 0;
  const status = (shell, text) => {
    const script = join(dir, `step-${++scripts}.sh`);
    writeFileSync(script, `${text}\n`);
    return spawnSync(shell, ["-e", script], {
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_TEST_CONTEXT: "child-v8",
        BASH_ENV: payload,
      },
      stdio: "ignore",
    }).status;
  };

  assert.ok(command.startsWith(CLEAN_ENV), command);
  assert.notEqual(status("sh", command), 0, "the step's command under sh");
  assert.equal(
    status("sh", `node --test ${suite}`),
    0,
    "control: a bare node --test, which NODE_TEST_CONTEXT lets exit 0",
  );
  assert.equal(
    status("bash", command),
    0,
    "control: the same command under bash, which reads BASH_ENV",
  );
});

/** The setup action every job of ci.yml calls. */
const SETUP = readFileSync(
  join(repoRoot, ".github", "actions", "setup", "action.yml"),
  "utf8",
);

/** The file the setup action's stamp step runs. */
const STAMP = readFileSync(
  join(repoRoot, ".github", "actions", "setup", "stamp.sh"),
  "utf8",
);

/** The stamp step's `run:`, which the mutants below extend. */
const STAMP_CALL = 'bash "$GITHUB_ACTION_PATH/stamp.sh"';

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

/**
 * A step as the rule below holds it: each key, a `uses:` up to its `@` — so a
 * new version of an action passes — the names of its `env:` and `with:`, and
 * the sha256 of its `run:`; everything else by value.
 */
const stepShape = (step) =>
  Object.fromEntries(
    Object.entries(step).map(([key, value]) => {
      if (key === "uses") return [key, String(value).split("@")[0]];
      if (key === "env" || key === "with") return [key, Object.keys(value)];
      if (key === "run") return [key, sha256(String(value))];
      return [key, value];
    }),
  );

/**
 * The steps of Repo Lints before the skip machinery's, and of the setup
 * action, as `stepShape` reads them, and the sha256 of `stamp.sh`: the setup
 * action's stamp step only calls it.
 */
function stepsBeforeHold(ci, setup, stamp = STAMP) {
  const steps = readClosedYaml(ci).toJS().jobs["repo-lints"].steps;
  return {
    job: steps.slice(0, -2).map(stepShape),
    setup: readClosedYaml(setup).toJS().runs.steps.map(stepShape),
    stamp: sha256(stamp),
  };
}

/**
 * Every step that runs before the skip machinery's: none can write to
 * $GITHUB_ENV or $GITHUB_PATH but the setup action's stamp, whose call and
 * file the sha256s hold. A changed `run:` or `stamp.sh` is a new hash here.
 */
const BEFORE_HOLD = {
  job: [
    {
      name: "Checkout",
      uses: "actions/checkout",
      with: ["persist-credentials", "fetch-depth"],
    },
    { name: "Setup (pnpm + Node + install)", uses: "./.github/actions/setup" },
    {
      name: "Install uv",
      uses: "astral-sh/setup-uv",
      with: ["version", "enable-cache"],
    },
  ],
  setup: [
    { name: "Install pnpm", uses: "pnpm/action-setup" },
    {
      name: "Setup Node.js",
      uses: "actions/setup-node",
      with: ["node-version-file", "package-manager-cache"],
    },
    {
      name: "Stamp CI identity for turbo telemetry",
      shell: "bash",
      run: "dbbda71c87a57ae9d46be5bab6f20232b47522ba95f223a49ea7fbadcf106a18",
    },
    {
      name: "Locate the pnpm store",
      id: "store",
      if: "inputs.store-cache != 'off'",
      shell: "bash",
      "working-directory": "${{ inputs.working-directory }}",
      env: ["WORKSPACE"],
      run: "626647ca7c9a3d25354c1e52530f17f38914214c284a374cb7bb96d8134cfa52",
    },
    {
      name: "Restore the pnpm store",
      id: "restore",
      if: "inputs.store-cache != 'off'",
      uses: "actions/cache/restore",
      with: ["path", "key", "restore-keys"],
    },
    {
      name: "Install dependencies",
      if: "inputs.install != 'false'",
      shell: "bash",
      "working-directory": "${{ inputs.working-directory }}",
      env: ["INSTALL_ARGS"],
      run: "d9092cf7a4abd1a395409defb31f75067b34194b114c6fe4463df6f9b2cbe831",
    },
    {
      name: "Prune the pnpm store",
      if: "inputs.store-cache == 'save' && steps.restore.outputs.cache-hit != 'true'",
      shell: "bash",
      "working-directory": "${{ inputs.working-directory }}",
      run: "01adcd90697fafcc87fdb9fc7320e807bd83661a683f68909522a64ef1069eb3",
    },
    {
      name: "Save the pnpm store",
      if: "inputs.store-cache == 'save' && steps.restore.outputs.cache-hit != 'true'",
      uses: "actions/cache/save",
      with: ["path", "key"],
    },
  ],
  stamp: "8d1e4ed947ef9c53512b7c12e15fc8c3df5401450e5bfca1c30f1e1df893026c",
};

test("the steps before the skip machinery's, and the setup action's, are these, key for key: none writes to the environment it inherits but the stamp", () => {
  assert.deepEqual(stepsBeforeHold(CI, SETUP), BEFORE_HOLD);
});

test("the setup action's directory tracks action.yml and stamp.sh alone: the rule above reads both", () => {
  // A file beside them that either runs would pass unread.
  const tracked = execFileSync(
    "git",
    ["ls-files", "-z", "--", join(".github", "actions", "setup")],
    { cwd: repoRoot, encoding: "utf8" },
  );

  assert.deepEqual(tracked.split("\0").filter(Boolean).sort(), [
    ".github/actions/setup/action.yml",
    ".github/actions/setup/stamp.sh",
  ]);
});

const HOLD_LINE = "      - name: Hold the skip machinery\n";
const STAMP_END = '} >> "$GITHUB_ENV"\n';
const once = (text, anchor, replacement) => {
  assert.equal(text.split(anchor).length, 2, `anchor: ${anchor}`);
  return text.replace(anchor, () => replacement);
};
const EXPORT = 'echo "NODE_TEST_CONTEXT=child-v8" >> "$GITHUB_ENV"';

for (const [name, ci, setup, stamp = STAMP] of [
  [
    "a step above writing NODE_TEST_CONTEXT to $GITHUB_ENV",
    once(
      CI,
      HOLD_LINE,
      `      - name: Tune node\n        run: ${EXPORT}\n\n${HOLD_LINE}`,
    ),
    SETUP,
  ],
  [
    "a step above exporting it through actions/github-script",
    once(
      CI,
      HOLD_LINE,
      `      - name: Tune node\n        uses: actions/github-script@v7\n        with:\n          script: core.exportVariable('NODE_TEST_CONTEXT', 'child-v8')\n\n${HOLD_LINE}`,
    ),
    SETUP,
  ],
  [
    "the store step writing it beside its outputs",
    CI,
    once(
      SETUP,
      '        } >> "$GITHUB_OUTPUT"\n',
      `        } >> "$GITHUB_OUTPUT"\n        ${EXPORT}\n`,
    ),
  ],
  [
    "the prune step writing it",
    CI,
    once(
      SETUP,
      "      run: pnpm store prune\n",
      `      run: |\n        pnpm store prune\n        ${EXPORT}\n`,
    ),
  ],
  [
    "the setup action's stamp writing it",
    CI,
    SETUP,
    once(
      STAMP,
      STAMP_END,
      `  printf 'NODE_TEST_CONTEXT=child-v8\\n'\n${STAMP_END}`,
    ),
  ],
  [
    "the stamp step writing it after the stamp",
    CI,
    once(
      SETUP,
      `      run: ${STAMP_CALL}\n`,
      `      run: |\n        ${STAMP_CALL}\n        ${EXPORT}\n`,
    ),
  ],
  [
    "a step appended to the setup action writing it",
    CI,
    `${SETUP}\n    - name: Tune node\n      shell: bash\n      run: ${EXPORT}\n`,
  ],
]) {
  test(`the steps before the skip machinery's are held: ${name} is refused`, () => {
    assert.notDeepEqual(stepsBeforeHold(ci, setup, stamp), BEFORE_HOLD);
  });
}

test("the steps before the skip machinery's are held up to each action's version", () => {
  const bumped = (text) => text.replace(/(uses: [\w./-]+)@[\w.-]+/g, "$1@v99");

  assert.notEqual(bumped(CI), CI);
  assert.notEqual(bumped(SETUP), SETUP);
  assert.deepEqual(stepsBeforeHold(bumped(CI), bumped(SETUP), STAMP), BEFORE_HOLD);
});

/**
 * Runs a stamp script the way its step does, under a bash of its own, with
 * /proc/cpuinfo read from `cpuinfo` instead: its exit status, and the lines it
 * wrote to $GITHUB_ENV.
 */
function stamped(text, cpuinfo) {
  const dir = fresh("stamp");
  const file = join(dir, "github-env");
  const script = join(dir, "stamp.sh");
  writeFileSync(file, "");
  writeFileSync(
    script,
    once(text, "/proc/cpuinfo 2>/dev/null", `${cpuinfo} 2>/dev/null`),
  );
  const run = spawnSync("bash", [script], {
    env: {
      PATH: process.env.PATH,
      GITHUB_ENV: file,
      GITHUB_JOB: "repo-lints",
      GITHUB_EVENT_NAME: "pull_request",
      GITHUB_ACTOR: "someone",
      RUNNER_ENVIRONMENT: "github-hosted",
      TURBO_TELEMETRY_JOB_SUFFIX: "x\nNODE_TEST_CONTEXT=child-v8\nZ=",
    },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return {
    status: run.status,
    stderr: run.stderr,
    lines: readFileSync(file, "utf8").split("\n").filter(Boolean),
  };
}

/**
 * A cpuinfo with one model name, which the stamp reduces to
 * `Test_CPU_2.00GHz`.
 */
function cpuinfo() {
  const file = join(fresh("cpuinfo"), "cpuinfo");
  writeFileSync(file, "processor\t: 0\nmodel name\t: Test CPU @ 2.00GHz\n");
  return file;
}

test("the setup action's stamp writes one variable to $GITHUB_ENV, whatever its matrix suffix holds", () => {
  // The suffix comes from a job's env, a workflow's `TURBO_*` too: a line
  // break in it would start a variable of its own, NODE_TEST_CONTEXT say.
  const { status, stderr, lines } = stamped(STAMP, cpuinfo());

  assert.equal(status, 0, stderr);
  assert.equal(lines.length, 1, lines.join("\n"));
  assert.match(
    lines[0],
    /^TURBO_EXPERIMENTAL_OTEL_RESOURCE=service\.name=turbo,.*,ci\.cpu=Test_CPU_2\.00GHz,/,
  );
  assert.ok(
    stamped(
      once(
        STAMP,
        '"${suffix:+-${suffix}}"',
        '"${TURBO_TELEMETRY_JOB_SUFFIX:+-${TURBO_TELEMETRY_JOB_SUFFIX}}"',
      ),
      cpuinfo(),
    ).lines.length > 1,
    "control: the suffix written as it comes adds variables",
  );
});

test("the stamp fails on an unreadable /proc/cpuinfo rather than write ci.cpu=unknown, by its own pipefail", () => {
  // A bash started from the step does not inherit the step's -eo pipefail,
  // so the file sets them; without pipefail the failing awk is masked.
  const missing = join(fresh("cpuinfo"), "missing");
  const failed = stamped(STAMP, missing);

  assert.notEqual(failed.status, 0);
  assert.deepEqual(failed.lines, []);

  const masked = stamped(
    once(STAMP, "set -eo pipefail\n", "set -e\n"),
    missing,
  );
  assert.equal(masked.status, 0, masked.stderr);
  assert.equal(masked.lines.length, 1);
  assert.match(
    masked.lines[0],
    /,ci\.cpu=unknown,/,
    "control: without pipefail the stamp writes ci.cpu=unknown",
  );
});

/** The workflows, by file name. */
const WORKFLOWS = readWorkflows(join(repoRoot, ".github", "workflows"));

/** The setup action: it stamps before it installs, in the order BEFORE_HOLD holds. */
const SETUP_ACTION = "./.github/actions/setup";

/**
 * The jobs that export turbo's metrics and install: a workflow's or job's
 * `env:` sets TURBO_EXPERIMENTAL_OTEL_ENDPOINT, and a step is the setup action
 * or runs `pnpm install`. `unstamped` are those where no step up to that one
 * is the setup action or runs the stamp file: their metrics carry none of the
 * labels the stamp writes.
 */
function exportingJobs(workflows) {
  const judged = [];
  const unstamped = [];
  const first = (steps, run) =>
    steps.findIndex(
      (step) => step.uses === SETUP_ACTION || run.test(step.run ?? ""),
    );

  for (const [file, text] of Object.entries(workflows)) {
    const workflow = readClosedYaml(text).toJS();
    for (const [id, job] of Object.entries(workflow.jobs ?? {})) {
      const env = { ...workflow.env, ...job.env };
      const steps = job.steps ?? [];
      const installs = first(steps, /\bpnpm\s+(?:install|i)\b/);
      if (!("TURBO_EXPERIMENTAL_OTEL_ENDPOINT" in env) || installs === -1) {
        continue;
      }
      judged.push(`${file}#${id}`);
      const stamps = first(steps, /\.github\/actions\/setup\/stamp\.sh\b/);
      if (stamps === -1 || stamps > installs) unstamped.push(`${file}#${id}`);
    }
  }

  return { judged, unstamped };
}

test("a job that exports turbo's metrics stamps before it installs: the setup action does", () => {
  const { judged, unstamped } = exportingJobs(WORKFLOWS);

  assert.deepEqual(unstamped, []);
  for (const job of ["post-merge.yml#build", "ci.yml#repo-lints"]) {
    assert.ok(judged.includes(job), `control: ${job} is judged`);
  }
});

const PM_SETUP =
  "      - name: Setup (pnpm + Node + install)\n        uses: ./.github/actions/setup\n";
const PM_INSTALL =
  "      - name: Install dependencies\n        run: pnpm install --frozen-lockfile\n";
const ENDPOINT = "TURBO_EXPERIMENTAL_OTEL_ENDPOINT: https://otlp.invalid\n";
/** A workflow whose one job installs and runs turbo, with no stamp. */
const exporting = (env, jobEnv = "") =>
  `on: push\n${env}jobs:\n  build:\n    runs-on: ubuntu-latest\n${jobEnv}    steps:\n      - run: pnpm install --frozen-lockfile\n      - run: pnpm turbo run build\n`;

for (const [name, workflows, job] of [
  [
    "post-merge.yml installing on its own in place of the setup action",
    () => ({
      ...WORKFLOWS,
      "post-merge.yml": once(WORKFLOWS["post-merge.yml"], PM_SETUP, PM_INSTALL),
    }),
    "post-merge.yml#build",
  ],
  [
    "post-merge.yml installing above the setup action",
    () => ({
      ...WORKFLOWS,
      "post-merge.yml": once(
        WORKFLOWS["post-merge.yml"],
        PM_SETUP,
        `${PM_INSTALL}\n${PM_SETUP}`,
      ),
    }),
    "post-merge.yml#build",
  ],
  [
    "a job of a workflow whose env sets the endpoint, installing on its own",
    () => ({ "extra.yml": exporting(`env:\n  ${ENDPOINT}`) }),
    "extra.yml#build",
  ],
  [
    "a job whose own env sets it",
    () => ({ "extra.yml": exporting("", `    env:\n      ${ENDPOINT}`) }),
    "extra.yml#build",
  ],
]) {
  test(`a job that exports turbo's metrics stamps before it installs: ${name} is refused`, () => {
    assert.deepEqual(exportingJobs(workflows()).unstamped, [job]);
  });
}

test("a job of a workflow that does not set the endpoint is not judged", () => {
  assert.deepEqual(exportingJobs({ "extra.yml": exporting("") }), {
    judged: [],
    unstamped: [],
  });
});

/**
 * The jobs whose steps run the stamp file themselves, and `early`, those where
 * no step before the first such step is `actions/setup-node` or the setup
 * action: the stamp writes `node -v` as `process.runtime.version`, and before
 * setup-node that is the image's Node. The setup action runs it after its own
 * setup-node step, in the order BEFORE_HOLD holds; no workflow runs it beside
 * the action, and the cells below hold the rule for one that would.
 */
function stampingJobs(workflows) {
  const judged = [];
  const early = [];
  for (const [file, text] of Object.entries(workflows)) {
    const workflow = readClosedYaml(text).toJS();
    for (const [id, job] of Object.entries(workflow.jobs ?? {})) {
      const steps = job.steps ?? [];
      const stamps = steps.findIndex((step) =>
        /\.github\/actions\/setup\/stamp\.sh\b/.test(step.run ?? ""),
      );
      if (stamps === -1) continue;
      judged.push(`${file}#${id}`);
      const node = steps.findIndex(
        (step) =>
          step.uses === SETUP_ACTION ||
          /^actions\/setup-node@/.test(step.uses ?? ""),
      );
      if (node === -1 || node > stamps) early.push(`${file}#${id}`);
    }
  }
  return { judged, early };
}

test("a job that runs the stamp file sets up Node before it, or the stamp writes the image's Node as the runtime's version", () => {
  assert.deepEqual(stampingJobs(WORKFLOWS).early, []);
});

/** A workflow whose one job runs `steps`, one `run:` or `uses:` line each. */
const stamping = (...steps) =>
  `on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n${steps.map((step) => `      - ${step}\n`).join("")}`;
const STAMP_RUN = "run: bash .github/actions/setup/stamp.sh";

for (const [name, workflows, job, early] of [
  [
    "a job stamping above its setup-node",
    () => ({ "extra.yml": stamping(STAMP_RUN, "uses: actions/setup-node@v7") }),
    "extra.yml#build",
    ["extra.yml#build"],
  ],
  [
    "a job stamping with no Node set up",
    () => ({ "extra.yml": stamping("uses: actions/checkout@v7", STAMP_RUN) }),
    "extra.yml#build",
    ["extra.yml#build"],
  ],
  [
    "a job stamping above the setup action",
    () => ({ "extra.yml": stamping(STAMP_RUN, `uses: ${SETUP_ACTION}`) }),
    "extra.yml#build",
    ["extra.yml#build"],
  ],
  [
    "a job stamping after the setup action",
    () => ({ "extra.yml": stamping(`uses: ${SETUP_ACTION}`, STAMP_RUN) }),
    "extra.yml#build",
    [],
  ],
  [
    "a job stamping after setup-node pinned by its commit",
    () => ({
      "extra.yml": stamping(
        "uses: actions/setup-node@0123456789abcdef0123456789abcdef01234567",
        STAMP_RUN,
      ),
    }),
    "extra.yml#build",
    [],
  ],
]) {
  test(`a job that runs the stamp file sets up Node before it: ${name}`, () => {
    const result = stampingJobs(workflows());
    assert.ok(result.judged.includes(job), `control: ${job} is judged`);
    assert.deepEqual(result.early, early);
  });
}

test("contextsOf reads exactly the facts the step binds, and can name every context verify knows", () => {
  // Read with every fact set and with none: a read behind `&&` shows in the
  // first, one behind `||` in the second.
  const read = new Set();
  const recording = (facts) =>
    new Proxy(facts, {
      get(target, name) {
        read.add(name);
        return target[name];
      },
    });
  const contexts = contextsOf(recording(ALL_FACTS));
  contextsOf(recording({}));

  assert.deepEqual([...read].sort(), [...CONTEXT_FACTS].sort());
  assert.deepEqual(
    Object.keys(CHECKS_STEP_ENV)
      .filter((name) => !name.startsWith("SEMGREP_"))
      .sort(),
    [...CONTEXT_FACTS].sort(),
  );
  assert.deepEqual(contexts, CONTEXTS);
});

test("each context holds on its own facts, and an unset fact is false", () => {
  assert.deepEqual(contextsOf({}), []);
  assert.deepEqual(contextsOf({ PR_AUTHOR: "dependabot[bot]" }), [
    "dependabot-pr",
  ]);
  assert.deepEqual(contextsOf({ PR_AUTHOR: "octocat" }), []);
  assert.deepEqual(contextsOf({ NO_SOURCE: "true" }), ["no-source"]);
  assert.deepEqual(contextsOf({ NO_SOURCE: "false" }), []);
  for (const [actor, fixer, expected] of [
    ["dependabot[bot]", "true", ["dependabot-actor-with-dedupe-fixer"]],
    ["dependabot[bot]", "false", []],
    ["octocat", "true", []],
    ["octocat", "false", []],
  ]) {
    assert.deepEqual(
      contextsOf({ ACTOR: actor, HAS_DEDUPE_FIXER: fixer }),
      expected,
      `${actor}, fixer ${fixer}`,
    );
  }
  // Two unset repositories are not one repository.
  assert.deepEqual(
    contextsOf({ HEAD_REF: "changeset-release/master", NO_SOURCE: "true" }),
    ["no-source"],
  );
});

test("dependabot-pr holds on a Dependabot PR for a package, and not on one for a GitHub Action", () => {
  const cells = [];
  for (const author of ["dependabot[bot]", "octocat"]) {
    for (const branch of [
      "dependabot/github_actions/actions/dependency-review-action-6",
      "Dependabot/GitHub_Actions/actions/checkout-6",
      "dependabot/npm_and_yarn/jscpd-5.4.0",
      "fix/dependabot/github_actions/x",
      undefined,
    ]) {
      const contexts = contextsOf({ PR_AUTHOR: author, HEAD_REF: branch });
      cells.push({ author, branch, held: contexts.includes("dependabot-pr") });
    }
  }

  assert.equal(cells.length, 10);
  assert.deepEqual(
    cells
      .filter(({ held }) => held)
      .map(({ author, branch }) => ({ author, branch })),
    [
      {
        author: "dependabot[bot]",
        branch: "dependabot/npm_and_yarn/jscpd-5.4.0",
      },
      { author: "dependabot[bot]", branch: "fix/dependabot/github_actions/x" },
      { author: "dependabot[bot]", branch: undefined },
    ],
  );
});

test("Dependabot's branches for GitHub Actions keep the prefix contextsOf and the workflows read", () => {
  // An entry's `pull-request-branch-name` or `multi-ecosystem-group`, or the
  // file's `multi-ecosystem-groups`, renames the branches of its pull
  // requests, and one for an action would take `dependabot-pr`.
  const config = readClosedYaml(
    readFileSync(join(repoRoot, ".github", "dependabot.yml"), "utf8"),
  ).toJS();

  assert.ok(!Object.hasOwn(config, "multi-ecosystem-groups"));
  assert.ok(
    config.updates.some(
      (entry) => entry["package-ecosystem"] === "github-actions",
    ),
    "no entry for GitHub Actions",
  );
  for (const entry of config.updates) {
    for (const key of ["pull-request-branch-name", "multi-ecosystem-group"]) {
      assert.ok(
        !Object.hasOwn(entry, key),
        `${entry["package-ecosystem"]}: ${key}`,
      );
    }
  }

  // A string of a workflow that names the branches reads them as `contextsOf`
  // does, by `startsWith` on `github.head_ref`; the census names each place.
  const reader = `startsWith(github.head_ref, '${DEPENDABOT_ACTIONS}')`;
  const strings = (value, at) =>
    typeof value === "string"
      ? [[at, value]]
      : Array.isArray(value)
        ? value.flatMap((item, i) =>
            strings(
              item,
              `${at}[${typeof item?.name === "string" ? item.name : i}]`,
            ),
          )
        : value !== null && typeof value === "object"
          ? Object.entries(value).flatMap(([key, item]) =>
              strings(item, `${at}.${key}`),
            )
          : [];
  const readers = [];
  for (const [name, text] of Object.entries(
    readWorkflows(join(repoRoot, ".github", "workflows")),
  )) {
    for (const [at, string] of strings(readClosedYaml(text).toJS(), name)) {
      const parts = string.split(reader);
      for (let i = 1; i < parts.length; i++) readers.push(at);
      assert.doesNotMatch(
        parts.join(""),
        /dependabot[/-]github[-_]actions/i,
        `${at}: ${string}`,
      );
    }
  }
  assert.deepEqual(readers.sort(), ["codeql.yml.jobs.analyze.if"]);
});

test("release-pr is the context of one cell: changeset-release/master, this repository, no source", () => {
  const cells = [];
  for (const branch of [
    "changeset-release/master",
    "Changeset-Release/master",
    "changeset-release/main",
    "fix/audit-noise",
  ]) {
    for (const headRepo of [REPOSITORY, "someone/real-router"]) {
      for (const noSource of [true, false]) {
        const cell = { branch, headRepo, noSource };
        const contexts = contextsOf({
          HEAD_REF: branch,
          HEAD_REPO: headRepo,
          REPO: REPOSITORY,
          NO_SOURCE: String(noSource),
        });
        cells.push({ cell, contexts });
      }
    }
  }

  assert.equal(cells.length, 16);
  assert.deepEqual(
    cells
      .filter(({ contexts }) => contexts.includes("release-pr"))
      .map(({ cell }) => cell),
    [
      {
        branch: "changeset-release/master",
        headRepo: REPOSITORY,
        noSource: true,
      },
    ],
  );
  for (const { cell, contexts } of cells) {
    assert.deepEqual(
      contexts.filter((context) => context !== "release-pr"),
      cell.noSource ? ["no-source"] : [],
    );
  }
});

test("in CI without --context, verify takes the contexts from the facts in its env", () => {
  const log = join(fresh("ci-facts"), "log");
  const file = registry([
    writes("audit", log, "audit\n", ["ci"], { ciSkip: ["release-pr"] }),
    writes("deps", log, "deps\n", ["ci"]),
  ]);
  const facts = {
    HEAD_REF: "changeset-release/master",
    HEAD_REPO: REPOSITORY,
    REPO: REPOSITORY,
    NO_SOURCE: "true",
  };

  const ci = verify(["--stage", "ci", "--registry", file], { env: facts });
  assert.equal(ci.status, 0, ci.stdout + ci.stderr);
  assert.match(ci.stdout, /CI contexts: no-source, release-pr/);
  assert.match(ci.stdout, /SKIP audit: ciSkip release-pr/);
  assert.equal(read(log), "deps\n");

  // --context, when given, is the whole answer, and the facts are not asked.
  const given = verify(
    ["--stage", "ci", "--context", "no-source", "--registry", file],
    {
      env: facts,
    },
  );
  assert.equal(given.status, 0, given.stdout + given.stderr);
  assert.doesNotMatch(given.stdout, /SKIP audit/);
});

/** ci.yml with one change inside Repo Lints, which must occur once there. */
function inChecksJob(from, to) {
  const key = "\n  repo-lints:\n";
  const start = CI.indexOf(key) + key.length;
  // The job ends at the next line a job key or a top-level key leads.
  const next = /\n {0,2}[^\s#]/g;
  next.lastIndex = start - 1;
  const end = next.exec(CI)?.index ?? CI.length;
  const job = CI.slice(start, end);

  assert.equal(
    job.split(from).length,
    2,
    `not exactly once in Repo Lints: ${from}`,
  );

  return CI.slice(0, start) + job.replace(from, () => to) + CI.slice(end);
}

const LAST_LINE = "          node scripts/verify.mjs --stage ci\n";

const CHECKS_STEP_FORMS = {
  "continue-on-error hidden in a comment behind CR": () =>
    inChecksJob(
      LAST_LINE,
      `${LAST_LINE}        # note\r        continue-on-error: true\n`,
    ),
  "continue-on-error hidden in a comment behind NEL": () =>
    inChecksJob(
      LAST_LINE,
      `${LAST_LINE}        # note\u0085        continue-on-error: true\n`,
    ),
  "continue-on-error hidden in a comment behind LS": () =>
    inChecksJob(
      LAST_LINE,
      `${LAST_LINE}        # note\u2028        continue-on-error: true\n`,
    ),
  "a job-level if:": () =>
    inChecksJob(
      "    needs: [check]\n",
      "    needs: [check]\n    if: needs.check.outputs.should_run == 'true'\n",
    ),
  "job-level defaults": () =>
    inChecksJob(
      "    steps:\n",
      "    defaults:\n      run:\n        shell: sh\n    steps:\n",
    ),
  "workflow-level defaults": () =>
    CI.replace(/^jobs:\n/m, "defaults:\n  run:\n    shell: sh\n\njobs:\n"),
  "workflow-level defaults, quoted": () =>
    CI.replace(/^jobs:\n/m, '"defaults":\n  run:\n    shell: sh\n\njobs:\n'),
  "workflow-level defaults behind a BOM": () =>
    CI.replace(
      /^jobs:\n/m,
      "\uFEFFdefaults:\n  run:\n    shell: sh\n\njobs:\n",
    ),
  "BASH_ENV in the workflow's env": () =>
    CI.replace(/^env:\n/m, "env:\n  BASH_ENV: ./x.sh\n"),
  "BASH_ENV in the step's env": () =>
    inChecksJob(
      "          REPO: ${{ github.repository }}\n",
      "          REPO: ${{ github.repository }}\n          BASH_ENV: ./x.sh\n",
    ),
  "a step-level if:": () =>
    inChecksJob(
      "      - name: Run the checks\n",
      "      - name: Run the checks\n        if: github.event_name == 'pull_request'\n",
    ),
  "a step-level shell after the script": () =>
    inChecksJob(LAST_LINE, `${LAST_LINE}        shell: sh\n`),
  "a step-level continue-on-error after the script": () =>
    inChecksJob(LAST_LINE, `${LAST_LINE}        continue-on-error: true\n`),
  "a step after it": () =>
    inChecksJob(
      LAST_LINE,
      `${LAST_LINE}\n      - name: Extra\n        run: echo\n`,
    ),
  "an expression in the script": () =>
    inChecksJob(LAST_LINE, `          echo '\${{ github.sha }}'\n${LAST_LINE}`),
  "an env of the job": () =>
    inChecksJob(
      "    needs: [check]\n",
      "    needs: [check]\n    env:\n      SHELLOPTS: nocasematch\n",
    ),
  "a fact the step no longer binds": () =>
    inChecksJob(
      "          NO_SOURCE: ${{ needs.check.outputs.no_source }}\n",
      "",
    ),
  "a fact bound to another expression": () =>
    inChecksJob(
      "          HEAD_REF: ${{ github.head_ref }}\n",
      "          HEAD_REF: ${{ github.ref_name }}\n",
    ),
  "a fact bound to a constant": () =>
    inChecksJob(
      "          HAS_DEDUPE_FIXER: ${{ secrets.DEPENDABOT_PUSH_TOKEN != '' }}\n",
      '          HAS_DEDUPE_FIXER: "true"\n',
    ),
  "a --context that would replace the facts": () =>
    inChecksJob(
      LAST_LINE,
      '          node scripts/verify.mjs --stage ci --context ""\n',
    ),
};

for (const [name, mutate] of Object.entries(CHECKS_STEP_FORMS)) {
  test(`Repo Lints' step is read closed: ${name} is refused`, () => {
    const mutated = mutate();

    assert.notEqual(mutated, CI);
    assert.ok(parseChecksStep(CI), "control: the real ci.yml must be read");
    assert.equal(parseChecksStep(mutated), undefined);
  });
}

// ── CI output ────────────────────────────────────────────────────────────────

test("in CI each check runs in a ::group::, and the step summary gets a row per check", () => {
  const dir = fresh("summary");
  const log = join(dir, "log");
  const summary = join(dir, "summary.md");
  const file = registry([
    writes("a", log, "a\n", ["ci"]),
    writes("b", log, "b\n", ["ci"], { ciSkip: ["no-source"] }),
    writes("c", log, "c\n", ["ci"], {}, 4),
    writes("d", log, "d\n", ["ci"]),
  ]);

  const run = verify(
    ["--stage", "ci", "--context", "no-source", "--registry", file],
    {
      env: { GITHUB_ACTIONS: "true", GITHUB_STEP_SUMMARY: summary },
    },
  );

  assert.equal(run.status, 4, run.stdout + run.stderr);
  assert.match(run.stdout, /^::group::a$/m);
  assert.match(run.stdout, /^::group::c$/m);
  assert.equal(run.stdout.match(/^::endgroup::$/gm)?.length, 2);

  const rows = read(summary)
    .split("\n")
    .filter((line) => line.startsWith("| ") && !line.startsWith("| Check"))
    .map((line) =>
      line
        .split("|")
        .map((cell) => cell.trim())
        .slice(1, 3),
    );
  assert.deepEqual(rows, [
    ["a", "passed"],
    ["b", "skipped: ciSkip no-source"],
    ["c", "FAILED: exit 4"],
    ["d", "not run"],
  ]);
});

test("a hook prints no ::group:: and writes no summary without GITHUB_STEP_SUMMARY", () => {
  const log = join(fresh("hook-out"), "log");
  const file = registry([writes("a", log, "a\n", ["pre-push"])]);

  const run = verify(["--stage", "pre-push", "--registry", file]);

  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.doesNotMatch(run.stdout, /::group::/);
  assert.match(run.stdout, /▶ a — fixture a/);
});

// ── The guards group, held from the tooling group ───────────────────────────
// A group cannot hold itself: if `node:scripts-guards` ran nothing, its own
// cells would not run. This file is in the tooling group, so the guards
// group's command and its run are held here.

test("node:scripts-guards runs scripts-tests.mjs guards in pre-push and CI, with no tools — held here, in the group it does not run", () => {
  // In a hook a listed tool that is missing skips the check, and a stage that
  // is gone skips it too; a cell of the guards group would be skipped with it.
  const guards = CHECKS.find((each) => each.id === "node:scripts-guards");

  assert.deepEqual(guards?.run, [
    "node",
    "scripts/scripts-tests.mjs",
    "guards",
  ]);
  assert.deepEqual(guards.stages, ["pre-push", "ci"]);
  assert.deepEqual(guards.ciSkip, ["dependabot-pr", "no-source"]);
  assert.equal(guards.tools, undefined, "node:scripts-guards lists tools");
});

test("scripts-tests.mjs guards runs the guards: a failing guard fails it, a failing tooling test does not", () => {
  const tooling = [...TOOLING][0];

  for (const [failing, status] of [
    [undefined, 0],
    ["a-guard", 1],
    [tooling, 0],
  ]) {
    const root = mkdtempSync(join(tmpdir(), "guards-group-"));

    try {
      mkdirSync(join(root, "scripts", "tests"), { recursive: true });
      for (const file of ["scripts-tests.mjs", "git-env.mjs"]) {
        copyFileSync(
          join(repoRoot, "scripts", file),
          join(root, "scripts", file),
        );
      }
      for (const name of [...TOOLING, "a-guard"]) {
        const body = failing === name ? 'throw new Error("red");' : "";
        writeFileSync(
          join(root, "scripts", "tests", `${name}.test.mjs`),
          `import { test } from "node:test";\ntest(${JSON.stringify(name)}, () => { ${body} });\n`,
        );
      }

      const run = spawnSync(
        process.execPath,
        [join(root, "scripts", "scripts-tests.mjs"), "guards"],
        {
          encoding: "utf8",
          env: Object.fromEntries(
            Object.entries(process.env).filter(
              ([key]) => key !== "NODE_TEST_CONTEXT",
            ),
          ),
        },
      );

      assert.equal(
        run.status,
        status,
        `${failing}: ${run.stdout}${run.stderr}`,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});
