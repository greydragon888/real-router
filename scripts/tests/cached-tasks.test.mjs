// cached-tasks.test.mjs — `cachedTasks` gives turbo's merged answer: what a
// package's own `turbo.json` adds or replaces counts, and a task that runs
// nothing, or runs without a cache, is left out.
//
// Run:  node --test scripts/tests/cached-tasks.test.mjs

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { cachedTasks } from "../cached-tasks.mjs";
import { withoutGitEnv } from "../git-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** `a` adds a task of its own, `b` replaces what `lint` depends on. */
const FILES = {
  ".gitignore": "node_modules\n",
  "package.json": { name: "root", packageManager: "pnpm@12.0.0" },
  "pnpm-workspace.yaml": 'packages: ["packages/*"]\n',
  "pnpm-lock.yaml": "lockfileVersion: '9.0'\nimporters: {}\n",
  "turbo.json": {
    tasks: {
      lint: { dependsOn: ["kit#versions"] },
      "kit#versions": {},
      fix: { cache: false },
    },
  },
  "packages/kit/package.json": { name: "kit" },
  "packages/a/package.json": {
    name: "a",
    scripts: { lint: "eslint .", fix: "eslint --fix .", own: "eslint own" },
  },
  "packages/a/turbo.json": { extends: ["//"], tasks: { own: {} } },
  "packages/b/package.json": { name: "b", scripts: { lint: "eslint src" } },
  "packages/b/turbo.json": {
    extends: ["//"],
    tasks: { lint: { dependsOn: [] } },
  },
};

test("the tasks that run with a cache come as turbo merges them, each with the tracked files of its key", () => {
  const dir = mkdtempSync(join(tmpdir(), "cached-tasks-test-"));
  const git = (...args) =>
    execFileSync("git", args, { cwd: dir, env: withoutGitEnv(process.env) });
  try {
    for (const [path, content] of Object.entries(FILES)) {
      const file = join(dir, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(
        file,
        typeof content === "string" ? content : JSON.stringify(content),
      );
    }
    symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
    git("init", "-q");
    git("add", "-A");
    writeFileSync(join(dir, "packages", "a", "untracked.js"), "");

    const keyOf = (name) =>
      new Set([`packages/${name}/package.json`, `packages/${name}/turbo.json`]);
    assert.deepEqual(
      new Map(cachedTasks(dir).map(({ id, ...task }) => [id, task])),
      new Map([
        [
          "a#lint",
          {
            task: "lint",
            command: "eslint .",
            dependencies: ["kit#versions"],
            keyed: keyOf("a"),
          },
        ],
        [
          "a#own",
          {
            task: "own",
            command: "eslint own",
            dependencies: [],
            keyed: keyOf("a"),
          },
        ],
        [
          "b#lint",
          {
            task: "lint",
            command: "eslint src",
            dependencies: [],
            keyed: keyOf("b"),
          },
        ],
      ]),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
