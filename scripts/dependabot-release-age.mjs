#!/usr/bin/env node
// dependabot-release-age.mjs — the release-age gate Dependabot resolves a
// workspace's lockfile under, as pnpm arguments.
//
//   node scripts/dependabot-release-age.mjs <workspace dir>
//     prints the arguments, one per line, read off `.github/dependabot.yml`
//     and `<workspace dir>/pnpm-workspace.yaml` in the current directory
//
// dependabot-core's `pnpm_lockfile_updater.rb` runs each pnpm command of a
// version update with `--config.minimum-release-age=<minutes>`, the cooldown of
// the npm entry for the directory or the workspace's own `minimumReleaseAge`,
// whichever is longer, and `--config.minimum-release-age-strict=false`.
// `resolve-dependabot.sh` rebuilds a PR's lockfile under the same arguments, so
// a transitive dependency published inside the cooldown stays out of it, as it
// stayed out of Dependabot's.

import { readFileSync } from "node:fs";
import { join, posix } from "node:path";

import { readClosedYaml } from "./closed-yaml.mjs";

const MINUTES_PER_DAY = 24 * 60;

/** A Dependabot directory or a workspace dir, as `/`, `/examples`. */
const normalized = (dir) =>
  posix.normalize(`/${dir}`).replace(/(?<=.)\/$/u, "");

/**
 * The cooldown, in days, of the one npm entry of `dependabotYml` whose
 * directory is `workspace`.
 *
 * @param {string} dependabotYml
 * @param {string} workspace `.`, `examples`, …
 * @returns {number}
 */
export function cooldownDays(dependabotYml, workspace) {
  const { updates } = readClosedYaml(dependabotYml).toJS();
  const want = normalized(workspace);
  const entries = updates.filter(
    (entry) =>
      entry["package-ecosystem"] === "npm" &&
      [entry.directory, ...(entry.directories ?? [])].some(
        (dir) => normalized(dir) === want,
      ),
  );

  if (entries.length !== 1) {
    throw new Error(
      `${String(entries.length)} npm entries of .github/dependabot.yml name ${want}; one is expected`,
    );
  }

  const days = entries[0].cooldown?.["default-days"];

  if (!Number.isInteger(days) || days < 1) {
    throw new Error(
      `the npm entry for ${want} has no cooldown.default-days of a day or more`,
    );
  }
  return days;
}

/**
 * The `minimumReleaseAge` a pnpm-workspace.yaml sets, in minutes; 0 when it
 * sets none.
 *
 * @param {string} workspaceYml
 * @returns {number}
 */
export function workspaceMinutes(workspaceYml) {
  const value = readClosedYaml(workspaceYml).toJS().minimumReleaseAge;

  if (value === undefined) return 0;
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`minimumReleaseAge is ${String(value)}, not minutes`);
  }
  return value;
}

/**
 * The pnpm arguments of the gate.
 *
 * @param {number} days the entry's cooldown
 * @param {number} ownMinutes the workspace's own `minimumReleaseAge`
 * @returns {string[]}
 */
export function gateArgs(days, ownMinutes) {
  return [
    `--config.minimum-release-age=${String(Math.max(days * MINUTES_PER_DAY, ownMinutes))}`,
    "--config.minimum-release-age-strict=false",
  ];
}

/**
 * @param {string[]} args `[<workspace dir>]`
 * @param {(file: string) => string} read
 * @returns {number} exit code
 */
export function main(args, read = (file) => readFileSync(file, "utf8")) {
  const workspace = args[0];

  if (args.length !== 1 || workspace === undefined) {
    process.stderr.write("usage: dependabot-release-age.mjs <workspace dir>\n");
    return 2;
  }
  try {
    const days = cooldownDays(
      read(join(".github", "dependabot.yml")),
      workspace,
    );
    const own = workspaceMinutes(read(join(workspace, "pnpm-workspace.yaml")));

    process.stdout.write(`${gateArgs(days, own).join("\n")}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(
      `❌ dependabot-release-age: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 1;
  }
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
