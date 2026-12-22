#!/usr/bin/env node
// resolve-dep-conflicts.mjs — merges the `package.json` conflicts of a
// Dependabot PR rebased onto master, key by key and three ways: master's side
// and the PR's, against the base git keeps in the index during the rebase.
//
//   node scripts/resolve-dep-conflicts.mjs
//     run at the root of a checkout whose rebase stopped, as
//     scripts/resolve-dependabot.sh does; exit 1 when a manifest needs a person
//
// A key only one side changed takes that side's value, a removal included. A
// key of a dependency map that both sides changed:
//   - versions, `x.y.z` or `~x.y.z`: the newer one, spelled as on master;
//   - removed on master, bumped by the PR: stays removed. The PR moves a
//     version; whether the dependency is there is master's to say. A manifest
//     master deleted stays deleted for the same reason.
//
// SAFETY: what the merge cannot place is reported, and its manifest is left
// with git's conflict markers:
//   - any other value both sides changed: a range like ">=4.59.0", a protocol
//     like "workspace:^", a field outside the dependency maps;
//   - a version master lowered and the PR raised;
//   - a key master moved to another map and the PR bumped in the old one;
//   - a key or a manifest the PR removed and master changed;
//   - a manifest without a base in the index, which both sides added.

import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";

import { atLeast } from "./dependabot-updates.mjs";

/** @typedef {Record<string, unknown>} Manifest */
/** @typedef {Map<string, unknown>} Fields */
/** @typedef {{ base: Fields, master: Fields, pr: Fields }} Sides */

const MAPS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
];
const VERSION_RE = /^(~?)(\d+(?:\.\d+)*)$/u;

/** @returns {Fields} the own keys of `value`; none when it is absent */
const fieldsOf = (/** @type {unknown} */ value) =>
  new Map(Object.entries(value ?? {}));

const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) =>
  JSON.stringify(a) === JSON.stringify(b);

/** A version or a `~` range, split; `undefined` for any other value. */
function versionOf(/** @type {unknown} */ value) {
  const match = VERSION_RE.exec(String(value));

  return match ? { tilde: match[1], version: match[2] } : undefined;
}

/**
 * Merges the keys of one object. A key both sides changed goes to `both`.
 *
 * @param {Sides} sides
 * @param {(key: string) => unknown} both the value of a key both sides changed
 */
function mergeFields({ base, master, pr }, both) {
  // Master's order, with a key only the PR has after the one it follows there.
  const keys = [...master.keys()];
  let at = 0;

  for (const key of pr.keys()) {
    if (!master.has(key)) keys.splice(at, 0, key);
    at = keys.indexOf(key) + 1;
  }

  /** @type {[string, unknown][]} */
  const merged = [];

  for (const key of keys) {
    const [was, ours, theirs] = [base, master, pr].map((side) => side.get(key));
    let value = ours;

    if (same(was, ours)) value = theirs;
    else if (!same(was, theirs) && !same(ours, theirs)) value = both(key);
    if (value !== undefined) merged.push([key, value]);
  }

  return Object.fromEntries(merged);
}

/**
 * Merges a manifest three ways.
 *
 * @param {Manifest} base the commit the PR's commit was made on
 * @param {Manifest} master
 * @param {Manifest} pr
 * @returns {{ manifest: Manifest, problems: string[], notes: string[] }}
 *   `problems` names each key the merge could not place, `notes` each bump it
 *   dropped with the key master removed
 */
