#!/usr/bin/env node
// toolchain-gate.mjs — the five readings that decide whether `toolchain/` stays.
//
//   node .claude/prompts/toolchain-gate.mjs --lint                      # the trial
//   node .claude/prompts/toolchain-gate.mjs --from <rev> [--to <rev>]   # any range
//
// Run it on a fresh `master`: it reads the local branch. IMPLEMENTATION_NOTES
// "The `toolchain/` folders are on trial" holds the thresholds, the dates and
// what follows from a verdict. Readings 1, 3 and 5 get a verdict here, 2 and 4
// are lists that a person judges. Exit 1: a reading failed; 0: none did.
//
// Reading 5 compares with a tree whose tools are in the root manifest. There a
// change of what a tool resolves to re-keys every task. So a commit saves when
// it changes what the root resolves to with the tools among its dependencies,
// and turbo re-keyed at most half of the tasks; a push saves when the root's
// other dependencies hold in it and no code of core changed. Commits from before
// the folders are read as pushes are. The minutes are MINUTES, except those of
// Post-Merge Build, whose runs GitHub gives.

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { parse } from "yaml";

import { withoutGitEnv } from "../../scripts/git-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const REPO = "greydragon888/real-router";

const SELF = ".claude/prompts/toolchain-gate.mjs";
const TRIAL_DAYS = 28;
const ENOUGH_MINUTES = 20;

/**
 * Measured on the history since 2026-10-04: what a commit hook saves on a bump
 * of a tool and on a change of the lockfile alone, what a push hook saves, and
 * how long Post-Merge Build takes with nothing and with most of it cached.
 */
const MINUTES = { tool: 1.8, lockfile: 1.6, push: 2.4, full: 15.8, cached: 4 };

/** The files that make the folders work. */
const PLUMBING = [
  "scripts/toolchain-hoist.mjs",
  "scripts/lint-tasks.mjs",
  "scripts/cached-tasks.mjs",
  "scripts/build-matrix.mjs",
  "scripts/benchmarks-lint-filter.mjs",
  "scripts/tests/toolchain-authority.test.mjs",
];

