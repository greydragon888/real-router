// dependabot-release-age.test.mjs — the release-age gate `resolve-dependabot.sh`
// rebuilds a workspace's lockfile under, read off `.github/dependabot.yml`.
//
// Run:  node --test scripts/tests/dependabot-release-age.test.mjs
//       (run by `scripts/scripts-tests.mjs`, in Repo Lints and in pre-push)
//
// Stdlib node:test/node:assert only — scripts/ is not a vitest
// workspace.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  cooldownDays,
  gateArgs,
  workspaceMinutes,
} from "../dependabot-release-age.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(ROOT, "scripts", "dependabot-release-age.mjs");

/** Runs the CLI in `cwd`, as resolve-dependabot.sh does in its worktree. */
const run = (args, cwd) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: "utf8" });

/** A dependabot.yml of the given entries. */
const yml = (...entries) =>
  ["version: 2", "updates:", ...entries, ""].join("\n");

/** An entry: ecosystem, directory line(s), cooldown line(s). */
const entry = (
  ecosystem,
  where,
  cooldown = ["    cooldown:", "      default-days: 7"],
) =>
  [
    `  - package-ecosystem: "${ecosystem}"`,
    ...where,
    "    schedule:",
    '      interval: "weekly"',
    ...cooldown,
  ].join("\n");
const directory = (dir) => [`    directory: "${dir}"`];

test("every workspace resolve-dependabot.sh regenerates has a gate in this repository", () => {
  const script = readFileSync(
    join(ROOT, "scripts", "resolve-dependabot.sh"),
    "utf8",
  );
  const locks = /^\s*for lock in ([^;]+);/mu
    .exec(script)?.[1]
    .trim()
    .split(/\s+/u);

  assert.ok(
    locks !== undefined && locks.length > 0,
    "the script's lockfile list",
  );
  for (const lock of locks) {
    const result = run([dirname(lock)], ROOT);

    assert.equal(result.status, 0, `${lock}: ${result.stderr}`);
    assert.match(
      result.stdout,
      /^--config\.minimum-release-age=\d+\n--config\.minimum-release-age-strict=false\n$/u,
    );
  }
});

test("the entry is the npm one whose directory is the workspace, however it is spelled", () => {
  const file = yml(
    entry("github-actions", directory("/"), [
      "    cooldown:",
      "      default-days: 30",
    ]),
    entry("npm", directory("/"), ["    cooldown:", "      default-days: 8"]),
    entry("npm", directory("/examples/"), [
      "    cooldown:",
      "      default-days: 9",
    ]),
    entry(
      "npm",
      ["    directories:", '      - "/a"', '      - "/cross-router-bench"'],
      ["    cooldown:", "      default-days: 10"],
    ),
  );

  assert.equal(cooldownDays(file, "."), 8);
  assert.equal(cooldownDays(file, "examples"), 9);
  assert.equal(cooldownDays(file, "/examples"), 9);
  assert.equal(cooldownDays(file, "cross-router-bench"), 10);
});

test("no entry, two entries, or an entry without a cooldown of a day or more is refused", () => {
  assert.throws(
    () => cooldownDays(yml(entry("npm", directory("/"))), "examples"),
    /0 npm entries .* \/examples/u,
  );
  assert.throws(
    () =>
      cooldownDays(
        yml(entry("npm", directory("/")), entry("npm", directory("."))),
        ".",
      ),
    /2 npm entries of \.github\/dependabot\.yml name \/; one is expected/u,
  );
  for (const cooldown of [
    [],
    ["    cooldown:", "      default-days: 0"],
    ["    cooldown:", '      default-days: "7"'],
    ["    cooldown:", "      semver-major-days: 7"],
  ]) {
    assert.throws(
      () => cooldownDays(yml(entry("npm", directory("/"), cooldown)), "."),
      /no cooldown\.default-days/u,
    );
  }
});

test("the workspace's own minimumReleaseAge is read in minutes, absent as 0", () => {
  assert.equal(workspaceMinutes("packages:\n  - a\n"), 0);
  assert.equal(workspaceMinutes("minimumReleaseAge: 0\n"), 0);
  assert.equal(workspaceMinutes("minimumReleaseAge: 20160\n"), 20160);
  assert.throws(
    () => workspaceMinutes("minimumReleaseAge: -1\n"),
    /not minutes/u,
  );
  assert.throws(
    () => workspaceMinutes('minimumReleaseAge: "1440"\n'),
    /not minutes/u,
  );
});

test("the gate takes the longer of the cooldown and the workspace's own window, with strict mode off", () => {
  assert.deepEqual(gateArgs(7, 0), [
    "--config.minimum-release-age=10080",
    "--config.minimum-release-age-strict=false",
  ]);
  assert.deepEqual(gateArgs(7, 20160)[0], "--config.minimum-release-age=20160");
  assert.deepEqual(gateArgs(7, 10079)[0], "--config.minimum-release-age=10080");
});

test("the CLI prints the gate of the workspace it is given, and fails on a misread or a missing argument", () => {
  const dir = mkdtempSync(join(tmpdir(), "dependabot-release-age-"));

  try {
    mkdirSync(join(dir, ".github"));
    writeFileSync(
      join(dir, ".github", "dependabot.yml"),
      yml(
        entry("npm", directory("/"), [
          "    cooldown:",
          "      default-days: 8",
        ]),
      ),
    );
    writeFileSync(join(dir, "pnpm-workspace.yaml"), "minimumReleaseAge: 0\n");

    const gate = run(["."], dir);
    assert.equal(gate.status, 0, gate.stderr);
    assert.equal(
      gate.stdout,
      "--config.minimum-release-age=11520\n--config.minimum-release-age-strict=false\n",
    );

    const missing = run(["examples"], dir);
    assert.equal(missing.status, 1);
    assert.equal(missing.stdout, "");
    assert.match(
      missing.stderr,
      /dependabot-release-age: 0 npm entries .* \/examples/u,
    );

    for (const args of [[], [".", "examples"]]) {
      const usage = run(args, dir);
      assert.equal(usage.status, 2);
      assert.match(
        usage.stderr,
        /usage: dependabot-release-age\.mjs <workspace dir>/u,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
