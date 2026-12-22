#!/usr/bin/env node
// dependabot-updates.mjs — the updates a Dependabot PR carries, read off its commits.
//
//   git log --format=%B origin/master..<branch> | node scripts/dependabot-updates.mjs
//     prints `<name>@<version>`, one per line
//   … | node scripts/dependabot-updates.mjs --check <lockfile>
//     exit 1 when an update is not in the lockfile at its version or above
//   either, with --pr-lockfile <file> --base-lockfile <file>
//     each update at the version the PR's lockfile added, when that is higher,
//     without those of a package master removed from every manifest since: the
//     lockfile given to --check or --rebuilt-lockfile declares it no longer
//   --rebuilt-lockfile <file>, for the list
//     also without those whose minor that lockfile holds at a later patch, which
//     `pnpm update <name>@<version>` would take back
//
// Dependabot writes the updates into its commit message as an
// `updated-dependencies` YAML block. `resolve-dependabot.sh` re-applies them
// after it rebuilds a conflicted lockfile from the manifests — a bump inside a
// `~` range changes no manifest, so the rebuild alone drops it — and checks them
// at the end, so a dropped update fails the run rather than shipping an empty PR.
// When Dependabot rebuilds a PR, it rewrites the lockfile and can leave that
// block at the version it opened the PR with, so the PR's own lockfile, against
// its base's, names the version Dependabot built.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

/** @typedef {{ name: string, version: string }} Update */

/** A YAML scalar without its quotes: Dependabot quotes a scoped name, and some versions. */
const unquote = (value) => value.trim().replace(/^(["'])(.*)\1$/u, "$2");

/**
 * The updates named in the `updated-dependencies` blocks of `text`, one per
 * package. `git log` lists the newest commit first, so its version wins. An entry
 * without a `dependency-version` names nothing to re-apply and is skipped.
 *
 * @param {string} text commit messages, any number of them
 * @returns {Update[]}
 */
export function updatedDependencies(text) {
  /** @type {Map<string, Update>} */
  const updates = new Map();
  let inBlock = false;
  /** @type {string | undefined} */
  let name;

  for (const line of text.split("\n")) {
    if (line.trim() === "updated-dependencies:") {
      inBlock = true;
      name = undefined;
    } else if (inBlock && line.trim() === "...") {
      inBlock = false;
    } else if (inBlock) {
      const entry = /^- dependency-name:\s*(.+)$/u.exec(line);
      const version = /^\s+dependency-version:\s*(.+)$/u.exec(line);

      if (entry) {
        name = unquote(entry[1]);
      } else if (version && name !== undefined) {
        if (!updates.has(name)) {
          updates.set(name, { name, version: unquote(version[1]) });
        }
        name = undefined;
      }
    }
  }

  return [...updates.values()];
}

/**
 * The versions a pnpm lockfile holds for each package, read off the keys of its
 * `packages` and `snapshots` sections: `name@1.2.3:`, `'@scope/name@1.2.3':`,
 * `name@1.2.3(peer@4.5.6):`.
 *
 * @param {string} lockfile
 * @returns {Map<string, Set<string>>}
 */
export function lockedVersions(lockfile) {
  /** @type {Map<string, Set<string>>} */
  const versions = new Map();
  const key = /^ {2}'?((?:@[^@/\s']+\/)?[^@\s'(]+)@(\d[^(:'\s]*)/gmu;

  for (const [, name, version] of lockfile.matchAll(key)) {
    const held = versions.get(name) ?? new Set();

    held.add(version);
    versions.set(name, held);
  }

  return versions;
}

/**
 * The packages the manifests of a pnpm lockfile's workspace declare, read off its
 * `importers` section, which `pnpm install` writes from them.
 *
 * @param {string} lockfile
 * @returns {Set<string>}
 */
export function declaredPackages(lockfile) {
  const entry = /^ {6}'?([^\s':]+)'?:\n {8}specifier:/gmu;

  return new Set(Array.from(lockfile.matchAll(entry), ([, name]) => name));
}

/**
 * Whether version `a` is `b` or above: `major.minor.patch` compared as numbers,
 * a prerelease below its release.
 *
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function atLeast(a, b) {
  const split = (/** @type {string} */ v) => {
    const at = v.indexOf("-");
    const core = at === -1 ? v : v.slice(0, at);

    return {
      parts: core.split(".").map(Number),
      pre: at === -1 ? "" : v.slice(at + 1),
    };
  };
  const x = split(a);
  const y = split(b);

  for (let i = 0; i < Math.max(x.parts.length, y.parts.length); i++) {
    const diff = (x.parts[i] ?? 0) - (y.parts[i] ?? 0);

    if (diff !== 0) return diff > 0;
  }
  if (x.pre === "" || y.pre === "") return x.pre === "";

  return x.pre.localeCompare(y.pre, "en", { numeric: true }) >= 0;
}