function mergeManifests(base, master, pr) {
  /** @type {string[]} */
  const problems = [];
  /** @type {string[]} */
  const notes = [];
  const sides = {
    base: fieldsOf(base),
    master: fieldsOf(master),
    pr: fieldsOf(pr),
  };
  const mapOf = (/** @type {keyof Sides} */ side, /** @type {string} */ map) =>
    fieldsOf(sides[side].get(map));

  const dependency = (/** @type {string} */ map, /** @type {string} */ key) => {
    const name = `${map}.${key}`;
    const [was, ours, theirs] = /** @type {const} */ ([
      "base",
      "master",
      "pr",
    ]).map((side) => mapOf(side, map).get(key));

    if (ours === undefined) {
      const movedTo = MAPS.find(
        (other) =>
          mapOf("master", other).has(key) && !mapOf("base", other).has(key),
      );

      if (movedTo === undefined) {
        notes.push(
          `${name} stays removed, as on master (the PR had ${theirs})`,
        );
      } else {
        problems.push(
          `${name} moved to ${movedTo} on master, and the PR bumped it`,
        );
      }

      return undefined;
    }

    const [from, onMaster, bumped] = [was, ours, theirs].map(versionOf);

    if (!onMaster || !bumped) {
      problems.push(
        `${name}: both sides changed it (master ${ours}, the PR ${theirs ?? "nothing"})`,
      );
      return ours;
    }
    if (atLeast(onMaster.version, bumped.version)) return ours;
    if (from && !atLeast(onMaster.version, from.version)) {
      problems.push(
        `${name}: master lowered it to ${ours}, and the PR raised it to ${theirs}`,
      );
    }

    return `${onMaster.tilde}${bumped.version}`;
  };

  const manifest = mergeFields(sides, (field) => {
    if (!MAPS.includes(field)) {
      problems.push(`${field}: both sides changed it`);
      return undefined;
    }

    const map = mergeFields(
      {
        base: mapOf("base", field),
        master: mapOf("master", field),
        pr: mapOf("pr", field),
      },
      (key) => dependency(field, key),
    );

    // A map that master removed, and that the PR added nothing to.
    return sides.master.has(field) || Object.keys(map).length > 0
      ? map
      : undefined;
  });

  return { manifest, problems, notes };
}

const git = (/** @type {string[]} */ ...args) =>
  execFileSync("git", args, { encoding: "utf8" });

/**
 * The blobs of each conflicted manifest by index stage: 1 the base, 2 master's
 * side of a rebase, 3 the PR's. A side without the file has no stage.
 */
function conflictedManifests() {
  /** @type {Map<string, Map<string, string>>} */
  const files = new Map();

  for (const entry of git("ls-files", "-u", "-z").split("\0")) {
    const match = /^\d+ ([\da-f]+) ([123])\t(.+)$/su.exec(entry);

    if (!match || !/(?:^|\/)package\.json$/u.test(match[3])) continue;

    const stages = files.get(match[3]) ?? new Map();

    stages.set(match[2], match[1]);
    files.set(match[3], stages);
  }

  return files;
}

/** Resolves one manifest in the working tree, and returns what is left to a person. */
function resolveFile(
  /** @type {string} */ file,
  /** @type {Map<string, string>} */ stages,
) {
  const [base, master, pr] = ["1", "2", "3"].map((stage) => {
    const blob = stages.get(stage);

    return blob && JSON.parse(git("cat-file", "blob", blob));
  });

  if (!base) return ["the index holds no base for it"];
  if (!pr) return ["the PR deleted it, and master changed it"];
  if (!master) {
    rmSync(file);
    console.log(`✓ ${file} stays deleted, as on master`);
    return [];
  }

  const { manifest, problems, notes } = mergeManifests(base, master, pr);

  if (problems.length === 0) {
    writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log([`✓ resolved ${file}`, ...notes].join("\n    - "));
  }

  return problems;
}

if (import.meta.main) {
  // It writes to whatever the index says is in conflict, so an argument, which
  // it does not take, stops it.
  if (process.argv.length > 2) {
    console.error("usage: resolve-dep-conflicts.mjs");
    process.exit(2);
  }

  const files = conflictedManifests();

  if (files.size === 0) {
    console.log("No conflicted package.json files to resolve.");
  }
  for (const [file, stages] of files) {
    const problems = resolveFile(file, stages);

    if (problems.length > 0) {
      process.exitCode = 1;
      console.error(
        [`✗ ${file} — needs manual resolution:`, ...problems].join("\n    - "),
      );
    }
  }
}
