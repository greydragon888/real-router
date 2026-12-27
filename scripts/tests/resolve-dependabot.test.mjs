// resolve-dependabot.test.mjs — `pnpm resolve:dependabot` resolves a PR's
// lockfile under Dependabot's cooldown, in a worktree of its own.
//
// Run:  node --test scripts/tests/resolve-dependabot.test.mjs
//       (run by `scripts/scripts-tests.mjs`, in Repo Lints and in pre-push)
//
// Each cell runs the script itself under bash, from a clone of a bare origin
// that holds `master` and a Dependabot branch whose lockfile conflicts with it.
// git is real; `gh` and `pnpm` are stand-ins that log each call. The stand-in
// `pnpm update` writes the versions it is given into the lockfile, so the
// rebased commit carries the PR's updates and the script's own check of them
// runs on what it wrote.
//
// Stdlib node:test/node:assert only — scripts/ is not a vitest
// workspace.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { withoutGitEnv } from "../git-env.mjs";

const SCRIPT = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "resolve-dependabot.sh",
);
const PR = "42";
const LOCK_BASE = "lockfileVersion: '9.0'\n\npackages:\n\n";
// The cooldowns of the fixture's `.github/dependabot.yml`, one per workspace,
// so a gate read for the wrong workspace shows.
const DAYS = { ".": 8, examples: 9 };

const DEPENDABOT_YML = `version: 2
updates:
  - package-ecosystem: "npm"
    directory: "/"
    schedule:
      interval: "weekly"
    cooldown:
      default-days: ${String(DAYS["."])}
  - package-ecosystem: "npm"
    directory: "/examples"
    schedule:
      interval: "weekly"
    cooldown:
      default-days: ${String(DAYS.examples)}
`;

/** A Dependabot commit message naming each update of `versions`. */
const dependabotMessage = (versions) => `chore(deps): bump the group

---
updated-dependencies:
${Object.entries(versions)
  .map(
    ([name, version]) => `- dependency-name: "${name}"
  dependency-version: ${version}
  dependency-type: direct:production
  update-type: version-update:semver-minor
`,
  )
  .join("")}...
`;

/** A lockfile entry, as the stand-in `pnpm update` writes it. */
const entry = (name, version) =>
  `  '${name}@${version}':\n    resolution: {}\n`;

/**
 * A lockfile's `importers` section: one manifest that declares `names`, each at
 * 0.185.1 or at its version in `at`.
 *
 * @param {string[]} names
 * @param {Record<string, string>} [at]
 */
const importers = (names, at = {}) =>
  `importers:\n\n  app:\n    dependencies:\n${names
    .map(
      (name) =>
        `      '${name}':\n        specifier: '*'\n        version: ${at[name] ?? "0.185.1"}\n`,
    )
    .join("")}\n`;

const manifest = (dependencies) =>
  `${JSON.stringify({ name: "app", dependencies }, null, 2)}\n`;

// The stand-in pnpm: logs its directory and arguments as one JSON line, fails
// on the subcommand STUB_FAIL names, and as `update` writes each
// `<name>@<version>` it is given into the lockfile of its `--dir`, its entry and
// its version in `importers` — at the version STUB_UPDATE_WRITES names instead,
// when it names one. As pnpm does, it fails an `update` that names a package no
// manifest declares.
const PNPM = `#!/usr/bin/env node
const { appendFileSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
appendFileSync(process.env.STUB_LOG, JSON.stringify({ cwd: process.cwd(), args }) + "\\n");
const at = args.indexOf("--dir");
const dir = at === -1 ? "." : args[at + 1];
const rest = args.filter((_, i) => i !== at && i !== at + 1);
if (rest[0] === process.env.STUB_FAIL) process.exit(1);
if (rest[0] === "update") {
  let lock = readFileSync(join(dir, "pnpm-lock.yaml"), "utf8");
  for (const spec of rest.slice(1)) {
    const m = /^(@?[^@]+)@(\\d[^@]*)$/.exec(spec);
    if (!m) continue;
    const version = process.env.STUB_UPDATE_WRITES || m[2];
    if (!lock.includes("      '" + m[1] + "':")) process.exit(1);
    lock = lock.replace(new RegExp("(      '" + m[1] + "':\\\\n.*\\\\n        version: ).*"), "$1" + version);
    lock += "  '" + m[1] + "@" + version + "':\\n    resolution: {}\\n";
  }
  writeFileSync(join(dir, "pnpm-lock.yaml"), lock);
}
`;

