#!/usr/bin/env node
// lockfile-downgrades.mjs — the direct dependencies a branch resolves lower
// than the commit it left `origin/master` at, under the range they had there.
//
//   node scripts/lockfile-downgrades.mjs
//     judges every tracked pnpm-lock.yaml; exit 1 names each downgrade
//   node scripts/lockfile-downgrades.mjs --restore <workspace dir>
//     prints `<name>@<version>` for each one of that workspace, the version it
//     had, for `pnpm update -r --no-save`
//   exit 2: nothing was judged — no merge base, or a lockfile this cannot read
//
// Run at the root of a checkout; the lockfiles are the working tree's.
//
// A pull request that bumps one package can take others back. Dependabot runs
// `pnpm update` under its cooldown, and on Linux pnpm then resolves every direct
// dependency again: a release younger than the cooldown gives way to an older
// one. Neither the pull request's text nor a manifest shows it, since the range
// admits both. `dependabot-dedupe.yml` and `resolve-dependabot.sh` put such a
// release back with `--restore`.
// workaround: revisit:2027-06-14
//
// To lower a dependency on purpose, say so where the diff shows it: a specifier
// that changed, in a manifest or through `overrides`, is not judged. Nor is a
// transitive dependency, whose version follows its parents'.
//
// ⚠ No npm package here: `dependabot-dedupe.yml` runs this before it installs
// anything.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { posix } from "node:path";

import { atLeast } from "./dependabot-updates.mjs";

/** @typedef {{ specifier: string, version: string }} Locked */
/** @typedef {{ name: string, from: string, to: string }} Downgrade */

const UPSTREAM = "origin/master";

const git = (/** @type {string[]} */ ...args) =>
  execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 2 ** 28,
    stdio: ["ignore", "pipe", "pipe"],
  });

const unquote = (/** @type {string} */ text) => text.replace(/^'(.*)'$/u, "$1");

/**
 * The direct dependencies of a pnpm lockfile, by importer and name. A line of
 * `importers` of a form not read here throws: skipped, it would hide a
 * dependency.
 *
 * @param {string} lockfile
 * @returns {Map<string, { name: string, locked: Locked }>}
 */
export function directDependencies(lockfile) {
  const [, section] = lockfile.split(/^importers:\n/mu);

  if (section === undefined) throw new Error("it has no importers");

  /** @type {Map<string, { name: string, locked: Locked }>} */
  const found = new Map();
  let importer = "";
  /** @type {Partial<Locked>} */
  let locked = {};

  for (const line of section.split(/^(?=\S)/mu, 1)[0].split("\n")) {
    const key = /^( {2}| {4}| {6})(\S.*):(?: \{\})?$/u.exec(line);
    const field = /^ {8}(specifier|version): (\S.*)$/u.exec(line);

    if (key?.[1].length === 2) {
      importer = key[2];
    } else if (key?.[1].length === 6) {
      const name = unquote(key[2]);

      locked = {};
      found.set(`${importer} ${name}`, {
        name,
        locked: /** @type {Locked} */ (locked),
      });
    } else if (field) {
      locked[/** @type {keyof Locked} */ (field[1])] = unquote(field[2]);
    } else if (!key && line !== "") {
      throw new Error(`its importers hold a line this does not read: ${line}`);
    }
  }
  for (const [edge, { locked: held }] of found) {
    if (held.specifier === undefined || held.version === undefined) {
      throw new Error(`${edge} has no specifier or no version`);
    }
  }

  return found;
}

/**
 * A locked version without its peers, split into the package it names — an
 * alias or an `aqua:` tool names one, any other version none — and its number.
 * `undefined` for a version that is no number, such as `link:…`.
 *
 * @param {string} version
 */
function numberOf(version) {
  const match = /^(?:(.+)@)?(\d+\.\d+\.\d+\S*)$/u.exec(
    version.split("(", 1)[0],
  );

  return match ? { of: match[1], number: match[2] } : undefined;
}