const env = Object.fromEntries(
  Object.entries(withoutGitEnv(process.env)).filter(
    ([key]) => !key.startsWith("TURBO_"),
  ),
);
const run = (command, args, cwd = ROOT) =>
  execFileSync(command, args, {
    cwd,
    env,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
const git = (...args) => run("git", args).trim();
const lines = (text) => (text === "" ? [] : text.split("\n"));
const memo = (read) => {
  const known = new Map();
  return (key) => {
    if (!known.has(key)) known.set(key, read(key));
    return known.get(key);
  };
};

/** GitHub merged it, so no hook of this machine ran for it. */
const isPullRequest = (subject) => /\(#\d+\)$/.test(subject);

const FOLDERS = ["toolchain/lint", "toolchain/repo"];
const manifest = (rev, dir) =>
  JSON.parse(git("show", `${rev}:${dir}package.json`)).devDependencies ?? {};
const TOOLS = new Set(
  FOLDERS.flatMap((dir) => Object.keys(manifest("master", `${dir}/`))),
);
const hasFolders = memo((rev) => git("ls-tree", rev, "toolchain") !== "");

/** What the root and the folders declare: name → version. */
const declared = memo((rev) => ({
  ...manifest(rev, ""),
  ...(hasFolders(rev)
    ? Object.assign({}, ...FOLDERS.map((dir) => manifest(rev, `${dir}/`)))
    : {}),
}));

/** What the root resolves to, with the tools among its dependencies and without. */
const resolved = memo((rev) => {
  const { importers, snapshots } = parse(git("show", `${rev}:pnpm-lock.yaml`));
  const direct = [".", ...FOLDERS].flatMap((dir) =>
    Object.entries(importers[dir]?.devDependencies ?? {}),
  );
  const closure = (entries) => {
    const seen = new Set();
    const queue = entries.map(([name, { version }]) => `${name}@${version}`);
    while (queue.length > 0) {
      const key = queue.pop();
      if (seen.has(key)) continue;
      seen.add(key);
      const { dependencies, optionalDependencies } = snapshots[key] ?? {};
      for (const [name, version] of Object.entries({
        ...dependencies,
        ...optionalDependencies,
      })) {
        queue.push(snapshots[version] ? version : `${name}@${version}`);
      }
    }
    return createHash("sha1")
      .update([...seen].sort().join())
      .digest("hex");
  };
  return {
    withTools: closure(direct),
    alone: closure(direct.filter(([name]) => !TOOLS.has(name))),
  };
});

/** Why a change re-keys everything with the folders too, or undefined. */
const excuse = (from, to) => {
  if (
    git("diff", "--name-only", from, to, "--", "packages/core/src") !== "" ||
    git("diff", "--name-only", from, to, "--", "packages/core/package.json") !==
      ""
  ) {
    return "code of core changed with it";
  }
  return resolved(from).alone === resolved(to).alone
    ? undefined
    : "dependencies of the root's own moved with it";
};

/** Each cached task's hash at a revision, asked of turbo in the copy. */
const hashes = (copy) =>
  memo((rev) => {
    run("git", ["checkout", "-q", "-f", "--detach", rev], copy);
    const { tasks } = JSON.parse(
      readFileSync(join(copy, "turbo.json"), "utf8"),
    );
    const names = Object.keys(tasks).filter(
      (name) => tasks[name].cache !== false,
    );
    const dry = JSON.parse(
      run(
        join(ROOT, "node_modules", ".bin", "turbo"),
        ["run", ...names, "--dry=json", "--cache=local:r"],
        copy,
      ),
    );
    return new Map(
      dry.tasks
        .filter(({ command }) => command !== "<NONEXISTENT>")
        .map(({ taskId, hash }) => [taskId, hash]),
    );
  });

/**
 * The commits of a range that change what the tools resolve to or declare.
 *
 * @param {string} from
 * @param {string} to
 * @param {(rev: string) => Map<string, string>} hashesAt
 */
export function commitsOf(from, to, hashesAt) {
  return lines(
    git(
      "log",
      "--first-parent",
      "--reverse",
      "--format=%H%x09%cI%x09%s",
      `${from}..${to}`,
      "--",
      "pnpm-lock.yaml",
      "package.json",
      "toolchain",
    ),
  ).flatMap((line) => {
    const [sha, date, subject] = line.split("\t");
    const parent = git("rev-parse", `${sha}^1`);
    const [before, after] = [declared(parent), declared(sha)];
    const bumped = [
      ...new Set([...Object.keys(before), ...Object.keys(after)]),
    ].filter((name) => before[name] !== after[name]);
    const toolBump =
      bumped.length > 0 && bumped.every((name) => TOOLS.has(name));
    const rekeyed = resolved(parent).withTools !== resolved(sha).withTools;
    if (!toolBump && !rekeyed) return [];

    const [old, now] = [hashesAt(parent), hashesAt(sha)];
    const moved = [...now].filter(([id, hash]) => old.get(id) !== hash).length;
    const wide = moved > now.size / 2;
    const reason = excuse(parent, sha);
    const narrowed =
      rekeyed && (hasFolders(sha) ? !wide : reason === undefined);
    return [
      {
        sha,
        date,
        subject,
        bumped,
        toolBump,
        moved,
        total: now.size,
        wide,
        reason,
        narrowed,
        minutes:
          narrowed && !isPullRequest(subject)
            ? MINUTES[toolBump ? "tool" : "lockfile"]
            : 0,
      },
    ];
  });
}

/** The manifests of the folders without the versions of the tools. */
const frame = memo((rev) =>
  hasFolders(rev)
    ? FOLDERS.map((dir) =>
        git("show", `${rev}:${dir}/package.json`).replaceAll(
          /"[~^]?\d[^"]*"/g,
          "",
        ),
      ).join("\n")
    : "",
);

/**
 * The commits of a range that may be a repair: they change the plumbing, or
 * the folders in anything but the version of a tool.
 *
 * @param {string} from
 * @param {string} to
 */
export function repairsOf(from, to) {
  const paths = [...PLUMBING, "toolchain"];
  return lines(
    git(
      "log",
      "--first-parent",
      "--format=%H",
      `${from}..${to}`,
      "--",
      ...paths,
    ),
  )
    .filter(
      (sha) =>
        frame(`${sha}^1`) !== frame(sha) ||
        git(
          "diff",
          "--name-only",
          `${sha}^1`,
          sha,
          "--",
          ...paths,
          ":!toolchain/*/package.json",
        ) !== "",
    )
    .map((sha) => git("log", "-1", "--format=%h %cs %s", sha));
}

/** The commit that adds this file: the trial starts after it. */
function start() {
  const added = lines(
    git("log", "--diff-filter=A", "--format=%H", "master", "--", SELF),
  ).at(-1);
  if (added === undefined) throw new Error(`master does not hold ${SELF} yet`);
  return added;
}

/** The runs of a workflow on master since a day. */
const runsOf = (workflow, day) =>
  JSON.parse(
    run("gh", [
      ...["run", "list", "--repo", REPO, "--workflow", workflow],
      ...["--branch", "master", "--created", `>=${day}`, "--limit", "1000"],
      ...["--json", "headSha,startedAt,updatedAt,conclusion,url"],
    ]),
  );

/** Dependabot's pull requests that edit the folders, touched since a day. */
const dependabotOf = (day) =>
  JSON.parse(
    run("gh", [
      ...["pr", "list", "--repo", REPO, "--author", "app/dependabot"],
      ...["--state", "all", "--search", `updated:>=${day}`, "--limit", "100"],
      ...["--json", "number,state,title,files"],
    ]),
  ).filter(({ files }) =>
    files.some(({ path }) => path.startsWith("toolchain/")),
  );

/**
 * The pushes of a range that Post-Merge Build ran on and the folders narrowed.
 *
 * @param {string} from
 * @param {string} to
 * @param {{ headSha: string, startedAt: string, updatedAt: string, conclusion: string }[]} runs
 */
export function pushesOf(from, to, runs) {
  const range = lines(
    git(
      "log",
      "--first-parent",
      "--reverse",
      "--format=%H%x09%s",
      `${from}..${to}`,
    ),
  ).map((line) => line.split("\t"));
  const bySha = new Map(runs.map((entry) => [entry.headSha, entry]));
  let previous = from;
  return range.flatMap(([sha, subject]) => {
    const build = bySha.get(sha);
    if (build === undefined) return [];
    const base = previous;
    previous = sha;
    if (
      git("diff", "--name-only", base, sha, "--", "pnpm-lock.yaml") === "" ||
      resolved(base).withTools === resolved(sha).withTools ||
      excuse(base, sha) !== undefined
    ) {
      return [];
    }
    const took =
      (Date.parse(build.updatedAt) - Date.parse(build.startedAt)) / 60_000;
    const saved = hasFolders(sha) ? MINUTES.full - took : took - MINUTES.cached;
    return [
      {
        sha,
        date: build.startedAt,
        took,
        minutes:
          (isPullRequest(subject) ? 0 : MINUTES.push) +
          (build.conclusion === "success" ? Math.max(0, saved) : 0),
      },
    ];
  });
}

/** Lints a clean copy without a cache: exit code and the lines that name errors. */
function lintCopy(copy, rev) {
  run("git", ["checkout", "-q", "-f", "--detach", rev], copy);
  const steps = [
    ["install", "--frozen-lockfile", "--prefer-offline"],
    ["exec", "turbo", "run", "lint", "lint:bench", "--force"],
  ];
  for (const args of steps) {
    const { status, stdout, stderr } = spawnSync("pnpm", args, {
      cwd: copy,
      env,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    });
    if (status !== 0) {
      const errors = lines(`${stdout}${stderr}`).filter((line) =>
        /\berror\b|\bERR_|Failed:/i.test(line),
      );
      return { status, errors: errors.slice(0, 15) };
    }
  }
  return { status: 0, errors: [] };
}

function main() {
  const { values } = parseArgs({
    options: {
      from: { type: "string" },
      to: { type: "string", default: "master" },
      lint: { type: "boolean", default: false },
    },
  });
  const from = git("rev-parse", `${values.from ?? start()}^{commit}`);
  const to = git("rev-parse", `${values.to}^{commit}`);
  const day = (rev) => git("log", "-1", "--format=%cs", rev);
  const days = Math.round(
    ((values.to === "master" ? Date.now() : Date.parse(day(to))) -
      Date.parse(day(from))) /
      86_400_000,
  );
  const row = (name, verdict, text) =>
    console.log(`${name.padEnd(32)} ${verdict.padEnd(7)} ${text}`);
  let red = false;
  const judge = (ok) => {
    red ||= !ok;
    return ok ? "PASS" : "FAIL";
  };

  console.log(
    `${from.slice(0, 9)} ${day(from)} → ${to.slice(0, 9)} ${day(to)}, ${days} days\n`,
  );
  const copy = mkdtempSync(join(tmpdir(), "toolchain-gate-"));
  try {
    const common = git(
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    );
    run("git", ["clone", "-q", "--shared", "--no-checkout", common, copy]);

    if (values.lint) {
      const { status, errors } = lintCopy(copy, to);
      row("1 lint of a clean copy", judge(status === 0), errors.join("\n    "));
    } else row("1 lint of a clean copy", "—", "not run, --lint runs it");

    const releases = runsOf("changesets.yml", day(from));
    const builds = runsOf("post-merge.yml", day(from));
    const broken = [...releases, ...builds].filter(({ conclusion }) =>
      /failure|timed_out/.test(conclusion),
    );
    const updates = dependabotOf(day(from));
    row(
      "2 releases, builds, Dependabot",
      "LOOK",
      `${releases.length + builds.length} runs, ${broken.length} failed; ${updates.length} pull requests on toolchain/`,
    );
    for (const { url } of broken) console.log(`    ${url}`);
    for (const { number, state, title } of updates) {
      console.log(`    #${number} ${state} ${title}`);
    }

    const commits = commitsOf(from, to, hashes(copy));
    const bumps = commits.filter(({ toolBump }) => toolBump);
    const loose = bumps.filter(({ wide, reason }) => wide && !reason);
    row(
      "3 a tool bump runs its own tasks",
      bumps.length === 0 ? "NO DATA" : judge(loose.length === 0),
      `${bumps.length} bumps, ${loose.length} ran everything without a reason`,
    );
    for (const { sha, bumped, moved, total, wide, reason } of bumps) {
      console.log(
        `    ${sha.slice(0, 9)} ${moved} of ${total} tasks  ${bumped.join(", ")}${wide ? `  — ${reason ?? "NO REASON"}` : ""}`,
      );
    }

    const repairs = repairsOf(from, to);
    row("4 repairs, at most 1", "LOOK", `${repairs.length} commits to judge`);
    for (const commit of repairs) console.log(`    ${commit}`);

    const saving = [...commits, ...pushesOf(from, to, builds)].filter(
      ({ minutes }) => minutes > 0,
    );
    const minutes = saving.reduce((sum, entry) => sum + entry.minutes, 0);
    row(
      `5 minutes saved, at least ${ENOUGH_MINUTES}`,
      minutes >= ENOUGH_MINUTES
        ? "PASS"
        : days < TRIAL_DAYS
          ? "EARLY"
          : bumps.length === 0
            ? "NO DATA"
            : judge(false),
      `${Math.round(minutes)} over ${commits.filter(({ narrowed }) => narrowed).length} commits and ${saving.filter(({ took }) => took !== undefined).length} pushes`,
    );
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
  process.exitCode = red ? 1 : 0;
}

if (import.meta.main) main();