/**
 * Each update at the highest of its own version and the versions of its package
 * that the PR's lockfile holds and its base's does not.
 *
 * @param {Update[]} updates
 * @param {string} pr the PR's lockfile
 * @param {string} base the lockfile of the commit the PR branched from
 * @returns {Update[]}
 */
export function builtVersions(updates, pr, base) {
  const after = lockedVersions(pr);
  const before = lockedVersions(base);

  return updates.map(({ name, version }) => ({
    name,
    version: [...(after.get(name) ?? [])]
      .filter((v) => !before.get(name)?.has(v))
      .reduce((top, v) => (atLeast(v, top) ? v : top), version),
  }));
}

/**
 * The updates `lockfile` does not hold at their version or above, each with the
 * versions it does hold.
 *
 * @param {Update[]} updates
 * @param {string} lockfile
 * @returns {{ update: Update, held: string[] }[]}
 */
export function missingUpdates(updates, lockfile) {
  const versions = lockedVersions(lockfile);

  return updates
    .map((update) => ({
      update,
      held: [...(versions.get(update.name) ?? [])],
    }))
    .filter(
      ({ update, held }) => !held.some((v) => atLeast(v, update.version)),
    );
}

/**
 * The version in `held` that is a later patch of `version`'s minor, if any.
 *
 * @param {Iterable<string>} held
 * @param {string} version
 * @returns {string | undefined}
 */
function laterPatch(held, version) {
  const minorOf = (/** @type {string} */ v) => v.split(".", 2).join(".");

  return [...held].find(
    (v) =>
      v !== version && minorOf(v) === minorOf(version) && atLeast(v, version),
  );
}

const USAGE =
  "usage: dependabot-updates.mjs [--pr-lockfile <file> --base-lockfile <file>] [--check <lockfile> | --rebuilt-lockfile <file>]\n";

/**
 * @param {string} stdin commit messages
 * @param {string[]} args the options in USAGE
 * @param {(file: string) => string} read
 * @returns {number} exit code
 */
export function main(stdin, args, read = (file) => readFileSync(file, "utf8")) {
  /** @type {{ check?: string, "pr-lockfile"?: string, "base-lockfile"?: string, "rebuilt-lockfile"?: string }} */
  let values;

  try {
    ({ values } = parseArgs({
      args,
      options: {
        check: { type: "string" },
        "pr-lockfile": { type: "string" },
        "base-lockfile": { type: "string" },
        "rebuilt-lockfile": { type: "string" },
      },
    }));
  } catch {
    process.stderr.write(USAGE);
    return 2;
  }
  const pr = values["pr-lockfile"];
  const base = values["base-lockfile"];
  const lockfile = values.check;
  const rebuilt = values["rebuilt-lockfile"];

  if (
    (pr === undefined) !== (base === undefined) ||
    (rebuilt !== undefined && (base === undefined || lockfile !== undefined))
  ) {
    process.stderr.write(USAGE);
    return 2;
  }

  const listed = updatedDependencies(stdin);

  if (listed.length === 0) {
    process.stderr.write(
      "dependabot-updates: no updated-dependencies in the input\n",
    );
    return 0;
  }

  let updates = listed;

  if (pr !== undefined && base !== undefined) {
    updates = builtVersions(listed, read(pr), read(base));

    const current = rebuilt ?? lockfile;

    if (current !== undefined) {
      const before = declaredPackages(read(base));
      const now = declaredPackages(read(current));
      const held =
        rebuilt === undefined ? new Map() : lockedVersions(read(rebuilt));

      updates = updates.filter(({ name, version }) => {
        const later = laterPatch(held.get(name) ?? [], version);
        let why;

        if (before.has(name) && !now.has(name)) {
          why = `master removed ${name} from every manifest`;
        } else if (later !== undefined) {
          why = `master's lockfile holds ${later}`;
        }
        if (why !== undefined) {
          process.stderr.write(`– ${name}@${version} is left out: ${why}\n`);
        }

        return why === undefined;
      });
    }
  }

  if (lockfile === undefined) {
    process.stdout.write(
      updates.map(({ name, version }) => `${name}@${version}\n`).join(""),
    );
    return 0;
  }

  const missing = missingUpdates(updates, read(lockfile));

  for (const { update, held } of missing) {
    process.stderr.write(
      `❌ ${update.name}@${update.version} is not in ${lockfile} (it holds ${held.length > 0 ? held.join(", ") : "none"})\n`,
    );
  }
  if (missing.length > 0) return 1;

  process.stdout.write(
    `✓ ${String(updates.length)} update(s) in ${lockfile} at their version or above\n`,
  );
  return 0;
}

if (import.meta.main) {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  process.exit(
    main(Buffer.concat(chunks).toString("utf8"), process.argv.slice(2)),
  );
}
