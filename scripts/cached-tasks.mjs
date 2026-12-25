// cached-tasks.mjs — the tasks turbo runs with a cache, as turbo resolves them.
//
// turbo merges a task's definition from the root `turbo.json`, an entry there
// for one package and the package's own `turbo.json`. A test that asks what a
// task runs, what it depends on or which files its key holds reads turbo's
// answer here instead of repeating the merge.

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";

import { withoutGitEnv } from "./git-env.mjs";

/**
 * @typedef {object} CachedTask
 * @property {string} id `<package>#<task>`
 * @property {string} task the task's name
 * @property {string} command the script it runs
 * @property {string[]} dependencies the ids of the tasks it depends on
 * @property {Set<string>} keyed the repository paths of the tracked files in
 *   its key
 */

/**
 * Every task turbo would run with a cache. The task names are every cached task
 * of the `turbo.json` at the root and in each workspace `turbo ls` lists; a
 * package without the script is listed with `<NONEXISTENT>` and runs nothing.
 *
 * @param {string} root the repository root
 * @returns {CachedTask[]}
 */
export function cachedTasks(root) {
  // No remote cache and no telemetry.
  const env = Object.fromEntries(
    Object.entries(withoutGitEnv(process.env)).filter(
      ([key]) => !key.startsWith("TURBO_"),
    ),
  );
  const run = (command, args) =>
    execFileSync(command, args, {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      env,
    });
  const turbo = join(root, "node_modules", ".bin", "turbo");

  const workspaces = JSON.parse(run(turbo, ["ls", "--output=json"])).packages
    .items;
  const configs = [
    "turbo.json",
    ...workspaces.map((workspace) => `${workspace.path}/turbo.json`),
  ].filter((config) => existsSync(join(root, config)));
  const names = new Set();
  for (const config of configs) {
    const { tasks = {} } = JSON.parse(readFileSync(join(root, config), "utf8"));
    for (const [name, task] of Object.entries(tasks)) {
      if (task.cache !== false) names.add(name);
    }
  }

  // A key also names whatever an earlier local run left under an input glob
  // (`.svelte-kit/`, `.vitest-cache/`); a clean checkout, as in CI, has none of
  // it, so only tracked files are read.
  const tracked = new Set(run("git", ["ls-files", "-z"]).split("\0"));
  // An empty cache of its own: the shared one is neither read nor written.
  const cacheDir = mkdtempSync(join(tmpdir(), "cached-tasks-"));
  try {
    const dry = JSON.parse(
      run(turbo, ["run", ...names, "--dry=json", "--cache-dir", cacheDir]),
    );
    return dry.tasks
      .filter((task) => task.command !== "<NONEXISTENT>")
      .map(({ taskId, task, command, dependencies, directory, inputs }) => ({
        id: taskId,
        task,
        command,
        dependencies,
        keyed: new Set(
          Object.keys(inputs)
            .map((path) => posix.normalize(posix.join(directory, path)))
            .filter((path) => tracked.has(path)),
        ),
      }));
  } finally {
    rmSync(cacheDir, { recursive: true, force: true });
  }
}