/**
 * The direct dependencies `after` resolves lower than `before` under an
 * unchanged specifier, one row for each pair of versions of a package.
 *
 * @param {string} before a lockfile
 * @param {string} after a lockfile
 * @returns {Downgrade[]}
 */
export function downgrades(before, after) {
  const was = directDependencies(before);
  /** @type {Map<string, Downgrade>} */
  const rows = new Map();

  for (const [edge, { name, locked }] of directDependencies(after)) {
    const old = was.get(edge)?.locked;

    if (old?.specifier !== locked.specifier) continue;

    const from = numberOf(old.version);
    const to = numberOf(locked.version);

    if (from && to && from.of === to.of && !atLeast(to.number, from.number)) {
      rows.set(`${name} ${from.number} ${to.number}`, {
        name,
        from: from.number,
        to: to.number,
      });
    }
  }

  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/**
 * Each package of `rows` once, at the highest version it had.
 *
 * @param {Downgrade[]} rows
 * @returns {string[]} `<name>@<version>`
 */
function restored(rows) {
  /** @type {Map<string, string>} */
  const highest = new Map();

  for (const { name, from } of rows) {
    const held = highest.get(name);

    if (held === undefined || atLeast(from, held)) highest.set(name, from);
  }

  return [...highest].map(([name, version]) => `${name}@${version}`);
}

/**
 * The downgrades of the working tree's `file` against `base`; none for a
 * lockfile `base` does not have.
 *
 * @param {string} base
 * @param {string} file
 * @returns {Downgrade[]}
 */
function judge(base, file) {
  if (git("ls-tree", base, "--", file) === "") return [];
  try {
    return downgrades(
      git("show", `${base}:${file}`),
      readFileSync(file, "utf8"),
    );
  } catch (error) {
    throw new Error(`${file}: ${/** @type {Error} */ (error).message}`, {
      cause: error,
    });
  }
}

/**
 * @param {string[]} args
 * @returns {number} exit code
 */
export function main(args) {
  const [flag, workspace] = args;

  if (args.length !== 0 && (args.length !== 2 || flag !== "--restore")) {
    process.stderr.write(
      "usage: lockfile-downgrades.mjs [--restore <workspace dir>]\n",
    );
    return 2;
  }
  try {
    const files = git("ls-files", "--", ":(glob)**/pnpm-lock.yaml")
      .split("\n")
      .filter(Boolean);
    const base = git("merge-base", UPSTREAM, "HEAD").trim();

    if (workspace !== undefined) {
      const file = posix.join(workspace, "pnpm-lock.yaml");

      if (!files.includes(file)) throw new Error(`git tracks no ${file}`);
      process.stdout.write(
        restored(judge(base, file))
          .map((spec) => `${spec}\n`)
          .join(""),
      );
      return 0;
    }

    const found = files
      .map((file) => ({ file, rows: judge(base, file) }))
      .filter(({ rows }) => rows.length > 0);

    for (const { file, rows } of found) {
      process.stderr.write(
        `❌ ${file} resolves direct dependencies lower than ${base.slice(0, 9)}, where this branch left ${UPSTREAM}, under the same range:\n${rows
          .map(({ name, from, to }) => `   ${name} ${from} → ${to}\n`)
          .join(
            "",
          )}   Put them back: pnpm --dir ${posix.dirname(file)} update -r ${restored(rows).join(" ")} --no-save\n`,
      );
    }
    if (found.length > 0) {
      process.stderr.write(
        "   On a Dependabot pull request, pnpm resolve:dependabot <PR#> does it. To lower one on purpose, change its range in the manifest, or override it.\n",
      );
      return 1;
    }
    process.stdout.write(
      `✓ no direct dependency of ${String(files.length)} lockfile(s) resolves lower than at ${base.slice(0, 9)}\n`,
    );
    return 0;
  } catch (error) {
    process.stderr.write(
      `❌ lockfile-downgrades: ${/** @type {Error} */ (error).message}\n`,
    );
    return 2;
  }
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