// The stand-in gh: the PR's head branch, and a log line for anything else.
const GH = (branch) => `#!/bin/sh
if [ "$1 $2" = "pr view" ]; then echo '${branch}'; exit 0; fi
printf '%s\\n' "$*" >> "$STUB_GH_LOG"
`;

/**
 * Builds a bare origin whose `master` and Dependabot branch conflict on the
 * lockfile of `workspace`, and a clone of it on `master` — the checkout the
 * script is typed in.
 *
 * @param {"." | "examples"} workspace
 * @param {{ dependabotYml?: string, master?: "conflicts" | "holds" | "clean", manifests?: { base: string, master: string | null, pr: string }, declares?: { base: string[], master: string[] }, alsoBumps?: Record<string, string>, takesBack?: Record<string, string> }} [options]
 *   `master` is what `master`'s own commit does: edit the lockfile, edit it and
 *   take the PR's core release too, or leave the lockfile alone so the rebase is
 *   clean. `manifests` are the three sides of `<workspace>/app/package.json`,
 *   `null` where `master` deleted it, and `declares` the packages the lockfile's
 *   importers name before and after `master`'s commit. `alsoBumps` is what the PR
 *   updates besides core, and `takesBack` what its lockfile resolves lower than
 *   0.185.1, the version `master` holds of everything it declares
 */
function setUp(
  workspace,
  {
    dependabotYml = DEPENDABOT_YML,
    master = "conflicts",
    manifests,
    declares = {
      base: ["@real-router/core", "@real-router/react"],
      master: ["@real-router/core", "@real-router/react"],
    },
    alsoBumps = {},
    takesBack = {},
  } = {},
) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "resolve-dependabot-")));
  const origin = join(dir, "origin.git");
  const seed = join(dir, "seed");
  const caller = join(dir, "caller");
  const bin = join(dir, "bin");
  const gitconfig = join(dir, "gitconfig");
  const lock = join(workspace, "pnpm-lock.yaml");
  const app = join(workspace, "app", "package.json");
  /** The head of a lockfile, with the importers of that side. */
  const lockOf = (
    /** @type {"base" | "master"} */ side,
    /** @type {Record<string, string>} */ at = {},
  ) =>
    LOCK_BASE.replace("packages:", `${importers(declares[side], at)}packages:`);
  const branch = `dependabot/npm_and_yarn/${workspace === "." ? "" : `${workspace}/`}real-router-0123456789`;

  writeFileSync(
    gitconfig,
    "[user]\n\tname = test\n\temail = test@example.com\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = master\n",
  );
  const env = {
    ...withoutGitEnv({ ...process.env }),
    GIT_CONFIG_GLOBAL: gitconfig,
    GIT_CONFIG_NOSYSTEM: "1",
  };
  const git = (cwd, ...args) =>
    execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: "pipe" });
  const write = (file, text) => {
    mkdirSync(dirname(join(seed, file)), { recursive: true });
    writeFileSync(join(seed, file), text);
  };

  mkdirSync(bin);
  git(dir, "init", "-q", "--bare", origin);
  git(dir, "init", "-q", seed);
  write(".gitignore", ".claude/\nnode_modules/\n");
  write(".github/dependabot.yml", dependabotYml);
  for (const ws of [".", "examples"]) {
    write(join(ws, "pnpm-workspace.yaml"), "minimumReleaseAge: 0\n");
    write(
      join(ws, "pnpm-lock.yaml"),
      lockOf("base") + entry("left-pad", "1.0.0"),
    );
  }
  if (manifests) write(app, manifests.base);
  git(seed, "add", "-A");
  git(seed, "commit", "-q", "-m", "base");
  git(seed, "switch", "-q", "-c", branch);
  // The metadata names 0.185.1 and the PR's lockfile 0.185.2, as on #3318:
  // Dependabot rebuilt the lockfile and left the metadata as it was.
  write(
    lock,
    lockOf("base", takesBack) +
      Object.entries({ "@real-router/core": "0.185.2", ...alsoBumps })
        .map(([name, version]) => entry(name, version))
        .join(""),
  );
  if (manifests) write(app, manifests.pr);
  git(
    seed,
    "commit",
    "-q",
    "-am",
    dependabotMessage({ "@real-router/core": "0.185.1", ...alsoBumps }),
  );
  git(seed, "switch", "-q", "master");
  if (master === "clean") {
    write("README.md", "master moved\n");
    git(seed, "add", "-A");
  } else {
    write(
      lock,
      lockOf("master") +
        entry("right-pad", "2.0.0") +
        (master === "holds" ? entry("@real-router/core", "0.185.2") : ""),
    );
  }
  if (manifests?.master === null) rmSync(join(seed, app));
  else if (manifests) write(app, manifests.master);
  git(seed, "commit", "-q", "-am", "chore: move master");
  git(seed, "push", "-q", origin, "master", branch);
  git(dir, "clone", "-q", origin, caller);

  writeFileSync(join(bin, "pnpm"), PNPM);
  writeFileSync(join(bin, "gh"), GH(branch));
  chmodSync(join(bin, "pnpm"), 0o755);
  chmodSync(join(bin, "gh"), 0o755);

  /**
   * Runs the script from the caller's checkout, or from `cwd`.
   *
   * @param {string[]} args
   * @param {{ fail?: string, cwd?: string, updateWrites?: string }} [options]
   */
  const run = (args, { fail = "", cwd = caller, updateWrites = "" } = {}) => {
    const log = join(dir, `pnpm-${String(Date.now())}-${Math.random()}.log`);
    const ghLog = join(dir, "gh.log");
    writeFileSync(log, "");
    const result = spawnSync("bash", [SCRIPT, ...args], {
      cwd,
      encoding: "utf8",
      env: {
        ...env,
        PATH: [bin, env.PATH].join(delimiter),
        STUB_LOG: log,
        STUB_GH_LOG: ghLog,
        STUB_FAIL: fail,
        STUB_UPDATE_WRITES: updateWrites,
      },
    });
    return {
      code: result.status,
      stderr: result.stderr,
      calls: readFileSync(log, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
      gh: existsSync(ghLog) ? readFileSync(ghLog, "utf8") : "",
    };
  };

  /** What the script must leave as it was in the checkout it is typed in. */
  const callerState = () => ({
    head: git(caller, "rev-parse", "HEAD").trim(),
    branch: git(caller, "rev-parse", "--abbrev-ref", "HEAD").trim(),
    status: git(caller, "status", "--porcelain"),
    rebasing: ["rebase-merge", "rebase-apply"].some((name) =>
      existsSync(join(caller, ".git", name)),
    ),
    lock: readFileSync(join(caller, lock), "utf8"),
  });

  return {
    dir,
    origin,
    caller,
    branch,
    git,
    run,
    callerState,
    worktree: join(caller, ".claude", "worktrees", `dependabot-${PR}`),
    cleanUp: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/**
 * The pnpm calls Dependabot runs under its gate: `install` that is not
 * frozen, and `update`.
 */
const resolving = (calls) =>
  calls.filter(
    ({ args }) =>
      (args.includes("install") && !args.includes("--frozen-lockfile")) ||
      args.includes("update"),
  );

/** The `pnpm dedupe` calls that write the lockfile. */
const dedupes = (calls) =>
  calls.filter(
    ({ args }) => args.includes("dedupe") && !args.includes("--check"),
  );

const gateOf = (workspace) => [
  `--config.minimum-release-age=${String(DAYS[workspace] * 24 * 60)}`,
  "--config.minimum-release-age-strict=false",
];

for (const workspace of /** @type {const} */ (["examples", "."])) {
  const name = workspace === "." ? "root" : workspace;

  test(`a conflicting ${name} PR resolves under its workspace's cooldown`, () => {
    const repo = setUp(workspace);

    try {
      const result = repo.run([PR]);
      const calls = resolving(result.calls);

      assert.equal(result.code, 0, result.stderr);
      assert.ok(
        calls.some(
          ({ args }) =>
            args.includes("update") &&
            args.includes("@real-router/core@0.185.2"),
        ),
        "the PR's updates are re-applied at the version its own lockfile holds",
      );
      for (const { args } of calls) {
        for (const flag of gateOf(workspace)) {
          assert.ok(args.includes(flag), `${args.join(" ")} lacks ${flag}`);
        }
      }
      // Under the gate, dedupe resolves master's own entries younger than the
      // cooldown to older releases.
      assert.ok(dedupes(result.calls).length > 0, "the lockfile is deduped");
      for (const { args } of dedupes(result.calls)) {
        assert.ok(
          !args.some((arg) => arg.startsWith("--config.minimum-release-age")),
          `${args.join(" ")} runs under the gate`,
        );
      }
    } finally {
      repo.cleanUp();
    }
  });

  test(`a conflicting ${name} PR resolves in a worktree of its own, and the caller's checkout stays as it was`, () => {
    const repo = setUp(workspace);

    try {
      const before = repo.callerState();
      const result = repo.run([PR]);

      assert.equal(result.code, 0, result.stderr);
      assert.deepEqual(repo.callerState(), before);
      for (const { cwd } of result.calls) {
        assert.equal(cwd.startsWith(repo.worktree), true, `pnpm ran in ${cwd}`);
      }

      const lock = repo.git(
        repo.worktree,
        "show",
        `HEAD:${join(workspace, "pnpm-lock.yaml")}`,
      );
      assert.match(
        lock,
        /'right-pad@2\.0\.0'/,
        "master's lockfile is the base",
      );
      assert.match(
        lock,
        /'@real-router\/core@0\.185\.2'/,
        "the update is in it",
      );
      assert.equal(
        repo.git(repo.worktree, "rev-parse", "HEAD~1").trim(),
        repo.git(repo.caller, "rev-parse", "origin/master").trim(),
        "one commit on top of master",
      );
    } finally {
      repo.cleanUp();
    }
  });
}

test("the root's tools are installed in the worktree for the hooks when the PR does not install the root", () => {
  const repo = setUp("examples");

  try {
    const result = repo.run([PR]);
    assert.equal(result.code, 0, result.stderr);

    const frozen = result.calls.filter(({ args }) =>
      args.includes("--frozen-lockfile"),
    );
    assert.deepEqual(
      frozen.map(({ cwd, args }) => [cwd, args.join(" ")]),
      [[repo.worktree, "install --frozen-lockfile"]],
    );
  } finally {
    repo.cleanUp();
  }
});

test("a manifest where master added a key next to the bumped one keeps both, and the run reaches its review", () => {
  const repo = setUp("examples", {
    manifests: {
      base: manifest({ "@real-router/core": "0.185.1" }),
      master: manifest({
        "@real-router/core": "0.185.1",
        "@real-router/memory-plugin": "*",
      }),
      pr: manifest({ "@real-router/core": "0.185.2" }),
    },
  });

  try {
    const result = repo.run([PR]);

    assert.equal(result.code, 0, result.stderr);
    assert.equal(
      repo.git(repo.worktree, "show", "HEAD:examples/app/package.json"),
      manifest({
        "@real-router/core": "0.185.2",
        "@real-router/memory-plugin": "*",
      }),
    );
  } finally {
    repo.cleanUp();
  }
});

const CORE_APP_DELETED = {
  manifests: {
    base: manifest({ "@real-router/core": "0.185.1" }),
    master: null,
    pr: manifest({ "@real-router/core": "0.185.2" }),
  },
  declares: {
    base: ["@real-router/core", "left-pad"],
    master: ["left-pad"],
  },
};

// pnpm fails an `update` that names a package no manifest declares, and no
// lockfile will hold it.
test("a manifest master deleted with a bumped package stays deleted, and that update is neither re-applied nor asked for", () => {
  const repo = setUp("examples", {
    ...CORE_APP_DELETED,
    alsoBumps: { "left-pad": "1.1.0" },
  });

  try {
    const result = repo.run([PR]);

    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(
      result.calls
        .filter(({ args }) => args.includes("update"))
        .map(({ args }) => args.filter((arg) => /.@\d/.test(arg))),
      [["left-pad@1.1.0"]],
    );
    assert.equal(
      repo.git(
        repo.worktree,
        ...["ls-tree", "-r", "--name-only", "HEAD", "examples/app"],
      ),
      "",
    );
    assert.match(
      result.stderr,
      /@real-router\/core@0\.185\.2 is left out: master removed @real-router\/core from every manifest/,
    );
  } finally {
    repo.cleanUp();
  }
});

test("a PR whose every update master removed stops, and says to close it", () => {
  const repo = setUp("examples", CORE_APP_DELETED);

  try {
    const result = repo.run([PR, "--merge"]);

    assert.notEqual(result.code, 0);
    assert.match(
      result.stderr,
      /❌ Nothing of PR #42 is left on top of origin\/master: close the PR\./,
    );
    assert.equal(result.gh, "", "nothing is merged");
  } finally {
    repo.cleanUp();
  }
});

test("an update that lands below the version the PR's lockfile holds fails the run", () => {
  const repo = setUp("examples");

  try {
    const before = repo.callerState();
    const result = repo.run([PR], { updateWrites: "0.185.1" });

    assert.notEqual(result.code, 0);
    assert.match(
      result.stderr,
      /❌ @real-router\/core@0\.185\.2 is not in examples\/pnpm-lock\.yaml \(it holds 0\.185\.1\)/,
    );
    assert.deepEqual(repo.callerState(), before);
  } finally {
    repo.cleanUp();
  }
});

test("the PR's version counts against the commit it branched from, even when master holds it since", () => {
  const repo = setUp("examples", { master: "holds" });

  try {
    const result = repo.run([PR]);

    assert.equal(result.code, 0, result.stderr);
    assert.ok(
      resolving(result.calls).some(
        ({ args }) =>
          args.includes("update") && args.includes("@real-router/core@0.185.2"),
      ),
      "re-applied at 0.185.2, not at the metadata's 0.185.1",
    );
  } finally {
    repo.cleanUp();
  }
});

test("a PR that rebases cleanly re-applies nothing, and its updates are checked against its own lockfile", () => {
  const repo = setUp("examples", { master: "clean" });

  try {
    const result = repo.run([PR]);

    assert.equal(result.code, 0, result.stderr);
    assert.equal(
      result.calls.some(({ args }) => args.includes("update")),
      false,
    );
    assert.match(
      repo.git(repo.worktree, "show", "HEAD:examples/pnpm-lock.yaml"),
      /'@real-router\/core@0\.185\.2'/,
    );
  } finally {
    repo.cleanUp();
  }
});

test("a release the PR's lockfile takes back goes to master's version under the gate, before the dedupe", () => {
  const repo = setUp("examples", {
    master: "clean",
    takesBack: { "@real-router/react": "0.180.0" },
  });

  try {
    const result = repo.run([PR]);

    assert.equal(result.code, 0, result.stderr);

    const update = result.calls.findIndex(({ args }) =>
      args.includes("update"),
    );
    const dedupe = result.calls.findIndex(({ args }) =>
      args.includes("dedupe"),
    );

    assert.ok(update >= 0 && update < dedupe, "the update, then the dedupe");
    assert.deepEqual(result.calls[update].args, [
      ...["--dir", "examples", "update", "-r", "@real-router/react@0.185.1"],
      ...["--no-save", ...gateOf("examples")],
    ]);
    assert.match(
      repo.git(repo.worktree, "show", "HEAD:examples/pnpm-lock.yaml"),
      /'@real-router\/react':\n.*\n {8}version: 0\.185\.1\n/u,
    );
  } finally {
    repo.cleanUp();
  }
});

test("a release that stays below master's version stops the run before its build", () => {
  const repo = setUp("examples", {
    master: "clean",
    takesBack: { "@real-router/react": "0.180.0" },
  });

  try {
    const result = repo.run([PR, "--merge"], { updateWrites: "0.184.0" });

    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /@real-router\/react 0\.185\.1 → 0\.184\.0/u);
    assert.equal(
      result.calls.some(({ args }) => args.includes("build")),
      false,
    );
    assert.equal(result.gh, "", "nothing is merged");
  } finally {
    repo.cleanUp();
  }
});

test("a failing run leaves the caller's checkout as it was, and names the worktree it stopped in", () => {
  const repo = setUp("examples");

  try {
    const before = repo.callerState();
    const failed = repo.run([PR], { fail: "update" });

    assert.notEqual(failed.code, 0);
    assert.deepEqual(
      repo.callerState(),
      before,
      "the caller's checkout is as it was",
    );
    assert.equal(
      existsSync(repo.worktree),
      true,
      "the worktree stays for inspection",
    );
    assert.match(
      failed.stderr,
      new RegExp(repo.worktree.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    );

    const again = repo.run([PR]);
    assert.notEqual(
      again.code,
      0,
      "a second run refuses the worktree the first left",
    );
    assert.deepEqual(again.calls, [], "and runs no pnpm");
    assert.match(again.stderr, /git worktree remove --force/);
    assert.deepEqual(repo.callerState(), before);
  } finally {
    repo.cleanUp();
  }
});

test("--merge pushes the resolved commit to the PR's branch, merges it and removes the worktree", () => {
  const repo = setUp("examples");

  try {
    const before = repo.callerState();
    const result = repo.run([PR, "--merge"]);

    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(
      repo.callerState(),
      before,
      "the caller's checkout is as it was",
    );
    assert.equal(existsSync(repo.worktree), false, "the worktree is removed");
    assert.equal(result.gh.trim(), `pr merge ${PR} --squash --delete-branch`);

    const pushed = repo.git(repo.origin, "rev-parse", repo.branch).trim();
    assert.equal(
      repo.git(repo.origin, "rev-parse", `${pushed}~1`).trim(),
      repo.git(repo.origin, "rev-parse", "master").trim(),
      "the pushed branch is one commit on top of master",
    );
    assert.match(
      repo.git(repo.origin, "show", `${pushed}:examples/pnpm-lock.yaml`),
      /'@real-router\/core@0\.185\.2'/,
    );
  } finally {
    repo.cleanUp();
  }
});

test("a workspace without a cooldown in .github/dependabot.yml stops the run before anything resolves", () => {
  const repo = setUp("examples", {
    dependabotYml: DEPENDABOT_YML.slice(
      0,
      DEPENDABOT_YML.indexOf(
        '  - package-ecosystem: "npm"\n    directory: "/examples"',
      ),
    ),
  });

  try {
    const before = repo.callerState();
    const result = repo.run([PR]);

    assert.notEqual(result.code, 0);
    assert.deepEqual(
      [...resolving(result.calls), ...dedupes(result.calls)],
      [],
    );
    assert.match(result.stderr, /0 npm entries .* \/examples/u);
    assert.deepEqual(repo.callerState(), before);
  } finally {
    repo.cleanUp();
  }
});

test("typed in a linked worktree, the script works in a worktree of the main checkout, and leaves the linked one as it was", () => {
  const repo = setUp("examples");

  try {
    const linked = join(repo.caller, ".claude", "worktrees", "session");
    repo.git(
      repo.caller,
      "worktree",
      "add",
      "-q",
      "--detach",
      linked,
      "master",
    );
    const head = repo.git(linked, "rev-parse", "HEAD").trim();
    const result = repo.run([PR], { cwd: linked });

    assert.equal(result.code, 0, result.stderr);
    assert.equal(existsSync(repo.worktree), true, "under the main checkout");
    assert.equal(
      existsSync(join(linked, ".claude", "worktrees", `dependabot-${PR}`)),
      false,
      "not under the linked worktree",
    );
    assert.equal(repo.git(linked, "rev-parse", "HEAD").trim(), head);
    assert.equal(repo.git(linked, "status", "--porcelain"), "");
  } finally {
    repo.cleanUp();
  }
});
